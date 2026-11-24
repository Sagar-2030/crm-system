import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDownRight, ArrowUpRight, CalendarClock, Check, Clock3, Search,
  UserRound,
} from 'lucide-react';
import { Area, AreaChart, ResponsiveContainer, Tooltip } from 'recharts';
import { fmtDate, fmtDateTime, fmtMoney, STAGES } from '../../api.js';
import { Avatar, EmptyState, FilterBar, Input, Select, Skeleton, StageBadge, Tabs } from '../ui.jsx';

function MiniTrend({ data, dataKey, color = 'var(--brand-500)' }) {
  if (!data?.length || !data.some((item) => Number(item[dataKey]) > 0)) return null;
  return <div className="metric-sparkline" aria-hidden="true"><ResponsiveContainer width="100%" height="100%">
    <AreaChart data={data}><Area type="monotone" dataKey={dataKey} stroke={color} strokeWidth={2} fill={color} fillOpacity={0.12} isAnimationActive={false} /></AreaChart>
  </ResponsiveContainer></div>;
}

export function MetricCard({ label, value, detail, icon: Icon, href, tone = 'purple', comparison, sparkline, sparklineKey, money = false }) {
  const comparisonText = comparison?.text;
  const comparisonTone = comparison?.tone || 'neutral';
  return (
    <Link to={href} className={`metric-card metric-card-${tone}`} aria-label={`${label}: ${value}. ${detail}`}>
      <div className="metric-card-top"><span className="metric-icon"><Icon size={18} aria-hidden="true" /></span><span className="metric-label">{label}</span><ArrowUpRight className="metric-open-icon" size={15} aria-hidden="true" /></div>
      <div className="metric-value-row"><strong className={money ? 'metric-value metric-value-money' : 'metric-value'}>{value}</strong><MiniTrend data={sparkline} dataKey={sparklineKey} /></div>
      <div className="metric-detail">{detail}</div>
      {comparisonText && <div className={`metric-comparison metric-comparison-${comparisonTone}`}>
        {comparisonTone === 'positive' ? <ArrowUpRight size={13} aria-hidden="true" /> : comparisonTone === 'negative' ? <ArrowDownRight size={13} aria-hidden="true" /> : null}
        <span>{comparisonText}</span>
      </div>}
    </Link>
  );
}

export function ChartPanel({ eyebrow, title, description, action, children, className = '' }) {
  return <section className={`analytics-panel${className ? ` ${className}` : ''}`}>
    <header className="analytics-panel-header"><div>
      {eyebrow && <span className="analytics-eyebrow">{eyebrow}</span>}
      <h2>{title}</h2>
      {description && <p>{description}</p>}
    </div>{action}</header>
    {children}
  </section>;
}

function EmptyChart({ children = 'There is no recorded activity for this period yet.' }) {
  return <div className="chart-empty"><span className="chart-empty-mark"><Search size={18} aria-hidden="true" /></span><strong>No chart data yet</strong><span>{children}</span></div>;
}

export function ActivityTimeline({ events, loading }) {
  return <section className="dashboard-panel activity-timeline-panel">
    <header className="section-header"><div><span className="section-eyebrow">WORKSPACE UPDATES</span><h2>Recent activity</h2><p>Updates from leads, contacts, and tasks.</p></div><span className="live-indicator"><i />Live</span></header>
    {loading ? <div className="activity-skeleton-list">{Array.from({ length: 5 }, (_, index) => <div className="activity-skeleton-row" key={index}><Skeleton width={36} height={36} rounded /><div><Skeleton width="150px" /><Skeleton width="210px" height={12} /></div></div>)}</div>
      : events.length ? <ol className="activity-timeline">{events.map((event) => {
        const Icon = event.icon;
        return <li key={event.id} className={`activity-event activity-event-${event.tone || 'purple'}`}>
          <span className="activity-event-icon"><Icon size={15} aria-hidden="true" /></span>
          <Avatar name={event.actor || 'CRM'} size="small" className="activity-event-avatar" />
          <div className="activity-event-copy"><p>{event.actor && <strong>{event.actor} </strong>}{event.verb}{event.href ? <> <Link to={event.href}>{event.target}</Link></> : event.target ? <> <strong>{event.target}</strong></> : null}</p>
            {event.detail && <span>{event.detail}</span>}
          </div>
          <time dateTime={event.timestamp}>{fmtDateTime(event.timestamp)}</time>
        </li>;
      })}</ol> : <EmptyState title="No recent updates" icon={<Clock3 size={19} />}>Lead, contact, and task activity will appear here as your team works.</EmptyState>}
  </section>;
}

const taskTabs = [
  { value: 'today', label: 'Today', icon: <CalendarClock size={14} /> },
  { value: 'upcoming', label: 'Upcoming', icon: <Clock3 size={14} /> },
  { value: 'overdue', label: 'Overdue', icon: <Clock3 size={14} /> },
  { value: 'completed', label: 'Completed', icon: <Check size={14} /> },
];

export function TaskOverview({ overview = {}, loading, completingIds = [], onComplete, onCreate }) {
  const [tab, setTab] = useState('today');
  const keyByTab = { today: 'todayTasks', upcoming: 'upcomingTasks', overdue: 'overdueTaskItems', completed: 'completedTaskItems' };
  const records = overview[keyByTab[tab]] || [];
  const counts = overview.taskOverview || {};

  return <section className="dashboard-panel task-overview-panel">
    <header className="section-header"><div><span className="section-eyebrow">NEXT STEPS</span><h2>Task overview</h2><p>Stay on top of due work and follow-ups.</p></div><Link className="text-action" to="/tasks">Open tasks <ArrowUpRight size={14} /></Link></header>
    <div className="task-overview-counts" aria-label="Task counts">
      <div><span>Due today</span><strong>{counts.today || 0}</strong></div>
      <div className={counts.overdue ? 'has-overdue' : ''}><span>Overdue</span><strong>{counts.overdue || 0}</strong></div>
      <div><span>Open</span><strong>{overview.totals?.pendingTasks || 0}</strong></div>
      <div><span>Completed</span><strong>{counts.completed || 0}</strong></div>
    </div>
    <Tabs value={tab} onChange={setTab} items={taskTabs} label="Task category" className="task-overview-tabs" />
    {loading ? <div className="task-skeleton-list">{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} height={54} />)}</div>
      : records.length ? <ul className="dashboard-task-list">{records.slice(0, 6).map((task) => {
        const complete = task.status === 'Completed';
        const href = task.lead?._id ? `/leads/${task.lead._id}` : `/tasks?q=${encodeURIComponent(task.title)}`;
        return <li key={task._id} className={`dashboard-task-row${complete ? ' is-complete' : ''}`}>
          <span className={`task-priority-mark task-priority-${String(task.priority || 'Medium').toLowerCase()}`} aria-label={`${task.priority || 'Medium'} priority`} />
          <div className="dashboard-task-copy"><Link to={href}>{task.title}</Link><span>{task.lead?.name || 'General follow-up'}{task.assignedTo?.name ? ` · ${task.assignedTo.name}` : ''}</span></div>
          <div className="dashboard-task-meta"><time dateTime={task.dueDate}>{complete ? (task.completedAt ? fmtDate(task.completedAt) : 'Completed') : fmtDate(task.dueDate)}</time><span className={`task-status-pill task-status-${String(task.status || 'Pending').toLowerCase().replace(/\s+/g, '-')}`}>{task.status || 'Pending'}</span></div>
          {!complete && <button className="task-complete-action" type="button" onClick={() => onComplete(task._id)} disabled={completingIds.includes(task._id)} aria-label={`Mark ${task.title} complete`} title="Mark complete">{completingIds.includes(task._id) ? <span className="button-spinner" /> : <Check size={15} />}</button>}
        </li>;
      })}</ul> : <EmptyState title={tab === 'completed' ? 'No completed tasks yet' : `No ${tab} tasks`} icon={<Check size={19} />}>Your task list will update here when work is scheduled.</EmptyState>}
    {!loading && tab !== 'completed' && <button type="button" className="task-overview-create" onClick={onCreate}>Create a task <ArrowUpRight size={14} /></button>}
  </section>;
}

function latestFirst(a, b, field) {
  return new Date(b[field] || 0).getTime() - new Date(a[field] || 0).getTime();
}

export function RecentRecords({ type, records = [], loading }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState('recent');
  const isLead = type === 'leads';
  const title = isLead ? 'Recent leads' : 'Recent contacts';

  const filteredRecords = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return [...records].filter((record) => {
      const matchesTerm = !term || [record.name, record.organization, record.email, record.phone, record.assignedTo?.name, record.source, record.stage, record.status]
        .filter(Boolean).some((value) => String(value).toLocaleLowerCase().includes(term));
      const matchesFilter = !filter || (isLead ? record.stage === filter : (record.status || 'Active') === filter);
      return matchesTerm && matchesFilter;
    }).sort((a, b) => sort === 'name'
      ? String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' })
      : latestFirst(a, b, sort === 'updated' ? 'updatedAt' : 'createdAt'));
  }, [filter, isLead, query, records, sort]);

  return <section className="dashboard-panel recent-record-panel">
    <header className="section-header"><div><span className="section-eyebrow">{isLead ? 'PROSPECTS' : 'CUSTOMER RELATIONSHIPS'}</span><h2>{title}</h2><p>Latest {records.length} records from your workspace.</p></div><Link className="text-action" to={isLead ? '/leads' : '/contacts'}>View all <ArrowUpRight size={14} /></Link></header>
    <FilterBar className="recent-record-filters">
      <label className="record-search"><Search size={15} aria-hidden="true" /><Input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search recent ${type}`} aria-label={`Search recent ${type}`} /></label>
      <Select value={filter} onChange={(event) => setFilter(event.target.value)} aria-label={`Filter recent ${type}`}>
        <option value="">{isLead ? 'All stages' : 'All statuses'}</option>
        {isLead ? STAGES.map((stage) => <option key={stage} value={stage}>{stage}</option>) : ['Active', 'At Risk', 'Inactive'].map((status) => <option key={status}>{status}</option>)}
      </Select>
      <Select value={sort} onChange={(event) => setSort(event.target.value)} aria-label={`Sort recent ${type}`}><option value="recent">Newest first</option><option value="updated">Recently updated</option><option value="name">Name A–Z</option></Select>
    </FilterBar>
    {loading ? <div className="recent-record-skeleton">{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} height={58} />)}</div>
      : filteredRecords.length ? <div className="dashboard-table-scroll" role="region" aria-label={`${title} table`} tabIndex={0}><table className="dashboard-record-table">
        <thead><tr><th scope="col">Name</th><th scope="col">{isLead ? 'Stage' : 'Status'}</th><th scope="col">{isLead ? 'Source' : 'Company'}</th><th scope="col">Owner</th><th scope="col">Updated</th></tr></thead>
        <tbody>{filteredRecords.map((record) => <tr key={record._id}>
          <td><div className="record-name-cell"><Avatar name={record.name} size="small" /><span><Link to={`/${type}/${record._id}`}>{record.name}</Link><small>{record.email || record.phone || 'No contact details'}</small></span></div></td>
          <td>{isLead ? <StageBadge stage={record.stage} /> : <span className={`badge ${record.status === 'Active' || !record.status ? 'on' : record.status === 'At Risk' ? 'prio-High' : 'off'}`}>{record.status || 'Active'}</span>}</td>
          <td>{isLead ? record.source || 'Other' : record.organization || '—'}</td>
          <td>{record.assignedTo?.name || <span className="muted">Unassigned</span>}</td>
          <td><time dateTime={record.updatedAt || record.createdAt}>{fmtDate(record.updatedAt || record.createdAt)}</time></td>
        </tr>)}</tbody>
      </table></div> : <EmptyState title={records.length ? 'No matches in recent records' : `No ${type} yet`} icon={<UserRound size={19} />}>{records.length ? 'Clear the search or adjust your filter.' : `New ${type} will appear here when they are added.`}</EmptyState>}
  </section>;
}

export { EmptyChart };
