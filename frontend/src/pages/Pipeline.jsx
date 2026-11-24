import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LayoutGrid, List } from 'lucide-react';
import api, { errMsg, fmtDate, fmtMoney, STAGES } from '../api.js';
import { Alert } from '../components/ui.jsx';
import { useToast } from '../ToastContext.jsx';
import { useAuth } from '../AuthContext.jsx';

export default function Pipeline() {
  const { canWrite } = useAuth();
  const [leads, setLeads] = useState([]);
  const [error, setError] = useState('');
  const [dragId, setDragId] = useState(null);
  const [overStage, setOverStage] = useState(null);
  const [view, setView] = useState('board');
  const toast = useToast();

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/leads/board');
      setLeads(data.leads);
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const move = async (id, stage) => {
    const lead = leads.find((l) => l._id === id);
    if (!lead || lead.stage === stage) return;
    const previous = leads;
    // Optimistic update, rolled back if the API rejects the change
    setLeads(leads.map((l) => (l._id === id ? { ...l, stage } : l)));
    try {
      await api.patch(`/leads/${id}/stage`, { stage });
      setError('');
      toast('Opportunity stage updated');
    } catch (e) {
      setLeads(previous);
      setError(errMsg(e));
    }
  };

  return (
    <div>
      <div className="page-head">
        <div><h2>Sales pipeline</h2><p className="muted">Track opportunity value and move leads through each stage.</p></div>
        <div className="pipeline-page-actions"><div className="view-switch" role="group" aria-label="Pipeline view"><button type="button" className={view === 'board' ? 'active' : ''} onClick={() => setView('board')} aria-pressed={view === 'board'}><LayoutGrid size={15} /> Board</button><button type="button" className={view === 'table' ? 'active' : ''} onClick={() => setView('table')} aria-pressed={view === 'table'}><List size={15} /> Table</button></div><span className="muted">{view === 'board' ? (canWrite ? 'Drag cards or change a stage from its menu.' : 'Read-only pipeline view.') : `${leads.length} opportunities`}</span></div>
      </div>
      <div className="pipeline-overview-strip">{STAGES.map((stage) => { const rows = leads.filter((lead) => lead.stage === stage); const value = rows.reduce((sum, lead) => sum + (Number(lead.dealValue) || 0), 0); return <div key={stage} className="pipeline-overview-item"><span className={`stage-indicator stage-indicator-${stage.toLowerCase()}`} /><span>{stage}</span><strong>{rows.length}</strong><small>{fmtMoney(value, { notation: 'compact', maximumFractionDigits: 1 })}</small></div>; })}</div>
      <Alert>{error}</Alert>
      {view === 'table' ? <div className="card table-wrap pipeline-table-wrap"><table><thead><tr><th>Opportunity</th><th>Organization</th><th>Owner</th><th>Stage</th><th>Value</th><th>Probability</th><th>Expected close</th></tr></thead><tbody>{leads.map((lead) => <tr key={lead._id}><td><Link to={`/leads/${lead._id}`}><strong>{lead.name}</strong></Link><div className="muted small">{lead.email || 'No email'}</div></td><td>{lead.organization || '—'}</td><td>{lead.assignedTo?.name || 'Unassigned'}</td><td>{canWrite ? <select value={lead.stage} onChange={(event) => move(lead._id, event.target.value)} aria-label={`Stage for ${lead.name}`}>{STAGES.map((stage) => <option key={stage}>{stage}</option>)}</select> : <span>{lead.stage}</span>}</td><td><strong>{fmtMoney(lead.dealValue)}</strong></td><td>{lead.probability ?? 20}%</td><td>{lead.expectedCloseDate ? fmtDate(lead.expectedCloseDate) : '—'}</td></tr>)}</tbody></table>{leads.length === 0 && <p className="muted pipeline-table-empty">No opportunities yet. Add a lead with an estimated deal value to start building your pipeline.</p>}</div> : <div className="board">
        {STAGES.map((stage) => {
          const items = leads.filter((l) => l.stage === stage);
          return (
            <div
              key={stage}
              className={`column${overStage === stage ? ' over' : ''}`}
              onDragOver={(e) => {
                if (!canWrite) return;
                e.preventDefault();
                setOverStage(stage);
              }}
              onDragLeave={() => setOverStage(null)}
              onDrop={() => {
                setOverStage(null);
                if (canWrite && dragId) move(dragId, stage);
                setDragId(null);
              }}
            >
              <div className="column-head">
                <span className={`badge stage-${stage}`}>{stage}</span>
                <span className="muted">{items.length}</span>
              </div>
              {items.map((l) => (
                <div key={l._id} className="pcard" draggable={canWrite} onDragStart={() => canWrite && setDragId(l._id)} onDragEnd={() => setDragId(null)}>
                  <Link to={`/leads/${l._id}`}>
                    <strong>{l.name}</strong>
                  </Link>
                  <div className="muted small">{l.organization || '—'}</div>
                  <div className="muted small">{l.assignedTo ? l.assignedTo.name : 'Unassigned'}</div>
                  <div className="pipeline-deal-meta"><strong>{fmtMoney(l.dealValue, { notation: 'compact', maximumFractionDigits: 1 })}</strong><span>{l.probability ?? 20}% · {l.priority || 'Medium'} priority</span></div>
                  {l.expectedCloseDate && <div className="muted small">Close {new Date(l.expectedCloseDate).toLocaleDateString()}</div>}
                  {canWrite ? <select value={l.stage} onChange={(e) => move(l._id, e.target.value)} aria-label={`Stage for ${l.name}`}>
                    {STAGES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select> : <span className={`badge stage-${l.stage}`}>{l.stage}</span>}
                </div>
              ))}
            </div>
          );
        })}
      </div>}
    </div>
  );
}
