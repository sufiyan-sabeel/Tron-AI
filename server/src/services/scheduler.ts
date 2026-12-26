import { CronExpressionParser } from 'cron-parser';
import { db, now, notify, recordUsage } from '../db.js';
import { runAgent } from '../runtime.js';

export interface ScheduleRow {
  id: number;
  name: string;
  description: string;
  agent_id: number | null;
  provider: string | null;
  model: string | null;
  kind: 'once' | 'daily' | 'weekly' | 'custom';
  cron: string | null;
  run_at: string | null;
  timezone: string;
  enabled: number;
  requires_confirmation: number;
  last_run_at: string | null;
  next_run_at: string | null;
  created_at: string;
  updated_at: string;
}

export function computeNextRun(input: {
  kind: string;
  cron?: string | null;
  runAt?: string | null;
  timezone?: string;
  from?: Date;
}): string | null {
  const from = input.from ?? new Date();
  const tz = input.timezone || 'UTC';
  try {
    if (input.kind === 'once') {
      if (!input.runAt) return null;
      const d = new Date(input.runAt);
      return d.getTime() > from.getTime() ? d.toISOString() : null;
    }
    let expr = input.cron;
    if (!expr) {
      if (input.kind === 'daily') expr = '0 9 * * *';
      else if (input.kind === 'weekly') expr = '0 9 * * 1';
      else return null;
    }
    const parsed = CronExpressionParser.parse(expr, { currentDate: from, tz });
    return parsed.next().toDate().toISOString();
  } catch {
    return null;
  }
}

export function listSchedules() {
  const rows = db.prepare('SELECT * FROM schedules ORDER BY id DESC').all() as ScheduleRow[];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    agentId: r.agent_id,
    provider: r.provider,
    model: r.model,
    kind: r.kind,
    cron: r.cron,
    runAt: r.run_at,
    timezone: r.timezone,
    enabled: Boolean(r.enabled),
    requiresConfirmation: Boolean(r.requires_confirmation),
    lastRunAt: r.last_run_at,
    nextRunAt: r.next_run_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export function getSchedule(id: number): ScheduleRow | undefined {
  return db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as ScheduleRow | undefined;
}

export function createSchedule(input: {
  name: string;
  description?: string;
  agentId?: number | null;
  provider?: string | null;
  model?: string | null;
  kind?: string;
  cron?: string | null;
  runAt?: string | null;
  timezone?: string;
  requiresConfirmation?: boolean;
}) {
  if (!input.name?.trim()) throw new Error('Task name is required');
  const kind = input.kind ?? 'daily';
  const next = computeNextRun({ kind, cron: input.cron, runAt: input.runAt, timezone: input.timezone });
  if (kind !== 'once' && kind !== 'daily' && kind !== 'weekly' && !input.cron) {
    throw new Error('A cron expression is required for a custom schedule');
  }
  if (kind !== 'once' && !next) throw new Error('The schedule could not be parsed. Check the cron expression and time zone.');
  if (kind === 'once' && !input.runAt) throw new Error('A one-time task needs a date and time');
  const info = db
    .prepare(
      `INSERT INTO schedules (name, description, agent_id, provider, model, kind, cron, run_at, timezone, requires_confirmation, next_run_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.name.trim(),
      input.description ?? '',
      input.agentId ?? null,
      input.provider ?? null,
      input.model ?? null,
      kind,
      input.cron ?? null,
      input.runAt ?? null,
      input.timezone ?? 'Asia/Kolkata',
      input.requiresConfirmation ? 1 : 0,
      next,
      now(),
      now(),
    );
  return Number(info.lastInsertRowid);
}

export function updateSchedule(id: number, patch: Partial<ScheduleRow> & { requiresConfirmation?: boolean }) {
  const row = getSchedule(id);
  if (!row) throw new Error('Schedule not found');
  const next = {
    ...row,
    ...patch,
    requires_confirmation: patch.requiresConfirmation === undefined ? row.requires_confirmation : patch.requiresConfirmation ? 1 : 0,
  };
  if (next.enabled) {
    next.next_run_at = computeNextRun({
      kind: next.kind,
      cron: next.cron,
      runAt: next.run_at,
      timezone: next.timezone,
    });
  } else {
    next.next_run_at = null;
  }
  db.prepare(
    `UPDATE schedules SET name=?, description=?, agent_id=?, provider=?, model=?, kind=?, cron=?, run_at=?, timezone=?,
     enabled=?, requires_confirmation=?, next_run_at=?, updated_at=? WHERE id=?`,
  ).run(
    next.name,
    next.description,
    next.agent_id,
    next.provider,
    next.model,
    next.kind,
    next.cron,
    next.run_at,
    next.timezone,
    next.enabled,
    next.requires_confirmation,
    next.next_run_at,
    now(),
    id,
  );
  return getSchedule(id);
}

export function deleteSchedule(id: number) {
  db.prepare('DELETE FROM schedules WHERE id = ?').run(id);
}

export function listRuns(scheduleId: number) {
  return (
    db.prepare('SELECT * FROM schedule_runs WHERE schedule_id = ? ORDER BY id DESC LIMIT 50').all(scheduleId) as any[]
  ).map((r) => ({
    id: r.id,
    scheduleId: r.schedule_id,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    status: r.status,
    output: r.output,
    error: r.error,
  }));
}

const running = new Set<number>();

/**
 * Execute one schedule now. Guarded so a task cannot run twice concurrently and
 * cannot re-run after a crash mid-execution: the next run is persisted before
 * the work starts.
 */
export async function executeSchedule(id: number, opts: { manual?: boolean } = {}): Promise<{ ok: boolean; output?: string; error?: string }> {
  if (running.has(id)) return { ok: false, error: 'Already running' };
  const row = getSchedule(id);
  if (!row) return { ok: false, error: 'Schedule not found' };
  if (!opts.manual && row.requires_confirmation) {
    notify(`Task "${row.name}" is waiting for confirmation`, 'Tasks that can cause external actions need a manual run.', 'warning');
    return { ok: false, error: 'Requires manual confirmation' };
  }
  running.add(id);
  const runInfo = db.prepare('INSERT INTO schedule_runs (schedule_id, started_at, status) VALUES (?, ?, ?)').run(id, now(), 'running');
  const runId = Number(runInfo.lastInsertRowid);

  // Advance the persisted next-run before doing the work so a crash cannot duplicate the run.
  const nextRun = row.enabled
    ? computeNextRun({
        kind: row.kind,
        cron: row.cron,
        runAt: row.run_at,
        timezone: row.timezone,
        from: new Date(Date.now() + 1000),
      })
    : null;
  db.prepare('UPDATE schedules SET last_run_at = ?, next_run_at = ?, updated_at = ? WHERE id = ?').run(now(), nextRun, now(), id);

  try {
    const result = await runAgent({
      prompt: row.description?.trim() || row.name,
      provider: row.provider,
      model: row.model,
      agentId: row.agent_id,
    });
    db.prepare('UPDATE schedule_runs SET finished_at = ?, status = ?, output = ? WHERE id = ?').run(now(), 'success', result.text, runId);
    db.prepare('UPDATE schedules SET next_run_at = ? WHERE id = ?').run(
      row.kind === 'once' ? null : computeNextRun({ kind: row.kind, cron: row.cron, runAt: row.run_at, timezone: row.timezone, from: new Date() }),
      id,
    );
    if (row.kind === 'once') db.prepare('UPDATE schedules SET enabled = 0 WHERE id = ?').run(id);
    recordUsage({ kind: 'schedule', provider: result.provider, model: result.model, agentId: row.agent_id, tokensIn: result.usage.input, tokensOut: result.usage.output, cost: result.usage.cost, latencyMs: result.latencyMs });
    notify(`Scheduled task "${row.name}" finished`, result.text.slice(0, 200));
    return { ok: true, output: result.text };
  } catch (err: any) {
    const message = err?.message ?? String(err);
    db.prepare('UPDATE schedule_runs SET finished_at = ?, status = ?, error = ? WHERE id = ?').run(now(), 'error', message, runId);
    recordUsage({ kind: 'schedule', provider: row.provider, model: row.model, agentId: row.agent_id, ok: false, detail: message });
    notify(`Scheduled task "${row.name}" failed`, message, 'error');
    return { ok: false, error: message };
  } finally {
    running.delete(id);
  }
}

let timer: NodeJS.Timeout | null = null;

export function startScheduler(): void {
  if (timer) return;
  const tick = async () => {
    const due = db
      .prepare("SELECT id FROM schedules WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ? AND requires_confirmation = 0")
      .all(now()) as { id: number }[];
    for (const s of due) await executeSchedule(s.id);
  };
  timer = setInterval(() => {
    tick().catch((err) => console.error('scheduler tick failed', err));
  }, 30_000);
  tick().catch(() => undefined);
}

export function stopScheduler(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
