import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Point the server at a throwaway data directory before importing anything.
process.env.TRON_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tron-test-'));

const { chunkText, embed, createCollection, addDocument, searchKnowledge, knowledgeStats } = await import('../dist/services/knowledge.js');
const { createMemory, listMemories, deleteMemory, containsSecret, memoryStats } = await import('../dist/services/memory.js');
const { computeNextRun, createSchedule, updateSchedule, getSchedule, deleteSchedule } = await import('../dist/services/scheduler.js');
const { encrypt, decrypt, mask, sha256 } = await import('../dist/crypto.js');

test('crypto: encrypt/decrypt round trip and masking', () => {
  const secret = 'sk-test-1234567890abcdef';
  const ct = encrypt(secret);
  assert.notEqual(ct, secret);
  assert.equal(decrypt(ct), secret);
  assert.equal(mask(secret).endsWith('cdef'), true);
  assert.equal(mask(secret).includes('test'), false);
  assert.equal(sha256('abc').length, 64);
  assert.throws(() => decrypt(ct.slice(0, -4) + 'AAAA'));
});

test('knowledge: chunking respects size and overlap', () => {
  const text = Array.from({ length: 200 }, (_, i) => `sentence number ${i} about TRON AI.`).join(' ');
  const chunks = chunkText(text, 400, 60);
  assert.ok(chunks.length > 1);
  for (const c of chunks) assert.ok(c.length <= 400);
  assert.equal(chunkText('short text', 400, 60).length, 1);
  assert.deepEqual(chunkText('   ', 400, 60), []);
});

test('knowledge: embedding is normalised and deterministic', () => {
  const a = embed('TRON AI runs local models');
  const b = embed('TRON AI runs local models');
  assert.deepEqual(a, b);
  const norm = Math.sqrt(a.reduce((s, v) => s + v * v, 0));
  assert.ok(Math.abs(norm - 1) < 1e-6);
});

test('knowledge: document indexing and semantic-ish search', () => {
  const col = createCollection('Test collection');
  const id = addDocument(col, 'notes.txt', 'text/plain', 'TRON AI is a personal AI operating system created by Umaiz Sufiyan. It supports GitHub connectors.');
  assert.ok(id > 0);
  const hits = searchKnowledge('who created TRON AI');
  assert.ok(hits.length >= 1);
  assert.equal(hits[0].documentName, 'notes.txt');
  assert.ok(hits[0].score > 0);
  assert.ok(knowledgeStats().indexed >= 1);
});

test('memory: CRUD and secret rejection', () => {
  assert.equal(containsSecret('my key is sk-abcdefghijklmnopqrstuvwxyz'), true);
  assert.equal(containsSecret('I prefer dark mode'), false);
  const id = createMemory({ title: 'Prefers dark mode', content: 'Graphite UI', category: 'personal_preferences' });
  assert.ok(id > 0);
  assert.throws(() => createMemory({ title: 'api key', content: 'sk-abcdefghijklmnopqrstuvwxyz123456' }));
  assert.equal(listMemories({ category: 'personal_preferences' }).some((m) => m.id === id), true);
  assert.ok(memoryStats().total >= 1);
  deleteMemory(id);
  assert.equal(listMemories().some((m) => m.id === id), false);
});

test('scheduler: next run computation and persistence', () => {
  const from = new Date('2026-01-01T00:00:00Z');
  const daily = computeNextRun({ kind: 'daily', timezone: 'UTC', from });
  assert.equal(daily, '2026-01-01T09:00:00.000Z');
  const once = computeNextRun({ kind: 'once', runAt: '2026-01-02T10:00:00Z', from });
  assert.equal(once, '2026-01-02T10:00:00.000Z');
  assert.equal(computeNextRun({ kind: 'once', runAt: '2025-12-01T10:00:00Z', from }), null);
  assert.equal(computeNextRun({ kind: 'custom', cron: 'not a cron', timezone: 'UTC', from }), null);
  const custom = computeNextRun({ kind: 'custom', cron: '*/15 * * * *', timezone: 'UTC', from });
  assert.equal(custom, '2026-01-01T00:15:00.000Z');

  const id = createSchedule({ name: 'Daily brief', description: 'Summarise', kind: 'daily', timezone: 'UTC' });
  assert.ok(getSchedule(id).next_run_at);
  const paused = updateSchedule(id, { enabled: 0 });
  assert.equal(paused.next_run_at, null);
  deleteSchedule(id);
  assert.equal(getSchedule(id), undefined);
});

test('sqlite shim: insert, query, transaction rollback', async () => {
  const { openDatabase } = await import('../dist/sqlite.js');
  const file = path.join(process.env.TRON_DATA_DIR, 'shim-test.sqlite');
  const db = await openDatabase(file);
  db.exec('CREATE TABLE t (a INTEGER PRIMARY KEY, b TEXT)');
  const info = db.prepare('INSERT INTO t (b) VALUES (?)').run('one');
  assert.equal(info.lastInsertRowid, 1);
  assert.deepEqual(db.prepare('SELECT b FROM t WHERE a = ?').get(1), { b: 'one' });
  assert.equal(db.prepare('SELECT * FROM t').all().length, 1);
  assert.equal(db.prepare('SELECT * FROM t WHERE a = ?').get(99), undefined);
  assert.throws(() =>
    db.transaction(() => {
      db.prepare('INSERT INTO t (b) VALUES (?)').run('two');
      throw new Error('rollback');
    })(),
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM t').get().n, 1);
  db.close();
  const reopened = await openDatabase(file);
  assert.equal(reopened.prepare('SELECT COUNT(*) AS n FROM t').get().n, 1);
  reopened.close();
});
