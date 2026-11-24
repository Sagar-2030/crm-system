import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle, BarChart3, Bell, BriefcaseBusiness, CalendarClock, CalendarDays,
  CheckSquare, ChevronRight, Command, ContactRound, LayoutDashboard, LoaderCircle, LogOut,
  Menu, Moon, Plus, Search, Settings, Sun, UserRound, Users, X, Clock3,
} from 'lucide-react';
import api, { errMsg, fmtDate, ROLE_LABELS } from '../api.js';
import { Alert, Modal } from './ui.jsx';

const emptyResults = { leads: [], contacts: [], deals: [], tasks: [], users: [] };

function SearchSection({ title, Icon, items, getTitle, getDetail, onSelect }) {
  if (!items.length) return null;
  return (
    <section className="global-search-section" aria-label={title}>
      <div className="global-search-section-title"><Icon size={14} aria-hidden="true" />{title}</div>
      {items.map((item) => (
        <button className="global-search-result" key={item._id} type="button" onClick={() => onSelect(item)}>
          <span className="global-search-result-icon"><Icon size={15} aria-hidden="true" /></span>
          <span className="global-search-result-copy"><strong>{getTitle(item)}</strong><small>{getDetail(item)}</small></span>
          <span className="global-search-result-type">{title.replace(/s$/, '')}</span>
        </button>
      ))}
    </section>
  );
}

function NotificationTask({ task, overdue, onSelect }) {
  return (
    <button className="notification-task" type="button" onClick={() => onSelect(overdue)}>
      <span className={`notification-task-icon${overdue ? ' notification-task-icon-overdue' : ''}`}>
        {overdue ? <AlertCircle size={15} aria-hidden="true" /> : <CalendarClock size={15} aria-hidden="true" />}
      </span>
      <span className="notification-task-copy"><strong>{task.title}</strong><small>{task.lead?.name || task.deal?.title || 'General follow-up'}</small></span>
      <span className={`notification-task-date${overdue ? ' is-overdue' : ''}`}>{overdue ? 'Overdue' : fmtDate(task.dueDate)}</span>
    </button>
  );
}

function getBreadcrumbs(pathname, search) {
  if (pathname === '/') return [{ label: 'Dashboard', icon: LayoutDashboard }];
  const segments = pathname.split('/').filter(Boolean);
  const section = segments[0];
  if (section === 'tasks') {
    const isCalendar = new URLSearchParams(search).get('view') === 'calendar';
    return [{ label: isCalendar ? 'My tasks' : 'Workspace', to: isCalendar ? '/tasks' : '/' }, { label: isCalendar ? 'Calendar' : 'My tasks', icon: isCalendar ? CalendarDays : CheckSquare }];
  }
  const labels = {
    leads: { label: 'Leads', icon: Users },
    contacts: { label: 'Contacts', icon: ContactRound },
    pipeline: { label: 'Pipeline', icon: BarChart3 },
    'lead-pipeline': { label: 'Lead pipeline', icon: Users },
    deals: { label: 'Deals', icon: BriefcaseBusiness },
    reports: { label: 'Reports & analytics', icon: BarChart3 },
    users: { label: 'User management', icon: UserRound },
    settings: { label: 'Settings', icon: Settings },
  };
  const current = labels[section] || { label: 'Workspace' };
  if (segments.length > 1 && ['leads', 'contacts', 'deals'].includes(section)) {
    return [{ label: 'Workspace', to: '/' }, { ...current, to: `/${section}` }, { label: section === 'leads' ? 'Lead details' : section === 'contacts' ? 'Contact details' : 'Deal details' }];
  }
  return [{ label: 'Workspace', to: '/' }, current];
}

export default function WorkspaceToolbar({ onMenuClick, mobileOpen, theme, onToggleTheme, user, onLogout }) {
  const navigate = useNavigate();
  const location = useLocation();
  const isManager = ['owner', 'admin', 'sales_manager'].includes(user?.organizationRole) || ['superadmin', 'manager'].includes(user?.role);
  const canWrite = user?.organizationRole !== 'viewer';
  const searchRef = useRef(null);
  const searchInputRef = useRef(null);
  const commandInputRef = useRef(null);
  const notificationRef = useRef(null);
  const createRef = useRef(null);
  const profileRef = useRef(null);
  const profileTriggerRef = useRef(null);
  const mobileMenuTriggerRef = useRef(null);
  const wasMobileOpen = useRef(false);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [results, setResults] = useState(emptyResults);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState('');
  const [notifications, setNotifications] = useState({ overdueCount: 0, upcomingCount: 0, overdue: [], upcoming: [] });

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setResults(emptyResults);
      setSearchError('');
      setSearchLoading(false);
      return undefined;
    }
    let active = true;
    setSearchLoading(true);
    setSearchError('');
    const timer = window.setTimeout(async () => {
      try {
        const [leadsResponse, contactsResponse, dealsResponse, tasksResponse, usersResponse] = await Promise.all([
          api.get('/leads', { params: { q: term, limit: 4 } }),
          api.get('/contacts', { params: { q: term, limit: 4 } }),
          api.get('/deals', { params: { q: term, limit: 4 } }),
          api.get('/tasks', { params: { q: term, limit: 4 } }),
          isManager ? api.get('/users', { params: { q: term, active: 'true' } }) : Promise.resolve({ data: { users: [] } }),
        ]);
        if (active) setResults({
          leads: leadsResponse.data.leads,
          contacts: contactsResponse.data.contacts,
          deals: dealsResponse.data.deals,
          tasks: tasksResponse.data.tasks,
          users: usersResponse.data.users.slice(0, 4),
        });
      } catch (error) {
        if (active) setSearchError(errMsg(error));
      } finally {
        if (active) setSearchLoading(false);
      }
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query, isManager]);

  useEffect(() => {
    let active = true;
    const loadNotifications = async () => {
      setNotificationsLoading(true);
      try {
        const { data } = await api.get('/tasks/notifications');
        if (active) { setNotifications(data); setNotificationsError(''); }
      } catch (error) {
        if (active) setNotificationsError(errMsg(error));
      } finally {
        if (active) setNotificationsLoading(false);
      }
    };
    loadNotifications();
    const interval = window.setInterval(loadNotifications, 60 * 1000);
    window.addEventListener('focus', loadNotifications);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', loadNotifications);
    };
  }, []);

  useEffect(() => {
    const closeMenus = (event) => {
      if (!searchRef.current?.contains(event.target)) setSearchOpen(false);
      if (!notificationRef.current?.contains(event.target)) setNotificationsOpen(false);
      if (!createRef.current?.contains(event.target)) setCreateOpen(false);
      if (!profileRef.current?.contains(event.target)) setProfileOpen(false);
    };
    const handleKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'p') {
        event.preventDefault();
        setCommandQuery('');
        setCommandOpen(true);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      }
      if (event.key === 'Escape') {
        setSearchOpen(false);
        setNotificationsOpen(false);
        setCreateOpen(false);
        if (profileOpen) profileTriggerRef.current?.focus();
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', closeMenus);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', closeMenus);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileOpen]);

  useEffect(() => {
    if (commandOpen) commandInputRef.current?.focus();
  }, [commandOpen]);

  useEffect(() => {
    setSearchOpen(false);
    setNotificationsOpen(false);
    setCreateOpen(false);
    setProfileOpen(false);
    setCommandOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (mobileOpen) {
      wasMobileOpen.current = true;
      document.querySelector('#application-sidebar .sidebar-navigation a[href]')?.focus();
    } else if (wasMobileOpen.current) {
      wasMobileOpen.current = false;
      mobileMenuTriggerRef.current?.focus();
    }
  }, [mobileOpen]);

  const selectSearchResult = (kind, item) => {
    const destination = kind === 'leads' ? `/leads/${item._id}`
      : kind === 'contacts' ? `/contacts/${item._id}`
        : kind === 'deals' ? `/deals/${item._id}`
          : kind === 'tasks' ? `/tasks?q=${encodeURIComponent(item.title)}` : `/users?q=${encodeURIComponent(item.name)}`;
    setSearchOpen(false);
    setQuery('');
    navigate(destination);
  };
  const selectNotification = (overdue) => {
    setNotificationsOpen(false);
    navigate(overdue ? '/tasks?filter=overdue' : '/tasks');
  };
  const createAt = (path) => { setCreateOpen(false); navigate(path); };

  const totalNotifications = notifications.overdueCount + notifications.upcomingCount;
  const hasSearchResults = results.leads.length + results.contacts.length + results.deals.length + results.tasks.length + results.users.length > 0;
  const showSearchDropdown = searchOpen && Boolean(query.trim());
  const breadcrumbs = getBreadcrumbs(location.pathname, location.search);
  const commandActions = [
    { label: 'Go to dashboard', keywords: 'home overview', icon: LayoutDashboard, path: '/' },
    { label: 'Open leads', keywords: 'prospects pipeline', icon: Users, path: '/leads' },
    { label: 'Open contacts', keywords: 'customers people', icon: ContactRound, path: '/contacts' },
    { label: 'Open sales pipeline', keywords: 'opportunities deals', icon: BarChart3, path: '/pipeline' },
    { label: 'Open lead pipeline', keywords: 'lead status lifecycle', icon: Users, path: '/lead-pipeline' },
    { label: 'Open deals', keywords: 'opportunities sales', icon: BriefcaseBusiness, path: '/deals' },
    { label: 'Open tasks', keywords: 'follow ups work', icon: CheckSquare, path: '/tasks' },
    { label: 'Open calendar', keywords: 'schedule meetings', icon: CalendarDays, path: '/tasks?view=calendar' },
    { label: 'Open settings', keywords: 'preferences profile', icon: Settings, path: '/settings' },
    ...(isManager ? [
      { label: 'Open reports', keywords: 'analytics performance', icon: BarChart3, path: '/reports' },
      { label: 'Manage users', keywords: 'team access', icon: UserRound, path: '/users' },
    ] : []),
    ...(canWrite ? [
      { label: 'Create a lead', keywords: 'new prospect', icon: BriefcaseBusiness, path: '/leads?create=1' },
      { label: 'Create a deal', keywords: 'new opportunity sale', icon: BriefcaseBusiness, path: '/deals?create=1' },
      { label: 'Create a contact', keywords: 'new customer person', icon: ContactRound, path: '/contacts?create=1' },
      { label: 'Create a task', keywords: 'new follow-up meeting', icon: CheckSquare, path: '/tasks?create=1' },
    ] : []),
  ];
  const filteredCommandActions = commandActions.filter((action) => `${action.label} ${action.keywords}`.toLocaleLowerCase().includes(commandQuery.trim().toLocaleLowerCase()));
  const runCommand = (path) => { setCommandOpen(false); navigate(path); };

  return (
    <header className="workspace-topbar">
      <button ref={mobileMenuTriggerRef} className="mobile-menu-trigger" type="button" onClick={onMenuClick} aria-label={mobileOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={mobileOpen} aria-controls="application-sidebar">
        {mobileOpen ? <X size={19} /> : <Menu size={19} />}
      </button>
      <nav className="toolbar-breadcrumb" aria-label="Breadcrumb">
        {breadcrumbs.map((crumb, index) => <span className="breadcrumb-item" key={`${crumb.label}-${index}`}>
          {index > 0 && <ChevronRight size={14} aria-hidden="true" />}
          {crumb.to ? <Link to={crumb.to}>{crumb.label}</Link> : <span aria-current="page">{crumb.label}</span>}
        </span>)}
      </nav>

      <div className="global-search-wrap" ref={searchRef}>
        <div className={`global-search-box${searchOpen ? ' is-open' : ''}`}>
          <Search size={17} aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="search"
            value={query}
            onFocus={() => setSearchOpen(true)}
            onChange={(event) => { setQuery(event.target.value); setSearchOpen(true); }}
            placeholder="Search leads, contacts, deals, tasks..."
            aria-label="Search leads, contacts, deals, and tasks"
            aria-expanded={showSearchDropdown}
            aria-controls="global-search-results"
          />
          {query ? <button type="button" className="global-search-clear" onClick={() => { setQuery(''); setSearchOpen(true); }} aria-label="Clear search"><X size={15} /></button> : <kbd>Ctrl K</kbd>}
        </div>
        {showSearchDropdown && <div className="global-search-dropdown" id="global-search-results" role="region" aria-label="Search results">
          {query.trim().length < 2 ? <div className="global-search-hint">Type at least 2 characters to search your workspace.</div>
            : searchLoading ? <div className="global-search-state"><LoaderCircle size={17} className="is-spinning" aria-hidden="true" />Searching your workspace...</div>
              : searchError ? <div className="global-search-error"><Alert>{searchError}</Alert></div>
                : hasSearchResults ? <>
                  <SearchSection title="Leads" Icon={BriefcaseBusiness} items={results.leads} getTitle={(lead) => lead.name} getDetail={(lead) => [lead.organization, lead.email, lead.stage].filter(Boolean).join(' · ')} onSelect={(lead) => selectSearchResult('leads', lead)} />
                  <SearchSection title="Contacts" Icon={ContactRound} items={results.contacts} getTitle={(contact) => contact.name} getDetail={(contact) => [contact.organization, contact.email, contact.phone].filter(Boolean).join(' · ')} onSelect={(contact) => selectSearchResult('contacts', contact)} />
                  <SearchSection title="Deals" Icon={BriefcaseBusiness} items={results.deals} getTitle={(deal) => deal.title} getDetail={(deal) => [deal.contact?.name, deal.stage?.name, deal.status].filter(Boolean).join(' · ')} onSelect={(deal) => selectSearchResult('deals', deal)} />
                  <SearchSection title="Tasks" Icon={Clock3} items={results.tasks} getTitle={(task) => task.title} getDetail={(task) => [task.lead?.name || task.deal?.title, task.status, task.priority].filter(Boolean).join(' · ')} onSelect={(task) => selectSearchResult('tasks', task)} />
                  <SearchSection title="Team members" Icon={UserRound} items={results.users} getTitle={(employee) => employee.name} getDetail={(employee) => [employee.jobTitle, employee.department, employee.email].filter(Boolean).join(' · ')} onSelect={(employee) => selectSearchResult('users', employee)} />
                  <div className="global-search-footer">Results are limited to records you can access.</div>
                </> : <div className="global-search-empty"><Search size={18} aria-hidden="true" /><strong>No matching records</strong><span>Try a different name, email, company, or task title.</span></div>}
        </div>}
      </div>

      <div className="toolbar-actions">
        <button type="button" className="command-trigger" onClick={() => { setCommandQuery(''); setCommandOpen(true); }} aria-label="Open command palette" title="Command palette (Ctrl+Shift+P)"><Command size={17} aria-hidden="true" /></button>
        {canWrite && <div className="quick-create-wrap" ref={createRef}>
          <button type="button" className="quick-create-trigger" onClick={() => setCreateOpen((open) => !open)} aria-expanded={createOpen} aria-haspopup="true" aria-controls="quick-create-menu" aria-label="Create a record"><Plus size={16} aria-hidden="true" /><span>Create</span></button>
          {createOpen && <div className="quick-create-menu" id="quick-create-menu" aria-label="Create a record">
            <button type="button" onClick={() => createAt('/leads?create=1')}><BriefcaseBusiness size={17} aria-hidden="true" /><span><strong>New lead</strong><small>Add a prospect to your pipeline</small></span></button>
            <button type="button" onClick={() => createAt('/deals?create=1')}><BriefcaseBusiness size={17} aria-hidden="true" /><span><strong>New deal</strong><small>Add a sales opportunity</small></span></button>
            <button type="button" onClick={() => createAt('/contacts?create=1')}><ContactRound size={17} aria-hidden="true" /><span><strong>New contact</strong><small>Create a contact record</small></span></button>
            <button type="button" onClick={() => createAt('/tasks?create=1')}><CheckSquare size={17} aria-hidden="true" /><span><strong>New task</strong><small>Schedule a follow-up or meeting</small></span></button>
          </div>}
        </div>}

        <div className="notification-wrap" ref={notificationRef}>
          <button type="button" className={`notification-trigger${notificationsOpen ? ' is-open' : ''}`} onClick={() => setNotificationsOpen((open) => !open)} aria-label={`Task notifications${totalNotifications ? `, ${totalNotifications} items` : ''}`} aria-expanded={notificationsOpen} aria-haspopup="dialog" aria-controls="task-notifications">
            <Bell size={18} aria-hidden="true" />{totalNotifications > 0 && <span className="notification-count">{totalNotifications > 99 ? '99+' : totalNotifications}</span>}
          </button>
          {notificationsOpen && <div className="notification-popover" id="task-notifications" role="dialog" aria-labelledby="notifications-heading">
            <div className="notification-heading">
              <div><h2 id="notifications-heading">Task notifications</h2><p>Due now and over the next 7 days.</p></div>
              <span className={`notification-total${notificationsLoading ? ' is-loading' : ''}`}>{notificationsLoading ? <LoaderCircle size={14} className="is-spinning" aria-label="Loading notifications" /> : totalNotifications}</span>
            </div>
            {notificationsError && <div className="notification-error"><Alert>{notificationsError}</Alert></div>}
            {notifications.overdue.length > 0 && <section className="notification-section"><div className="notification-section-title notification-section-overdue">Overdue <span>{notifications.overdueCount}</span></div>
              {notifications.overdue.map((task) => <NotificationTask key={task._id} task={task} overdue onSelect={selectNotification} />)}
              {notifications.overdueCount > notifications.overdue.length && <span className="notification-more">{notifications.overdueCount - notifications.overdue.length} more overdue</span>}
            </section>}
            {notifications.upcoming.length > 0 && <section className="notification-section"><div className="notification-section-title">Coming up <span>{notifications.upcomingCount}</span></div>
              {notifications.upcoming.map((task) => <NotificationTask key={task._id} task={task} onSelect={selectNotification} />)}
              {notifications.upcomingCount > notifications.upcoming.length && <span className="notification-more">{notifications.upcomingCount - notifications.upcoming.length} more upcoming</span>}
            </section>}
            {!notificationsError && !totalNotifications && <div className="notification-clear"><span><Bell size={17} aria-hidden="true" /></span><strong>All caught up</strong><small>No overdue or upcoming follow-ups.</small></div>}
            <div className="notification-footer"><button type="button" onClick={() => selectNotification(true)}>View overdue tasks</button><button type="button" onClick={() => selectNotification(false)}>Open task list <span aria-hidden="true">→</span></button></div>
          </div>}
        </div>

        <button type="button" className="theme-trigger" onClick={onToggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} aria-pressed={theme === 'dark'}>
          {theme === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
        </button>

        <div className="profile-menu-wrap" ref={profileRef}>
          <button ref={profileTriggerRef} type="button" className="profile-trigger" onClick={() => setProfileOpen((open) => !open)} aria-label={`Profile menu for ${user?.name || 'user'}`} aria-expanded={profileOpen} aria-haspopup="true" aria-controls="profile-menu">
            <span className="toolbar-avatar" aria-hidden="true">{user?.name?.trim()?.charAt(0)?.toUpperCase() || 'U'}</span>
          </button>
          {profileOpen && <div className="profile-menu" id="profile-menu" aria-label="User profile">
            <div className="profile-menu-head"><strong>{user?.name}</strong><small>{user?.email}</small><small>{ROLE_LABELS[user?.organizationRole] || ROLE_LABELS[user?.role] || 'CRM user'}</small></div>
            <Link className="profile-menu-action" to="/settings" onClick={() => setProfileOpen(false)}><Settings size={16} aria-hidden="true" />Profile and settings</Link>
            <div className="profile-menu-divider" />
            <button className="profile-menu-action is-danger" type="button" onClick={onLogout}><LogOut size={16} aria-hidden="true" />Sign out</button>
          </div>}
        </div>
      </div>
      {commandOpen && <Modal title="Command palette" onClose={() => setCommandOpen(false)} size="small">
        <div className="command-palette">
          <label className="command-palette-search"><Search size={17} aria-hidden="true" /><input ref={commandInputRef} type="search" value={commandQuery} onChange={(event) => setCommandQuery(event.target.value)} placeholder="Search pages and actions..." aria-label="Search commands" /></label>
          <div className="command-palette-list" role="group" aria-label="Available commands">
            {filteredCommandActions.map((action) => {
              const Icon = action.icon;
              return <button key={action.path} type="button" className="command-palette-item" onClick={() => runCommand(action.path)}><Icon size={17} aria-hidden="true" /><span>{action.label}</span><ChevronRight size={15} aria-hidden="true" /></button>;
            })}
            {!filteredCommandActions.length && <div className="command-palette-empty">No matching pages or actions.</div>}
          </div>
          <div className="command-palette-hint"><span><kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>P</kbd> to open</span><span><kbd>Esc</kbd> to close</span></div>
        </div>
      </Modal>}
    </header>
  );
}
