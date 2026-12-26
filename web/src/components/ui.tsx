import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Check, Copy, Loader2, X } from 'lucide-react';

/**
 * TRON AI brand mark. Uses the official glass-emblem artwork (web/public/brand) — never redrawn or
 * stretched. `variant="icon"` shows the rounded app icon, `variant="emblem"` the transparent emblem.
 */
export function Logo({
  size = 28,
  wordmark = true,
  variant = 'icon',
}: {
  size?: number;
  wordmark?: boolean;
  variant?: 'icon' | 'emblem';
}) {
  const iconSrc = size <= 32 ? '/brand/tron-ai-logo-64.png' : size <= 96 ? '/brand/tron-ai-logo-128.png' : '/brand/tron-ai-logo-256.png';
  const emblemSrc =
    size <= 64 ? '/brand/tron-ai-emblem-transparent-64.png' : size <= 128 ? '/brand/tron-ai-emblem-transparent-128.png' : '/brand/tron-ai-emblem-transparent-512.png';
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <img
        src={variant === 'emblem' ? emblemSrc : iconSrc}
        width={size}
        height={size}
        alt="TRON AI"
        draggable={false}
        style={{ display: 'block', objectFit: 'contain', flex: 'none' }}
      />
      {wordmark && (
        <span style={{ fontWeight: 700, letterSpacing: '0.12em', fontSize: 13.5 }}>
          TRON<span style={{ color: 'var(--accent)' }}> AI</span>
        </span>
      )}
    </span>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 mb-4 flex-wrap">
      <div>
        <h1 className="page-title">{title}</h1>
        {subtitle && <div className="page-sub">{subtitle}</div>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
    </div>
  );
}

export function Card({
  children,
  className = '',
  pad = true,
  style,
}: {
  children: ReactNode;
  className?: string;
  pad?: boolean;
  style?: React.CSSProperties;
}) {
  return (
    <div className={`card ${pad ? 'card-pad' : ''} ${className}`} style={style}>
      {children}
    </div>
  );
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <div style={{ fontWeight: 600, color: 'var(--text)' }}>{title}</div>
      {hint && <div className="mt-1 text-[13px]">{hint}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 muted text-[13px]">
      <Loader2 size={15} className="animate-spin" /> {label ?? 'Loading…'}
    </span>
  );
}

export function Badge({
  children,
  tone = 'default',
}: {
  children: ReactNode;
  tone?: 'default' | 'ok' | 'warn' | 'accent' | 'champagne';
}) {
  const cls =
    tone === 'ok' ? 'badge-ok' : tone === 'warn' ? 'badge-warn' : tone === 'accent' ? 'badge-accent' : tone === 'champagne' ? 'badge-champagne' : '';
  return <span className={`badge ${cls}`}>{children}</span>;
}

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <div className="card-title">{title}</div>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        {children}
        {footer && <div className="flex justify-end gap-2 mt-4">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="field">
      <label className="label">{label}</label>
      {children}
      {hint && <div className="muted text-[11.5px] mt-1">{hint}</div>}
    </div>
  );
}

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn btn-sm btn-ghost"
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
      title="Copy"
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {label}
    </button>
  );
}

// ---------- Toasts ----------
interface Toast {
  id: number;
  message: string;
  tone: 'info' | 'error' | 'ok';
}
const ToastCtx = createContext<(message: string, tone?: Toast['tone']) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((message: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-4 right-4 z-[80] flex flex-col gap-2 max-w-[90vw]">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="card card-pad text-[13px]"
            style={{
              borderColor: t.tone === 'error' ? 'var(--accent)' : t.tone === 'ok' ? 'var(--ok)' : 'var(--border)',
              padding: '10px 14px',
              maxWidth: 380,
            }}
          >
            {t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

export function Tabs({ tabs, active, onChange }: { tabs: { id: string; label: string }[]; active: string; onChange: (id: string) => void }) {
  return (
    <div className="tabs mb-4">
      {tabs.map((t) => (
        <button key={t.id} className={`tab ${active === t.id ? 'active' : ''}`} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
      <span
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        style={{
          width: 36,
          height: 20,
          borderRadius: 999,
          background: checked ? 'var(--accent)' : 'var(--surface-2)',
          border: '1px solid var(--border)',
          position: 'relative',
          display: 'inline-block',
          transition: 'background .15s',
        }}
      >
        <span
          style={{
            position: 'absolute',
            top: 2,
            left: checked ? 18 : 2,
            width: 14,
            height: 14,
            borderRadius: 999,
            background: checked ? '#fff' : 'var(--text-2)',
            transition: 'left .15s',
          }}
        />
      </span>
      {label && <span className="text-[13px]">{label}</span>}
    </label>
  );
}
