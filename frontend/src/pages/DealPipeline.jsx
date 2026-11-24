import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, CalendarClock, CircleDollarSign, List, Plus, Settings2, UserRound } from 'lucide-react';
import api, { errMsg, fmtDate, fmtMoney } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { useToast } from '../ToastContext.jsx';
import { Alert, Empty, Field, Modal, Skeleton, StatusBadge } from '../components/ui.jsx';
import { optimisticStageMove, rollbackStageMove } from '../dealBoardState.js';
import './Deals.css';

export default function DealPipeline() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { isManager, canWrite } = useAuth();
  const toast = useToast();
  const [pipelines, setPipelines] = useState([]);
  const [pipelineId, setPipelineId] = useState(searchParams.get('pipelineId') || '');
  const [board, setBoard] = useState({ pipeline: null, stages: [], deals: [] });
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sortBy, setSortBy] = useState('updated');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [dragId, setDragId] = useState('');
  const [dragOver, setDragOver] = useState('');
  const [busyIds, setBusyIds] = useState([]);
  const [lostPrompt, setLostPrompt] = useState(null);
  const [lostReason, setLostReason] = useState('');
  const [manageStages, setManageStages] = useState(false);
  const [stageDrafts, setStageDrafts] = useState([]);
  const [newStage, setNewStage] = useState({ name: '', probability: 20, color: '#7b6ce0', outcome: 'open' });
  const [newPipeline, setNewPipeline] = useState({ name: '', description: '' });
  const [pipelineModal, setPipelineModal] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadPipelines = useCallback(async () => {
    const { data } = await api.get('/pipelines');
    setPipelines(data.pipelines || []);
    const id = pipelineId || searchParams.get('pipelineId') || data.pipelines?.find((item) => item.isDefault)?.id || data.pipelines?.[0]?._id || '';
    if (id) setPipelineId(id);
  }, [pipelineId, searchParams]);
  const loadBoard = useCallback(async () => {
    if (!pipelineId) return;
    setLoading(true);
    try { const { data } = await api.get('/deals/board', { params: { pipelineId } }); setBoard(data); setError(''); }
    catch (e) { setError(errMsg(e)); }
    finally { setLoading(false); }
  }, [pipelineId]);
  useEffect(() => { loadPipelines().catch((e) => setError(errMsg(e))); }, [loadPipelines]);
  useEffect(() => { loadBoard(); }, [loadBoard]);

  const visibleDeals = useMemo(() => board.deals.filter((deal) => {
    if (statusFilter && deal.status !== statusFilter) return false;
    const term = query.trim().toLocaleLowerCase();
    if (!term) return true;
    return [deal.title, deal.contact?.name, deal.contact?.organization, deal.owner?.name].some((value) => String(value || '').toLocaleLowerCase().includes(term));
  }).sort((left, right) => sortBy === 'amount' ? Number(right.amount) - Number(left.amount)
    : sortBy === 'title' ? left.title.localeCompare(right.title)
      : sortBy === 'closeDate' ? String(left.expectedCloseDate || '9999').localeCompare(String(right.expectedCloseDate || '9999'))
        : new Date(right.updatedAt || 0) - new Date(left.updatedAt || 0)), [board.deals, query, statusFilter, sortBy]);
  const stageAmounts = (stageId) => {
    const totals = new Map();
    for (const deal of visibleDeals.filter((item) => String(item.stage?._id || item.stage) === String(stageId))) totals.set(deal.currency, (totals.get(deal.currency) || 0) + Number(deal.amount || 0));
    return [...totals.entries()].map(([currency, amount]) => ({ currency, amount }));
  };

  const moveDeal = async (deal, stage, reason = '') => {
    const stageId = stage._id;
    const oldStageId = deal.stage?._id || deal.stage;
    if (!deal || oldStageId === stageId || busyIds.includes(deal._id)) return;
    if (stage.outcome === 'lost' && !reason.trim()) { setLostPrompt({ deal, stage }); setLostReason(''); return; }
    const previous = board.deals;
    setBusyIds((items) => [...items, deal._id]);
    setBoard((current) => ({ ...current, deals: optimisticStageMove(current.deals, deal._id, stage) }));
    try {
      const { data } = await api.patch(`/deals/${deal._id}/stage`, { stageId, expectedStageId: oldStageId, lostReason: reason });
      setBoard((current) => ({ ...current, deals: current.deals.map((item) => item._id === deal._id ? data.deal : item) }));
      setError(''); toast(`Moved ${deal.title} to ${stage.name}`); setLostPrompt(null); setLostReason('');
    } catch (e) { const original = previous.find((item) => item._id === deal._id); setBoard((current) => ({ ...current, deals: rollbackStageMove(current.deals, original) })); setError(errMsg(e)); }
    finally { setBusyIds((items) => items.filter((id) => id !== deal._id)); }
  };

  const createPipeline = async (event) => { event.preventDefault(); setSaving(true); try { const { data } = await api.post('/pipelines', newPipeline); await loadPipelines(); setPipelineId(data.pipeline._id); setNewPipeline({ name: '', description: '' }); setPipelineModal(false); toast('Pipeline created'); } catch (e) { setError(errMsg(e)); } finally { setSaving(false); } };
  const openStageManager = () => { setStageDrafts(board.stages.map((stage) => ({ ...stage }))); setManageStages(true); };
  const saveStageConfiguration = async () => {
    setSaving(true);
    try {
      await api.patch(`/pipelines/${pipelineId}/stages/configuration`, {
        stageIds: stageDrafts.map((stage) => stage._id),
        stages: stageDrafts.map((stage) => ({ stageId: stage._id, name: stage.name, probability: Number(stage.probability), color: stage.color })),
      });
      await loadPipelines(); await loadBoard(); setManageStages(false); toast('Pipeline stages saved');
    } catch (e) { setError(errMsg(e)); }
    finally { setSaving(false); }
  };
  const addStage = async (event) => { event.preventDefault(); setSaving(true); try { await api.post(`/pipelines/${pipelineId}/stages`, newStage); await loadPipelines(); const { data } = await api.get('/deals/board', { params: { pipelineId } }); setBoard(data); setStageDrafts(data.stages.map((stage) => ({ ...stage }))); setNewStage({ name: '', probability: 20, color: '#7b6ce0', outcome: 'open' }); toast('Stage added'); } catch (e) { setError(errMsg(e)); } finally { setSaving(false); } };
  const updateDraft = (id, key, value) => setStageDrafts((items) => items.map((stage) => stage._id === id ? { ...stage, [key]: value } : stage));
  const reorderDraft = (index, direction) => { const next = [...stageDrafts]; const target = index + direction; if (target < 0 || target >= next.length || next[index].outcome !== next[target].outcome) return; [next[index], next[target]] = [next[target], next[index]]; setStageDrafts(next); };
  const choosePipeline = (id) => { setPipelineId(id); setSearchParams(id ? { pipelineId: id } : {}, { replace: true }); };

  return <main className="deal-pipeline-workspace">
    <header className="page-head"><div><div className="section-eyebrow">OPPORTUNITY MANAGEMENT</div><h1>Sales pipeline</h1><p className="muted small">Move deals through the stages and track values by currency.</p></div><div className="lead-actions"><Link className="btn" to={`/deals${pipelineId ? `?pipelineId=${pipelineId}` : ''}`}><List size={15} /> Deal list</Link>{isManager && <button className="btn" onClick={openStageManager}><Settings2 size={15} /> Manage stages</button>}{isManager && <button className="btn" onClick={() => setPipelineModal(true)}>New pipeline</button>}{canWrite && <Link className="btn primary" to={`/deals?create=1${pipelineId ? `&pipelineId=${pipelineId}` : ''}`}><Plus size={16} /> New deal</Link>}</div></header>
    <div className="deal-board-toolbar card"><label><span>Pipeline</span><select value={pipelineId} onChange={(e) => choosePipeline(e.target.value)}>{pipelines.map((pipeline) => <option key={pipeline._id || pipeline.id} value={pipeline._id || pipeline.id}>{pipeline.name}</option>)}</select></label><label className="deal-board-search"><span>Search</span><input type="search" placeholder="Deal, contact, company, owner" value={query} onChange={(e) => setQuery(e.target.value)} /></label><label><span>Outcome</span><select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="">All deals</option><option>Open</option><option>Won</option><option>Lost</option></select></label><label><span>Sort by</span><select value={sortBy} onChange={(e) => setSortBy(e.target.value)}><option value="updated">Recently updated</option><option value="closeDate">Expected close</option><option value="amount">Largest value</option><option value="title">Title A–Z</option></select></label><span className="deal-board-result-count">{visibleDeals.length} deals</span></div>
    <Alert>{error}</Alert>
    {loading ? <div className="deal-kanban-loading">{Array.from({ length: 4 }, (_, i) => <div className="card" key={i}><Skeleton width="45%" height={20}/><Skeleton height={90}/><Skeleton height={90}/></div>)}</div> : !board.stages.length ? <Empty>No stages are configured for this pipeline.</Empty> : <div className="deal-kanban" aria-label={`${board.pipeline?.name || 'Sales'} deal stages`}>
      {board.stages.map((stage) => { const rows = visibleDeals.filter((deal) => String(deal.stage?._id || deal.stage) === String(stage._id)); const amounts = stageAmounts(stage._id); return <section className={`deal-stage-column${dragOver === stage._id ? ' is-drop-target' : ''}`} key={stage._id} onDragOver={(event) => { if (!canWrite) return; event.preventDefault(); setDragOver(stage._id); }} onDragLeave={() => setDragOver('')} onDrop={(event) => { event.preventDefault(); setDragOver(''); const deal = canWrite && board.deals.find((item) => item._id === dragId); if (deal) moveDeal(deal, stage); setDragId(''); }}>
        <header className="deal-stage-header"><div className="deal-stage-title"><i style={{ background: stage.color }} /><div><strong>{stage.name}</strong><small>{stage.probability}% stage probability</small></div><span>{rows.length}</span></div><div className="deal-stage-total">{amounts.length ? amounts.map((entry) => <span key={entry.currency}>{fmtMoney(entry.amount, { currency: entry.currency, notation: 'compact', maximumFractionDigits: 1 })}</span>) : <span>—</span>}</div></header>
        <div className="deal-stage-cards">{rows.map((deal) => <article className={`deal-kanban-card${busyIds.includes(deal._id) ? ' is-moving' : ''}`} key={deal._id} draggable={canWrite && !busyIds.includes(deal._id) && (deal.status === 'Open' || isManager)} onDragStart={() => canWrite && setDragId(deal._id)} onDragEnd={() => { setDragId(''); setDragOver(''); }}>
          <div className="deal-card-topline"><StatusBadge status={deal.status} /><button className="deal-card-drag-handle" aria-label={`Drag ${deal.title} to another stage`} title="Drag to change stage">⠿</button></div><Link to={`/deals/${deal._id}`} className="deal-card-title">{deal.title}</Link><strong className="deal-card-value">{fmtMoney(deal.amount, { currency: deal.currency || 'USD' })}</strong>
          <div className="deal-card-contact">{deal.contact?.name || 'No linked contact'}{deal.contact?.organization ? <small>{deal.contact.organization}</small> : null}</div><div className="deal-card-meta"><span><UserRound size={13}/>{deal.owner?.name || 'Unassigned'}</span><span><CalendarClock size={13}/>{fmtDate(deal.expectedCloseDate)}</span></div>{deal.nextActivity && <div className="deal-card-next-activity"><CalendarClock size={13}/><span>Next activity: {deal.nextActivity.title}</span><time>{fmtDate(deal.nextActivity.dueDate)}</time></div>}<div className="deal-card-probability"><span>{deal.status === 'Open' ? 'Weighted forecast' : deal.status === 'Won' ? 'Won value' : 'Lost value'}</span><strong>{fmtMoney(deal.status === 'Open' ? Number(deal.amount || 0) * Number(deal.probability || 0) / 100 : deal.amount, { currency: deal.currency || 'USD' })}</strong><small>{deal.status === 'Open' ? `${deal.probability}%` : 'Closed'}</small></div>
          {canWrite && <label className="deal-mobile-stage-control"><span>Move to stage</span><select value={stage._id} disabled={busyIds.includes(deal._id) || (deal.status !== 'Open' && !isManager)} onChange={(e) => { const destination = board.stages.find((item) => item._id === e.target.value); if (destination) moveDeal(deal, destination); }} aria-label={`Move ${deal.title} to stage`} >{board.stages.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>}
        </article>)}</div>{canWrite && <Link className="deal-stage-add" to={`/deals?create=1&pipelineId=${pipelineId}`}><Plus size={14}/> Add a deal</Link>}
      </section>; })}
    </div>}
    {lostPrompt && <Modal title="Mark deal as lost" onClose={() => !busyIds.includes(lostPrompt.deal._id) && setLostPrompt(null)}><form className="form-grid" onSubmit={(event) => { event.preventDefault(); moveDeal(lostPrompt.deal, lostPrompt.stage, lostReason); }}><p className="muted">Record why <strong>{lostPrompt.deal.title}</strong> was lost. This reason stays on the deal record.</p><Field label="Lost reason *"><textarea required rows="4" maxLength={500} value={lostReason} onChange={(e) => setLostReason(e.target.value)} /></Field><div className="form-actions"><button type="button" className="btn" onClick={() => setLostPrompt(null)} disabled={busyIds.includes(lostPrompt.deal._id)}>Cancel</button><button className="btn danger" disabled={busyIds.includes(lostPrompt.deal._id)}>{busyIds.includes(lostPrompt.deal._id) ? 'Saving…' : 'Confirm lost'}</button></div></form></Modal>}
    {pipelineModal && <Modal title="Create a pipeline" onClose={() => setPipelineModal(false)}><form className="form-grid" onSubmit={createPipeline}><Field label="Pipeline name *"><input autoFocus required maxLength={80} value={newPipeline.name} onChange={(e) => setNewPipeline({ ...newPipeline, name: e.target.value })} /></Field><Field label="Description"><textarea rows="3" maxLength={500} value={newPipeline.description} onChange={(e) => setNewPipeline({ ...newPipeline, description: e.target.value })} /></Field><p className="muted small">A new pipeline starts with the standard open, Won, and Lost stages. You can rename, recolor, and reorder them after creation.</p><div className="form-actions"><button type="button" className="btn" onClick={() => setPipelineModal(false)}>Cancel</button><button className="btn primary" disabled={saving}>Create pipeline</button></div></form></Modal>}
    {manageStages && <Modal title={`Manage ${board.pipeline?.name || 'pipeline'} stages`} onClose={() => !saving && setManageStages(false)} size="large"><div className="stage-manager-list">{stageDrafts.map((stage, index) => <div className="stage-manager-row" key={stage._id}><div className="stage-manager-order"><button className="icon-btn" disabled={!index || stageDrafts[index - 1]?.outcome !== stage.outcome} aria-label={`Move ${stage.name} up`} onClick={() => reorderDraft(index, -1)}><ArrowUp size={15}/></button><button className="icon-btn" disabled={index === stageDrafts.length - 1 || stageDrafts[index + 1]?.outcome !== stage.outcome} aria-label={`Move ${stage.name} down`} onClick={() => reorderDraft(index, 1)}><ArrowDown size={15}/></button></div><input aria-label={`${stage.name} stage name`} value={stage.name} disabled={stage.outcome !== 'open'} onChange={(e) => updateDraft(stage._id, 'name', e.target.value)} /><label>Probability <input type="number" min="0" max="100" value={stage.probability} onChange={(e) => updateDraft(stage._id, 'probability', e.target.value)} /></label><label>Color <input type="color" value={stage.color} onChange={(e) => updateDraft(stage._id, 'color', e.target.value)} /></label><StatusBadge status={stage.outcome === 'won' ? 'Won outcome' : stage.outcome === 'lost' ? 'Lost outcome' : 'Open'} /></div>)}</div><form className="stage-manager-add" onSubmit={addStage}><input aria-label="New stage name" placeholder="New stage name" required value={newStage.name} onChange={(e) => setNewStage({ ...newStage, name: e.target.value })} /><label>Probability <input type="number" min="0" max="100" value={newStage.probability} onChange={(e) => setNewStage({ ...newStage, probability: e.target.value })} /></label><label>Color <input type="color" value={newStage.color} onChange={(e) => setNewStage({ ...newStage, color: e.target.value })} /></label><button className="btn" disabled={saving}><Plus size={15}/> Add stage</button></form><div className="form-actions"><button className="btn" onClick={() => setManageStages(false)}>Close</button><button className="btn primary" disabled={saving} onClick={saveStageConfiguration}>{saving ? 'Saving…' : 'Save stage settings'}</button></div></Modal>}
  </main>;
}
