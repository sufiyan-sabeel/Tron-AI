import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, BookOpen, Bot, Boxes, Brain, CalendarClock, Cable, ChevronLeft, FolderKanban, Github,
  LayoutDashboard, LogOut, MessageSquare, Menu, Plug, Puzzle, Search, Settings as SettingsIcon, Sparkles, Info, X, Bell, Layers,
} from 'lucide-react';
import { api, get, post, timeAgo } from '../api';
import { Badge, Logo, Modal, useToast } from './ui';

const NAV: { section: string; items: { to: string; label: string; icon: ReactNode }[] }[] = [
  {
    section: 'Workspace',
    items: [
      { to: '/', label: 'Dashboard', icon: <LayoutDashboard size={16} /> },
      { to: '/chat', label: 'New Chat', icon: <Sparkles size={16} /> },
      { to: '/conversations', label: 'Conversations', icon: <MessageSquare size={16} /> },
      { to: '/projects', label: 'Projects', icon: <FolderKanban size={16} /> },
    ],
  },
  {
    section: 'Assistant',
    items: [
      { to: '/agents', label: 'Agents', icon: <Bot size={16} /> },
      { to: '/memory', label: 'Memory', icon: <Brain size={16} /> },
      { to: '/schedule', label: 'Schedule', icon: <CalendarClock size={16} /> },
      { to: '/skills', label: 'Skills', icon: <Puzzle size={16} /> },
      { to: '/knowledge', label: 'Knowledge Base', icon: <BookOpen size={16} /> },
    ],
  },
  {
    section: 'Integrations',
    items: [
      { to: '/providers', label: 'AI Providers', icon: <Boxes size={16} /> },
      { to: '/models', label: 'Models', icon: <Layers size={16} /> },
      { to: '/plugins', label: 'Plugins', icon: <Plug size={16} /> },
      { to: '/mcp', label: 'MCP Servers', icon: <Cable size={16} /> },
      { to: '/connectors', label: 'Connectors', icon: <Activity size={16} /> },
      { to: '/github', label: 'GitHub', icon: <Github size={16} /> },
    ],
  },
  {
    section: 'System',
    items: [
      { to: '/notifications', label: 'Notifications', icon: <Bell size={16} /> },
      { to: '/analytics', label: 'Usage & Analytics', icon: <Activity size={16} /> },
      { to: '/settings', label: 'Settings', icon: <SettingsIcon size={16} /> },
      { to: '/about', label: 'About TRON AI', icon: <Info size={16} /> },
    ],
  },
];

const TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/chat': 'Chat',
  '/conversations': 'Conversations',
  '/projects': 'Projects',
  '/agents': 'Agents',
  '/memory': 'Memory',
  '/schedule': 'Schedule',
  '/skills': 'Skills',
  '/knowledge': 'Knowledge Base',
  '/providers': 'AI Providers',
  '/models': 'Models',
  '/plugins': 'Plugins',
  '/mcp': 'MCP Servers',
  '/connectors': 'Connectors',
  '/github': 'GitHub',
  '/notifications': 'Notifications',
  '/analytics': 'Usage & Analytics',
  '/settings': 'Settings',
  '/about': 'About TRON AI',
};

function pageTitle(pathname: string): string {
  if (TITLES[pathname]) return TITLES[pathname];
  if (pathname.startsWith('/projects/')) return 'Project';
  if (pathname.startsWith('/agents/')) return 'Agent';
  return 'TRON AI';
}

export function Layout({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [models, setModels] = useState<any[]>([]);
  const [defaultModel, setDefaultModel] = useState<{ provider: string; model: string } | null>(null);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<any>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const loadTopbar = async () => {
    try {
      const [m, n] = await Promise.all([get('/api/models?configuredOnly=1'), get('/api/notifications')]);
      setModels(m.models ?? []);
      setDefaultModel(m.default ?? null);
      setNotifications(n ?? []);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    loadTopbar();
    const t = setInterval(loadTopbar, 60_000);
    return () => clearInterval(t);
  }, []);

  const grouped = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const m of models) {
      if (!map.has(m.provider)) map.set(m.provider, []);
      map.get(m.provider)!.push(m);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [models]);

  const unread = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    if (searchOpen) setTimeout(() => searchInput.current?.focus(), 30);
  }, [searchOpen]);

  useEffect(() => {
    if (!query.trim()) {
      setResults(null);
      return;
    }
    const t = setTimeout(async () => {
      try {
        setResults(await get(`/api/search?q=${encodeURIComponent(query)}`));
      } catch {
        setResults(null);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const onSelectModel = async (value: string) => {
    if (!value) return;
    const [provider, ...rest] = value.split('::');
    const model = rest.join('::');
    try {
      await api('/api/models/default', { method: 'PUT', body: { provider, model } });
      setDefaultModel({ provider, model });
      toast(`Default model set to ${model}`, 'ok');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className={`app-shell ${collapsed ? 'collapsed' : ''}`}>
      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="flex items-center justify-between px-3 h-[56px] flex-none">
          <NavLink to="/" className="no-underline">
            <Logo wordmark={!collapsed} />
          </NavLink>
          <button className="btn btn-ghost btn-icon mobile-only" onClick={() => setMobileOpen(false)} aria-label="Close menu">
            <X size={16} />
          </button>
        </div>
        <div className="sidebar-scroll">
          {NAV.map((group) => (
            <div key={group.section}>
              {!collapsed && <div className="nav-section">{group.section}</div>}
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                  title={collapsed ? item.label : undefined}
                  style={collapsed ? { justifyContent: 'center' } : undefined}
                >
                  {item.icon}
                  {!collapsed && <span>{item.label}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </div>
        <div className="p-2 border-t" style={{ borderColor: 'var(--border)' }}>
          <button className="btn btn-ghost w-full desktop-only" onClick={() => setCollapsed((c) => !c)}>
            <ChevronLeft size={15} style={{ transform: collapsed ? 'rotate(180deg)' : 'none' }} />
            {!collapsed && 'Collapse'}
          </button>
          <button
            className="btn btn-ghost w-full"
            onClick={async () => {
              await post('/api/auth/logout');
              navigate('/login');
            }}
          >
            <LogOut size={15} /> {!collapsed && 'Sign out'}
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button className="btn btn-ghost btn-icon mobile-only" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu size={17} />
          </button>
          <div className="font-medium text-[15px] truncate">{pageTitle(location.pathname)}</div>
          <div className="flex-1" />
          <div className="hidden md:block desktop-only" style={{ minWidth: 200, maxWidth: 280 }}>
            <select
              className="select"
              value={defaultModel ? `${defaultModel.provider}::${defaultModel.model}` : ''}
              onChange={(e) => onSelectModel(e.target.value)}
              aria-label="Default model"
            >
              <option value="">{models.length ? 'Select model…' : 'No model configured'}</option>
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
          </div>
          <button className="btn btn-ghost btn-icon" onClick={() => setSearchOpen(true)} aria-label="Search">
            <Search size={16} />
          </button>
          <div className="relative">
            <button className="btn btn-ghost btn-icon" onClick={() => setShowNotifications((s) => !s)} aria-label="Notifications">
              <Bell size={16} />
              {unread > 0 && (
                <span
                  style={{
                    position: 'absolute', top: 3, right: 3, width: 8, height: 8, borderRadius: 99, background: 'var(--accent)',
                  }}
                />
              )}
            </button>
            {showNotifications && (
              <div className="card absolute right-0 mt-1 z-50" style={{ width: 320, maxHeight: 380, overflowY: 'auto' }}>
                <div className="flex items-center justify-between p-3 border-b" style={{ borderColor: 'var(--border)' }}>
                  <span className="card-title">Notifications</span>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={async () => {
                      await post('/api/notifications/read-all');
                      setNotifications((n) => n.map((x) => ({ ...x, read: true })));
                    }}
                  >
                    Mark all read
                  </button>
                </div>
                {notifications.length === 0 && <div className="p-4 muted text-[13px]">Nothing yet.</div>}
                {notifications.slice(0, 20).map((n) => (
                  <div key={n.id} className="p-3 border-b" style={{ borderColor: 'var(--border)', opacity: n.read ? 0.6 : 1 }}>
                    <div className="text-[13px] font-medium">{n.title}</div>
                    {n.body && <div className="muted text-[12px] mt-0.5">{n.body}</div>}
                    <div className="muted text-[11px] mt-1">{timeAgo(n.createdAt)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <Badge tone={defaultModel ? 'champagne' : 'warn'}>{defaultModel ? `${defaultModel.provider}` : 'no model'}</Badge>
        </header>

        <main className={`page ${location.pathname.startsWith('/chat') ? 'flush' : ''}`}>{children}</main>
      </div>

      {searchOpen && (
        <Modal title="Search TRON AI" onClose={() => setSearchOpen(false)}>
          <input
            ref={searchInput}
            className="input mb-3"
            placeholder="Search conversations, projects, agents, memories, documents…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {results && (
            <div className="text-[13px] flex flex-col gap-3">
              {[
                ['Conversations', results.conversations, (r: any) => `/chat/${r.id}`, (r: any) => r.title],
                ['Projects', results.projects, (r: any) => `/projects/${r.id}`, (r: any) => r.name],
                ['Agents', results.agents, (r: any) => `/agents/${r.id}`, (r: any) => r.name],
                ['Memories', results.memories, () => '/memory', (r: any) => r.title],
                ['Documents', results.documents, () => '/knowledge', (r: any) => r.name],
              ].map(([label, items, href, text]: any) =>
                items?.length ? (
                  <div key={label}>
                    <div className="muted text-[11px] uppercase tracking-wider mb-1">{label}</div>
                    {items.map((r: any) => (
                      <button
                        key={r.id}
                        className="btn btn-ghost w-full"
                        style={{ justifyContent: 'flex-start' }}
                        onClick={() => {
                          setSearchOpen(false);
                          setQuery('');
                          navigate(href(r));
                        }}
                      >
                        {text(r)}
                      </button>
                    ))}
                  </div>
                ) : null,
              )}
              {results.conversations.length + results.projects.length + results.agents.length + results.memories.length + results.documents.length === 0 && (
                <div className="muted">No matches.</div>
              )}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
