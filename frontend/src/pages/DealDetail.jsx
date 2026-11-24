import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarClock, Check, CircleDollarSign, Clock3, MessageSquareText, Pencil, Plus, Trash2, UserRound } from 'lucide-react';
import api, { errMsg, fmtDate, fmtMoney } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { useToast } from '../ToastContext.jsx';
import { Alert, Empty, Field, Modal, StatusBadge } from '../components/ui.jsx';
import './Deals.css';

const formatTimestamp = (value) => value ? new Date(value).toLocaleString() : '—';

export default function DealDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isManager, canWrite } = useAuth();
  const toast = useToast();
  const [record, setRecord] = useState(null);
  const [pipelines, setPipelines] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [team, setTeam] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [activityType, setActivityType] = useState('note');
  const [activityText, setActivityText] = useState('');
  const [activityBusy, setActivityBusy] = useState(false);
  const [nextStageId, setNextStageId] = useState('');
  const [lostPrompt, setLostPrompt] = useState(false);
  const [lostReason, setLostReason] = useState('');
  const [stageBusy, setStageBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data }, pipelineResponse, contactResponse, userResponse] = await Promise.all([
        api.get(`/deals/${id}`), api.get('/pipelines'), api.get('/contacts', { params: { limit: 100 } }),
        isManager ? api.get('/users', { params: { active: 'true' } }) : Promise.resolve({ data: { users: [] } }),
      ]);
      setRecord(data);
      setPipelines(pipelineResponse.data.pipelines || []);
      setContacts(contactResponse.data.contacts || []);
      setTeam(userResponse.data.users || []);
      setNextStageId(data.deal.stage?._id || data.deal.stage || '');
      setError('');
    } catch (requestError) { setError(errMsg(requestError)); }
    finally { setLoading(false); }
  }, [id, isManager]);

  useEffect(() => { load(); }, [load]);

  if (loading && !record) return <main className="deal-detail-workspace"><div className="deal-list-skeleton"><span className="skeleton"/><span className="skeleton"/><span className="skeleton"/></div></main>;
  if (!record) return <main className="deal-detail-workspace"><Alert>{error || 'Deal not found.'}</Alert><Link className="btn" to="/deals"><ArrowLeft size={15}/> Back to deals</Link></main>;

  const { deal, activities = [], history = [], tasks = [] } = record;
  const stages = pipelines.find((pipeline) => String(pipeline._id) === String(deal.pipeline?._id || deal.pipeline))?.stages || [];
  const currentStage = stages.find((stage) => String(stage._id) === String(deal.stage?._id || deal.stage));
  const amount = fmtMoney(deal.amount, { currency: deal.currency || 'USD' });
  const form = (event) => {
    event.preventDefault();
    setSaving(true); setFormError('');
    const data = new FormData(event.currentTarget);
    const body = Object.fromEntries(data.entries());
    body.contactId = body.contactId || null;
    body.amount = Number(body.amount);
    body.probability = Number(body.probability);
    if (isManager) body.ownerId = body.ownerId || '';
    api.patch(`/deals/${deal._id}`, body).then(async () => { toast('Deal updated'); setEditing(false); await load(); })
      .catch((requestError) => setFormError(errMsg(requestError)))
      .finally(() => setSaving(false));
  };
  const addActivity = async (event) => {
    event.preventDefault(); setActivityBusy(true);
    try { await api.post(`/deals/${deal._id}/activities`, { type: activityType, notes: activityText }); setActivityText(''); toast(activityType === 'note' ? 'Note saved' : `${activityType[0].toUpperCase()}${activityType.slice(1)} logged`); await load(); }
    catch (requestError) { setError(errMsg(requestError)); }
    finally { setActivityBusy(false); }
  };
  const changeStage = async (event) => {
    event.preventDefault();
    const next = stages.find((stage) => stage._id === nextStageId);
    if (!next || next._id === (deal.stage?._id || deal.stage)) return;
    if (next.outcome === 'lost' && !lostReason.trim()) { setLostPrompt(true); return; }
    await saveStage(next, lostReason);
  };
  const saveStage = async (next, reason = '') => {
    setStageBusy(true);
    try { await api.patch(`/deals/${deal._id}/stage`, { stageId: next._id, expectedStageId: deal.stage?._id || deal.stage, lostReason: reason }); setLostPrompt(false); setLostReason(''); toast(`Moved to ${next.name}`); await load(); }
    catch (requestError) { setError(errMsg(requestError)); }
    finally { setStageBusy(false); }
  };
  const deleteDeal = async () => {
    if (!isManager || !window.confirm(`Delete “${deal.title}”? Its stage history and activities will be removed.`)) return;
    try { await api.delete(`/deals/${deal._id}`); toast('Deal deleted'); navigate('/deals'); }
    catch (requestError) { setError(errMsg(requestError)); }
  };
  const completeTask = async (task) => {
    try { await api.patch(`/tasks/${task._id}`, { status: task.status === 'Completed' ? 'Not Started' : 'Completed' }); await load(); }
    catch (requestError) { setError(errMsg(requestError)); }
  };

  return <main className="deal-detail-workspace">
    <div className="deal-detail-back"><Link to="/deals"><ArrowLeft size={15}/> All deals</Link><span>/</span><span>{deal.pipeline?.name || 'Pipeline'}</span></div>
    <header className="deal-detail-header card">
      <div className="deal-detail-heading"><span className="deal-detail-icon"><CircleDollarSign size={21}/></span><div><div className="section-eyebrow">OPPORTUNITY</div><h1>{deal.title}</h1><p>{deal.contact ? <Link to={`/contacts/${deal.contact._id}`}>{deal.contact.name}{deal.contact.organization ? ` · ${deal.contact.organization}` : ''}</Link> : 'No linked contact'}</p></div></div>
      <div className="deal-detail-actions">{canWrite && <><button className="btn" onClick={() => setEditing(true)}><Pencil size={15}/> Edit</button>{isManager && <button className="btn danger" onClick={deleteDeal}><Trash2 size={15}/> Delete</button>}</>}</div>
      <div className="deal-detail-facts">
        <div><small>Deal value</small><strong>{amount}</strong></div>
        <div><small>Stage</small><strong className="deal-detail-stage"><i style={{ background: currentStage?.color || 'var(--primary)' }}/>{currentStage?.name || '—'}</strong></div>
        <div><small>Status</small><StatusBadge status={deal.status}/></div>
        <div><small>Owner</small><strong>{deal.owner?.name || 'Unassigned'}</strong></div>
        <div><small>Expected close</small><strong>{fmtDate(deal.expectedCloseDate)}</strong></div>
      </div>
    </header>
    <Alert>{error}</Alert>
    <div className="deal-detail-layout">
      <section className="deal-detail-main">
        <section className="card deal-detail-panel" aria-labelledby="deal-overview-title"><div className="deal-panel-heading"><div><span className="section-eyebrow">OVERVIEW</span><h2 id="deal-overview-title">Deal information</h2></div>{canWrite && <button className="icon-btn" aria-label="Edit deal" onClick={() => setEditing(true)}><Pencil size={15}/></button>}</div>
          <dl className="deal-overview-grid"><div><dt>Pipeline</dt><dd>{deal.pipeline?.name || '—'}</dd></div><div><dt>Probability</dt><dd>{deal.probability}%</dd></div><div><dt>Source</dt><dd>{deal.source || '—'}</dd></div><div><dt>Priority</dt><dd>{deal.priority || 'Medium'}</dd></div><div><dt>Created</dt><dd>{fmtDate(deal.createdAt)}</dd></div><div><dt>Last updated</dt><dd>{fmtDate(deal.updatedAt)}</dd></div>{deal.status === 'Lost' && <div><dt>Lost reason</dt><dd>{deal.lostReason || '—'}</dd></div>}</dl>
          <div className="deal-description"><h3>Description</h3><p>{deal.description || 'No description has been added.'}</p></div>
          {canWrite && <form className="deal-stage-change" onSubmit={changeStage}><label><span>Move to stage</span><select value={nextStageId} disabled={deal.status !== 'Open' && !isManager} onChange={(event) => setNextStageId(event.target.value)}>{stages.map((stage) => <option key={stage._id} value={stage._id}>{stage.name}</option>)}</select></label><button className="btn primary" disabled={stageBusy || (deal.status !== 'Open' && !isManager) || nextStageId === (deal.stage?._id || deal.stage)}>{stageBusy ? 'Saving…' : 'Update stage'}</button></form>}
        </section>

        <section className="card deal-detail-panel" aria-labelledby="deal-activities-title"><div className="deal-panel-heading"><div><span className="section-eyebrow">ACTIVITY</span><h2 id="deal-activities-title">Notes and interactions</h2></div><span className="deal-panel-count">{activities.length}</span></div>
          {canWrite && <form className="deal-activity-compose" onSubmit={addActivity}><label><span>Activity type</span><select value={activityType} onChange={(event) => setActivityType(event.target.value)}><option value="note">Note</option><option value="call">Call</option><option value="email">Email</option><option value="meeting">Meeting</option></select></label><Field label={activityType === 'note' ? 'Note *' : 'Details *'}><textarea rows="3" maxLength={5000} required value={activityText} onChange={(event) => setActivityText(event.target.value)} placeholder={activityType === 'note' ? 'Add context or an update…' : `Record the ${activityType}…`}/></Field><button className="btn primary" disabled={activityBusy || !activityText.trim()}><Plus size={15}/>{activityBusy ? 'Saving…' : activityType === 'note' ? 'Add note' : 'Log activity'}</button></form>}
          {!activities.length ? <Empty>No activity has been recorded for this deal yet.</Empty> : <ol className="deal-activity-list">{activities.map((activity) => <li key={activity._id}><span className={`deal-activity-icon activity-${activity.type}`}><MessageSquareText size={15}/></span><div><div className="deal-activity-meta"><strong>{activity.user?.name || 'CRM user'}</strong><span>{activity.type}</span><time>{formatTimestamp(activity.createdAt)}</time></div><p>{activity.notes}</p></div></li>)}</ol>}
        </section>

        <section className="card deal-detail-panel" aria-labelledby="deal-tasks-title"><div className="deal-panel-heading"><div><span className="section-eyebrow">FOLLOW-UP</span><h2 id="deal-tasks-title">Tasks</h2></div>{canWrite && <Link className="btn" to={`/tasks?create=1&deal=${deal._id}`}><Plus size={15}/> Add task</Link>}</div>
          {!tasks.length ? <Empty>No follow-up tasks are linked to this deal.</Empty> : <div className="deal-linked-tasks">{tasks.map((task) => <div className="deal-linked-task" key={task._id}>{canWrite ? <button type="button" className={`deal-task-check${task.status === 'Completed' ? ' is-complete' : ''}`} aria-label={task.status === 'Completed' ? `Reopen ${task.title}` : `Complete ${task.title}`} onClick={() => completeTask(task)}><Check size={14}/></button> : <span className={`deal-task-check${task.status === 'Completed' ? ' is-complete' : ''}`} aria-hidden="true"><Check size={14}/></span>}<div><strong className={task.status === 'Completed' ? 'is-complete' : ''}>{task.title}</strong><small>{task.type || 'Follow-up'} · {task.assignedTo?.name || 'Unassigned'}</small></div><span className={task.status !== 'Completed' && new Date(task.dueDate) < new Date() ? 'overdue' : ''}><CalendarClock size={13}/>{fmtDate(task.dueDate)}</span><StatusBadge status={task.status}/></div>)}</div>}
        </section>
      </section>
      <aside className="deal-detail-aside">
        <section className="card deal-detail-panel"><div className="deal-panel-heading"><div><span className="section-eyebrow">STAGE HISTORY</span><h2>Recorded changes</h2></div><Clock3 size={17}/></div><p className="muted small">History recorded since this deal was created. Earlier transitions are unavailable.</p>
          {!history.length ? <Empty>No stage history recorded.</Empty> : <ol className="deal-history-list">{history.map((entry) => <li key={entry._id}><i style={{ background: entry.newStage?.color || 'var(--primary)' }}/><div><strong>{entry.newStage?.name || 'Stage removed'}</strong><small>{entry.previousStage ? `From ${entry.previousStage.name}` : 'Initial stage'}</small><small>{entry.changedBy?.name || 'CRM user'} · {formatTimestamp(entry.createdAt)}</small></div></li>)}</ol>}
        </section>
        <section className="card deal-detail-panel deal-contact-panel"><div className="deal-panel-heading"><div><span className="section-eyebrow">RELATED CONTACT</span><h2>Customer</h2></div><UserRound size={17}/></div>{deal.contact ? <><strong>{deal.contact.name}</strong><div>{deal.contact.organization || 'No organization'}</div>{deal.contact.email && <a href={`mailto:${deal.contact.email}`}>{deal.contact.email}</a>}{deal.contact.phone && <div>{deal.contact.phone}</div>}<Link className="text-action" to={`/contacts/${deal.contact._id}`}>Open contact profile</Link></> : <p className="muted">Link a contact when editing this deal.</p>}</section>
      </aside>
    </div>
    {editing && canWrite && <Modal title="Edit deal" onClose={() => !saving && setEditing(false)}><form className="form-grid deal-form" onSubmit={form}><Alert>{formError}</Alert><Field label="Deal title *"><input name="title" required maxLength={160} defaultValue={deal.title}/></Field><Field label="Contact"><select name="contactId" defaultValue={deal.contact?._id || ''}><option value="">No linked contact</option>{contacts.map((contact) => <option key={contact._id} value={contact._id}>{contact.name}{contact.organization ? ` · ${contact.organization}` : ''}</option>)}</select></Field><Field label="Amount *"><input name="amount" type="number" min="0" max="1000000000000" step="0.01" required defaultValue={deal.amount}/></Field><Field label="Currency *"><input name="currency" required minLength={3} maxLength={3} pattern="[A-Za-z]{3}" defaultValue={deal.currency || 'USD'}/></Field><Field label="Probability (%)"><input name="probability" type="number" min="0" max="100" defaultValue={deal.probability}/></Field><Field label="Expected close"><input name="expectedCloseDate" type="date" defaultValue={deal.expectedCloseDate ? String(deal.expectedCloseDate).slice(0, 10) : ''}/></Field><Field label="Priority"><select name="priority" defaultValue={deal.priority || 'Medium'}><option>Low</option><option>Medium</option><option>High</option></select></Field><Field label="Source"><input name="source" maxLength={80} defaultValue={deal.source || ''}/></Field>{isManager && <Field label="Owner"><select name="ownerId" defaultValue={deal.owner?._id || ''}><option value="">Unassigned</option>{team.map((member) => <option key={member._id} value={member._id}>{member.name}</option>)}</select></Field>}<Field label="Description"><textarea name="description" rows="4" maxLength={5000} defaultValue={deal.description || ''}/></Field><div className="form-actions"><button type="button" className="btn" onClick={() => setEditing(false)} disabled={saving}>Cancel</button><button className="btn primary" disabled={saving}>{saving ? 'Saving…' : 'Save deal'}</button></div></form></Modal>}
    {lostPrompt && canWrite && <Modal title="Mark deal as lost" onClose={() => !stageBusy && setLostPrompt(false)}><form className="form-grid" onSubmit={(event) => { event.preventDefault(); const stage = stages.find((item) => item._id === nextStageId); if (stage) saveStage(stage, lostReason); }}><p className="muted">Record why <strong>{deal.title}</strong> was lost.</p><Field label="Lost reason *"><textarea required maxLength={500} rows="4" value={lostReason} onChange={(event) => setLostReason(event.target.value)}/></Field><div className="form-actions"><button type="button" className="btn" disabled={stageBusy} onClick={() => setLostPrompt(false)}>Cancel</button><button className="btn danger" disabled={stageBusy}>{stageBusy ? 'Saving…' : 'Confirm lost'}</button></div></form></Modal>}
  </main>;
}
