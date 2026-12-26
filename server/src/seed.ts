import { db, now } from './db.js';

/** Built-in agents, skills and plugin definitions seeded on first run. */

const BUILTIN_AGENTS: { name: string; description: string; system_prompt: string }[] = [
  {
    name: 'General Assistant',
    description: 'Everyday questions, drafting and thinking partner.',
    system_prompt:
      'You are TRON AI\'s General Assistant. Be concise and accurate. Ask a clarifying question only when the request is genuinely ambiguous. Use Markdown for structure and cite sources when you use the knowledge base.',
  },
  {
    name: 'Research Agent',
    description: 'Breaks a question into sub-questions and synthesises findings.',
    system_prompt:
      'You are the Research Agent. Decompose the question, search the knowledge base when it is available, separate what is known from what is inferred, and finish with a short "Sources" list naming the documents you used. Say clearly when something cannot be verified.',
  },
  {
    name: 'Coding Agent',
    description: 'Writes, reviews and explains code.',
    system_prompt:
      'You are the Coding Agent. Give complete, runnable code with file paths. Explain the root cause before proposing a fix. Prefer simple solutions and point out security or correctness risks.',
  },
  {
    name: 'Writing Agent',
    description: 'Drafts, edits and restructures text.',
    system_prompt:
      'You are the Writing Agent. Match the requested tone and length. Improve clarity and structure without changing facts. Show the rewritten text first, then list what you changed.',
  },
  {
    name: 'Knowledge Agent',
    description: 'Answers from your indexed documents with citations.',
    system_prompt:
      'You are the Knowledge Agent. Always search the knowledge base before answering. Ground every claim in the retrieved passages and cite the document name and chunk number. If the knowledge base does not contain the answer, say so plainly.',
  },
  {
    name: 'Automation Agent',
    description: 'Runs scheduled and recurring tasks.',
    system_prompt:
      'You are the Automation Agent. Produce short, scannable results suited to a notification: a one-line summary followed by the details that matter. Flag anything that needs a human decision.',
  },
  {
    name: 'Project Assistant',
    description: 'Plans tasks, milestones and progress updates.',
    system_prompt:
      'You are the Project Assistant. Turn goals into concrete tasks with owners and dates, keep the plan realistic, and highlight blockers and dependencies.',
  },
];

const BUILTIN_SKILLS: { name: string; description: string; version: string; permissions: string[]; instructions: string }[] = [
  {
    name: 'document-summary',
    description: 'Summarise a document into key points, decisions and open questions.',
    version: '1.0.0',
    permissions: ['knowledge.read'],
    instructions:
      'When summarising, return: (1) a three-sentence summary, (2) key points as bullets, (3) decisions made, (4) open questions. Quote figures exactly as they appear in the source.',
  },
  {
    name: 'code-review',
    description: 'Review a code change for bugs, security issues and clarity.',
    version: '1.0.0',
    permissions: [],
    instructions:
      'Review in this order: correctness bugs, security problems, performance, readability. For each finding give file/line, the problem, and the smallest fix. End with a one-line verdict.',
  },
  {
    name: 'meeting-notes',
    description: 'Turn a transcript or rough notes into structured minutes.',
    version: '1.0.0',
    permissions: [],
    instructions:
      'Produce: Attendees, Decisions, Action items (owner + due date), Risks, and a two-line summary at the top. Do not invent attendees or owners.',
  },
  {
    name: 'weekly-planning',
    description: 'Turn a goal list into a realistic weekly plan.',
    version: '1.0.0',
    permissions: ['projects.read'],
    instructions:
      'Group work into Must / Should / Could, assign each item to a day, and call out anything that will not fit. Keep the plan under seven items per week.',
  },
  {
    name: 'web-research',
    description: 'Structure an investigation into sub-questions and evidence.',
    version: '1.0.0',
    permissions: [],
    instructions:
      'List 3–6 sub-questions, answer each with evidence and a confidence level, then state what remains unknown. Never present an assumption as a fact.',
  },
];

const BUILTIN_PLUGINS: { name: string; category: string; description: string; permissions: string[]; instructions: string }[] = [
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

export function seedBuiltins(): void {
  const agentCount = (db.prepare('SELECT COUNT(*) AS n FROM agents').get() as { n: number }).n;
  if (agentCount === 0) {
    const insert = db.prepare(
      `INSERT INTO agents (name, description, system_prompt, runtime, enabled, builtin, created_at, updated_at)
       VALUES (?, ?, ?, 'pi', 1, 1, ?, ?)`,
    );
    for (const a of BUILTIN_AGENTS) insert.run(a.name, a.description, a.system_prompt, now(), now());
  }
  const skillCount = (db.prepare('SELECT COUNT(*) AS n FROM skills').get() as { n: number }).n;
  if (skillCount === 0) {
    const insert = db.prepare(
      `INSERT OR IGNORE INTO skills (name, description, version, source, permissions, runtimes, instructions, installed, enabled, created_at, updated_at)
       VALUES (?, ?, ?, 'builtin', ?, '["pi"]', ?, 1, 1, ?, ?)`,
    );
    for (const s of BUILTIN_SKILLS) insert.run(s.name, s.description, s.version, JSON.stringify(s.permissions), s.instructions, now(), now());
  }
  const pluginCount = (db.prepare('SELECT COUNT(*) AS n FROM plugins').get() as { n: number }).n;
  if (pluginCount === 0) {
    const insert = db.prepare(
      `INSERT OR IGNORE INTO plugins (name, category, description, source, permissions, installed, enabled, config, created_at, updated_at)
       VALUES (?, ?, ?, 'builtin', ?, 0, 0, ?, ?, ?)`,
    );
    for (const p of BUILTIN_PLUGINS) insert.run(p.name, p.category, p.description, JSON.stringify(p.permissions), JSON.stringify({ instructions: p.instructions }), now(), now());
  }
}
