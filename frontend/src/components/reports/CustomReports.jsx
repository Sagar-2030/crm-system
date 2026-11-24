import { useEffect, useMemo, useState } from 'react';
import { Download, Play, Save, Trash2 } from 'lucide-react';
import api, { errMsg } from '../../api.js';
import { Alert, Empty } from '../ui.jsx';
import { useToast } from '../../ToastContext.jsx';
import './CustomReports.css';

const entityFields = {
  leads: ['name', 'organization', 'email', 'source', 'stage', 'dealValue', 'probability', 'expectedCloseDate', 'createdAt', 'assignedTo'],
  contacts: ['name', 'organization', 'email', 'category', 'status', 'lifetimeValue', 'monthlyRecurringRevenue', 'createdAt', 'assignedTo'],
  deals: ['title', 'amount', 'currency', 'probability', 'status', 'expectedCloseDate', 'createdAt', 'owner'],
  tasks: ['title', 'type', 'dueDate', 'priority', 'status', 'estimatedDuration', 'actualDuration', 'createdAt', 'assignedTo'],
};
const title = (s) => s.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
const userTimezone = () => localStorage.getItem('crm_timezone') || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const blank = { entity: 'leads', columns: ['name', 'stage', 'source', 'createdAt'], filters: [], sort: { field: 'createdAt', direction: 'desc' }, groupBy: '', sumBy: '' };
const csvCell = (value) => {
  const raw = value == null ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};

export default function CustomReports() {
  const toast = useToast();
  const [reports, setReports] = useState([]);
  const [reportId, setReportId] = useState('');
  const [name, setName] = useState('');
  const [config, setConfig] = useState(blank);
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fields = useMemo(() => entityFields[config.entity], [config.entity]);

  const loadSaved = async () => {
    try { const { data: result } = await api.get('/reports/saved'); setReports(result.reports || []); }
    catch (e) { setError(errMsg(e)); }
  };
  useEffect(() => { loadSaved(); }, []);

  const updateConfig = (key, value) => setConfig((current) => ({ ...current, [key]: value }));
  const run = async (nextPage = 1, configuration = config) => {
    setBusy(true); setError('');
    try { const { data: result } = await api.post('/reports/preview', { configuration, page: nextPage, limit: 50, timezone: userTimezone() }); setData(result); setPage(nextPage); }
    catch (e) { setError(errMsg(e)); }
    finally { setBusy(false); }
  };
  const chooseReport = (id) => {
    setReportId(id);
    const report = reports.find((item) => item._id === id);
    if (report) { setName(report.name); setConfig(report.configuration); setData(null); setPage(1); }
  };
  const save = async () => {
    setBusy(true); setError('');
    try {
      const body = { name, configuration: config };
      const { data: result } = reportId ? await api.patch(`/reports/saved/${reportId}`, body) : await api.post('/reports/saved', body);
      setReportId(result.report._id); toast('Report saved'); await loadSaved();
    } catch (e) { setError(errMsg(e)); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!reportId || !window.confirm('Delete this saved report?')) return;
    try { await api.delete(`/reports/saved/${reportId}`); setReportId(''); setName(''); setConfig(blank); setData(null); await loadSaved(); toast('Saved report deleted'); }
    catch (e) { setError(errMsg(e)); }
  };
  const exportCsv = async () => {
    if (!data?.total) return;
    setBusy(true);
    try {
      const all = [];
      const limit = 100;
      const exportCap = 5000;
      const count = Math.min(data.total, exportCap);
      for (let current = 1; current <= Math.ceil(count / limit); current += 1) {
        const result = await api.post('/reports/preview', { configuration: config, page: current, limit, timezone: userTimezone() });
        all.push(...result.data.rows);
      }
      const csv = [data.columns.map((field) => csvCell(title(field))).join(','), ...all.map((row) => data.columns.map((field) => csvCell(row[field])).join(','))].join('\r\n');
      const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a'); link.href = url; link.download = `${(name || config.entity).toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`; link.click(); URL.revokeObjectURL(url);
      if (data.total > exportCap) toast('Exported the first 5,000 rows. Narrow filters to export fewer records.', 'warning');
    } catch (e) { setError(errMsg(e)); }
    finally { setBusy(false); }
  };

  return <section className="custom-reports card">
    <header className="custom-reports-head"><div><span className="section-eyebrow">REPORT BUILDER</span><h2>Custom reports</h2><p>Build reports from supported CRM records. Saved reports are private to your account.</p></div><div className="custom-saved-select"><label htmlFor="saved-report">Saved reports</label><select id="saved-report" value={reportId} onChange={(e) => chooseReport(e.target.value)}><option value="">New report</option>{reports.map((report) => <option key={report._id} value={report._id}>{report.name}</option>)}</select></div></header>
    <Alert>{error}</Alert>
    <div className="custom-report-builder">
      <label>Report name<input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="e.g. Qualified leads this quarter" /></label>
      <label>Record type<select value={config.entity} onChange={(e) => { const entity = e.target.value; setConfig({ ...blank, entity, columns: entityFields[entity].slice(0, 4), sort: { field: 'createdAt', direction: 'desc' } }); setData(null); setReportId(''); }}><option value="leads">Leads</option><option value="contacts">Contacts</option><option value="deals">Deals</option><option value="tasks">Tasks</option></select></label>
      <label>Sort by<select value={config.sort.field || ''} onChange={(e) => updateConfig('sort', { ...config.sort, field: e.target.value })}>{fields.map((field) => <option key={field} value={field}>{title(field)}</option>)}</select></label>
      <label>Direction<select value={config.sort.direction} onChange={(e) => updateConfig('sort', { ...config.sort, direction: e.target.value })}><option value="desc">Descending</option><option value="asc">Ascending</option></select></label>
      <label>Group by<select value={config.groupBy || ''} onChange={(e) => setConfig((current) => ({ ...current, groupBy: e.target.value, sumBy: '' }))}><option value="">No grouping</option>{fields.map((field) => <option key={field} value={field}>{title(field)}</option>)}</select></label>
      <label>Optional sum<select value={config.sumBy || ''} disabled={!config.groupBy} onChange={(e) => updateConfig('sumBy', e.target.value)}><option value="">Count records only</option>{fields.filter((field) => ['dealValue', 'probability', 'lifetimeValue', 'monthlyRecurringRevenue', 'amount', 'estimatedDuration', 'actualDuration'].includes(field) && field !== config.groupBy).map((field) => <option key={field} value={field}>Sum {title(field)}</option>)}</select></label>
    </div>
    <div className="custom-report-columns"><strong>Fields</strong><div>{fields.map((field) => <label key={field}><input type="checkbox" checked={config.columns.includes(field)} onChange={(e) => updateConfig('columns', e.target.checked ? [...config.columns, field] : config.columns.filter((item) => item !== field))} />{title(field)}</label>)}</div></div>
    <div className="custom-report-filter"><strong>Filter</strong><select aria-label="Filter field" value={config.filters[0]?.field || ''} onChange={(e) => updateConfig('filters', e.target.value ? [{ field: e.target.value, operator: config.filters[0]?.operator || 'equals', value: config.filters[0]?.value || '' }] : [])}><option value="">No filter</option>{fields.map((field) => <option key={field} value={field}>{title(field)}</option>)}</select>{config.filters[0] && <><select aria-label="Filter operator" value={config.filters[0].operator} onChange={(e) => updateConfig('filters', [{ ...config.filters[0], operator: e.target.value }])}><option value="equals">Equals</option><option value="contains">Contains</option><option value="gte">On or after / at least</option><option value="lte">On or before / at most</option></select><input aria-label="Filter value" value={config.filters[0].value} onChange={(e) => updateConfig('filters', [{ ...config.filters[0], value: e.target.value }])} placeholder="Filter value" />{['createdAt', 'expectedCloseDate', 'dueDate'].includes(config.filters[0].field) && <small>Use YYYY-MM-DD for dates.</small>}</>}</div>
    <div className="custom-report-actions"><button className="btn" type="button" onClick={() => run(1)} disabled={busy}><Play size={15} />Run report</button><button className="btn" type="button" onClick={save} disabled={busy || !name.trim()}><Save size={15} />{reportId ? 'Update saved report' : 'Save report'}</button>{reportId && <button className="btn danger" type="button" onClick={remove}><Trash2 size={15} />Delete</button>}{data?.total > 0 && <button className="btn" type="button" onClick={exportCsv} disabled={busy}><Download size={15} />Export CSV</button>}</div>
    {busy && !data ? <p role="status">Loading report…</p> : data ? <div className="custom-report-results"><div className="custom-report-result-head"><h3>{name || title(config.entity)}</h3><span>{data.grouped ? `${data.total.toLocaleString()} groups · ${data.matchedRecords.toLocaleString()} records` : `${data.total.toLocaleString()} records`}</span></div>{data.rows.length ? <div className="table-wrap"><table><thead><tr>{data.columns.map((field) => <th key={field}>{title(field)}</th>)}</tr></thead><tbody>{data.rows.map((row, index) => <tr key={index}>{data.columns.map((field) => <td key={field}>{row[field] == null ? '—' : String(row[field])}</td>)}</tr>)}</tbody></table></div> : <Empty>No records match this report.</Empty>}<div className="custom-report-pager"><span>Page {data.page} of {Math.max(1, data.pages)}</span><button type="button" className="btn" onClick={() => run(page - 1)} disabled={busy || page <= 1}>Previous</button><button type="button" className="btn" onClick={() => run(page + 1)} disabled={busy || page >= data.pages}>Next</button></div></div> : <Empty>Choose fields and run the report to preview results.</Empty>}
  </section>;
}
