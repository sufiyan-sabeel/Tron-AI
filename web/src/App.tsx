import { useEffect, useState } from 'react';
import { BrowserRouter, HashRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { get } from './api';
import { Layout } from './components/Layout';
import { ToastProvider } from './components/ui';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Chat from './pages/Chat';
import Conversations from './pages/Conversations';
import Projects from './pages/Projects';
import ProjectDetail from './pages/ProjectDetail';
import Agents from './pages/Agents';
import AgentDetail from './pages/AgentDetail';
import Memory from './pages/Memory';
import Schedule from './pages/Schedule';
import Skills from './pages/Skills';
import Knowledge from './pages/Knowledge';
import Providers from './pages/Providers';
import Models from './pages/Models';
import Plugins from './pages/Plugins';
import Mcp from './pages/Mcp';
import Connectors from './pages/Connectors';
import GitHub from './pages/GitHub';
import Analytics from './pages/Analytics';
import Settings from './pages/Settings';
import About from './pages/About';
import Notifications from './pages/Notifications';

function applyTheme(theme: string, accent?: string) {
  const resolved = theme === 'system' ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : theme;
  document.documentElement.dataset.theme = resolved;
  if (accent) document.documentElement.style.setProperty('--accent', accent);
}

function Shell() {
  const [auth, setAuth] = useState<boolean | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    const check = async () => {
      try {
        const s = await get<{ authenticated: boolean }>('/api/auth/status');
        setAuth(s.authenticated);
      } catch {
        setAuth(false);
      }
    };
    check();
    const onUnauthorized = () => {
      setAuth(false);
      navigate('/login');
    };
    window.addEventListener('tron-unauthorized', onUnauthorized);
    return () => window.removeEventListener('tron-unauthorized', onUnauthorized);
  }, [navigate]);

  useEffect(() => {
    if (!auth) return;
    get('/api/settings')
      .then((s) => applyTheme(s.appearance?.theme ?? 'dark', s.appearance?.accent))
      .catch(() => undefined);
  }, [auth]);

  if (auth === null) {
    return (
      <div className="h-full grid place-items-center">
        <div className="flex flex-col items-center gap-3">
          <img src="/brand/tron-ai-logo-128.png" width={64} height={64} alt="TRON AI" style={{ animation: 'tron-pulse 1.6s ease-in-out infinite' }} />
          <span className="muted text-[13px]">Starting TRON AI…</span>
        </div>
      </div>
    );
  }
  if (!auth) return <Login onLoggedIn={() => setAuth(true)} />;

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/chat" element={<Chat />} />
        <Route path="/chat/:id" element={<Chat />} />
        <Route path="/conversations" element={<Conversations />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/projects/:id" element={<ProjectDetail />} />
        <Route path="/agents" element={<Agents />} />
        <Route path="/agents/:id" element={<AgentDetail />} />
        <Route path="/memory" element={<Memory />} />
        <Route path="/schedule" element={<Schedule />} />
        <Route path="/skills" element={<Skills />} />
        <Route path="/knowledge" element={<Knowledge />} />
        <Route path="/providers" element={<Providers />} />
        <Route path="/models" element={<Models />} />
        <Route path="/plugins" element={<Plugins />} />
        <Route path="/mcp" element={<Mcp />} />
        <Route path="/connectors" element={<Connectors />} />
        <Route path="/github" element={<GitHub />} />
        <Route path="/analytics" element={<Analytics />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/about" element={<About />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

export default function App() {
  // Standalone mode runs from a bundled file:// page, where path-based URLs would 404 on reload.
  const Router = (window as any).__TRON_LOCAL__ ? HashRouter : BrowserRouter;
  return (
    <ToastProvider>
      <Router>
        <Shell />
      </Router>
    </ToastProvider>
  );
}
