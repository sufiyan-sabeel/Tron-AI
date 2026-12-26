import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUp, Download, Paperclip, Pencil, RefreshCw, Square, Trash2, X } from 'lucide-react';
import { del, get, patch, streamRequest, timeAgo } from '../api';
import { Badge, CopyButton, Spinner, useToast } from '../components/ui';

interface Msg {
  id: number | string;
  role: 'user' | 'assistant';
  text: string;
  meta?: any;
  createdAt?: string;
  streaming?: boolean;
}

function Markdown({ text }: { text: string }) {
  return (
    <div className="prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre: ({ children }) => {
            const codeEl = Array.isArray(children) ? children[0] : children;
            const raw = (codeEl as any)?.props?.children ?? '';
            const text = Array.isArray(raw) ? raw.join('') : String(raw);
            return (
              <div style={{ position: 'relative' }}>
                <pre>{children}</pre>
                <div style={{ position: 'absolute', top: 6, right: 6 }}>
                  <CopyButton text={text.replace(/\n$/, '')} />
                </div>
              </div>
            );
          },
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

const SUGGESTIONS = [
  'Summarise what I should focus on today',
  'Explain this code and find bugs',
  'Plan a small project with milestones',
  'Search my knowledge base for key facts',
];

export default function Chat() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [conversationId, setConversationId] = useState<number | null>(id ? Number(id) : null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [agents, setAgents] = useState<any[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [agentId, setAgentId] = useState<number | ''>('');
  const [modelValue, setModelValue] = useState('');

  const [attachment, setAttachment] = useState<{ name: string; text: string } | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editText, setEditText] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const loadOptions = useCallback(async () => {
    const [a, m] = await Promise.all([get('/api/agents/summary'), get('/api/models?configuredOnly=1')]);
    setAgents((a ?? []).filter((x: any) => x.enabled));
    setModels(m.models ?? []);
    if (m.default) setModelValue(`${m.default.provider}::${m.default.model}`);
  }, []);

  useEffect(() => {
    loadOptions();
  }, [loadOptions]);

  useEffect(() => {
    setConversationId(id ? Number(id) : null);
  }, [id]);

  useEffect(() => {
    if (!conversationId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    get(`/api/conversations/${conversationId}`)
      .then((res) => {
        if (cancelled) return;
        setMessages(res.messages.map((m: any) => ({ id: m.id, role: m.role, text: m.text, meta: m.meta, createdAt: m.createdAt })));
        if (res.conversation.agentId) setAgentId(res.conversation.agentId);
        if (res.conversation.provider && res.conversation.model) setModelValue(`${res.conversation.provider}::${res.conversation.model}`);
      })
      .catch((err) => toast(err.message, 'error'))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [conversationId, toast]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const grouped = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const m of models) {
      if (!map.has(m.provider)) map.set(m.provider, []);
      map.get(m.provider)!.push(m);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [models]);

  const autosize = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  };

  const appendDelta = (delta: string) => {
    setMessages((prev) => {
      const next = [...prev];
      const last = next[next.length - 1];
      if (last && last.streaming) {
        next[next.length - 1] = { ...last, text: last.text + delta };
      } else {
        next.push({ id: `stream-${Date.now()}`, role: 'assistant', text: delta, streaming: true });
      }
      return next;
    });
  };

  const runStream = async (path: string, body: unknown, onDone?: () => void) => {
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await streamRequest(
        path,
        body,
        (e) => {
          if (e.type === 'meta' && e.conversationId && e.conversationId !== conversationId) {
            setConversationId(e.conversationId);
            navigate(`/chat/${e.conversationId}`, { replace: true });
          }
          if (e.type === 'text_delta' && e.delta) appendDelta(e.delta);
          if (e.type === 'error' && e.text) toast(e.text, 'error');
          if (e.type === 'tool_start') toast(`Running tool: ${e.toolName}`, 'info');
          if (e.type === 'saved') {
            setMessages((prev) => prev.map((m) => (m.streaming ? { ...m, id: e.assistantMessageId ?? m.id, streaming: false, meta: e.meta } : m)));
          }
          if (e.type === 'end') {
            setMessages((prev) => prev.filter((m) => m.text.trim().length > 0 || m.role === 'user'));
            onDone?.();
          }
        },
        controller.signal,
      );
    } catch (err: any) {
      if (err.name !== 'AbortError') toast(err.message ?? 'Request failed', 'error');
      setMessages((prev) => prev.map((m) => ({ ...m, streaming: false })));
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const send = async (override?: string) => {
    const raw = (override ?? input).trim();
    if (!raw || busy) return;
    const content = attachment ? `${raw}\n\n--- Attached file: ${attachment.name} ---\n${attachment.text}` : raw;
    setInput('');
    setAttachment(null);
    const [provider, ...rest] = modelValue ? modelValue.split('::') : [];
    const model = rest.join('::');
    setMessages((prev) => [...prev, { id: `local-${Date.now()}`, role: 'user', text: content }]);
    await runStream('/api/chat', {
      conversationId: conversationId ?? undefined,
      content,
      agentId: agentId || null,
      provider: provider || null,
      model: model || null,
    });
  };

  const regenerate = async () => {
    if (!conversationId || busy) return;
    setMessages((prev) => {
      const next = [...prev];
      if (next[next.length - 1]?.role === 'assistant') next.pop();
      return next;
    });
    await runStream(`/api/conversations/${conversationId}/regenerate`, {});
  };

  const stop = () => {
    abortRef.current?.abort();
  };

  const onPickFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 200_000) {
      toast('Text attachments up to 200 KB are supported. For larger documents use the Knowledge Base.', 'error');
      return;
    }
    const text = await file.text();
    setAttachment({ name: file.name, text });
  };

  const startEdit = (m: Msg) => {
    if (typeof m.id !== 'number') return;
    setEditingId(m.id);
    setEditText(m.text);
  };

  const saveEdit = async (m: Msg) => {
    if (typeof m.id !== 'number') return;
    try {
      await patch(`/api/messages/${m.id}`, { text: editText });
      setEditingId(null);
      setMessages((prev) => {
        const idx = prev.findIndex((x) => x.id === m.id);
        return [...prev.slice(0, idx), { ...m, text: editText }];
      });
      await regenerate();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const removeConversation = async () => {
    if (!conversationId) return;
    if (!confirm('Delete this conversation permanently?')) return;
    await del(`/api/conversations/${conversationId}`);
    navigate('/conversations');
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center gap-2 px-4 py-2 border-b flex-wrap" style={{ borderColor: 'var(--border)' }}>
        <select className="select" style={{ width: 'auto', minWidth: 150 }} value={agentId} onChange={(e) => setAgentId(e.target.value ? Number(e.target.value) : '')} aria-label="Agent">
          <option value="">No agent (default prompt)</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select className="select" style={{ width: 'auto', minWidth: 200, maxWidth: 320 }} value={modelValue} onChange={(e) => setModelValue(e.target.value)} aria-label="Model">
          <option value="">{models.length ? 'Use default model' : 'No provider configured'}</option>
          {grouped.map(([provider, list]) => (
            <optgroup key={provider} label={provider}>
              {list.map((m: any) => (
                <option key={`${provider}::${m.id}`} value={`${provider}::${m.id}`}>
                  {m.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <div className="flex-1" />
        {conversationId && (
          <>
            <a className="btn btn-sm" href={`/api/conversations/${conversationId}/export`} target="_blank" rel="noreferrer">
              <Download size={13} /> Export
            </a>
            <button className="btn btn-sm btn-danger" onClick={removeConversation}>
              <Trash2 size={13} /> Delete
            </button>
          </>
        )}
      </div>

      <div className="chat-scroll" ref={scrollRef}>
        <div className="chat-col">
          {loading && <Spinner label="Loading conversation…" />}
          {!loading && messages.length === 0 && (
            <div className="text-center" style={{ paddingTop: '8vh' }}>
              <h1 style={{ fontSize: 26, fontWeight: 600, letterSpacing: '-0.02em', margin: 0 }}>Good to see you. What are we building today?</h1>
              <p className="muted text-[13.5px] mt-2">
                {models.length ? 'Pick an agent or model above, then ask anything.' : 'Connect an AI provider to start chatting.'}
              </p>
              <div className="grid gap-2 mt-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
                {SUGGESTIONS.map((s) => (
                  <button key={s} className="card card-pad text-left text-[13px] cursor-pointer" style={{ padding: 14 }} onClick={() => send(s)}>
                    {s}
                  </button>
                ))}
              </div>
              {agents.length > 0 && (
                <div className="mt-6">
                  <div className="muted text-[11.5px] uppercase tracking-wider mb-2">Recently used agents</div>
                  <div className="flex flex-wrap gap-2 justify-center">
                    {agents.slice(0, 5).map((a) => (
                      <button key={a.id} className="btn btn-sm" onClick={() => setAgentId(a.id)}>
                        {a.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className="msg">
              <div className={`msg-avatar ${m.role === 'assistant' ? 'assistant' : ''}`}>{m.role === 'assistant' ? 'T' : 'You'}</div>
              <div className="msg-body">
                <div className="flex items-center gap-2">
                  <span className="msg-role">{m.role === 'assistant' ? 'TRON AI' : 'You'}</span>
                  {m.meta?.model && <span className="muted text-[11px]">{m.meta.provider}/{m.meta.model}</span>}
                  {m.createdAt && <span className="muted text-[11px]">{timeAgo(m.createdAt)}</span>}
                  {m.streaming && <Badge tone="accent">streaming</Badge>}
                </div>

                {editingId === m.id ? (
                  <div>
                    <textarea className="textarea" value={editText} onChange={(e) => setEditText(e.target.value)} />
                    <div className="flex gap-2 mt-2">
                      <button className="btn btn-primary btn-sm" onClick={() => saveEdit(m)}>
                        Save & regenerate
                      </button>
                      <button className="btn btn-sm" onClick={() => setEditingId(null)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : m.role === 'assistant' ? (
                  <>
                    <Markdown text={m.text || (m.streaming ? '…' : '')} />
                    {!m.streaming && m.text && (
                      <div className="flex gap-1 mt-1.5">
                        <CopyButton text={m.text} />
                        {m.meta?.usage && (
                          <span className="muted text-[11px] self-center ml-1">
                            {m.meta.usage.input} in / {m.meta.usage.output} out tokens
                          </span>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <div style={{ whiteSpace: 'pre-wrap' }}>
                    {m.text}
                    {typeof m.id === 'number' && (
                      <div className="flex gap-1 mt-1.5">
                        <button className="btn btn-sm btn-ghost" onClick={() => startEdit(m)}>
                          <Pencil size={12} /> Edit
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}

          {messages.length > 0 && !busy && messages[messages.length - 1]?.role === 'assistant' && conversationId && (
            <div className="flex justify-center mt-2">
              <button className="btn btn-sm" onClick={regenerate}>
                <RefreshCw size={13} /> Regenerate response
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="composer">
        <div className="composer-box">
          <div className="flex-1 min-w-0">
            {attachment && (
              <div className="flex items-center gap-2 mb-1 text-[12px]">
                <Badge tone="accent">
                  <Paperclip size={11} /> {attachment.name}
                </Badge>
                <button className="btn btn-ghost btn-sm" onClick={() => setAttachment(null)} aria-label="Remove attachment">
                  <X size={12} />
                </button>
              </div>
            )}
            <textarea
              ref={textareaRef}
              rows={1}
              placeholder="Message TRON AI…"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                autosize();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
            />
          </div>
          <label className="btn btn-ghost btn-icon" title="Attach a text file">
            <Paperclip size={16} />
            <input
              type="file"
              accept=".txt,.md,.csv,.json,.log,.ts,.js,.py"
              className="hidden"
              onChange={(e) => onPickFile(e.target.files?.[0])}
            />
          </label>
          {busy ? (
            <button className="btn btn-primary btn-icon" onClick={stop} title="Stop generating">
              <Square size={15} />
            </button>
          ) : (
            <button className="btn btn-primary btn-icon" onClick={() => send()} disabled={!input.trim()} title="Send">
              <ArrowUp size={16} />
            </button>
          )}
        </div>
        <div className="muted text-[11px] text-center mt-1.5">
          Enter to send · Shift+Enter for a new line · Responses come from your configured AI provider
        </div>
      </div>
    </div>
  );
}
