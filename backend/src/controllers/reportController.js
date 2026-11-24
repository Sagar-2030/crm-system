const Lead = require('../models/Lead');
const Task = require('../models/Task');
const Activity = require('../models/Activity');
const User = require('../models/User');
const Deal = require('../models/Deal');
const { asyncHandler, ApiError } = require('../middleware/error');
const { assertId, dateAtTimezone } = require('../utils/helpers');
const { connectDB } = require('../config/db');
const { randomUUID } = require('crypto');
const { STAGES, SOURCES, ACTIVITY_TYPES } = require('../config/constants');
const OrganizationMembership = require('../models/OrganizationMembership');
const { recordAudit } = require('../utils/audit');

const REPORT_ENTITIES = {
  leads: { model: () => require('../models/Lead'), fields: ['name', 'organization', 'email', 'source', 'stage', 'dealValue', 'probability', 'expectedCloseDate', 'createdAt', 'assignedTo'] },
  contacts: { model: () => require('../models/Contact'), fields: ['name', 'organization', 'email', 'category', 'status', 'lifetimeValue', 'monthlyRecurringRevenue', 'createdAt', 'assignedTo'] },
  deals: { model: () => require('../models/Deal'), fields: ['title', 'amount', 'currency', 'probability', 'status', 'expectedCloseDate', 'createdAt', 'owner'] },
  tasks: { model: () => require('../models/Task'), fields: ['title', 'type', 'dueDate', 'priority', 'status', 'estimatedDuration', 'actualDuration', 'createdAt', 'assignedTo'] },
};
const REPORT_NUMERIC_FIELDS = ['dealValue', 'probability', 'lifetimeValue', 'monthlyRecurringRevenue', 'amount', 'estimatedDuration', 'actualDuration'];
const parseReportConfig = (input) => {
  if (!input || typeof input !== 'object' || !REPORT_ENTITIES[input.entity]) throw new ApiError(400, 'Choose a supported report entity');
  const supported = REPORT_ENTITIES[input.entity].fields;
  const columns = [...new Set(Array.isArray(input.columns) ? input.columns : [])];
  if (!columns.length || columns.length > 12 || columns.some((field) => !supported.includes(field))) throw new ApiError(400, 'Select between 1 and 12 supported fields');
  const filters = Array.isArray(input.filters) ? input.filters : [];
  if (filters.length > 8 || filters.some((f) => !f || !supported.includes(f.field) || !['equals', 'contains', 'gte', 'lte'].includes(f.operator) || typeof f.value !== 'string' || f.value.length > 200)) throw new ApiError(400, 'Invalid report filters');
  const sort = input.sort || {};
  if (sort.field && (!supported.includes(sort.field) || !['asc', 'desc'].includes(sort.direction))) throw new ApiError(400, 'Invalid report sort');
  const groupBy = input.groupBy || '';
  const sumBy = input.sumBy || '';
  if (groupBy && !supported.includes(groupBy)) throw new ApiError(400, 'Invalid grouping field');
  if (sumBy && (!groupBy || sumBy === groupBy || !REPORT_NUMERIC_FIELDS.includes(sumBy) || !supported.includes(sumBy))) throw new ApiError(400, 'Choose a different numeric field to sum with grouping');
  return { entity: input.entity, columns, filters, sort: sort.field ? { field: sort.field, direction: sort.direction } : {}, groupBy, sumBy };
};

exports.savedList = asyncHandler(async (req, res) => {
  const rows = await (await connectDB()).query('SELECT id, name, configuration, created_at, updated_at FROM saved_reports WHERE organization_id=$1 AND owner_id=$2 ORDER BY updated_at DESC', [req.organization._id, req.user._id]);
  res.json({ reports: rows.rows.map((row) => ({ _id: row.id, name: row.name, configuration: JSON.parse(row.configuration), createdAt: row.created_at, updatedAt: row.updated_at })) });
});

exports.savedCreate = asyncHandler(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name || name.length > 100) throw new ApiError(400, 'Report name is required (maximum 100 characters)');
  const configuration = parseReportConfig(req.body.configuration);
  const id = randomUUID();
  const result = await (await connectDB()).query('INSERT INTO saved_reports (id, organization_id, owner_id, name, configuration) VALUES ($1,$2,$3,$4,$5) RETURNING id, name, configuration, created_at, updated_at', [id, req.organization._id, req.user._id, name, JSON.stringify(configuration)]);
  const row = result.rows[0];
  await recordAudit(req, 'report.saved', 'saved_report', id, { name });
  res.status(201).json({ report: { _id: row.id, name: row.name, configuration: JSON.parse(row.configuration), createdAt: row.created_at, updatedAt: row.updated_at } });
});

exports.savedUpdate = asyncHandler(async (req, res) => {
  assertId(req.params.id, 'report id');
  const name = String(req.body?.name || '').trim();
  if (!name || name.length > 100) throw new ApiError(400, 'Report name is required (maximum 100 characters)');
  const configuration = parseReportConfig(req.body.configuration);
  const result = await (await connectDB()).query('UPDATE saved_reports SET name=$1, configuration=$2, updated_at=NOW() WHERE id=$3 AND organization_id=$4 AND owner_id=$5 RETURNING id, name, configuration, created_at, updated_at', [name, JSON.stringify(configuration), req.params.id, req.organization._id, req.user._id]);
  if (!result.rows[0]) throw new ApiError(404, 'Saved report not found');
  const row = result.rows[0];
  await recordAudit(req, 'report.updated', 'saved_report', req.params.id, { name });
  res.json({ report: { _id: row.id, name: row.name, configuration: JSON.parse(row.configuration), createdAt: row.created_at, updatedAt: row.updated_at } });
});

exports.savedDelete = asyncHandler(async (req, res) => {
  assertId(req.params.id, 'report id');
  const result = await (await connectDB()).query('DELETE FROM saved_reports WHERE id=$1 AND organization_id=$2 AND owner_id=$3', [req.params.id, req.organization._id, req.user._id]);
  if (!result.rowCount) throw new ApiError(404, 'Saved report not found');
  await recordAudit(req, 'report.deleted', 'saved_report', req.params.id);
  res.json({ message: 'Saved report deleted' });
});

exports.preview = asyncHandler(async (req, res) => {
  const config = parseReportConfig(req.body?.configuration);
  const spec = REPORT_ENTITIES[config.entity];
  const Model = spec.model();
  const query = {};
  for (const filter of config.filters) {
    const numeric = REPORT_NUMERIC_FIELDS.includes(filter.field);
    const dateField = ['createdAt', 'expectedCloseDate', 'dueDate'].includes(filter.field);
    let value = filter.value;
    if (numeric) { value = Number(value); if (!Number.isFinite(value)) throw new ApiError(400, `Filter ${filter.field} must be numeric`); }
    if (['gte', 'lte'].includes(filter.operator)) {
      let operand = value;
      if (dateField) operand = dateAtTimezone(value, filter.operator === 'lte', req.body.timezone || 'UTC');
      else if (!numeric) operand = new Date(value);
      if (!numeric && Number.isNaN(operand.getTime())) throw new ApiError(400, `Filter ${filter.field} requires a valid date`);
      query[filter.field] = { ...(query[filter.field] || {}), [filter.operator === 'gte' ? '$gte' : '$lte']: operand };
    } else if (dateField && filter.operator === 'equals') {
      query[filter.field] = { $gte: dateAtTimezone(value, false, req.body.timezone || 'UTC'), $lte: dateAtTimezone(value, true, req.body.timezone || 'UTC') };
    } else if (filter.operator === 'contains') query[filter.field] = new RegExp(require('../utils/helpers').escapeRegex(value), 'i');
    else query[filter.field] = value;
  }
  const page = Math.max(1, Math.min(100000, Number.parseInt(req.body.page, 10) || 1));
  const limit = Math.max(1, Math.min(100, Number.parseInt(req.body.limit, 10) || 25));
  const sort = config.sort.field ? { [config.sort.field]: config.sort.direction === 'desc' ? -1 : 1 } : { createdAt: -1 };
  const total = await Model.countDocuments(query);
  if (config.groupBy) {
    if (total > 10000) throw new ApiError(413, 'Grouped reports are limited to 10,000 matching records. Add a filter to narrow this report.');
    const records = await Model.find(query).sort(sort).limit(10000);
    const groups = new Map();
    records.forEach((record) => {
      const value = record[config.groupBy] ?? '(empty)';
      const key = String(value);
      const group = groups.get(key) || { [config.groupBy]: value, recordCount: 0, ...(config.sumBy ? { [config.sumBy]: 0 } : {}) };
      group.recordCount += 1;
      if (config.sumBy) group[config.sumBy] += Number(record[config.sumBy] || 0);
      groups.set(key, group);
    });
    const rows = [...groups.values()].sort((a, b) => String(a[config.groupBy]).localeCompare(String(b[config.groupBy])));
    const columns = [config.groupBy, 'recordCount', ...(config.sumBy ? [config.sumBy] : [])];
    const start = (page - 1) * limit;
    await recordAudit(req, 'report.preview', config.entity, null, { matchedRecords: total, page, limit, grouped: true });
    res.json({ entity: config.entity, columns, rows: rows.slice(start, start + limit), total: rows.length, matchedRecords: total, page, pages: Math.ceil(rows.length / limit), grouped: true });
    return;
  }
  const records = await Model.find(query).sort(sort).skip((page - 1) * limit).limit(limit);
  const rows = records.map((record) => Object.fromEntries(config.columns.map((field) => [field, record[field] ?? null])));
  await recordAudit(req, 'report.preview', config.entity, null, { matchedRecords: total, page, limit });
  res.json({ entity: config.entity, columns: config.columns, rows, total, page, pages: Math.ceil(total / limit), grouped: false });
});

const buildDateRange = (from, to, timezone = 'UTC') => {
  const range = {};
  if (from) {
    range.$gte = dateAtTimezone(from, false, timezone);
  }
  if (to) {
    range.$lte = dateAtTimezone(to, true, timezone);
  }
  if (from && to && range.$gte > range.$lte) throw new ApiError(400, 'Start date must be on or before end date');
  return Object.keys(range).length ? range : null;
};

// Reports are restricted to managers and super admins at the route level.
exports.overview = asyncHandler(async (req, res) => {
  const { from, to, assignedTo, source, leadStage } = req.query;
  const range = buildDateRange(from, to, req.query.timezone || 'UTC');
  const leadMatch = {};
  if (range) leadMatch.createdAt = range;
  if (assignedTo) {
    assertId(assignedTo, 'assignee id');
    leadMatch.assignedTo = assignedTo;
  }
  if (source) { if (typeof source !== 'string' || source.length > 80) throw new ApiError(400, 'Invalid source filter'); leadMatch.source = source; }
  if (leadStage) { if (!STAGES.includes(leadStage)) throw new ApiError(400, 'Invalid lead stage filter'); leadMatch.stage = leadStage; }
  if (source && !SOURCES.includes(source)) throw new ApiError(400, 'Invalid source filter');

  const conversionMatch = {
    ...(leadMatch.assignedTo ? { assignedTo: leadMatch.assignedTo } : {}),
    ...(leadMatch.source ? { source: leadMatch.source } : {}),
    stage: 'Converted',
    ...(leadStage && leadStage !== 'Converted' ? { _id: { $in: [] } } : {}),
    convertedAt: range || { $exists: true },
  };
  const [byStage, bySource, monthly, conversionMonthly, customersMonthly, revenueMonthly, dealByStage] = await Promise.all([
    Lead.aggregate([
      { $match: leadMatch },
      { $group: { _id: '$stage', count: { $sum: 1 } } },
    ]),
    Lead.aggregate([
      { $match: leadMatch },
      {
        $group: {
          _id: '$source',
          total: { $sum: 1 },
          converted: { $sum: 0 },
        },
      },
      { $sort: { total: -1 } },
    ]),
    Lead.aggregate([
      { $match: conversionMatch },
      { $group: { _id: { y: { $year: '$convertedAt' }, m: { $month: '$convertedAt' } }, converted: { $sum: 1 } } },
      { $sort: { '_id.y': 1, '_id.m': 1 } },
    ]),
    Lead.aggregate([
      { $match: leadMatch },
      {
        $group: {
          _id: { y: { $year: '$createdAt' }, m: { $month: '$createdAt' } },
          created: { $sum: 1 },
          converted: { $sum: { $cond: [{ $eq: ['$stage', 'Converted'] }, 1, 0] } },
        },
      },
      { $sort: { '_id.y': 1, '_id.m': 1 } },
    ]),
    require('../models/Contact').aggregate([
      { $match: { ...(range ? { createdAt: range } : {}), $or: [{ category: 'Customer' }, { category: { $exists: false } }] } },
      { $group: { _id: { y: { $year: '$createdAt' }, m: { $month: '$createdAt' } }, customers: { $sum: 1 } } },
      { $sort: { '_id.y': 1, '_id.m': 1 } },
    ]),
    Lead.aggregate([
      { $match: { ...(leadMatch.assignedTo ? { assignedTo: leadMatch.assignedTo } : {}), ...(leadMatch.source ? { source: leadMatch.source } : {}), ...(leadStage && leadStage !== 'Converted' ? { _id: { $in: [] } } : {}), stage: 'Converted', convertedAt: { $exists: true, ...(range || {}) } } },
      { $group: { _id: { y: { $year: '$convertedAt' }, m: { $month: '$convertedAt' } }, revenue: { $sum: { $ifNull: ['$dealValue', 0] } }, deals: { $sum: 1 } } },
      { $sort: { '_id.y': 1, '_id.m': 1 } },
    ]),
    Lead.aggregate([
      { $match: leadMatch },
      { $group: { _id: '$stage', value: { $sum: { $ifNull: ['$dealValue', 0] } }, count: { $sum: 1 } } },
    ]),
  ]);

  res.json({
    bySource: bySource.map((r) => ({
      source: r._id || 'Other',
      total: r.total,
      converted: r.converted,
      conversionRate: r.total ? Math.round((r.converted / r.total) * 1000) / 10 : 0,
    })),
    byStage: byStage.map((r) => ({ stage: r._id, count: r.count })),
    monthly: [...new Set([...monthly, ...conversionMonthly].map((r) => `${r._id.y}-${String(r._id.m).padStart(2, '0')}`))].sort().map((month) => ({
      month,
      created: monthly.find((r) => `${r._id.y}-${String(r._id.m).padStart(2, '0')}` === month)?.created || 0,
      converted: conversionMonthly.find((r) => `${r._id.y}-${String(r._id.m).padStart(2, '0')}` === month)?.converted || 0,
    })),
    customersMonthly: customersMonthly.map((r) => ({ month: `${r._id.y}-${String(r._id.m).padStart(2, '0')}`, customers: r.customers })),
    revenueMonthly: revenueMonthly.map((r) => ({ month: `${r._id.y}-${String(r._id.m).padStart(2, '0')}`, revenue: r.revenue, deals: r.deals })),
    dealByStage: dealByStage.map((r) => ({ stage: r._id, value: r.value, count: r.count })),
  });
});

exports.summary = asyncHandler(async (req, res) => {
  const range = buildDateRange(req.query.from, req.query.to, req.query.timezone || 'UTC');
  const ownerId = req.query.ownerId || req.query.assignedTo || '';
  if (ownerId) assertId(ownerId, 'owner id');
  const leadFilter = { ...(range ? { createdAt: range } : {}), ...(ownerId ? { assignedTo: ownerId } : {}) };
  const dealBase = { ...(range ? { createdAt: range } : {}), ...(ownerId ? { owner: ownerId } : {}) };
  const taskFilter = { ...(range ? { createdAt: range } : {}), ...(ownerId ? { assignedTo: ownerId } : {}) };
  const leadSource = req.query.source || '';
  const leadStage = req.query.leadStage || '';
  if (leadSource) { if (!SOURCES.includes(leadSource)) throw new ApiError(400, 'Invalid source filter'); leadFilter.source = leadSource; }
  if (leadStage) { if (!STAGES.includes(leadStage)) throw new ApiError(400, 'Invalid lead stage filter'); leadFilter.stage = leadStage; }
  const noLeadRows = { _id: { $in: [] } };
  const dealStatus = req.query.dealStatus || '';
  if (dealStatus && !['Open', 'Won', 'Lost'].includes(dealStatus)) throw new ApiError(400, 'Invalid deal status filter');
  const activityType = req.query.activityType || '';
  if (activityType && !ACTIVITY_TYPES.includes(activityType)) throw new ApiError(400, 'Invalid activity type filter');
  const dealStageId = req.query.dealStageId || '';
  if (dealStageId) assertId(dealStageId, 'deal stage id');
  if (dealStageId) dealBase.stage = dealStageId;
  const noDealRows = { _id: { $in: [] } };
  const contactFilter = { ...(range ? { createdAt: range } : {}), ...(ownerId ? { assignedTo: ownerId } : {}) };
  const now = new Date();
  const [contacts, leads, qualifiedLeads, convertedLeads, activeDeals, wonDeals, lostDeals, totalTasks, completedTasks, cancelledTasks, pendingTasks, overdueTasks, upcomingMeetings, leadActivities, contactActivities, dealActivities, openValues, wonValues, lostValues, wonCycle] = await Promise.all([
    require('../models/Contact').countDocuments(contactFilter),
    Lead.countDocuments(leadFilter),
    Lead.countDocuments({ ...leadFilter, ...(leadStage && leadStage !== 'Qualified' ? noLeadRows : {}), stage: 'Qualified' }),
    Lead.countDocuments({ ...leadFilter, ...(leadStage && leadStage !== 'Converted' ? noLeadRows : {}), stage: 'Converted' }),
    Deal.countDocuments({ ...dealBase, ...(dealStatus && dealStatus !== 'Open' ? noDealRows : {}), status: 'Open' }),
    Deal.countDocuments({ ...dealBase, ...(dealStatus && dealStatus !== 'Won' ? noDealRows : {}), status: 'Won', ...(range ? { wonAt: range } : {}) }),
    Deal.countDocuments({ ...dealBase, ...(dealStatus && dealStatus !== 'Lost' ? noDealRows : {}), status: 'Lost', ...(range ? { lostAt: range } : {}) }),
    Task.countDocuments(taskFilter),
    Task.countDocuments({ ...taskFilter, status: 'Completed' }),
    Task.countDocuments({ ...taskFilter, status: 'Cancelled' }),
    Task.countDocuments({ ...taskFilter, status: { $in: ['Pending', 'To Do', 'In Progress'] } }),
    Task.countDocuments({ ...taskFilter, status: { $in: ['Pending', 'To Do', 'In Progress'] }, dueDate: { $lt: now } }),
    Task.countDocuments({ ...(ownerId ? { assignedTo: ownerId } : {}), type: 'Meeting', status: { $in: ['Pending', 'To Do', 'In Progress'] }, dueDate: { $gte: now } }),
    Activity.countDocuments({ ...(range ? { createdAt: range } : {}), ...(activityType ? { type: activityType } : {}) }),
    require('../models/ContactActivity').countDocuments({ ...(range ? { createdAt: range } : {}), ...(activityType ? { type: activityType } : {}) }),
    require('../models/DealActivity').countDocuments({ ...(range ? { createdAt: range } : {}), ...(activityType ? { type: activityType } : {}) }),
    Deal.aggregate([{ $match: { ...dealBase, ...(dealStatus && dealStatus !== 'Open' ? noDealRows : {}), status: 'Open' } }, { $group: { _id: '$currency', count: { $sum: 1 }, value: { $sum: { $ifNull: ['$amount', 0] } }, weightedValue: { $sum: { $multiply: [{ $ifNull: ['$amount', 0] }, { $divide: [{ $ifNull: ['$probability', 0] }, 100] }] } } } }]),
    Deal.aggregate([{ $match: { ...dealBase, ...(dealStatus && dealStatus !== 'Won' ? noDealRows : {}), status: 'Won', ...(range ? { wonAt: range } : {}) } }, { $group: { _id: '$currency', count: { $sum: 1 }, value: { $sum: { $ifNull: ['$amount', 0] } } } }]),
    Deal.aggregate([{ $match: { ...dealBase, ...(dealStatus && dealStatus !== 'Lost' ? noDealRows : {}), status: 'Lost', ...(range ? { lostAt: range } : {}) } }, { $group: { _id: '$currency', count: { $sum: 1 }, value: { $sum: { $ifNull: ['$amount', 0] } } } }]),
    Deal.find({ ...dealBase, ...(dealStatus && dealStatus !== 'Won' ? noDealRows : {}), status: 'Won', wonAt: { $exists: true, ...(range || {}) } }),
  ]);
  const leadConversionRate = leads ? Math.round(convertedLeads / leads * 1000) / 10 : null;
  const decidedDeals = wonDeals + lostDeals;
  const eligibleTasks = totalTasks - cancelledTasks;
  const taskCompletionRate = eligibleTasks ? Math.round(completedTasks / eligibleTasks * 1000) / 10 : null;
  const countByCurrency = (rows) => rows.map((row) => ({ currency: row._id || 'USD', count: row.count, value: row.value }));
  const cycleMap = new Map();
  wonCycle.forEach((deal) => {
    if (!deal.createdAt || !deal.wonAt) return;
    const currency = deal.currency || 'USD';
    const value = cycleMap.get(currency) || { currency, totalDays: 0, count: 0 };
    value.totalDays += Math.max(0, (new Date(deal.wonAt) - new Date(deal.createdAt)) / 86400000);
    value.count += 1;
    cycleMap.set(currency, value);
  });
  const wonCycleDays = [...cycleMap.values()].map((row) => ({ currency: row.currency, days: Math.round(row.totalDays / row.count * 10) / 10, count: row.count }));
  res.json({
    crm: { contacts, leads, qualifiedLeads, convertedLeads, activeDeals, wonDeals, lostDeals, leadConversionRate, dealWinRate: decidedDeals ? Math.round(wonDeals / decidedDeals * 1000) / 10 : null },
    tasks: { total: totalTasks, completed: completedTasks, pending: pendingTasks, overdue: overdueTasks, upcomingMeetings, taskCompletionRate },
    activities: { logged: leadActivities + contactActivities + dealActivities },
    pipeline: { open: openValues.map((row) => ({ currency: row._id || 'USD', deals: row.count, value: row.value, weightedValue: row.weightedValue })), wonRevenue: countByCurrency(wonValues), lostValue: countByCurrency(lostValues) },
    averageSalesCycleDays: wonCycleDays,
  });
});

exports.team = asyncHandler(async (req, res) => {
  const range = buildDateRange(req.query.from, req.query.to, req.query.timezone || 'UTC');
  const dateMatch = range ? { createdAt: range } : {};
  const ownerId = req.query.ownerId || '';
  if (ownerId) assertId(ownerId, 'owner id');
  const ownerMatch = ownerId ? { assignedTo: ownerId } : {};
  if (req.query.source && !SOURCES.includes(req.query.source)) throw new ApiError(400, 'Invalid source filter');
  if (req.query.leadStage && !STAGES.includes(req.query.leadStage)) throw new ApiError(400, 'Invalid lead stage filter');
  if (req.query.activityType && !ACTIVITY_TYPES.includes(req.query.activityType)) throw new ApiError(400, 'Invalid activity type filter');
  const teamLeadMatch = { ...dateMatch, ...ownerMatch, ...(req.query.source ? { source: String(req.query.source).slice(0, 80) } : {}), ...(req.query.leadStage ? { stage: String(req.query.leadStage).slice(0, 40) } : {}) };
  const dealMatch = { ...dateMatch, ...(ownerId ? { owner: ownerId } : {}), ...(req.query.dealStageId ? { stage: req.query.dealStageId } : {}), ...(req.query.dealStatus ? { status: req.query.dealStatus } : {}), ...(req.query.source ? { source: String(req.query.source).slice(0, 80) } : {}) };
  if (req.query.dealStageId) assertId(req.query.dealStageId, 'deal stage id');
  if (req.query.dealStatus && !['Open', 'Won', 'Lost'].includes(req.query.dealStatus)) throw new ApiError(400, 'Invalid deal status filter');

  const now = new Date();
  const memberships = await OrganizationMembership.find({ organization: req.organization._id, status: 'active' });
  const memberIds = memberships.map((item) => item.user);
  const [users, leadAgg, taskAgg, overdueTaskAgg, actAgg, revenueAgg, dealAgg] = await Promise.all([
    memberIds.length ? User.find({ _id: { $in: memberIds }, isActive: true, ...(ownerId ? { _id: ownerId } : {}) }).sort({ name: 1 }) : [],
    Lead.aggregate([
      { $match: { ...teamLeadMatch, assignedTo: { $ne: null } } },
      {
        $group: {
          _id: '$assignedTo',
          leads: { $sum: 1 },
          converted: { $sum: { $cond: [{ $eq: ['$stage', 'Converted'] }, 1, 0] } },
        },
      },
    ]),
    Task.aggregate([
      { $match: { ...dateMatch, ...ownerMatch } },
      {
        $group: {
          _id: '$assignedTo',
          tasks: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$status', 'Completed'] }, 1, 0] } },
        },
      },
    ]),
    Task.aggregate([
      { $match: { ...dateMatch, ...ownerMatch, status: { $ne: 'Completed' }, dueDate: { $lt: now } } },
      { $group: { _id: '$assignedTo', overdue: { $sum: 1 } } },
    ]),
    Activity.aggregate([{ $match: { ...dateMatch, ...(ownerId ? { user: ownerId } : {}), ...(req.query.activityType ? { type: req.query.activityType } : {}) } }, { $group: { _id: '$user', activities: { $sum: 1 } } }]),
    Lead.aggregate([
      { $match: { ...(range ? { convertedAt: range } : {}), ...ownerMatch, ...(req.query.source ? { source: String(req.query.source).slice(0, 80) } : {}), ...(req.query.leadStage && req.query.leadStage !== 'Converted' ? { _id: { $in: [] } } : {}), assignedTo: { $ne: null }, stage: 'Converted', convertedAt: { $exists: true, ...(range || {}) } } },
      { $group: { _id: '$assignedTo', revenue: { $sum: { $ifNull: ['$dealValue', 0] } } } },
    ]),
    Deal.aggregate([
      { $match: dealMatch },
      { $group: {
        _id: { owner: '$owner', currency: '$currency' },
        deals: { $sum: 1 },
        won: { $sum: { $cond: [{ $eq: ['$status', 'Won'] }, 1, 0] } },
        lost: { $sum: { $cond: [{ $eq: ['$status', 'Lost'] }, 1, 0] } },
        value: { $sum: { $ifNull: ['$amount', 0] } },
      } },
    ]),
  ]);

  const idx = (arr) => Object.fromEntries(arr.map((r) => [String(r._id), r]));
  const L = idx(leadAgg);
  const T = idx(taskAgg);
  const A = idx(actAgg);
  const R = idx(revenueAgg);
  const O = idx(overdueTaskAgg);
  const dealByOwner = new Map();
  dealAgg.forEach((row) => {
    const ownerId = String(row._id.owner || 'unassigned');
    if (!dealByOwner.has(ownerId)) dealByOwner.set(ownerId, { ownedDeals: 0, wonDeals: 0, lostDeals: 0, dealValues: [] });
    const item = dealByOwner.get(ownerId);
    item.ownedDeals += row.deals;
    item.wonDeals += row.won;
    item.lostDeals += row.lost;
    item.dealValues.push({ currency: row._id.currency || 'USD', value: row.value, deals: row.deals });
  });

  const team = users.map((u) => {
    const id = String(u._id);
    return {
      userId: u._id,
      name: u.name,
      role: u.role,
      department: u.department,
      jobTitle: u.jobTitle,
      monthlySalesTarget: u.monthlySalesTarget || 0,
      leads: (L[id] && L[id].leads) || 0,
      converted: (L[id] && L[id].converted) || 0,
      revenue: (R[id] && R[id].revenue) || 0,
      targetAttainment: (u.monthlySalesTarget || 0) > 0 ? Math.round(((R[id] && R[id].revenue || 0) / u.monthlySalesTarget) * 100) : null,
      tasks: (T[id] && T[id].tasks) || 0,
      tasksCompleted: (T[id] && T[id].completed) || 0,
      overdueTasks: (O[id] && O[id].overdue) || 0,
      ...(dealByOwner.get(id) || { ownedDeals: 0, wonDeals: 0, lostDeals: 0, dealValues: [] }),
      activities: (A[id] && A[id].activities) || 0,
    };
  });

  res.json({ team });
});
