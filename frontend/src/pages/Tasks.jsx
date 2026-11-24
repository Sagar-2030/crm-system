import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, List, Plus, Search, Trash2 } from 'lucide-react';
import api, { errMsg, fmtDate, PRIORITIES, TASK_STATUSES } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { Alert, Empty, Field, Modal, Pager } from '../components/ui.jsx';
import { useToast } from '../ToastContext.jsx';

const blank = { title: '', description: '', dueDate: '', priority: 'Medium', type: 'Follow-up', lead: '', deal: '', assignedTo: '' };
const dateInputValue = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export default function Tasks() {
  const { isManager, canWrite } = useAuth();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tasks, setTasks] = useState([]);
  const [meta, setMeta] = useState({ page: 1, pages: 1 });
  const [filter, setFilter] = useState(() => searchParams.get('filter') || '');
  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [leads, setLeads] = useState([]);
  const [deals, setDeals] = useState([]);
  const [team, setTeam] = useState([]);
  const [error, setError] = useState('');
  const [show, setShow] = useState(false);
  const [form, setForm] = useState(blank);
  const [formError, setFormError] = useState('');
  const urlView = searchParams.get('view') === 'calendar' ? 'calendar' : 'list';
  const [view, setView] = useState(urlView);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const urlFilter = searchParams.get('filter') || '';
  const urlQuery = searchParams.get('q') || '';

  useEffect(() => {
    setFilter(TASK_STATUSES.includes(urlFilter) || urlFilter === 'overdue' ? urlFilter : '');
  }, [urlFilter]);

  useEffect(() => {
    setQ(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    setView(urlView);
  }, [urlView]);

  useEffect(() => {
    if (searchParams.get('create') === '1' && canWrite) {
      setForm({ ...blank, lead: searchParams.get('lead') || '', deal: searchParams.get('deal') || '' });
      setShow(true);
    }
    if (searchParams.get('create') === '1') setSearchParams((current) => { const next = new URLSearchParams(current); next.delete('create'); next.delete('lead'); next.delete('deal'); return next; }, { replace: true });
  }, [searchParams, setSearchParams, canWrite]);

  const load = useCallback(
    async (page = 1) => {
      try {
        const params = view === 'calendar'
          ? { page: 1, limit: 100, from: dateInputValue(month), to: dateInputValue(new Date(month.getFullYear(), month.getMonth() + 1, 0)) }
          : { page };
        if (q) params.q = q;
        if (filter === 'overdue') params.overdue = 'true';
        else if (filter) params.status = filter;
        const { data } = await api.get('/tasks', { params });
        setTasks(data.tasks);
        setMeta({ page: data.page, pages: data.pages });
        setError('');
      } catch (e) {
        setError(errMsg(e));
      }
    },
    [filter, q, view, month]
  );

  useEffect(() => {
    load(1);
  }, [load]);

  useEffect(() => {
    api.get('/leads/board').then((r) => setLeads(r.data.leads)).catch(() => {});
    api.get('/deals', { params: { limit: 100 } }).then((r) => setDeals(r.data.deals || [])).catch(() => {});
    if (isManager) api.get('/users', { params: { active: 'true' } }).then((r) => setTeam(r.data.users)).catch(() => {});
  }, [isManager]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const changeView = (nextView) => {
    setView(nextView);
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (nextView === 'calendar') next.set('view', 'calendar');
      else next.delete('view');
      return next;
    }, { replace: true });
  };

  const submit = async (e) => {
    e.preventDefault();
    setFormError('');
    try {
      const body = { ...form };
      if (!body.lead) delete body.lead;
      if (!body.deal) delete body.deal;
      if (!body.assignedTo) delete body.assignedTo;
      await api.post('/tasks', body);
      toast('Task created');
      setShow(false);
      setForm(blank);
      load(1);
    } catch (err) {
      setFormError(errMsg(err));
    }
  };

  const setStatus = async (id, status) => {
    try {
      await api.patch(`/tasks/${id}`, { status });
      toast(status === 'Completed' ? 'Task marked complete' : 'Task status updated');
      load(meta.page);
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const remove = async (id) => {
    if (!window.confirm('Delete this task?')) return;
    try {
      await api.delete(`/tasks/${id}`);
      toast('Task deleted');
      load(meta.page);
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const isOverdue = (t) => t.status !== 'Completed' && new Date(t.dueDate) < new Date();
  const calendarStart = new Date(month.getFullYear(), month.getMonth(), 1);
  calendarStart.setDate(calendarStart.getDate() - calendarStart.getDay());
  const calendarDays = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(calendarStart);
    date.setDate(calendarStart.getDate() + index);
    return date;
  });
  const tasksByDate = tasks.reduce((grouped, task) => {
    const key = task.dueDate ? String(task.dueDate).slice(0, 10) : '';
    (grouped[key] ||= []).push(task);
    return grouped;
  }, {});

  return (
    <div>
      <div className="page-head">
        <h2>Tasks</h2>
        <div className="task-page-actions"><div className="view-switch" role="group" aria-label="Task view"><button type="button" className={view === 'list' ? 'active' : ''} onClick={() => changeView('list')} aria-pressed={view === 'list'}><List size={15} /> List</button><button type="button" className={view === 'calendar' ? 'active' : ''} onClick={() => changeView('calendar')} aria-pressed={view === 'calendar'}><CalendarDays size={15} /> Calendar</button></div>{canWrite && <button className="btn primary" onClick={() => setShow(true)}><Plus size={16} /> New task</button>}</div>
      </div>
      <div className="card toolbar">
        <div className="search">
          <Search size={16} />
          <input placeholder="Search task title or description" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All tasks</option>
          {TASK_STATUSES.map((s) => (
            <option key={s}>{s}</option>
          ))}
          <option value="overdue">Overdue</option>
        </select>
      </div>
      <Alert>{error}</Alert>
      {view === 'calendar' ? <section className="task-calendar card" aria-label="Task calendar">
        <header className="task-calendar-header"><button type="button" className="icon-btn" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft size={18} /></button><div><h3>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3><button className="calendar-today" type="button" onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Today</button></div><button type="button" className="icon-btn" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight size={18} /></button></header>
        <div className="calendar-grid calendar-weekdays">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <span key={day}>{day}</span>)}</div>
        <div className="calendar-grid">{calendarDays.map((date) => { const key = dateInputValue(date); const dayTasks = tasksByDate[key] || []; const inMonth = date.getMonth() === month.getMonth(); return <div className={`calendar-day${inMonth ? '' : ' outside-month'}${key === dateInputValue(new Date()) ? ' is-today' : ''}`} key={key}><span className="calendar-day-number">{date.getDate()}</span><div className="calendar-day-tasks">{dayTasks.slice(0, 3).map((task) => <div key={task._id} className={`calendar-task${task.status === 'Completed' ? ' is-complete' : ''}`} title={`${task.title} · ${task.type || 'Follow-up'}`}>{task.title}</div>)}{dayTasks.length > 3 && <span className="calendar-more">+{dayTasks.length - 3} more</span>}</div></div>; })}</div>
        {!tasks.length && <Empty>No tasks are scheduled in this month.</Empty>}
      </section> : <div className="card table-wrap">
        {tasks.length === 0 ? (
          <Empty>No tasks found.</Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Task</th>
                <th>Related record</th>
                <th>Assigned to</th>
                <th>Due</th>
                <th>Priority</th>
                <th>Type</th>
                <th>Status</th>
                {canWrite && <th />}
              </tr>
            </thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t._id}>
                  <td>
                    <strong>{t.title}</strong>
                    {t.description && <div className="muted small">{t.description}</div>}
                  </td>
                  <td>{t.deal ? <Link to={`/deals/${t.deal._id}`}>{t.deal.title}</Link> : t.lead ? <Link to={`/leads/${t.lead._id}`}>{t.lead.name}</Link> : '—'}</td>
                  <td>{t.assignedTo ? t.assignedTo.name : '—'}</td>
                  <td className={isOverdue(t) ? 'overdue' : ''}>{fmtDate(t.dueDate)}</td>
                  <td>
                    <span className={`badge prio-${t.priority}`}>{t.priority}</span>
                  </td>
                  <td>{t.type || 'Follow-up'}</td>
                  <td>
                    {canWrite ? <select value={t.status} onChange={(e) => setStatus(t._id, e.target.value)}>
                      {TASK_STATUSES.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select> : t.status}
                  </td>
                  {canWrite && (
                    <td>
                      <button className="icon-btn" onClick={() => remove(t._id)} aria-label="Delete task">
                        <Trash2 size={16} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>}
      {view === 'list' && <Pager page={meta.page} pages={meta.pages} onChange={load} />}

      {show && canWrite && (
        <Modal title="New task" onClose={() => setShow(false)}>
          <form onSubmit={submit} className="form-grid">
            <Alert>{formError}</Alert>
            <Field label="Title *">
              <input value={form.title} onChange={set('title')} required />
            </Field>
            <Field label="Description">
              <textarea rows="2" value={form.description} onChange={set('description')} />
            </Field>
            <Field label="Due date *">
              <input type="date" value={form.dueDate} onChange={set('dueDate')} required />
            </Field>
            <Field label="Priority">
              <select value={form.priority} onChange={set('priority')}>
                {PRIORITIES.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </Field>
            <Field label="Activity type"><select value={form.type} onChange={set('type')}><option>Follow-up</option><option>Meeting</option><option>Call</option><option>Email</option></select></Field>
            <Field label="Related lead">
              <select value={form.lead} onChange={(event) => setForm({ ...form, lead: event.target.value, deal: '' })}>
                <option value="">None</option>
                {leads.map((l) => (
                  <option key={l._id} value={l._id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Related deal">
              <select value={form.deal} onChange={(event) => setForm({ ...form, deal: event.target.value, lead: '' })}>
                <option value="">None</option>
                {deals.map((deal) => <option key={deal._id} value={deal._id}>{deal.title}{deal.contact?.name ? ` · ${deal.contact.name}` : ''}</option>)}
              </select>
            </Field>
            {isManager && (
              <Field label="Assign to">
                <select value={form.assignedTo} onChange={set('assignedTo')}>
                  <option value="">Myself</option>
                  {team.map((u) => (
                    <option key={u._id} value={u._id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <div className="form-actions">
              <button type="button" className="btn" onClick={() => setShow(false)}>
                Cancel
              </button>
              <button className="btn primary">Save task</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
