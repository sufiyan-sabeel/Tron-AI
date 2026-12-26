/**
 * Test harness for the standalone (on-device) TRON AI API.
 *
 * Bundles web/src/local/localApi.ts with esbuild, installs it against a fake DOM environment
 * (localStorage, window, location) and returns helpers to call the API the way the UI does.
 */
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');

export const realFetch = globalThis.fetch.bind(globalThis);

let bundlePromise = null;
function bundleLocalApi() {
  if (!bundlePromise) {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tron-local-test-')), 'localApi.mjs');
    bundlePromise = build({
      entryPoints: [path.join(repo, 'web/src/local/localApi.ts')],
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: 'node20',
      outfile: out,
      logLevel: 'silent',
      loader: { '.json': 'json' },
    }).then(() => out);
  }
  return bundlePromise;
}

export class MemoryStorage {
  constructor() {
    this.map = new Map();
  }
  get length() {
    return this.map.size;
  }
  key(i) {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    this.map.set(String(k), String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
  clear() {
    this.map.clear();
  }
}

/**
 * Create an isolated environment with a fresh localStorage and an installed local API.
 * `externalFetch` can intercept non-/api calls (GitHub, providers).
 */
export async function createEnv({ externalFetch, secureBridge } = {}) {
  const storage = new MemoryStorage();
  globalThis.localStorage = storage;
  globalThis.location = { href: 'file:///android_asset/www/index.html', protocol: 'file:', origin: 'null' };
  if (!globalThis.navigator) {
    Object.defineProperty(globalThis, 'navigator', { value: { platform: 'android' }, configurable: true });
  }
  if (!globalThis.performance) globalThis.performance = { now: () => Date.now() };
  const outer = externalFetch ?? ((url, init) => realFetch(url, init));
  globalThis.fetch = (input, init) => outer(typeof input === 'string' ? input : input?.url ?? String(input), init);

  if (secureBridge) {
    globalThis.window = { TronSecure: secureBridge };
  } else {
    globalThis.window = {};
  }
  globalThis.window.fetch = globalThis.fetch;

  const file = await bundleLocalApi();
  const url = pathToFileURL(file).href + `?v=${Math.random()}`;
  const mod = await import(url);
  mod.installLocalApi();

  const api = async (method, pathname, body, init = {}) => {
    const res = await globalThis.window.fetch(pathname, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      ...init,
    });
    return res;
  };
  const json = async (method, pathname, body, init) => {
    const res = await api(method, pathname, body, init);
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, data };
  };
  const sse = async (pathname, body, init = {}) => {
    const res = await api('POST', pathname, body, init);
    if (res.status !== 200) return { status: res.status, events: [], text: await res.text() };
    const text = await res.text();
    const events = text
      .split('\n\n')
      .map((frame) => frame.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join(''))
      .filter(Boolean)
      .map((payload) => JSON.parse(payload));
    return { status: 200, events };
  };

  return { api, json, sse, storage, mod, window: globalThis.window };
}
