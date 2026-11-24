const Task = require('../models/Task');
const Deal = require('../models/Deal');
const { TASK_STATUSES, TASK_PRIORITIES, TASK_TYPES } = require('../config/constants');
const { ApiError, asyncHandler } = require('../middleware/error');
const { emitEvent } = require('../services/phase10');
const { isManagerOrAbove } = require('../middleware/auth');
const { assertId, escapeRegex, getAccessibleLead, getAssignableUser, paginate, pick } = require('../utils/helpers');

const parseDate = (v) => {
  const d = new Date(v);
  if (!v || Number.isNaN(d.getTime())) throw new ApiError(400, 'A valid due date is required');
  return d;
};

const loadAccessibleTask = async (id, user) => {
  assertId(id, 'task id');
  const task = await Task.findById(id);
  if (!task) throw new ApiError(404, 'Task not found');
  if (!isManagerOrAbove(user) && String(task.assignedTo) !== String(user._id)) {
    throw new ApiError(403, 'You do not have access to this task');
  }
  return task;
};

const loadAccessibleDeal = async (id, user) => {
  assertId(id, 'deal id');
  const deal = await Deal.findById(id);
  if (!deal) throw new ApiError(404, 'Deal not found');
  if (!isManagerOrAbove(user) && String(deal.owner) !== String(user._id)) throw new ApiError(403, 'You do not have access to this deal');
  return deal;
};

exports.list = asyncHandler(async (req, res) => {
  const { status, lead, deal, overdue, assignedTo, q, from, to } = req.query;
  const filter = isManagerOrAbove(req.user) ? {} : { assignedTo: req.user._id };

  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ title: rx }, { description: rx }];
  }
  if (status) {
    if (!TASK_STATUSES.includes(status)) throw new ApiError(400, 'Invalid status filter');
    filter.status = status;
  }
  if (lead) {
    assertId(lead, 'lead id');
    filter.lead = lead;
  }
  if (deal) {
    const accessibleDeal = await loadAccessibleDeal(deal, req.user);
    filter.deal = accessibleDeal._id;
  }
  if (assignedTo && isManagerOrAbove(req.user)) {
    assertId(assignedTo, 'assignee id');
    filter.assignedTo = assignedTo;
  }
  if (overdue === 'true') {
    filter.status = { $ne: 'Completed' };
    filter.dueDate = { $lt: new Date() };
  }

  if (from || to) {
    const dueDate = {};
    if (from) {
      const start = new Date(from);
      if (Number.isNaN(start.getTime())) throw new ApiError(400, 'Invalid start date');
      start.setHours(0, 0, 0, 0);
      dueDate.$gte = start;
    }
    if (to) {
      const end = new Date(to);
      if (Number.isNaN(end.getTime())) throw new ApiError(400, 'Invalid end date');
      end.setHours(23, 59, 59, 999);
      dueDate.$lte = end;
    }
    filter.dueDate = { ...(filter.dueDate || {}), ...dueDate };
  }

  const { page, limit, skip } = paginate(req.query);
  const [tasks, total] = await Promise.all([
    Task.find(filter).populate('assignedTo', 'name').populate('lead', 'name').populate('deal', 'title').sort({ dueDate: 1 }).skip(skip).limit(limit),
    Task.countDocuments(filter),
  ]);
  res.json({ tasks, total, page, pages: Math.ceil(total / limit) });
});

exports.notifications = asyncHandler(async (req, res) => {
  const scope = isManagerOrAbove(req.user) ? {} : { assignedTo: req.user._id };
  const now = new Date();
  const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const openTasks = { ...scope, status: { $ne: 'Completed' } };
  const overdueFilter = { ...openTasks, dueDate: { $lt: now } };
  const upcomingFilter = { ...openTasks, dueDate: { $gte: now, $lte: nextWeek } };

  const [overdueCount, upcomingCount, overdue, upcoming] = await Promise.all([
    Task.countDocuments(overdueFilter),
    Task.countDocuments(upcomingFilter),
    Task.find(overdueFilter)
      .populate('assignedTo', 'name')
      .populate('lead', 'name')
      .populate('deal', 'title')
      .sort({ dueDate: 1 })
      .limit(5),
    Task.find(upcomingFilter)
      .populate('assignedTo', 'name')
      .populate('lead', 'name')
      .populate('deal', 'title')
      .sort({ dueDate: 1 })
      .limit(5),
  ]);

  res.json({ overdueCount, upcomingCount, overdue, upcoming });
});

exports.create = asyncHandler(async (req, res) => {
  const { title, description, dueDate, startDate, priority, type = 'Follow-up', lead, deal, assignedTo, category, tags = [], estimatedDuration } = req.body || {};
  if (typeof title !== 'string' || !title.trim()) throw new ApiError(400, 'Task title is required');
  if (priority !== undefined && !TASK_PRIORITIES.includes(priority)) throw new ApiError(400, 'Invalid priority');
  if (!TASK_TYPES.includes(type)) throw new ApiError(400, 'Invalid task type');
  if (!Array.isArray(tags) || tags.some((tag) => typeof tag !== 'string' || tag.length > 40) || tags.length > 20) throw new ApiError(400, 'Tags must be up to 20 short text values');
  if (estimatedDuration !== undefined && (!Number.isInteger(Number(estimatedDuration)) || Number(estimatedDuration) < 0 || Number(estimatedDuration) > 100000)) throw new ApiError(400, 'Invalid estimated duration');

  if (lead) await getAccessibleLead(lead, req.user);
  if (lead && deal) throw new ApiError(400, 'A task can be linked to a lead or a deal, not both');
  if (deal) await loadAccessibleDeal(deal, req.user);

  // Agents can only create tasks for themselves
  let assigneeId = req.user._id;
  if (isManagerOrAbove(req.user) && assignedTo) assigneeId = (await getAssignableUser(assignedTo))._id;

  const task = await Task.create({
    title: title.trim(),
    description,
    type,
    dueDate: parseDate(dueDate),
    startDate: startDate ? parseDate(startDate) : undefined,
    category: typeof category === 'string' ? category.trim().slice(0, 80) : undefined,
    tags,
    estimatedDuration: estimatedDuration === undefined ? undefined : Number(estimatedDuration),
    priority: priority || 'Medium',
    lead: lead || undefined,
    deal: deal || undefined,
    assignedTo: assigneeId,
    createdBy: req.user._id,
  });
  await emitEvent('task.created', task, req.user._id);
  await task.populate([{ path: 'assignedTo', select: 'name' }, { path: 'lead', select: 'name' }, { path: 'deal', select: 'title' }]);
  res.status(201).json({ task });
});

exports.update = asyncHandler(async (req, res) => {
  const task = await loadAccessibleTask(req.params.id, req.user);
  const wasCompleted = task.status === 'Completed';
  const manager = isManagerOrAbove(req.user);

  // Agents may only change status (completion progress) on their own tasks
  const allowed = manager ? ['title', 'description', 'dueDate', 'startDate', 'priority', 'status', 'type', 'category', 'tags', 'estimatedDuration', 'actualDuration'] : ['status'];
  const data = pick(req.body || {}, [...allowed, ...(manager ? ['deal'] : [])]);

  if (data.status !== undefined && !TASK_STATUSES.includes(data.status)) throw new ApiError(400, 'Invalid status');
  if (data.priority !== undefined && !TASK_PRIORITIES.includes(data.priority)) throw new ApiError(400, 'Invalid priority');
  if (data.type !== undefined && !TASK_TYPES.includes(data.type)) throw new ApiError(400, 'Invalid task type');
  if (data.title !== undefined && !String(data.title).trim()) throw new ApiError(400, 'Task title is required');
  if (data.dueDate !== undefined) data.dueDate = parseDate(data.dueDate);
  if (data.startDate !== undefined) data.startDate = data.startDate ? parseDate(data.startDate) : null;
  if (data.tags !== undefined && (!Array.isArray(data.tags) || data.tags.length > 20 || data.tags.some((tag) => typeof tag !== 'string' || tag.length > 40))) throw new ApiError(400, 'Invalid task tags');
  for (const key of ['estimatedDuration', 'actualDuration']) if (data[key] !== undefined && (!Number.isInteger(Number(data[key])) || Number(data[key]) < 0 || Number(data[key]) > 100000)) throw new ApiError(400, `Invalid ${key}`);

  if (manager && req.body.assignedTo) task.assignedTo = (await getAssignableUser(req.body.assignedTo))._id;
  if (manager && data.deal !== undefined) {
    if (data.deal) await loadAccessibleDeal(data.deal, req.user);
    task.deal = data.deal || undefined;
    delete data.deal;
  }
  if (data.status === 'Completed' && task.status !== 'Completed') task.completedAt = new Date();
  if (data.status && data.status !== 'Completed') task.completedAt = undefined;

  Object.assign(task, data);
  await task.save();
  if (!wasCompleted && task.status === 'Completed') await emitEvent('task.completed', task, req.user._id);
  await task.populate([{ path: 'assignedTo', select: 'name' }, { path: 'lead', select: 'name' }, { path: 'deal', select: 'title' }]);
  res.json({ task });
});

exports.remove = asyncHandler(async (req, res) => {
  const task = await loadAccessibleTask(req.params.id, req.user);
  await task.deleteOne();
  res.json({ message: 'Task deleted' });
});
