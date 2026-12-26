import { db, now } from '../db.js';
import { getToken } from './connectors.js';

const API = 'https://api.github.com';
const CACHE_TTL_MS = 60_000;

export class GitHubError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function gh<T>(path: string, params: Record<string, string | number | undefined> = {}, useCache = true): Promise<T> {
  const token = getToken('github');
  if (!token) throw new GitHubError('GitHub is not connected', 401);

  const url = new URL(path.startsWith('http') ? path : `${API}${path}`);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));

  const cacheKey = `${url.pathname}${url.search}`;
  if (useCache) {
    const cached = db.prepare('SELECT value, fetched_at FROM github_cache WHERE key = ?').get(cacheKey) as
      | { value: string; fetched_at: string }
      | undefined;
    if (cached && Date.now() - Date.parse(cached.fetched_at) < CACHE_TTL_MS) {
      return JSON.parse(cached.value) as T;
    }
  }

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token.accessToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'tron-ai',
    },
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    let message = `GitHub API error (HTTP ${res.status})`;
    try {
      const j = JSON.parse(body);
      if (j.message) message = j.message;
    } catch {
      /* not json */
    }
    if (res.status === 401) message = 'GitHub token is invalid or expired. Reconnect GitHub.';
    if (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0') {
      const reset = res.headers.get('x-ratelimit-reset');
      message = `GitHub rate limit reached${reset ? `. Resets at ${new Date(Number(reset) * 1000).toLocaleTimeString()}` : ''}.`;
    }
    throw new GitHubError(message, res.status);
  }

  const data = (await res.json()) as T;
  db.prepare(
    `INSERT INTO github_cache (key, value, fetched_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, fetched_at = excluded.fetched_at`,
  ).run(cacheKey, JSON.stringify(data), now());
  return data;
}

export interface RepoSummary {
  id: number;
  name: string;
  fullName: string;
  description: string | null;
  private: boolean;
  defaultBranch: string;
  language: string | null;
  stars: number;
  openIssues: number;
  pushedAt: string;
  updatedAt: string;
  htmlUrl: string;
}

function mapRepo(r: any): RepoSummary {
  return {
    id: r.id,
    name: r.name,
    fullName: r.full_name,
    description: r.description,
    private: r.private,
    defaultBranch: r.default_branch,
    language: r.language,
    stars: r.stargazers_count ?? 0,
    openIssues: r.open_issues_count ?? 0,
    pushedAt: r.pushed_at,
    updatedAt: r.updated_at,
    htmlUrl: r.html_url,
  };
}

export async function user(): Promise<{ login: string; name: string | null; avatarUrl: string }> {
  const u = await gh<any>('/user');
  return { login: u.login, name: u.name, avatarUrl: u.avatar_url };
}

export async function listRepos(q?: string): Promise<RepoSummary[]> {
  if (q) {
    const res = await gh<any>('/search/repositories', { q, sort: 'updated', per_page: 30 }, false);
    return (res.items ?? []).map(mapRepo);
  }
  const repos = await gh<any[]>('/user/repos', { sort: 'updated', per_page: 100, affiliation: 'owner,collaborator,organization_member' });
  return repos.map(mapRepo);
}

export async function repoDetails(owner: string, repo: string) {
  const r = await gh<any>(`/repos/${owner}/${repo}`);
  return {
    ...mapRepo(r),
    forks: r.forks_count,
    watchers: r.subscribers_count,
    license: r.license?.spdx_id ?? null,
    visibility: r.visibility,
    createdAt: r.created_at,
    cloneUrl: r.clone_url,
    topics: r.topics ?? [],
  };
}

export async function branches(owner: string, repo: string) {
  const rows = await gh<any[]>(`/repos/${owner}/${repo}/branches`, { per_page: 50 });
  return rows.map((b) => ({ name: b.name, protected: b.protected, sha: b.commit?.sha?.slice(0, 7) }));
}

export async function commits(owner: string, repo: string) {
  const rows = await gh<any[]>(`/repos/${owner}/${repo}/commits`, { per_page: 30 });
  return rows.map((c) => ({
    sha: c.sha.slice(0, 7),
    message: (c.commit?.message ?? '').split('\n')[0],
    author: c.commit?.author?.name ?? c.author?.login ?? 'unknown',
    date: c.commit?.author?.date ?? null,
    url: c.html_url,
  }));
}

export async function issues(owner: string, repo: string) {
  const rows = await gh<any[]>(`/repos/${owner}/${repo}/issues`, { state: 'all', per_page: 40 });
  return rows
    .filter((i) => !i.pull_request)
    .map((i) => ({
      number: i.number,
      title: i.title,
      state: i.state,
      author: i.user?.login ?? 'unknown',
      labels: (i.labels ?? []).map((l: any) => (typeof l === 'string' ? l : l.name)),
      createdAt: i.created_at,
      comments: i.comments,
      url: i.html_url,
    }));
}

export async function pulls(owner: string, repo: string) {
  const rows = await gh<any[]>(`/repos/${owner}/${repo}/pulls`, { state: 'all', per_page: 30 });
  return rows.map((p) => ({
    number: p.number,
    title: p.title,
    state: p.state,
    draft: p.draft,
    merged: Boolean(p.merged_at),
    author: p.user?.login ?? 'unknown',
    head: p.head?.ref,
    base: p.base?.ref,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    url: p.html_url,
  }));
}

export async function workflowRuns(owner: string, repo: string) {
  try {
    const res = await gh<any>(`/repos/${owner}/${repo}/actions/runs`, { per_page: 15 });
    return (res.workflow_runs ?? []).map((w: any) => ({
      id: w.id,
      name: w.name,
      status: w.status,
      conclusion: w.conclusion,
      branch: w.head_branch,
      event: w.event,
      createdAt: w.created_at,
      updatedAt: w.updated_at,
      url: w.html_url,
    }));
  } catch (err) {
    if (err instanceof GitHubError && err.status === 403) return [];
    throw err;
  }
}

export async function activity(owner: string, repo: string) {
  const rows = await gh<any[]>(`/repos/${owner}/${repo}/events`, { per_page: 30 });
  return rows.map((e) => ({
    id: e.id,
    type: e.type,
    actor: e.actor?.login ?? 'unknown',
    createdAt: e.created_at,
    detail: e.payload?.ref ?? e.payload?.action ?? e.payload?.issue?.title ?? '',
  }));
}
