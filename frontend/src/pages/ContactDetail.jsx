import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Activity, ArrowLeft, ArrowUpRight, Building2, CalendarDays, CheckSquare, Edit3, Mail, MessageSquareText, Phone, Plus, Trash2, UserRound } from 'lucide-react';
import api, { errMsg, fmtDate, fmtDateTime, fmtMoney } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { useToast } from '../ToastContext.jsx';
import { Alert, Avatar, Empty, Field, Modal, StatusBadge } from '../components/ui.jsx';
import './ContactDetail.css';

const icons = { note: MessageSquareText, call: Phone, email: Mail, meeting: CalendarDays };
const titleForActivity = (type) => ({ note: 'Note added', call: 'Call logged', email: 'Email logged', meeting: 'Meeting logged', created: 'Contact created', updated: 'Contact updated', status_change: 'Status changed' }[type] || 'Activity recorded');
const initialForm = (contact) => ({ name: contact?.name || '', email: contact?.email || '', phone: contact?.phone || '', organization: contact?.organization || '', industry: contact?.industry || '', category: contact?.category || 'Customer', status: contact?.status || 'Active', tags: (contact?.tags || []).join(', '), notes: contact?.notes || '', lifetimeValue: contact?.lifetimeValue || 0, monthlyRecurringRevenue: contact?.monthlyRecurringRevenue || 0, assignedTo: contact?.assignedTo?._id || '' });

export default function ContactDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { isManager, canWrite } = useAuth();
  const [data, setData] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [team, setTeam] = useState([]);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('overview');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(initialForm(null));
  const [entry, setEntry] = useState({ type: 'note', notes: '' });
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    try {
      const response = await api.get(`/contacts/${id}`);
      setData(response.data); setForm(initialForm(response.data.contact)); setError('');
      if (response.data.contact.lead?._id) {
        const taskResponse = await api.get('/tasks', { params: { lead: response.data.contact.lead._id, limit: 100 } });
        setTasks(taskResponse.data.tasks || []);
      } else setTasks([]);
    } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (isManager) api.get('/users', { params: { active: 'true' } }).then((response) => setTeam(response.data.users || [])).catch(() => {}); }, [isManager]);

  const timeline = useMemo(() => [...(data?.activities || [])].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)), [data]);
  const saveContact = async (event) => {
    event.preventDefault(); setSaving(true); setError('');
    try {
      await api.patch(`/contacts/${id}`, { ...form, assignedTo: isManager ? form.assignedTo : undefined, tags: form.tags.split(',').map((tag) => tag.trim()).filter(Boolean) });
      setEditing(false); toast('Contact updated'); await load();
    } catch (e) { setError(errMsg(e)); } finally { setSaving(false); }
  };
  const addActivity = async (event) => {
    event.preventDefault(); setSaving(true);
    try { await api.post(`/contacts/${id}/activities`, entry); setEntry({ type: 'note', notes: '' }); toast(entry.type === 'note' ? 'Note added' : 'Activity logged'); await load(); }
    catch (e) { setError(errMsg(e)); } finally { setSaving(false); }
  };
  const removeContact = async () => {
    if (!window.confirm(`Delete ${data.contact.name} and its activity and purchase history?`)) return;
    try { await api.delete(`/contacts/${id}`); toast('Contact deleted'); navigate('/contacts'); }
    catch (e) { setError(errMsg(e)); }
  };
  if (!data && error) return <div><Link to="/contacts" className="link"><ArrowLeft size={14} /> Contacts</Link><Alert>{error}</Alert></div>;
  if (!data) return <div className="contact-profile-loading" aria-busy="true"><span className="skeleton" /><span className="skeleton" /><span className="skeleton" /></div>;
  const { contact, activities = [], purchases = [] } = data;
  const activityTab = (kind) => timeline.filter((item) => kind === 'notes' ? item.type === 'note' : true);

  return <main className="contact-profile">
    <nav className="record-breadcrumb"><Link to="/">Workspace</Link><span>/</span><Link to="/contacts">Contacts</Link><span>/</span><span aria-current="page">{contact.name}</span></nav>
    {error && <Alert>{error}</Alert>}
    <header className="contact-profile-hero">
      <div className="contact-identity"><Avatar name={contact.name} size="large" className="contact-profile-avatar" /><div><span className="profile-overline">CONTACT PROFILE</span><h1>{contact.name}</h1><div className="contact-profile-subtitle">{contact.organization || 'Individual contact'}{contact.industry ? ` · ${contact.industry}` : ''}</div><div className="contact-profile-badges"><StatusBadge status={contact.category || 'Customer'} /><StatusBadge status={contact.status || 'Active'} /></div></div></div>
      <div className="contact-profile-actions">{canWrite && <><button className="btn" onClick={() => setEditing(true)}><Edit3 size={15} /> Edit contact</button>{contact.lead?._id && <Link className="btn" to={`/tasks?create=1&lead=${contact.lead._id}`}><Plus size={15} /> Create task</Link>}<button className="btn danger" onClick={removeContact} aria-label="Delete contact"><Trash2 size={15} /> Delete</button></>}</div>
    </header>
    <section className="contact-info-strip" aria-label="Contact details"><a href={contact.email ? `mailto:${contact.email}` : undefined} className={!contact.email ? 'is-muted' : ''}><Mail size={16} /><span>{contact.email || 'No email'}</span></a><a href={contact.phone ? `tel:${contact.phone}` : undefined} className={!contact.phone ? 'is-muted' : ''}><Phone size={16} /><span>{contact.phone || 'No phone'}</span></a><span><UserRound size={16} />{contact.assignedTo?.name || 'Unassigned owner'}</span></section>
    <nav className="contact-profile-tabs" aria-label="Contact sections" role="tablist">{[['overview','Overview'],['activity','Activity'],['notes','Notes'],['tasks','Tasks'],['related','Related records']].map(([key,label]) => <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}{key === 'activity' && <span>{activities.length}</span>}{key === 'tasks' && <span>{tasks.length}</span>}</button>)}</nav>

    {tab === 'overview' && <div className="contact-profile-grid">
      <section className="card contact-overview-card"><div className="section-card-heading"><div><span className="section-eyebrow">PROFILE</span><h2>Contact information</h2></div>{canWrite && <button className="icon-btn" onClick={() => setEditing(true)} aria-label="Edit contact information"><Edit3 size={15} /></button>}</div><dl className="contact-field-list"><dt><Mail size={14} />Email</dt><dd>{contact.email || '—'}</dd><dt><Phone size={14} />Phone</dt><dd>{contact.phone || '—'}</dd><dt><Building2 size={14} />Company</dt><dd>{contact.organization || '—'}</dd><dt>Industry</dt><dd>{contact.industry || '—'}</dd><dt>Owner</dt><dd>{contact.assignedTo?.name || 'Unassigned'}</dd><dt>Tags</dt><dd>{contact.tags?.length ? contact.tags.join(' · ') : 'No tags'}</dd><dt>Created</dt><dd>{fmtDateTime(contact.createdAt)}</dd><dt>Last updated</dt><dd>{fmtDateTime(contact.updatedAt)}</dd></dl>{contact.notes && <div className="contact-internal-note"><span className="section-eyebrow">INTERNAL NOTES</span><p>{contact.notes}</p></div>}</section>
      <section className="card contact-overview-card"><div className="section-card-heading"><div><span className="section-eyebrow">CUSTOMER VALUE</span><h2>Relationship snapshot</h2></div></div><div className="contact-value-grid"><div><span>Lifetime value</span><strong>{fmtMoney(contact.lifetimeValue)}</strong></div><div><span>Monthly recurring revenue</span><strong>{fmtMoney(contact.monthlyRecurringRevenue)}</strong></div></div><div className="contact-linked-lead"><span className="section-eyebrow">LINKED LEAD</span>{contact.lead ? <Link to={`/leads/${contact.lead._id}`}><span><strong>{contact.lead.name}</strong><small>Lead record · {contact.lead.stage}{contact.lead.source ? ` · ${contact.lead.source}` : ''}</small></span><ArrowUpRight size={16} /></Link> : <p className="muted">No lead is linked to this contact.</p>}</div><div className="contact-recent-activity"><span className="section-eyebrow">RECENT ACTIVITY</span>{timeline.slice(0,3).map((item) => <div className="contact-activity-mini" key={item._id}><span>{titleForActivity(item.type)}</span><p>{item.notes}</p><small>{fmtDateTime(item.createdAt)}</small></div>)}{timeline.length === 0 && <p className="muted">No activity recorded.</p>}<button className="link-button" onClick={() => setTab('activity')}>View all activity</button></div></section>
    </div>}

    {tab === 'activity' && <section className="card contact-timeline-panel"><div className="section-card-heading"><div><span className="section-eyebrow">RELATIONSHIP HISTORY</span><h2>Activity timeline</h2><p>Recorded interactions associated with this contact.</p></div></div>{canWrite && <form className="contact-activity-composer" onSubmit={addActivity}><select aria-label="Activity type" value={entry.type} onChange={(e) => setEntry({ ...entry, type: e.target.value })}><option value="note">Note</option><option value="call">Call</option><option value="email">Email</option><option value="meeting">Meeting</option></select><input aria-label="Activity details" placeholder="Add a note or log an interaction…" value={entry.notes} onChange={(e) => setEntry({ ...entry, notes: e.target.value })} required maxLength={5000} /><button className="btn primary" disabled={saving}><Plus size={15} /> Add</button></form>}{timeline.length ? <ol className="contact-timeline">{timeline.map((item) => { const Icon = icons[item.type] || Activity; return <li key={item._id}><span className={`contact-timeline-icon tone-${item.type}`}><Icon size={15} /></span><div><div className="contact-timeline-title"><strong>{titleForActivity(item.type)}</strong><span>{fmtDateTime(item.createdAt)}</span></div><p>{item.notes}</p><small>by {item.user?.name || 'Team member'}</small></div></li>; })}</ol> : <Empty>No contact activity has been recorded yet.</Empty>}</section>}

    {tab === 'notes' && <section className="card contact-timeline-panel"><div className="section-card-heading"><div><span className="section-eyebrow">TEAM NOTES</span><h2>Notes</h2><p>Notes are stored as timestamped contact activity entries.</p></div></div>{canWrite && <form className="contact-note-composer" onSubmit={async (event) => { event.preventDefault(); setSaving(true); try { await api.post(`/contacts/${id}/activities`, { type: 'note', notes: entry.notes }); setEntry({ type: 'note', notes: '' }); toast('Note added'); await load(); } catch (e) { setError(errMsg(e)); } finally { setSaving(false); } }}><textarea aria-label="New contact note" placeholder="Write an internal note…" value={entry.notes} onChange={(e) => setEntry({ type: 'note', notes: e.target.value })} required maxLength={5000} /><button className="btn primary" disabled={saving}><Plus size={15} /> Add note</button></form>}{activityTab('notes').length ? <ol className="contact-timeline">{activityTab('notes').map((item) => <li key={item._id}><span className="contact-timeline-icon tone-note"><MessageSquareText size={15} /></span><div><div className="contact-timeline-title"><strong>Note</strong><span>{fmtDateTime(item.createdAt)}</span></div><p>{item.notes}</p><small>by {item.user?.name || 'Team member'}</small></div></li>)}</ol> : <Empty>No notes have been added.</Empty>}</section>}

    {tab === 'tasks' && <section className="card contact-timeline-panel"><div className="section-card-heading"><div><span className="section-eyebrow">FOLLOW UP</span><h2>Tasks</h2><p>{contact.lead ? 'Tasks associated with this contact’s linked lead.' : 'Tasks can be associated through a linked lead in this CRM.'}</p></div>{canWrite && contact.lead && <Link className="btn primary" to={`/tasks?create=1&lead=${contact.lead._id}`}><Plus size={15} /> New task</Link>}</div>{!contact.lead ? <Empty>Link a lead to this contact to view its tasks here.</Empty> : tasks.length ? <div className="contact-task-list">{tasks.map((task) => <article key={task._id}><span className={`contact-task-check ${task.status === 'Completed' ? 'done' : ''}`}><CheckSquare size={15} /></span><div><strong>{task.title}</strong><small>{task.type} · Due {fmtDate(task.dueDate)} · {task.assignedTo?.name || 'Unassigned'}</small></div><StatusBadge status={task.status} /></article>)}</div> : <Empty>No tasks are linked to this lead.</Empty>}</section>}

    {tab === 'related' && <section className="card contact-timeline-panel"><div className="section-card-heading"><div><span className="section-eyebrow">CONNECTED RECORDS</span><h2>Related records</h2><p>Records linked through existing CRM relationships.</p></div></div>{contact.lead ? <Link className="related-record-card" to={`/leads/${contact.lead._id}`}><span className="related-record-icon"><Activity size={17} /></span><span><small>LEAD</small><strong>{contact.lead.name}</strong><em>{contact.lead.stage}</em></span><ArrowUpRight size={17} /></Link> : <Empty>No linked lead record.</Empty>}{purchases.length > 0 && <div className="contact-related-purchases"><h3>Purchases ({purchases.length})</h3>{purchases.map((purchase) => <div key={purchase._id}><span>{purchase.description}<small>{fmtDate(purchase.purchasedAt)}</small></span><strong>{fmtMoney(purchase.amount)}</strong></div>)}</div>}</section>}

    {editing && canWrite && <Modal title="Edit contact" onClose={() => setEditing(false)}><form className="form-grid contact-edit-form" onSubmit={saveContact}><Alert>{error}</Alert><div className="contact-form-section-label">Contact details</div><Field label="Full name *"><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field><Field label="Email"><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field><Field label="Phone"><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field><Field label="Company / organization"><input value={form.organization} onChange={(e) => setForm({ ...form, organization: e.target.value })} /></Field><Field label="Industry"><input value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} /></Field><Field label="Category"><select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}><option>Customer</option><option>Prospect</option><option>Partner</option></select></Field><Field label="Status"><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option>Active</option><option>At Risk</option><option>Inactive</option></select></Field>{isManager && <Field label="Assigned owner"><select value={form.assignedTo} onChange={(e) => setForm({ ...form, assignedTo: e.target.value })}><option value="">Unassigned</option>{team.map((member) => <option key={member._id} value={member._id}>{member.name}</option>)}</select></Field>}<Field label="Tags"><input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="Customer, Renewal" /></Field><div className="contact-form-section-label">Customer value</div><Field label="Lifetime value"><input type="number" min="0" step="0.01" value={form.lifetimeValue} onChange={(e) => setForm({ ...form, lifetimeValue: e.target.value })} /></Field><Field label="Monthly recurring revenue"><input type="number" min="0" step="0.01" value={form.monthlyRecurringRevenue} onChange={(e) => setForm({ ...form, monthlyRecurringRevenue: e.target.value })} /></Field><Field label="Internal notes"><textarea rows="4" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field><div className="form-actions"><button type="button" className="btn" onClick={() => setEditing(false)}>Cancel</button><button className="btn primary" disabled={saving}>{saving ? 'Saving…' : 'Save contact'}</button></div></form></Modal>}
  </main>;
}
