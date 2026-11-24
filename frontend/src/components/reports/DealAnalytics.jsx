import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import api, { errMsg, fmtDate, fmtMoney } from '../../api.js';
import { Alert, Empty } from '../ui.jsx';

const valueFor = (items, currency) => Number(items?.find((item) => item.currency === currency)?.amount || 0);
const chartTooltip = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--text)' };

export default function DealAnalytics({ range, onDealStageChange }) {
  const [data, setData] = useState(null);
  const [pipelineId, setPipelineId] = useState('');
  const [currency, setCurrency] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const params = { ...Object.fromEntries(Object.entries(range).filter(([key, value]) => value && !['leadStage', 'dealStatus', 'dealStageId'].includes(key))), ...(range.dealStatus ? { status: range.dealStatus } : {}), ...(pipelineId ? { pipelineId } : {}), ...(range.dealStageId ? { stageId: range.dealStageId } : {}) };
        const { data: result } = await api.get('/deals/analytics', { params });
        if (active) { setData(result); setError(''); }
      } catch (requestError) { if (active) setError(errMsg(requestError)); }
      finally { if (active) setLoading(false); }
    };
    load();
    return () => { active = false; };
  }, [range, pipelineId]);

  const currencies = data?.currencies || [];
  const chosenCurrency = currency && currencies.some((item) => item.currency === currency) ? currency : currencies[0]?.currency || 'USD';
  const totals = currencies.find((item) => item.currency === chosenCurrency) || {};
  const stageRows = useMemo(() => (data?.byStage || []).map((stage) => ({ stage: stage.stage, count: stage.count, value: valueFor(stage.values, chosenCurrency), fill: stage.outcome === 'won' ? 'var(--success)' : stage.outcome === 'lost' ? 'var(--danger)' : 'var(--brand-500)' })), [data, chosenCurrency]);
  const closingRows = useMemo(() => (data?.expectedClosing || []).filter((item) => item.currency === chosenCurrency).map((item) => ({ ...item, monthLabel: new Date(`${item.month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'short', year: '2-digit' }) })), [data, chosenCurrency]);
  const resultRows = [
    { name: 'Won', count: data?.outcomes?.wonCount || 0, value: valueFor(data?.outcomes?.wonValues, chosenCurrency), fill: 'var(--success)' },
    { name: 'Lost', count: data?.outcomes?.lostCount || 0, value: valueFor(data?.outcomes?.lostValues, chosenCurrency), fill: 'var(--danger)' },
  ];
  const ownerRows = (data?.byOwner || []).map((owner) => ({ ...owner, weighted: valueFor(owner.weightedOpenValues, chosenCurrency), wonValue: valueFor(owner.wonValues, chosenCurrency) }));

  return <section className="deal-analytics" aria-labelledby="deal-analytics-title">
    <header className="deal-analytics-heading"><div><span className="section-eyebrow">OPPORTUNITY PERFORMANCE</span><h2 id="deal-analytics-title">Deal forecasting and analytics</h2><p>The report date range filters deals by expected close date; executive revenue KPIs use the Won date.</p></div><div className="deal-analytics-filters"><label><span>Pipeline</span><select value={pipelineId} onChange={(event) => { setPipelineId(event.target.value); onDealStageChange?.(''); }}><option value="">All pipelines</option>{(data?.pipelines || []).map((pipeline) => <option key={pipeline._id} value={pipeline._id}>{pipeline.name}</option>)}</select></label><label><span>Currency</span><select value={chosenCurrency} onChange={(event) => setCurrency(event.target.value)}>{[...new Set(currencies.map((item) => item.currency))].map((code) => <option key={code} value={code}>{code}</option>)}{!currencies.length && <option value="USD">USD</option>}</select></label></div></header>
    <Alert>{error}</Alert>
    {loading && !data ? <div className="card deal-analytics-empty">Loading deal reports…</div> : !currencies.length ? <div className="card deal-analytics-empty"><Empty>No deals match this pipeline and expected close date range.</Empty></div> : <>
      <div className="deal-forecast-metrics">
        <article className="card"><small>Total deal value</small><strong>{fmtMoney(totals.totalValue, { currency: chosenCurrency })}</strong><span>Open and closed deals in scope</span></article>
        <article className="card"><small>Open pipeline value</small><strong>{fmtMoney(totals.openValue, { currency: chosenCurrency })}</strong><span>{data?.outcomes?.openCount || 0} open deals</span></article>
        <article className="card"><small>Weighted open forecast</small><strong>{fmtMoney(totals.weightedOpenValue, { currency: chosenCurrency })}</strong><span>Open amount × probability</span></article>
        <article className="card"><small>Won revenue</small><strong>{fmtMoney(totals.wonValue, { currency: chosenCurrency })}</strong><span>{data?.outcomes?.wonCount || 0} deals marked Won</span></article>
        <article className="card"><small>Lost value</small><strong>{fmtMoney(totals.lostValue, { currency: chosenCurrency })}</strong><span>{data?.outcomes?.lostCount || 0} deals marked Lost</span></article>
      </div>
      <div className="deal-analytics-chart-grid">
        <article className="card deal-analytics-panel"><div className="deal-analytics-panel-heading"><div><h3>Value by stage</h3><p>Current deal amount in {chosenCurrency}, grouped by stage.</p></div></div>{stageRows.some((item) => item.value > 0 || item.count > 0) ? <div className="deal-analytics-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={stageRows} margin={{ top: 10, right: 16, bottom: 2, left: 0 }}><CartesianGrid stroke="var(--border)" strokeDasharray="4 5" vertical={false}/><XAxis dataKey="stage" tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={false} tickLine={false}/><YAxis tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={false} tickLine={false}/><Tooltip contentStyle={chartTooltip} formatter={(value, name, item) => name === 'value' ? [fmtMoney(value, { currency: chosenCurrency }), `${item.payload.count} deals`] : [value, 'Deals']}/><Bar dataKey="value" name="Deal value" radius={[5, 5, 0, 0]}>{stageRows.map((item) => <Cell key={item.stage} fill={item.fill}/>)}</Bar></BarChart></ResponsiveContainer></div> : <Empty>No stage totals to chart.</Empty>}</article>
        <article className="card deal-analytics-panel"><div className="deal-analytics-panel-heading"><div><h3>Won and lost outcomes</h3><p>Counts and recorded amounts for deals in scope.</p></div><span className="deal-win-rate">{data?.outcomes?.winRate == null ? '—' : `${data.outcomes.winRate}%`}<small>win rate</small></span></div>{data?.outcomes?.wonCount || data?.outcomes?.lostCount ? <div className="deal-analytics-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={resultRows} margin={{ top: 12, right: 20, bottom: 3, left: 0 }}><CartesianGrid stroke="var(--border)" strokeDasharray="4 5" vertical={false}/><XAxis dataKey="name" tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={false} tickLine={false}/><YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={false} tickLine={false}/><Tooltip contentStyle={chartTooltip} formatter={(value) => [value, 'Deals']}/><Bar dataKey="count" name="Deals" radius={[5, 5, 0, 0]}>{resultRows.map((item) => <Cell key={item.name} fill={item.fill}/>)}</Bar></BarChart></ResponsiveContainer></div> : <Empty>No Won or Lost deals in scope.</Empty>}</article>
        <article className="card deal-analytics-panel"><div className="deal-analytics-panel-heading"><div><h3>Expected closing forecast</h3><p>Open deal value and weighted value by month.</p></div></div>{closingRows.length ? <div className="deal-analytics-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={closingRows} margin={{ top: 12, right: 20, bottom: 2, left: 0 }}><CartesianGrid stroke="var(--border)" strokeDasharray="4 5" vertical={false}/><XAxis dataKey="monthLabel" tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={false} tickLine={false}/><YAxis tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={false} tickLine={false}/><Tooltip contentStyle={chartTooltip} formatter={(value, name) => [fmtMoney(value, { currency: chosenCurrency }), name === 'value' ? 'Open value' : 'Weighted forecast']}/><Line dataKey="value" name="Open value" stroke="var(--info)" strokeWidth={2.5} dot={{ r: 3 }}/><Line dataKey="weightedValue" name="Weighted forecast" stroke="var(--brand-500)" strokeWidth={2.5} dot={{ r: 3 }}/></LineChart></ResponsiveContainer></div> : <Empty>No expected close dates are recorded for open deals in this range.</Empty>}</article>
        <article className="card deal-analytics-panel deal-owner-panel"><div className="deal-analytics-panel-heading"><div><h3>Sales performance by owner</h3><p>Won revenue and open weighted value in {chosenCurrency}.</p></div></div>{ownerRows.length ? <div className="table-wrap"><table><thead><tr><th>Owner</th><th>Deals</th><th>Open</th><th>Won</th><th>Lost</th><th>Win rate</th><th>Weighted open</th><th>Won revenue</th></tr></thead><tbody>{ownerRows.map((owner) => <tr key={owner.ownerId || 'unassigned'}><td>{owner.owner}</td><td>{owner.deals}</td><td>{owner.open}</td><td>{owner.won}</td><td>{owner.lost}</td><td>{owner.winRate == null ? '—' : `${owner.winRate}%`}</td><td>{fmtMoney(owner.weighted, { currency: chosenCurrency })}</td><td>{fmtMoney(owner.wonValue, { currency: chosenCurrency })}</td></tr>)}</tbody></table></div> : <Empty>No owner records in this range.</Empty>}</article>
      </div>
      <article className="card deal-analytics-panel deal-closing-soon"><div className="deal-analytics-panel-heading"><div><h3>Closing in the next 30 days</h3><p>{data.closingSoonCount || 0} open deals; amounts are shown in their recorded currencies.</p></div></div>{data.closingSoon?.length ? <div className="table-wrap"><table><thead><tr><th>Deal</th><th>Contact</th><th>Owner</th><th>Stage</th><th>Expected close</th><th>Value</th></tr></thead><tbody>{data.closingSoon.map((deal) => <tr key={deal._id}><td>{deal.title}</td><td>{deal.contact?.name || '—'}</td><td>{deal.owner?.name || 'Unassigned'}</td><td>{deal.stage?.name || '—'}</td><td>{fmtDate(deal.expectedCloseDate)}</td><td>{fmtMoney(deal.amount, { currency: deal.currency || 'USD' })}</td></tr>)}</tbody></table></div> : <Empty>No open deals are expected to close in the next 30 days.</Empty>}</article>
      <p className="deal-analytics-footnote">Currency totals remain separate. Average deal size: {(data?.outcomes?.averageDealSize || []).map((item) => `${fmtMoney(item.amount, { currency: item.currency })} (${item.count} deals)`).join(' · ') || 'no deals'}; average Won deal size: {(data?.outcomes?.averageWonDealSize || []).map((item) => fmtMoney(item.amount, { currency: item.currency })).join(' · ') || 'no Won deals'}. Average sales cycle: {(data?.outcomes?.averageSalesCycleDays || []).map((item) => `${item.days} days (${item.currency}, ${item.count} deals)`).join(' · ') || 'not enough Won deal dates'}.</p>
    </>}
  </section>;
}
