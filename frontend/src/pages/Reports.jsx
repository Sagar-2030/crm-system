import { useCallback, useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, CartesianGrid, LineChart, Line } from 'recharts';
import api, { errMsg, fmtMoney, SOURCES, STAGES } from '../api.js';
import { Alert, Empty } from '../components/ui.jsx';
import DealAnalytics from '../components/reports/DealAnalytics.jsx';
import CustomReports from '../components/reports/CustomReports.jsx';

export default function Reports() {
  const [range, setRange] = useState({ from: '', to: '', ownerId: '', source: '', leadStage: '', dealStatus: '', dealStageId: '', activityType: '' });
  const [preset, setPreset] = useState('all');
  const [users, setUsers] = useState([]);
  const [dealStages, setDealStages] = useState([]);
  const [overview, setOverview] = useState(null);
  const [summary, setSummary] = useState(null);
  const [team, setTeam] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api.get('/users', { params: { active: 'true' } }), api.get('/pipelines')]).then(([usersResult, pipelineResult]) => {
      setUsers(usersResult.data.users || []);
      setDealStages((pipelineResult.data.pipelines || []).flatMap((pipeline) => pipeline.stages || []));
    }).catch(() => {});
  }, []);

  const applyPreset = (value) => {
    setPreset(value);
    if (value === 'custom') return;
    if (value === 'all') { setRange((current) => ({ ...current, from: '', to: '' })); return; }
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (value === '7' || value === '30' || value === '90') start.setDate(start.getDate() - (Number(value) - 1));
    else if (value === 'month') start.setDate(1);
    else if (value === 'previousMonth') { start.setMonth(start.getMonth() - 1, 1); end.setDate(0); }
    else if (value === 'quarter') { start.setMonth(Math.floor(start.getMonth() / 3) * 3, 1); }
    else if (value === 'year') { start.setMonth(0, 1); }
    const asDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    setRange((current) => ({ ...current, from: asDate(start), to: asDate(end) }));
  };

  const exportTeam = () => {
    const columns = ['name', 'role', 'department', 'jobTitle', 'leads', 'converted', 'revenue', 'ownedDeals', 'wonDeals', 'lostDeals', 'dealValueByCurrency', 'monthlySalesTarget', 'targetAttainment', 'tasks', 'tasksCompleted', 'overdueTasks', 'activities'];
    const cell = (value) => { const text = String(value ?? ''); const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text; return `"${safe.replace(/"/g, '""')}"`; };
    const csv = [columns.map(cell).join(','), ...team.map((member) => columns.map((key) => cell(key === 'dealValueByCurrency' ? (member.dealValues || []).map((item) => `${item.currency} ${item.value}`).join(' | ') : member[key])).join(','))].join('\r\n');
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `sales-performance-${new Date().toISOString().slice(0, 10)}.csv`; link.click(); URL.revokeObjectURL(url);
  };

  const load = useCallback(async () => {
    const params = Object.fromEntries(Object.entries(range).filter(([, v]) => v));
    params.timezone = localStorage.getItem('crm_timezone') || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    if (params.ownerId) { params.assignedTo = params.ownerId; }
    delete params.ownerId; delete params.dealStatus;
    try {
      const [o, s, t] = await Promise.all([api.get('/reports/overview', { params }), api.get('/reports/summary', { params: { ...params, ownerId: range.ownerId } }), api.get('/reports/team', { params: { ...params, ownerId: range.ownerId } })]);
      setOverview(o.data);
      setSummary(s.data);
      setTeam(t.data.team);
      setError('');
    } catch (e) {
      setError(errMsg(e));
    }
  }, [range]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div>
      <div className="page-head">
        <h2>Reports</h2>
        <div className="lead-actions"><button className="btn" type="button" onClick={() => window.print()}>Print / Save PDF</button><button className="btn" type="button" onClick={exportTeam}>Export team CSV</button></div>
      </div>
      <div className="card toolbar">
        <label className="field inline"><span>Date range</span><select value={preset} onChange={(e) => applyPreset(e.target.value)}><option value="all">All time</option><option value="today">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="month">This month</option><option value="previousMonth">Previous month</option><option value="quarter">This quarter</option><option value="year">This year</option><option value="custom">Custom</option></select></label>
        <label className="field inline">
          <span>From</span>
          <input type="date" value={range.from} onChange={(e) => { setPreset('custom'); setRange({ ...range, from: e.target.value }); }} />
        </label>
        <label className="field inline">
          <span>To</span>
          <input type="date" value={range.to} onChange={(e) => { setPreset('custom'); setRange({ ...range, to: e.target.value }); }} />
        </label>
        <label className="field inline"><span>Sales owner</span><select value={range.ownerId} onChange={(e) => setRange({ ...range, ownerId: e.target.value })}><option value="">All owners</option>{users.map((user) => <option key={user._id} value={user._id}>{user.name}</option>)}</select></label>
        <label className="field inline"><span>Lead source</span><select value={range.source} onChange={(e) => setRange({ ...range, source: e.target.value })}><option value="">All sources</option>{SOURCES.map((source) => <option key={source}>{source}</option>)}</select></label>
        <label className="field inline"><span>Lead status</span><select value={range.leadStage} onChange={(e) => setRange({ ...range, leadStage: e.target.value })}><option value="">All stages</option>{STAGES.map((stage) => <option key={stage}>{stage}</option>)}</select></label>
        <label className="field inline"><span>Deal status</span><select value={range.dealStatus} onChange={(e) => setRange({ ...range, dealStatus: e.target.value })}><option value="">All statuses</option>{['Open', 'Won', 'Lost'].map((status) => <option key={status}>{status}</option>)}</select></label>
        <label className="field inline"><span>Deal stage</span><select value={range.dealStageId} onChange={(e) => setRange({ ...range, dealStageId: e.target.value })}><option value="">All stages</option>{dealStages.map((stage) => <option key={stage._id} value={stage._id}>{stage.name}</option>)}</select></label>
        <label className="field inline"><span>Activity type</span><select value={range.activityType} onChange={(e) => setRange({ ...range, activityType: e.target.value })}><option value="">All activities</option>{['call', 'meeting', 'email', 'note', 'stage_change', 'assignment', 'created'].map((type) => <option key={type} value={type}>{type.replace('_', ' ')}</option>)}</select></label>
        <button className="btn" onClick={() => { setPreset('all'); setRange({ from: '', to: '', ownerId: '', source: '', leadStage: '', dealStatus: '', dealStageId: '', activityType: '' }); }}>
          Clear
        </button>
      </div>
      <Alert>{error}</Alert>
      {summary && <section className="report-executive-summary" aria-label="Executive analytics summary">
        <div className="report-summary-cards">
          {[
            ['Contacts', summary.crm.contacts], ['Leads created', summary.crm.leads], ['Qualified leads', summary.crm.qualifiedLeads], ['Active deals', summary.crm.activeDeals], ['Won deals', summary.crm.wonDeals], ['Lost deals', summary.crm.lostDeals],
            ['Tasks', summary.tasks.total], ['Completed tasks', summary.tasks.completed], ['Pending tasks', summary.tasks.pending], ['Overdue tasks', summary.tasks.overdue], ['Upcoming meetings', summary.tasks.upcomingMeetings], ['Activities logged', summary.activities.logged],
          ].map(([label, value]) => <article className="card report-summary-card" key={label}><span>{label}</span><strong>{Number(value || 0).toLocaleString()}</strong></article>)}
          <article className="card report-summary-card"><span>Lead conversion rate</span><strong>{summary.crm.leadConversionRate == null ? '—' : `${summary.crm.leadConversionRate}%`}</strong><small>Converted leads ÷ leads created in range</small></article>
          <article className="card report-summary-card"><span>Deal win rate</span><strong>{summary.crm.dealWinRate == null ? '—' : `${summary.crm.dealWinRate}%`}</strong><small>Won ÷ (Won + Lost)</small></article>
          <article className="card report-summary-card"><span>Task completion rate</span><strong>{summary.tasks.taskCompletionRate == null ? '—' : `${summary.tasks.taskCompletionRate}%`}</strong><small>Completed ÷ non-cancelled tasks</small></article>
        </div>
        <div className="report-value-metrics"><article className="card"><strong>Actual Won revenue</strong><p>{summary.pipeline.wonRevenue.length ? summary.pipeline.wonRevenue.map((item) => `${fmtMoney(item.value, { currency: item.currency })} ${item.currency}`).join(' · ') : 'No Won revenue in range'}</p><small>Grouped by won date and currency</small></article><article className="card"><strong>Open pipeline and weighted forecast</strong><p>{summary.pipeline.open.length ? summary.pipeline.open.map((item) => `${item.currency}: ${fmtMoney(item.value, { currency: item.currency })} open · ${fmtMoney(item.weightedValue, { currency: item.currency })} weighted`).join(' · ') : 'No open deals in range'}</p><small>Weighted value = amount × recorded probability ÷ 100</small></article><article className="card"><strong>Average sales cycle</strong><p>{summary.averageSalesCycleDays.length ? summary.averageSalesCycleDays.map((item) => `${item.days} days (${item.currency}, ${item.count} Won deals)`).join(' · ') : 'Not enough Won deal dates'}</p><small>Average created-to-won duration</small></article></div>
      </section>}
      <DealAnalytics range={range} onDealStageChange={(dealStageId) => setRange((current) => ({ ...current, dealStageId }))} />

      {overview && (
        <>
          <div className="grid-2">
            <div className="card">
              <h3>Lead sources and conversions</h3>
              {overview.bySource.length === 0 ? (
                <Empty>No leads in this range.</Empty>
              ) : (
                <div style={{ height: 280 }}>
                  <ResponsiveContainer>
                    <BarChart data={overview.bySource}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="source" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="total" name="Leads" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="converted" name="Converted" fill="#16a34a" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
            <div className="card">
              <h3>Source detail</h3>
              <table>
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>Leads</th>
                    <th>Converted</th>
                    <th>Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.bySource.map((r) => (
                    <tr key={r.source}>
                      <td>{r.source}</td>
                      <td>{r.total}</td>
                      <td>{r.converted}</td>
                      <td>{r.conversionRate}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
              <h3>Lead conversion revenue by employee</h3>
            {team.length === 0 ? <Empty>No team sales data.</Empty> : <div style={{ height: 280 }}><ResponsiveContainer><BarChart data={team}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 10 }} /><YAxis /><Tooltip formatter={(value) => fmtMoney(value)} /><Legend /><Bar dataKey="revenue" name="Won revenue" fill="#16a37a" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>}
          </div>

          <div className="card">
            <h3>Leads created per month</h3>
            {overview.monthly.length === 0 ? (
              <Empty>No data.</Empty>
            ) : (
              <div style={{ height: 260 }}>
                <ResponsiveContainer>
                  <BarChart data={overview.monthly}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="month" />
                    <YAxis allowDecimals={false} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="created" name="Created" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="converted" name="Converted" fill="#16a34a" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
          <div className="grid-2">
            <div className="card"><h3>Customer growth</h3>{overview.customersMonthly?.length ? <div style={{ height: 260 }}><ResponsiveContainer><LineChart data={overview.customersMonthly}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="month" /><YAxis allowDecimals={false} /><Tooltip /><Line dataKey="customers" name="New customers" stroke="#4f46e5" strokeWidth={2.5} /></LineChart></ResponsiveContainer></div> : <Empty>No customer growth data in this range.</Empty>}</div>
            <div className="card"><h3>Monthly booked revenue</h3>{overview.revenueMonthly?.length ? <div style={{ height: 260 }}><ResponsiveContainer><BarChart data={overview.revenueMonthly}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="month" /><YAxis /><Tooltip formatter={(value) => fmtMoney(value)} /><Bar dataKey="revenue" name="Booked revenue" fill="#16a37a" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div> : <Empty>Revenue trends begin when a lead is converted.</Empty>}</div>
          </div>
          <div className="card"><h3>Lead opportunity value by stage</h3>{overview.dealByStage?.length ? <div style={{ height: 260 }}><ResponsiveContainer><BarChart data={overview.dealByStage}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="stage" /><YAxis /><Tooltip formatter={(value) => fmtMoney(value)} /><Bar dataKey="value" name="Lead opportunity value" fill="#5b55df" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div> : <Empty>No lead opportunity data.</Empty>}</div>
        </>
      )}

      <div className="card table-wrap">
        <h3>Team activity</h3>
        {team.length === 0 ? (
          <Empty>No team members.</Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Member</th>
                <th>Leads</th>
                <th>Converted</th>
                <th>Revenue booked</th>
                <th>Owned deals</th>
                <th>Won deals</th>
                <th>Lost deals</th>
                <th>Deal value by currency</th>
                <th>Overdue tasks</th>
                <th>Target attainment</th>
                <th>Tasks</th>
                <th>Tasks completed</th>
                <th>Activities logged</th>
              </tr>
            </thead>
            <tbody>
              {team.map((m) => (
                <tr key={m.userId}>
                  <td>{m.name}</td>
                  <td>{m.leads}</td>
                  <td>{m.converted}</td>
                  <td>{fmtMoney(m.revenue)}</td>
                  <td>{m.ownedDeals}</td>
                  <td>{m.wonDeals}</td>
                  <td>{m.lostDeals}</td>
                  <td>{m.dealValues.length ? m.dealValues.map((item) => `${item.currency} ${fmtMoney(item.value, { currency: item.currency })}`).join(' · ') : '—'}</td>
                  <td>{m.overdueTasks}</td>
                  <td>{m.targetAttainment == null ? 'No target' : `${m.targetAttainment}%`}</td>
                  <td>{m.tasks}</td>
                  <td>{m.tasksCompleted}</td>
                  <td>{m.activities}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <CustomReports />
    </div>
  );
}
