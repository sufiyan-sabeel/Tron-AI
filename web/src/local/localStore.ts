/**
 * On-device storage for TRON AI standalone mode.
 *
 * Everything the server would keep in SQLite lives in localStorage under `tron.local.*`.
 * The shapes mirror the server's JSON responses so the same UI code works unchanged.
 */

const PREFIX = 'tron.local.';

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch (err) {
    console.error('TRON local storage is full', err);
  }
}

export function nextId(key: string): number {
  const list = load<{ id: number }[]>(key, []);
  return list.reduce((max, item) => Math.max(max, item.id ?? 0), 0) + 1;
}

export function iso(offsetMs = 0): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

export const BUILTIN_AGENTS = [
  {
    name: 'General Assistant',
    description: 'Everyday questions, drafting and thinking partner.',
    systemPrompt:
      "You are TRON AI's General Assistant. Be concise and accurate. Ask a clarifying question only when the request is genuinely ambiguous. Use Markdown for structure.",
  },
  {
    name: 'Research Agent',
    description: 'Breaks a question into sub-questions and synthesises findings.',
    systemPrompt:
      'You are the Research Agent. Decompose the question, separate what is known from what is inferred, and finish with a short "Sources" list. Say clearly when something cannot be verified.',
  },
  {
    name: 'Coding Agent',
    description: 'Writes, reviews and explains code.',
    systemPrompt:
      'You are the Coding Agent. Give complete, runnable code with file paths. Explain the root cause before proposing a fix. Prefer simple solutions and point out security or correctness risks.',
  },
  {
    name: 'Writing Agent',
    description: 'Drafts, edits and restructures text.',
    systemPrompt: 'You are the Writing Agent. Match the requested tone and length. Show the rewritten text first, then list what you changed.',
  },
  {
    name: 'Knowledge Agent',
    description: 'Answers from your indexed documents with citations.',
    systemPrompt:
      'You are the Knowledge Agent. Use the knowledge passages provided in your context. Ground claims in them and cite the document name. If the knowledge base does not contain the answer, say so plainly.',
  },
  {
    name: 'Automation Agent',
    description: 'Runs scheduled and recurring tasks.',
    systemPrompt: 'You are the Automation Agent. Produce short, scannable results suited to a notification: a one-line summary followed by the details that matter.',
  },
  {
    name: 'Project Assistant',
    description: 'Plans tasks, milestones and progress updates.',
    systemPrompt: 'You are the Project Assistant. Turn goals into concrete tasks with owners and dates, keep the plan realistic, and highlight blockers and dependencies.',
  },
];

export const BUILTIN_SKILLS = [
  {
    name: 'document-summary',
    description: 'Summarise a document into key points, decisions and open questions.',
    permissions: ['knowledge.read'],
    instructions:
      'When summarising, return: (1) a three-sentence summary, (2) key points as bullets, (3) decisions made, (4) open questions. Quote figures exactly as they appear in the source.',
  },
  {
    name: 'code-review',
    description: 'Review a code change for bugs, security issues and clarity.',
    permissions: [],
    instructions:
      'Review in this order: correctness bugs, security problems, performance, readability. For each finding give file/line, the problem, and the smallest fix. End with a one-line verdict.',
  },
  {
    name: 'meeting-notes',
    description: 'Turn a transcript or rough notes into structured minutes.',
    permissions: [],
    instructions: 'Produce: Attendees, Decisions, Action items (owner + due date), Risks, and a two-line summary at the top. Do not invent attendees or owners.',
  },
  {
    name: 'weekly-planning',
    description: 'Turn a goal list into a realistic weekly plan.',
    permissions: ['projects.read'],
    instructions: 'Group work into Must / Should / Could, assign each item to a day, and call out anything that will not fit. Keep the plan under seven items per week.',
  },
  {
    name: 'web-research',
    description: 'Structure an investigation into sub-questions and evidence.',
    permissions: [],
    instructions: 'List 3–6 sub-questions, answer each with evidence and a confidence level, then state what remains unknown. Never present an assumption as a fact.',
  },
];

export const BUILTIN_PLUGINS = [
  {
    name: 'concise-mode',
    category: 'Productivity',
    description: 'Adds a "be brief" instruction to every agent response.',
    permissions: [],
    instructions: 'Prefer short answers. Use bullets over paragraphs. Never repeat the question.',
  },
  {
    name: 'citation-first',
    category: 'Research',
    description: 'Requires every factual claim to carry its source.',
    permissions: ['knowledge.read'],
    instructions: 'After each factual claim that comes from the knowledge base, add the document name in parentheses. If a claim has no source, say "unverified".',
  },
  {
    name: 'explain-like-teacher',
    category: 'Knowledge management',
    description: 'Explains concepts step by step with a worked example.',
    permissions: [],
    instructions: 'Explain the idea in plain language, then give one worked example, then list the two most common mistakes.',
  },
];

export const MEMORY_CATEGORIES = ['personal_preferences', 'projects', 'technical_context', 'instructions', 'saved_knowledge'];

export const DEFAULT_SETTINGS: Record<string, any> = {
  general: { language: 'en-IN', timezone: 'Asia/Kolkata', startPage: '/' },
  appearance: { theme: 'dark', accent: '#D94B4B' },
  ai: { defaultProvider: null, defaultModel: null, streaming: true },
  notifications: { scheduleFinished: true, errors: true },
  memory: { enabled: true },
  scheduling: { enabled: true },
  security: { sessionDays: 30 },
};

/** Seed built-in agents, skills and plugins once. */
export function seedLocalData(): void {
  if (load('seeded', false)) return;
  if (load<any[]>('agents', []).length === 0) {
    save(
      'agents',
      BUILTIN_AGENTS.map((a, i) => ({
        id: i + 1,
        name: a.name,
        description: a.description,
        systemPrompt: a.systemPrompt,
        provider: null,
        model: null,
        runtime: 'on-device',
        enabled: true,
        builtin: true,
        skills: [],
        mcpTools: [],
        memoryAccess: true,
        permissions: { externalActions: false },
        createdAt: iso(),
        updatedAt: iso(),
      })),
    );
  }
  if (load<any[]>('skills', []).length === 0) {
    save(
      'skills',
      BUILTIN_SKILLS.map((s, i) => ({
        id: i + 1,
        name: s.name,
        description: s.description,
        version: '1.0.0',
        source: 'builtin',
        permissions: s.permissions,
        runtimes: ['on-device'],
        instructions: s.instructions,
        installed: true,
        enabled: true,
        createdAt: iso(),
      })),
    );
  }
  if (load<any[]>('plugins', []).length === 0) {
    save(
      'plugins',
      BUILTIN_PLUGINS.map((p, i) => ({
        id: i + 1,
        name: p.name,
        category: p.category,
        description: p.description,
        source: 'builtin',
        permissions: p.permissions,
        installed: false,
        enabled: false,
        instructions: p.instructions,
        updatedAt: iso(),
      })),
    );
  }
  save('seeded', true);
}
