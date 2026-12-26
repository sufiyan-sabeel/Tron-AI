import { useState } from 'react';
import { Lock } from 'lucide-react';
import { post } from '../api';

export default function Login({ onLoggedIn }: { onLoggedIn: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('/api/auth/login', { password });
      onLoggedIn();
    } catch (err: any) {
      setError(err.message ?? 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-full grid place-items-center p-4" style={{ background: 'var(--bg)' }}>
      <form onSubmit={submit} className="card card-pad w-full" style={{ maxWidth: 380, padding: 28 }}>
        <div className="flex justify-center mb-5">
          <img src="/brand/tron-ai-logo-256.png" width={76} height={76} alt="TRON AI" draggable={false} />
        </div>
        <div className="text-center" style={{ fontWeight: 700, letterSpacing: '0.18em', fontSize: 15, marginBottom: 4 }}>
          TRON<span style={{ color: 'var(--accent)' }}> AI</span>
        </div>
        <h1 className="text-center" style={{ fontSize: 14, fontWeight: 500, color: 'var(--champagne)', letterSpacing: '0.04em', margin: 0 }}>
          Intelligence, Unified.
        </h1>
        <p className="muted text-center text-[13px] mt-1 mb-6">Sign in to continue</p>
        <label className="label" htmlFor="password">
          Admin password
        </label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2 muted" />
            <input
              id="password"
              className="input"
              style={{ paddingLeft: 30 }}
              type="password"
              autoFocus
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
            />
          </div>
          <button className="btn btn-primary" disabled={busy || !password}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
        {error && (
          <div className="mt-3 text-[13px]" style={{ color: 'var(--accent)' }}>
            {error}
          </div>
        )}
        <p className="muted text-[11.5px] mt-6 text-center">
          First run? The generated password is in <span className="mono">data/initial-password.txt</span> on the server.
        </p>
      </form>
    </div>
  );
}
