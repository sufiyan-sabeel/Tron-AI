/**
 * Secure storage for TRON AI standalone mode.
 *
 * On Android the native `TronSecure` bridge stores secrets (API keys, GitHub token, MCP tokens) encrypted with
 * an AES-256-GCM key that lives in the Android Keystore and never leaves it. In a plain browser (dev / `?local=1`)
 * there is no bridge, so the same helpers fall back to localStorage and `secureAvailable()` reports false.
 */

interface TronSecureBridge {
  available?: () => boolean;
  get?: (name: string) => string | null;
  set?: (name: string, value: string) => boolean;
  remove?: (name: string) => boolean;
}

const FALLBACK_PREFIX = 'tron.local.secure.';

function bridge(): TronSecureBridge | undefined {
  try {
    return (window as any).TronSecure as TronSecureBridge | undefined;
  } catch {
    return undefined;
  }
}

/** True when the Android Keystore bridge is present (the standalone APK). */
export function secureAvailable(): boolean {
  try {
    return Boolean(bridge()?.available?.());
  } catch {
    return false;
  }
}

export function secureGet(name: string): string | null {
  try {
    if (secureAvailable()) {
      const value = bridge()!.get!(name);
      return typeof value === 'string' && value.length ? value : null;
    }
  } catch {
    /* fall through to the local fallback */
  }
  try {
    return localStorage.getItem(FALLBACK_PREFIX + name);
  } catch {
    return null;
  }
}

export function secureSet(name: string, value: string): void {
  try {
    if (secureAvailable()) {
      bridge()!.set!(name, value);
      return;
    }
  } catch {
    /* fall through */
  }
  try {
    localStorage.setItem(FALLBACK_PREFIX + name, value);
  } catch {
    /* storage full */
  }
}

export function secureRemove(name: string): void {
  try {
    if (secureAvailable()) {
      bridge()!.remove!(name);
    }
  } catch {
    /* ignore */
  }
  try {
    localStorage.removeItem(FALLBACK_PREFIX + name);
  } catch {
    /* ignore */
  }
}
