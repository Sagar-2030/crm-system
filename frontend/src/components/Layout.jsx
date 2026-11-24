import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3, BriefcaseBusiness, CalendarDays, CheckSquare, ChevronLeft, ChevronRight,
  Contact, LayoutDashboard, LogOut, Moon, Plus, Settings as SettingsIcon, Sun, Target,
  UserCog, Users, X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '../AuthContext.jsx';
import api, { ROLE_LABELS } from '../api.js';
import WorkspaceToolbar from './WorkspaceToolbar.jsx';
import { Alert, Field, Modal } from './ui.jsx';

export default function Layout() {
  const { user, logout, isManager, organizations, activeOrganization, switchOrganization, refreshOrganizations } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [theme, setTheme] = useState(() => localStorage.getItem('crm_theme') || 'light');
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('crm_sidebar_collapsed') === 'true');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [companyName, setCompanyName] = useState('Northstar CRM');
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [workspaceError, setWorkspaceError] = useState('');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('crm_theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('crm_sidebar_collapsed', String(collapsed));
  }, [collapsed]);

  useEffect(() => {
    const loadWorkspace = () => api.get('/settings').then(({ data }) => {
      setCompanyName(data.settings.companyName || 'Northstar CRM');
      localStorage.setItem('crm_currency', data.settings.currency || 'USD');
      localStorage.setItem('crm_timezone', data.settings.timezone || '');
      window.dispatchEvent(new Event('crm-preferences-loaded'));
    }).catch(() => {});
    loadWorkspace();
    window.addEventListener('crm-settings-updated', loadWorkspace);
    return () => window.removeEventListener('crm-settings-updated', loadWorkspace);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setMobileOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const drawer = document.getElementById('application-sidebar');
      const focusable = Array.from(drawer?.querySelectorAll('a[href], button:not(:disabled)') || []);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !drawer?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !drawer?.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  const groups = [
    { label: 'Workspace', links: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/tasks', label: 'My tasks', icon: CheckSquare },
      { to: '/tasks?view=calendar', label: 'Calendar', icon: CalendarDays, calendar: true },
    ] },
    { label: 'Customers', links: [
      { to: '/contacts', label: 'Contacts', icon: Contact },
      { to: '/leads', label: 'Leads', icon: Users },
    ] },
    { label: 'Sales', links: [
      { to: '/deals', label: 'Deals', icon: BriefcaseBusiness },
      { to: '/pipeline', label: 'Sales pipeline', icon: Target },
      { to: '/lead-pipeline', label: 'Lead pipeline', icon: Users },
    ] },
    ...(isManager ? [{ label: 'Management', links: [{ to: '/reports', label: 'Reports & analytics', icon: BarChart3 }] }] : []),
    { label: 'System', links: [
      { to: '/settings', label: 'Settings', icon: SettingsIcon },
      { to: '/automation', label: 'Integrations & automation', icon: SettingsIcon },
      ...(isManager ? [{ to: '/users', label: 'User management', icon: UserCog }] : []),
    ] },
  ];

  const isCalendarView = location.pathname === '/tasks' && new URLSearchParams(location.search).get('view') === 'calendar';
  const isActive = (link, routeIsActive) => link.calendar
    ? isCalendarView
    : routeIsActive && !(link.to === '/tasks' && isCalendarView);

  const createWorkspace = async (event) => {
    event.preventDefault();
    setWorkspaceError('');
    try {
      await api.post('/organizations', { name: newWorkspaceName });
      setCreateWorkspaceOpen(false);
      await refreshOrganizations();
      window.location.assign('/');
    } catch (error) { setWorkspaceError(error.response?.data?.message || 'Could not create workspace'); }
  };
  const reactivateWorkspace = async () => {
    try { await api.patch('/organizations/current', { status: 'active' }); window.location.assign('/'); }
    catch (error) { setWorkspaceError(error.response?.data?.message || 'Could not reactivate workspace'); }
  };

  return (
    <div className="app-shell">
      {mobileOpen && <button className="sidebar-backdrop" type="button" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <aside id="application-sidebar" className={`sidebar${collapsed ? ' sidebar-collapsed' : ''}${mobileOpen ? ' sidebar-mobile-open' : ''}`} aria-label="Application navigation" role={mobileOpen ? 'dialog' : undefined} aria-modal={mobileOpen ? 'true' : undefined}>
        <div className="sidebar-brand-row">
          <Link className="brand" to="/" title={activeOrganization?.name || companyName} aria-label={`${activeOrganization?.name || companyName} home`} onClick={() => setMobileOpen(false)}>
            <span className="brand-mark"><BriefcaseBusiness size={17} aria-hidden="true" /></span>
            <span className="brand-name">{activeOrganization?.name || companyName}</span>
          </Link>
          <button className="sidebar-collapse" type="button" onClick={() => setCollapsed((value) => !value)} aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'} aria-expanded={!collapsed} title={collapsed ? 'Expand navigation' : 'Collapse navigation'}>
            {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
          </button>
          <button className="sidebar-mobile-close" type="button" onClick={() => setMobileOpen(false)} aria-label="Close navigation"><X size={18} /></button>
        </div>

        <div className="workspace-switcher">
          <label htmlFor="workspace-select">Active workspace</label>
          <select id="workspace-select" value={activeOrganization?._id || ''} onChange={(event) => switchOrganization(event.target.value)} aria-label="Switch workspace">
            {organizations.map((organization) => <option key={organization._id} value={organization._id}>{organization.name}</option>)}
          </select>
          <small>{ROLE_LABELS[activeOrganization?.role] || 'Workspace'}</small>
        </div>
        <button className="sidebar-create sidebar-new-workspace" type="button" onClick={() => setCreateWorkspaceOpen(true)} title="Create another workspace">
          <Plus size={16} aria-hidden="true" /><span>New workspace</span>
        </button>

        {activeOrganization?.role !== 'viewer' && <button className="sidebar-create" type="button" onClick={() => { setMobileOpen(false); navigate('/leads?create=1'); }} title="Create a new lead">
          <Plus size={17} aria-hidden="true" /><span>New lead</span>
        </button>}

        <nav className="sidebar-navigation" aria-label="Main navigation">
          {groups.map((group) => <section className="nav-group" key={group.label} aria-label={group.label}>
            <div className="nav-section-label">{group.label}</div>
            {group.links.map(({ to, label, icon: Icon, end, calendar }) => {
              const routeMatches = end
                ? location.pathname === to
                : location.pathname === to || (to !== '/' && location.pathname.startsWith(`${to}/`));
              const active = isActive({ calendar, to }, routeMatches);
              return <Link
                key={label}
                to={to}
                title={collapsed ? label : undefined}
                data-tooltip={collapsed ? label : undefined}
                aria-label={label}
                aria-current={active ? 'page' : undefined}
                className={`nav-link${active ? ' active' : ''}`}
                onClick={() => setMobileOpen(false)}
              >
                <Icon size={18} aria-hidden="true" /><span className="nav-label">{label}</span>
              </Link>;
            })}
          </section>)}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-account" title={collapsed ? `${user.name} · ${ROLE_LABELS[user.organizationRole] || ROLE_LABELS[user.role]}` : undefined}>
            <span className="account-avatar" aria-hidden="true">{user.name?.trim()?.charAt(0)?.toUpperCase() || 'U'}</span>
            <span className="account-copy"><strong>{user.name}</strong><small>{ROLE_LABELS[user.organizationRole] || ROLE_LABELS[user.role]}</small></span>
          </div>
          <button className="sidebar-signout" type="button" title={collapsed ? 'Sign out' : undefined} onClick={() => { logout(); navigate('/login'); }}>
            <LogOut size={16} aria-hidden="true" /><span>Sign out</span>
          </button>
        </div>
      </aside>

      <main className="content">
        {activeOrganization?.status === 'suspended' && activeOrganization?.role === 'owner' && <div className="workspace-suspended" role="status"><div><strong>This workspace is suspended.</strong><span>CRM records are paused until an owner reactivates it.</span>{workspaceError && <small>{workspaceError}</small>}</div><button className="btn primary" type="button" onClick={reactivateWorkspace}>Reactivate workspace</button></div>}
        <WorkspaceToolbar
          onMenuClick={() => setMobileOpen((value) => !value)}
          mobileOpen={mobileOpen}
          theme={theme}
          onToggleTheme={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
          user={user}
          onLogout={() => { logout(); navigate('/login'); }}
        />
        <div className="content-view"><Outlet /></div>
      </main>
      {createWorkspaceOpen && <Modal title="Create workspace" onClose={() => setCreateWorkspaceOpen(false)}>
        <form onSubmit={createWorkspace} className="form-grid">
          <Alert>{workspaceError}</Alert>
          <Field label="Workspace name"><input value={newWorkspaceName} onChange={(event) => setNewWorkspaceName(event.target.value)} maxLength={120} required autoFocus /></Field>
          <div className="form-actions"><button className="btn" type="button" onClick={() => setCreateWorkspaceOpen(false)}>Cancel</button><button className="btn primary">Create workspace</button></div>
        </form>
      </Modal>}
    </div>
  );
}
