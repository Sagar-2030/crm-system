import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity, ArrowRight, ArrowUpRight, BarChart3, Banknote, BriefcaseBusiness,
  CalendarDays, Check, CheckSquare2, ContactRound,
  Mail, MessageSquareText, Phone, Plus, RefreshCw, Sparkles, Target, UsersRound,
} from 'lucide-react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import api, { errMsg, fmtDate, fmtMoney, STAGES } from '../api.js';
import { Alert, Button, EmptyState, Select, Skeleton } from '../components/ui.jsx';
import { useAuth } from '../AuthContext.jsx';
import { useToast } from '../ToastContext.jsx';
import './Dashboard.css';
import {
  ActivityTimeline, ChartPanel, EmptyChart, MetricCard, RecentRecords, TaskOverview,
} from '../components/dashboard/DashboardWidgets.jsx';

const chartTooltipStyle = {
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius-md)',
  background: 'var(--surface-raised)',
  color: 'var(--text)',
  boxShadow: 'var(--shadow-md)',
  fontSize: 12,
};

const stageColors = {
  New: '#8491a4',
  Contacted: 'var(--info)',
  Qualified: 'var(--brand-500)',
  Proposal: '#8c75e8',
  Negotiation: 'var(--warning)',
  Converted: 'var(--success)',
  Lost: 'var(--danger)',
};

const activityLabels = {
  note: 'added a note to',
  call: 'logged a call for',
  email: 'logged an email for',
  meeting: 'logged a meeting for',
  stage_change: 'updated the stage for',
  assignment: 'assigned',
  created: 'created',
};

function greetingFor(hour) {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function savedTrendWindow() {
  try {
    const value = Number(window.localStorage.getItem('crm_dashboard_trend_window'));
    return [3, 6, 12].includes(value) ? value : 6;
  } catch {
    return 6;
  }
}

function monthLabel(value, withYear = false) {
  if (!value) return '';
  return new Date(`${value}-01T12:00:00`).toLocaleDateString(undefined, {
    month: 'short',
    ...(withYear ? { year: '2-digit' } : {}),
  });
}

function monthChange(current, previous) {
  const currentValue = Number(current || 0);
  const previousValue = Number(previous || 0);
  const difference = currentValue - previousValue;
  const change = previousValue > 0 ? Math.round((difference / previousValue) * 1000) / 10 : null;
  const amount = `${difference > 0 ? '+' : ''}${difference}`;
  const comparison = change == null
    ? currentValue > 0 ? `${amount} since same period last month` : '0% vs same period last month'
    : `${change > 0 ? '+' : ''}${change}% vs same period last month (${amount})`;
  return {
    text: comparison,
    tone: difference > 0 ? 'positive' : difference < 0 ? 'negative' : 'neutral',
  };
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false);
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!query) return undefined;
    const update = () => setReduced(query.matches);
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);
  return reduced;
}

function DashboardSkeleton() {
  return <div className="premium-dashboard" aria-busy="true" aria-label="Loading dashboard">
    <div className="dashboard-hero-skeleton"><Skeleton width="220px" height={14} /><Skeleton width="min(440px, 70%)" height={42} /><Skeleton width="min(360px, 80%)" height={16} /></div>
    <div className="metric-grid">{Array.from({ length: 7 }, (_, index) => <div className="metric-card-skeleton" key={index}><Skeleton width={36} height={36} rounded /><Skeleton width="60%" /><Skeleton width="42%" height={34} /><Skeleton width="75%" height={12} /></div>)}</div>
    <div className="dashboard-support-strip">{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} height={82} />)}</div>
    <div className="dashboard-chart-grid">{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} height={300} />)}</div>
  </div>;
}

function DashboardHeader({ user, period, onPeriodChange, onRefresh, refreshing, today }) {
  const firstName = user?.name?.trim().split(/\s+/)[0] || 'there';
  const dateLabel = today.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  return <header className="premium-dashboard-hero">
    <div className="dashboard-hero-copy">
      <nav className="dashboard-breadcrumb" aria-label="Dashboard breadcrumb"><Link to="/">Workspace</Link><span aria-hidden="true">/</span><span aria-current="page">Overview</span></nav>
      <div className="dashboard-hero-kicker"><Sparkles size={14} aria-hidden="true" /> SALES WORKSPACE</div>
      <h1>{greetingFor(today.getHours())}, {firstName}<span>.</span></h1>
      <p>Here is the latest across your customer relationships and team activity.</p>
      <div className="dashboard-current-date"><CalendarDays size={15} aria-hidden="true" />{dateLabel}</div>
    </div>
    <div className="dashboard-hero-actions">
      <label className="dashboard-period-control"><span>Trend window</span><Select value={period} onChange={(event) => onPeriodChange(Number(event.target.value))} aria-label="Choose analytics date range"><option value="3">Last 3 months</option><option value="6">Last 6 months</option><option value="12">Last 12 months</option></Select></label>
      <Button onClick={onRefresh} disabled={refreshing} aria-label="Refresh dashboard" className="dashboard-refresh-button"><RefreshCw size={16} className={refreshing ? 'is-spinning' : ''} />{refreshing ? 'Refreshing' : 'Refresh'}</Button>
      <div className="dashboard-create-actions" aria-label="Quick create">
        <Link to="/leads?create=1"><Plus size={16} />New lead</Link>
        <Link to="/contacts?create=1"><ContactRound size={16} />Contact</Link>
        <Link to="/tasks?create=1"><CheckSquare2 size={16} />Task</Link>
      </div>
    </div>
  </header>;
}

function useDashboardEvents(data) {
  return useMemo(() => {
    if (!data) return [];
    const events = [];
    (data.recentActivity || []).forEach((activity) => {
      const label = activityLabels[String(activity.type || '').toLowerCase()] || `${activity.type || 'updated'} on`;
      const isCreate = String(activity.type || '').toLowerCase() === 'created';
      events.push({
        id: `lead-${activity._id}`,
        icon: activity.type === 'call' ? Phone : activity.type === 'email' ? Mail : activity.type === 'meeting' ? CalendarDays : activity.type === 'created' ? Plus : activity.type === 'note' ? MessageSquareText : Activity,
        tone: 'purple',
        actor: activity.user?.name,
        verb: label,
        target: activity.lead?.name || 'a lead',
        href: activity.lead?._id ? `/leads/${activity.lead._id}` : undefined,
        detail: activity.notes,
        timestamp: activity.createdAt,
        created: isCreate,
      });
    });
    (data.recentContactActivity || []).forEach((activity) => {
      const kind = String(activity.type || 'activity').toLowerCase();
      events.push({
        id: `contact-${activity._id}`,
        icon: kind === 'call' ? Phone : kind === 'email' ? Mail : kind === 'meeting' ? CalendarDays : MessageSquareText,
        tone: 'blue',
        actor: activity.user?.name,
        verb: `logged a ${kind} for`,
        target: activity.contact?.name || 'a contact',
        href: activity.contact?._id ? `/contacts/${activity.contact._id}` : undefined,
        detail: activity.notes,
        timestamp: activity.createdAt,
      });
    });
    (data.recentCreatedTasks || []).forEach((task) => events.push({
      id: `task-created-${task._id}`,
      icon: CalendarDays,
      tone: 'blue',
      verb: 'scheduled a follow-up',
      target: task.title,
      href: task.lead?._id ? `/leads/${task.lead._id}` : `/tasks?q=${encodeURIComponent(task.title)}`,
      detail: task.lead?.name || 'General follow-up',
      timestamp: task.createdAt,
    }));
    (data.recentCompletedTasks || []).forEach((task) => events.push({
      id: `task-completed-${task._id}`,
      icon: Check,
      tone: 'green',
      verb: 'completed a task',
      target: task.title,
      href: task.lead?._id ? `/leads/${task.lead._id}` : `/tasks?q=${encodeURIComponent(task.title)}`,
      detail: task.lead?.name || 'General follow-up',
      timestamp: task.completedAt,
    }));
    return events.filter((event) => event.timestamp).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, 10);
  }, [data]);
}

function ChartAxis({ format = false } = {}) {
  return { fontSize: 11, fill: 'var(--muted)', ...(format ? {} : {}) };
}

export default function Dashboard() {
  const { user, isManager } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const reducedMotion = useReducedMotion();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [period, setPeriod] = useState(savedTrendWindow);
  const [completingIds, setCompletingIds] = useState([]);

  const loadDashboard = useCallback(async (signal) => {
    try {
      const { data: summary } = await api.get('/dashboard', signal ? { signal } : undefined);
      setData(summary);
      setError('');
    } catch (requestError) {
      if (!signal?.aborted) setError(errMsg(requestError));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadDashboard(controller.signal);
    return () => controller.abort();
  }, [loadDashboard]);

  useEffect(() => {
    try { window.localStorage.setItem('crm_dashboard_trend_window', String(period)); } catch { /* storage can be disabled by the browser */ }
  }, [period]);

  const refreshDashboard = async () => {
    setRefreshing(true);
    await loadDashboard();
    setRefreshing(false);
  };

  const completeTask = async (id) => {
    setCompletingIds((current) => [...current, id]);
    try {
      await api.patch(`/tasks/${id}`, { status: 'Completed' });
      toast('Task marked complete');
      await loadDashboard();
    } catch (requestError) {
      setError(errMsg(requestError));
    } finally {
      setCompletingIds((current) => current.filter((item) => item !== id));
    }
  };

  const today = new Date();
  const events = useDashboardEvents(data);
  if (loading && !data) return <DashboardSkeleton />;
  if (!data && error) return <div className="premium-dashboard dashboard-error"><Alert>{error}</Alert><Button variant="primary" onClick={refreshDashboard}><RefreshCw size={16} />Try again</Button></div>;

  const totals = data?.totals || {};
  const trends = data?.trends || {};
  const leadsTrend = trends.leads || [];
  const contactsTrend = trends.contacts || [];
  const tasksTrend = trends.taskCompletions || [];
  const revenueTrend = data?.revenueTrend || [];
  const monthMap = (rows, key) => new Map((rows || []).map((row) => [row.month, Number(row[key]) || 0]));
  const leadsByMonth = monthMap(leadsTrend, 'leads');
  const contactsByMonth = monthMap(contactsTrend, 'contacts');
  const tasksByMonth = monthMap(tasksTrend, 'completed');
  const revenueByMonth = monthMap(revenueTrend, 'revenue');
  const dealCountByMonth = monthMap(revenueTrend, 'deals');
  const monthKeys = [...new Set([...leadsByMonth.keys(), ...contactsByMonth.keys(), ...tasksByMonth.keys(), ...revenueByMonth.keys()])].sort();
  const combinedTrend = monthKeys.map((month) => ({ month, leads: leadsByMonth.get(month) || 0, contacts: contactsByMonth.get(month) || 0, completed: tasksByMonth.get(month) || 0, revenue: revenueByMonth.get(month) || 0, deals: dealCountByMonth.get(month) || 0 }));
  const chartData = combinedTrend.slice(-period);
  const newLeadComparison = monthChange(totals.newLeadsThisMonth, totals.newLeadsPreviousMonth);
  const contactComparison = monthChange(totals.contactsAddedThisMonth, totals.contactsAddedPreviousMonth);
  const taskComparison = monthChange(totals.tasksCompletedThisMonth, totals.tasksCompletedPreviousMonth);
  const revenueComparison = totals.revenueGrowth == null ? null : {
    text: `${totals.revenueGrowth > 0 ? '+' : ''}${totals.revenueGrowth}% vs same period last month`,
    tone: totals.revenueGrowth > 0 ? 'positive' : totals.revenueGrowth < 0 ? 'negative' : 'neutral',
  };
  const metricCards = [
    { label: 'Total contacts', value: totals.totalContacts || 0, detail: `${totals.contactsAddedThisMonth || 0} added this month`, icon: ContactRound, href: '/contacts', tone: 'blue', comparison: contactComparison, sparkline: contactsTrend, sparklineKey: 'contacts' },
    { label: 'Total leads', value: totals.leads || 0, detail: `${totals.newLeadsThisMonth || 0} created this month`, icon: UsersRound, href: '/leads', tone: 'purple', comparison: newLeadComparison, sparkline: leadsTrend, sparklineKey: 'leads' },
    { label: 'New leads', value: totals.newLeadsThisMonth || 0, detail: 'Created this calendar month', icon: Plus, href: '/leads', tone: 'blue', comparison: newLeadComparison, sparkline: leadsTrend, sparklineKey: 'leads' },
    { label: 'Active tasks', value: totals.pendingTasks || 0, detail: `${totals.overdueTasks || 0} overdue · ${data?.taskOverview?.today || 0} due today`, icon: CheckSquare2, href: '/tasks', tone: (totals.overdueTasks || 0) ? 'red' : 'green' },
    { label: 'Completed tasks', value: totals.completedTasks || 0, detail: `${totals.tasksCompletedThisMonth || 0} completed this month`, icon: Check, href: '/tasks?filter=Completed', tone: 'green', comparison: taskComparison, sparkline: tasksTrend, sparklineKey: 'completed' },
    { label: 'Conversion rate', value: totals.conversionRate == null ? '—' : `${totals.conversionRate}%`, detail: `${totals.converted || 0} converted leads`, icon: BarChart3, href: '/leads', tone: 'purple' },
    { label: 'Closed revenue', value: fmtMoney(totals.revenue || 0, { notation: 'compact', maximumFractionDigits: 1 }), detail: 'Converted lead value recorded in CRM', icon: Banknote, href: isManager ? '/reports' : '/lead-pipeline', tone: 'green', comparison: revenueComparison, sparkline: revenueTrend, sparklineKey: 'revenue', money: true },
  ];

  const stageData = STAGES.map((stage) => ({ stage, count: Number(data?.byStage?.[stage]) || 0, fill: stageColors[stage] }));
  const sourceData = (data?.bySource || []).map((item) => ({ ...item, source: item.source || 'Other', fill: 'var(--info)' }));
  const hasAcquisition = chartData.some((item) => item.leads > 0 || item.contacts > 0);
  const hasCompletions = chartData.some((item) => item.completed > 0);
  const hasRevenue = chartData.some((item) => item.revenue > 0);
  const stageTotal = stageData.reduce((sum, item) => sum + item.count, 0);
  const sourceTotal = sourceData.reduce((sum, item) => sum + item.total, 0);
  const activeLeads = (data?.byStage?.New || 0) + (data?.byStage?.Contacted || 0) + (data?.byStage?.Qualified || 0) + (data?.byStage?.Proposal || 0) + (data?.byStage?.Negotiation || 0);
  const allEvents = events;

  return (
    <div className="premium-dashboard">
      <DashboardHeader user={user} period={period} onPeriodChange={setPeriod} onRefresh={refreshDashboard} refreshing={refreshing} today={today} />
      {error && <Alert>{error}</Alert>}

      <section className="dashboard-overview-block" aria-label="Key performance indicators">
        <header className="dashboard-section-title"><div><span className="section-eyebrow">BUSINESS OVERVIEW</span><h2>Performance at a glance</h2><p>Live records, tasks, and outcomes from your CRM workspace.</p></div><span className="data-live-pill"><i />Live workspace data</span></header>
        <div className="metric-grid">{metricCards.map((metric) => <MetricCard key={metric.label} {...metric} />)}</div>
      </section>

      <section className="dashboard-support-strip" aria-label="Additional workspace metrics">
        <Link to="/lead-pipeline" className="support-metric"><span className="support-metric-icon support-purple"><BriefcaseBusiness size={17} /></span><span><small>Open pipeline</small><strong>{fmtMoney(totals.pipelineValue || 0, { notation: 'compact', maximumFractionDigits: 1 })}</strong></span><span className="support-metric-note">{activeLeads} active leads</span></Link>
        <Link to="/lead-pipeline" className="support-metric"><span className="support-metric-icon support-blue"><Target size={17} /></span><span><small>Weighted forecast</small><strong>{fmtMoney(totals.weightedForecast || 0, { notation: 'compact', maximumFractionDigits: 1 })}</strong></span><span className="support-metric-note">Open lead opportunities</span></Link>
        <Link to="/contacts" className="support-metric"><span className="support-metric-icon support-green"><Activity size={17} /></span><span><small>Monthly recurring revenue</small><strong>{fmtMoney(totals.mrr || 0, { notation: 'compact', maximumFractionDigits: 1 })}</strong></span><span className="support-metric-note">Active customer records</span></Link>
        <Link to="/contacts" className="support-metric"><span className="support-metric-icon support-amber"><UsersRound size={17} /></span><span><small>Customer retention</small><strong>{totals.retentionRate == null ? '—' : `${totals.retentionRate}%`}</strong></span><span className="support-metric-note">Active and at-risk customers</span></Link>
      </section>

      <section className="dashboard-analytics-section" aria-label="CRM analytics">
        <header className="dashboard-section-title"><div><span className="section-eyebrow">ANALYTICS</span><h2>Trends and distribution</h2><p>Recorded activity over {period} months; stage and source mix reflect current lead records.</p></div><span className="analytics-period-badge"><CalendarDays size={14} />Last {period} months</span></header>
        <div className="dashboard-chart-grid">
          <ChartPanel eyebrow="ACQUISITION" title="Leads and contacts" description="New CRM records added per month.">
            {hasAcquisition ? <div className="dashboard-chart chart-acquisition"><ResponsiveContainer width="100%" height="100%"><LineChart data={chartData} margin={{ top: 12, right: 14, bottom: 4, left: 0 }}>
              <CartesianGrid stroke="var(--border)" strokeDasharray="4 5" vertical={false} />
              <XAxis dataKey="month" tickFormatter={(value) => monthLabel(value, period === 12)} tick={ChartAxis()} axisLine={false} tickLine={false} minTickGap={16} />
              <YAxis allowDecimals={false} width={38} tick={ChartAxis()} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={chartTooltipStyle} labelFormatter={(value) => monthLabel(value, true)} formatter={(value, name) => [value, name === 'leads' ? 'New leads' : 'New contacts']} />
              <Legend verticalAlign="top" align="right" height={32} />
              <Line type="monotone" dataKey="leads" name="Leads" stroke="var(--brand-500)" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} isAnimationActive={!reducedMotion} />
              <Line type="monotone" dataKey="contacts" name="Contacts" stroke="var(--info)" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} isAnimationActive={!reducedMotion} />
            </LineChart></ResponsiveContainer></div> : <EmptyChart>No leads or contacts were recorded in the selected months.</EmptyChart>}
          </ChartPanel>

          <ChartPanel eyebrow="PIPELINE" title="Lead status distribution" description="Current lead count by lifecycle stage." action={<Link className="text-action" to="/lead-pipeline">Open pipeline <ArrowUpRight size={14} /></Link>}>
            {stageTotal ? <div className="dashboard-chart chart-distribution"><ResponsiveContainer width="100%" height="100%"><BarChart data={stageData} layout="vertical" margin={{ top: 3, right: 18, bottom: 3, left: 0 }}>
              <CartesianGrid stroke="var(--border)" strokeDasharray="4 5" horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={ChartAxis()} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="stage" width={94} tick={ChartAxis()} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={chartTooltipStyle} formatter={(value) => [value, 'Leads']} />
              <Bar dataKey="count" name="Leads" radius={[0, 6, 6, 0]} maxBarSize={22} isAnimationActive={!reducedMotion}>{stageData.map((item) => <Cell key={item.stage} fill={item.fill} />)}</Bar>
            </BarChart></ResponsiveContainer></div> : <EmptyChart>Lead stage counts will appear after leads are added.</EmptyChart>}
          </ChartPanel>

          <ChartPanel eyebrow="LEAD SOURCES" title="Where leads come from" description="Source mix across current lead records.">
            {sourceTotal ? <div className="dashboard-chart chart-distribution"><ResponsiveContainer width="100%" height="100%"><BarChart data={sourceData} layout="vertical" margin={{ top: 3, right: 18, bottom: 3, left: 0 }}>
              <CartesianGrid stroke="var(--border)" strokeDasharray="4 5" horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={ChartAxis()} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="source" width={112} tick={ChartAxis()} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={chartTooltipStyle} formatter={(value, name, item) => [value, `Leads · ${item.payload.converted || 0} converted`]} />
              <Bar dataKey="total" name="Leads" fill="var(--info)" radius={[0, 6, 6, 0]} maxBarSize={22} isAnimationActive={!reducedMotion} />
            </BarChart></ResponsiveContainer></div> : <EmptyChart>Source distribution is unavailable until leads have source records.</EmptyChart>}
          </ChartPanel>

          <ChartPanel eyebrow="EXECUTION" title="Task completion" description="Tasks completed by completion date.">
            {hasCompletions ? <div className="dashboard-chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartData} margin={{ top: 12, right: 12, bottom: 4, left: 0 }}>
              <defs><linearGradient id="dashboardTaskFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--success)" stopOpacity={0.24} /><stop offset="100%" stopColor="var(--success)" stopOpacity={0.02} /></linearGradient></defs>
              <CartesianGrid stroke="var(--border)" strokeDasharray="4 5" vertical={false} />
              <XAxis dataKey="month" tickFormatter={(value) => monthLabel(value, period === 12)} tick={ChartAxis()} axisLine={false} tickLine={false} minTickGap={16} />
              <YAxis allowDecimals={false} width={38} tick={ChartAxis()} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={chartTooltipStyle} labelFormatter={(value) => monthLabel(value, true)} formatter={(value) => [value, 'Completed tasks']} />
              <Area type="monotone" dataKey="completed" name="Completed" stroke="var(--success)" strokeWidth={2.5} fill="url(#dashboardTaskFill)" activeDot={{ r: 5 }} isAnimationActive={!reducedMotion} />
            </AreaChart></ResponsiveContainer></div> : <EmptyChart>Task completion history will appear as tasks are completed.</EmptyChart>}
          </ChartPanel>

          <ChartPanel eyebrow="CLOSED REVENUE" title="Sales performance" description="Converted lead value by recorded conversion month; this is not an accounting ledger." className="chart-revenue-panel">
            {hasRevenue ? <div className="dashboard-chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartData} margin={{ top: 12, right: 14, bottom: 4, left: 0 }}>
              <defs><linearGradient id="dashboardRevenueFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--brand-500)" stopOpacity={0.24} /><stop offset="100%" stopColor="var(--brand-500)" stopOpacity={0.02} /></linearGradient></defs>
              <CartesianGrid stroke="var(--border)" strokeDasharray="4 5" vertical={false} />
              <XAxis dataKey="month" tickFormatter={(value) => monthLabel(value, period === 12)} tick={ChartAxis()} axisLine={false} tickLine={false} minTickGap={16} />
              <YAxis width={70} tickFormatter={(value) => fmtMoney(value, { notation: 'compact', maximumFractionDigits: 0 })} tick={ChartAxis()} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={chartTooltipStyle} labelFormatter={(value) => monthLabel(value, true)} formatter={(value, name) => [name === 'revenue' ? fmtMoney(value) : value, name === 'revenue' ? 'Closed revenue' : 'Converted leads']} />
              <Legend verticalAlign="top" align="right" height={30} />
              <Area type="monotone" dataKey="revenue" name="Revenue" stroke="var(--brand-500)" strokeWidth={2.5} fill="url(#dashboardRevenueFill)" activeDot={{ r: 5 }} isAnimationActive={!reducedMotion} />
            </AreaChart></ResponsiveContainer></div> : <EmptyChart>No converted lead revenue was recorded in the selected months.</EmptyChart>}
          </ChartPanel>
        </div>
      </section>

      <section className="dashboard-work-grid" aria-label="Activity and tasks">
        <ActivityTimeline events={allEvents} loading={refreshing} />
        <TaskOverview overview={data} loading={loading && !data} completingIds={completingIds} onComplete={completeTask} onCreate={() => navigate('/tasks?create=1')} />
      </section>

      <section className="dashboard-record-grid" aria-label="Recent CRM records">
        <RecentRecords type="leads" records={data?.recentLeads || []} loading={loading && !data} />
        <RecentRecords type="contacts" records={data?.recentContacts || data?.recentCustomers || []} loading={loading && !data} />
      </section>

      <section className="dashboard-panel dashboard-meetings-panel">
        <header className="section-header"><div><span className="section-eyebrow">SCHEDULE</span><h2>Upcoming meetings</h2><p>Meetings already recorded in your task calendar.</p></div><Link className="text-action" to="/tasks?view=calendar">Open calendar <ArrowRight size={14} /></Link></header>
        {data?.upcomingMeetings?.length ? <ul className="meeting-preview-list">{data.upcomingMeetings.map((meeting) => <li key={meeting._id}><span className="meeting-icon"><CalendarDays size={16} /></span><span className="meeting-copy"><strong>{meeting.title}</strong><small>{meeting.lead?.name || 'General meeting'}</small></span><time dateTime={meeting.dueDate}>{fmtDate(meeting.dueDate)}</time></li>)}</ul>
          : <EmptyState title="No upcoming meetings" icon={<CalendarDays size={19} />}>Create a meeting task and it will appear here.</EmptyState>}
      </section>
    </div>
  );
}
