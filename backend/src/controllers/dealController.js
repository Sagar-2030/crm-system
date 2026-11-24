const Deal = require('../models/Deal');
const Contact = require('../models/Contact');
const Pipeline = require('../models/Pipeline');
const PipelineStage = require('../models/PipelineStage');
const DealStageHistory = require('../models/DealStageHistory');
const DealActivity = require('../models/DealActivity');
const Task = require('../models/Task');
const Lead = require('../models/Lead');
const User = require('../models/User');
const { ApiError, asyncHandler } = require('../middleware/error');
const { isManagerOrAbove } = require('../middleware/auth');
const { assertId, escapeRegex, getAssignableUser, paginate, pick, dateAtTimezone } = require('../utils/helpers');
const { connectDB } = require('../config/db');
const { emitEvent } = require('../services/phase10');
const OrganizationMembership = require('../models/OrganizationMembership');

const openScope = (user) => (isManagerOrAbove(user) ? {} : { owner: user._id });
const parseOptionalDate = (value, label = 'Expected close date') => {
  if (value === '' || value === null || value === undefined) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new ApiError(400, `${label} is invalid`);
  return date;
};
const dateBoundary = (value, endOfDay, label, timezone = 'UTC') => {
  try { return dateAtTimezone(value, endOfDay, timezone); }
  catch (error) { if (error.status === 400) throw new ApiError(400, `Invalid ${label} date or timezone`); throw error; }
};
const validateAmount = (value) => {
  if (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 1e12) throw new ApiError(400, 'Amount must be between 0 and 1,000,000,000,000');
};
const parseNumber = (value, label) => {
  if ((typeof value !== 'number' && typeof value !== 'string') || (typeof value === 'string' && !value.trim()) || !Number.isFinite(Number(value))) throw new ApiError(400, `${label} must be a valid number`);
  return Number(value);
};
const validateProbability = (value) => {
  if (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 100) throw new ApiError(400, 'Probability must be between 0 and 100');
};

async function loadDeal(id, user) {
  assertId(id, 'deal id');
  const deal = await Deal.findById(id);
  if (!deal) throw new ApiError(404, 'Deal not found');
  if (!isManagerOrAbove(user) && String(deal.owner) !== String(user._id)) throw new ApiError(403, 'You do not have access to this deal');
  return deal;
}

async function loadAccessibleContact(id, user) {
  if (!id) return null;
  assertId(id, 'contact id');
  const contact = await Contact.findById(id);
  if (!contact) throw new ApiError(400, 'Contact does not exist');
  if (isManagerOrAbove(user)) return contact;
  if (String(contact.createdBy) === String(user._id)) return contact;
  if (contact.lead) {
    const linkedLead = await Lead.findById(contact.lead);
    if (linkedLead && String(linkedLead.assignedTo) === String(user._id)) return contact;
  }
  throw new ApiError(403, 'You do not have access to the selected contact');
}

async function getPipelineAndStage(pipelineId, stageId) {
  let pipeline;
  if (pipelineId) {
    assertId(pipelineId, 'pipeline id');
    pipeline = await Pipeline.findById(pipelineId);
  } else pipeline = await Pipeline.findOne({ isDefault: 1 });
  if (!pipeline) throw new ApiError(400, 'Pipeline does not exist');
  let stage;
  if (stageId) {
    assertId(stageId, 'stage id');
    stage = await PipelineStage.findOne({ _id: stageId, pipeline: pipeline._id });
  } else stage = await PipelineStage.findOne({ pipeline: pipeline._id, outcome: 'open' }).sort({ position: 1 });
  if (!stage) throw new ApiError(400, 'Stage does not exist in the selected pipeline');
  return { pipeline, stage };
}

const currencyCode = (value) => {
  const code = String(value || 'USD').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) throw new ApiError(400, 'Currency must be a three-letter currency code');
  return code;
};
const statusFor = (outcome) => outcome === 'won' ? 'Won' : outcome === 'lost' ? 'Lost' : 'Open';
const dealPopulate = async (deal) => deal.populate([
  { path: 'contact', select: 'name email phone organization' },
  { path: 'owner', select: 'name email' },
  { path: 'pipeline', select: 'name isDefault' },
  { path: 'stage', select: 'name position probability color outcome' },
]);

exports.list = asyncHandler(async (req, res) => {
  const { q, pipelineId, stageId, status, ownerId, currency, from, to, timezone = 'UTC' } = req.query;
  const filter = { ...openScope(req.user) };
  if (pipelineId) { assertId(pipelineId, 'pipeline id'); filter.pipeline = pipelineId; }
  if (stageId) { assertId(stageId, 'stage id'); filter.stage = stageId; }
  if (status) {
    if (!['Open', 'Won', 'Lost'].includes(status)) throw new ApiError(400, 'Invalid deal status filter');
    filter.status = status;
  }
  if (currency) filter.currency = currencyCode(currency);
  if (ownerId && isManagerOrAbove(req.user)) {
    if (ownerId === 'unassigned') filter.owner = null;
    else { assertId(ownerId, 'owner id'); filter.owner = ownerId; }
  }
  if (from || to) {
    filter.expectedCloseDate = {};
    if (from) filter.expectedCloseDate.$gte = dateBoundary(from, false, 'from', timezone);
    if (to) filter.expectedCloseDate.$lte = dateBoundary(to, true, 'to', timezone);
  }
  if (q) {
    const expression = new RegExp(escapeRegex(String(q).slice(0, 120)), 'i');
    const contactIds = await Contact.find({ $or: [{ name: expression }, { email: expression }, { organization: expression }] }).distinct('_id');
    filter.$and = [...(filter.$and || []), { $or: [{ title: expression }, { description: expression }, { contact: { $in: contactIds } }] }];
  }
  const { page, limit, skip } = paginate(req.query);
  const sorts = { newest: { createdAt: -1 }, updated: { updatedAt: -1 }, amount: { amount: -1 }, closeDate: { expectedCloseDate: 1 }, title: { title: 1 }, probability: { probability: -1 } };
  const [deals, total] = await Promise.all([Deal.find(filter).sort(sorts[req.query.sort] || sorts.updated).skip(skip).limit(limit), Deal.countDocuments(filter)]);
  for (const deal of deals) await dealPopulate(deal);
  res.json({ deals, total, page, pages: Math.ceil(total / limit) });
});

exports.board = asyncHandler(async (req, res) => {
  const { pipeline } = await getPipelineAndStage(req.query.pipelineId);
  const stages = await PipelineStage.find({ pipeline: pipeline._id }).sort({ position: 1 });
  const deals = await Deal.find({ ...openScope(req.user), pipeline: pipeline._id }).sort({ updatedAt: -1 });
  for (const deal of deals) await dealPopulate(deal);
  const upcomingTasks = deals.length ? await Task.find({ deal: { $in: deals.map((deal) => deal._id) }, status: { $ne: 'Completed' }, ...(isManagerOrAbove(req.user) ? {} : { assignedTo: req.user._id }) }).sort({ dueDate: 1 }) : [];
  for (const deal of deals) deal.nextActivity = upcomingTasks.find((task) => String(task.deal) === String(deal._id)) || null;
  const totals = stages.map((stage) => {
    const rows = deals.filter((deal) => String(deal.stage?._id || deal.stage) === String(stage._id));
    const amounts = new Map();
    for (const deal of rows) amounts.set(deal.currency, (amounts.get(deal.currency) || 0) + Number(deal.amount || 0));
    return { stageId: stage._id, count: rows.length, amounts: [...amounts.entries()].map(([currency, amount]) => ({ currency, amount })) };
  });
  res.json({ pipeline, stages, deals, totals });
});

exports.create = asyncHandler(async (req, res) => {
  const body = req.body || {};
  if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 160) throw new ApiError(400, 'Deal title is required and must be 160 characters or fewer');
  const amount = body.amount === undefined ? 0 : parseNumber(body.amount, 'Amount'); validateAmount(amount);
  const probability = body.probability === undefined ? undefined : parseNumber(body.probability, 'Probability');
  if (probability !== undefined) validateProbability(probability);
  if (body.priority !== undefined && !['Low', 'Medium', 'High'].includes(body.priority)) throw new ApiError(400, 'Priority must be Low, Medium, or High');
  const { pipeline, stage } = await getPipelineAndStage(body.pipelineId, body.stageId);
  const status = statusFor(stage.outcome);
  if (status === 'Lost' && !(typeof body.lostReason === 'string' && body.lostReason.trim())) throw new ApiError(400, 'A lost reason is required for a Lost deal');
  const contact = await loadAccessibleContact(body.contactId, req.user);
  let owner = req.user._id;
  if (isManagerOrAbove(req.user) && Object.prototype.hasOwnProperty.call(body, 'ownerId')) owner = body.ownerId ? (await getAssignableUser(body.ownerId))._id : undefined;
  else if (!isManagerOrAbove(req.user) && body.ownerId && String(body.ownerId) !== String(req.user._id)) throw new ApiError(403, 'Only managers can assign a deal to another owner');
  const db = await connectDB();
  const deal = await db.transaction(async () => {
    const created = await Deal.create({
    title: body.title.trim(), description: typeof body.description === 'string' ? body.description.trim().slice(0, 5000) : '',
    contact: contact?._id, owner, pipeline: pipeline._id, stage: stage._id, amount, currency: currencyCode(body.currency),
    probability: probability === undefined ? stage.probability : probability,
    expectedCloseDate: parseOptionalDate(body.expectedCloseDate), status, source: typeof body.source === 'string' ? body.source.trim().slice(0, 80) : '',
    priority: body.priority || 'Medium', createdBy: req.user._id,
    wonAt: status === 'Won' ? new Date() : undefined, lostAt: status === 'Lost' ? new Date() : undefined,
    lostReason: status === 'Lost' ? body.lostReason.trim().slice(0, 500) : undefined,
    });
    await DealStageHistory.create({ deal: created._id, newStage: stage._id, changedBy: req.user._id });
    if (status === 'Won' || status === 'Lost') await DealActivity.create({ deal: created._id, user: req.user._id, type: 'stage_change', notes: `Deal created in ${stage.name} (${status})` });
    return created;
  });
  await emitEvent('deal.created', deal, req.user._id);
  await dealPopulate(deal);
  res.status(201).json({ deal });
});

exports.get = asyncHandler(async (req, res) => {
  const deal = await loadDeal(req.params.id, req.user);
  await dealPopulate(deal);
  const [activities, history, tasks] = await Promise.all([
    DealActivity.find({ deal: deal._id }).populate('user', 'name').sort({ createdAt: -1 }).limit(100),
    DealStageHistory.find({ deal: deal._id }).populate('previousStage', 'name color').populate('newStage', 'name color').populate('changedBy', 'name').sort({ createdAt: -1 }).limit(100),
    Task.find({ deal: deal._id, ...(isManagerOrAbove(req.user) ? {} : { assignedTo: req.user._id }) }).populate('assignedTo', 'name').sort({ dueDate: 1 }).limit(100),
  ]);
  res.json({ deal, activities, history, tasks });
});

exports.update = asyncHandler(async (req, res) => {
  const deal = await loadDeal(req.params.id, req.user);
  const body = req.body || {};
  const data = pick(body, ['title', 'description', 'contactId', 'amount', 'currency', 'probability', 'expectedCloseDate', 'source', 'priority']);
  if (data.title !== undefined && (typeof data.title !== 'string' || !data.title.trim() || data.title.trim().length > 160)) throw new ApiError(400, 'Deal title is required and must be 160 characters or fewer');
  if (data.amount !== undefined) { data.amount = parseNumber(data.amount, 'Amount'); validateAmount(data.amount); }
  if (data.probability !== undefined) { data.probability = parseNumber(data.probability, 'Probability'); validateProbability(data.probability); }
  if (data.currency !== undefined) data.currency = currencyCode(data.currency);
  if (data.expectedCloseDate !== undefined) data.expectedCloseDate = parseOptionalDate(data.expectedCloseDate);
  if (data.description !== undefined && typeof data.description !== 'string') throw new ApiError(400, 'Description must be text');
  if (data.priority !== undefined && !['Low', 'Medium', 'High'].includes(data.priority)) throw new ApiError(400, 'Priority must be Low, Medium, or High');
  if (data.contactId !== undefined) {
    const contact = await loadAccessibleContact(data.contactId, req.user);
    deal.contact = contact?._id || undefined;
    delete data.contactId;
  }
  if (body.ownerId !== undefined) {
    if (!isManagerOrAbove(req.user)) throw new ApiError(403, 'Only managers can change deal ownership');
    if (body.ownerId) deal.owner = (await getAssignableUser(body.ownerId))._id;
    else deal.owner = undefined;
  }
  if (data.title !== undefined) data.title = data.title.trim();
  if (data.description !== undefined) data.description = data.description.trim().slice(0, 5000);
  if (data.source !== undefined) data.source = String(data.source || '').trim().slice(0, 80);
  Object.assign(deal, data);
  await deal.save();
  await dealPopulate(deal);
  res.json({ deal });
});

exports.setStage = asyncHandler(async (req, res) => {
  const deal = await loadDeal(req.params.id, req.user);
  const { stageId, expectedStageId, lostReason } = req.body || {};
  assertId(stageId, 'stage id');
  if (expectedStageId && String(expectedStageId) !== String(deal.stage)) throw new ApiError(409, 'Deal stage changed in another session. Refresh and try again.');
  const stage = await PipelineStage.findOne({ _id: stageId, pipeline: deal.pipeline });
  if (!stage) throw new ApiError(400, 'Stage does not belong to this deal pipeline');
  if (String(stage._id) === String(deal.stage)) return res.json({ deal: await dealPopulate(deal), unchanged: true });
  const previousStageId = deal.stage;
  const previousStage = await PipelineStage.findById(previousStageId);
  if (previousStage && previousStage.outcome !== 'open' && stage.outcome !== previousStage.outcome && !isManagerOrAbove(req.user)) throw new ApiError(403, 'Only managers can reopen or change a closed deal');
  if (stage.outcome === 'lost' && !(typeof lostReason === 'string' && lostReason.trim())) throw new ApiError(400, 'A lost reason is required for a Lost deal');
  const status = statusFor(stage.outcome);
  const now = new Date();
  const wonAt = stage.outcome === 'won' ? now : null;
  const lostAt = stage.outcome === 'lost' ? now : null;
  const reason = stage.outcome === 'lost' ? lostReason.trim().slice(0, 500) : null;
  const db = await connectDB();
  await db.transaction(async () => {
    const result = await db.query("UPDATE deals SET stage_id=$1, status=$2, won_at=$3, lost_at=$4, lost_reason=$5, probability=$6, version=version+1, updated_at=NOW() WHERE id=$7 AND version=$8 AND organization_id=$9", [stage._id, status, wonAt, lostAt, reason, stage.probability, deal._id, deal.version || 0, req.organization._id]);
    if (!result.rowCount) throw new ApiError(409, 'Deal changed in another session. Refresh and try again.');
    await DealStageHistory.create({ deal: deal._id, previousStage: previousStageId, newStage: stage._id, changedBy: req.user._id });
    await DealActivity.create({ deal: deal._id, user: req.user._id, type: 'stage_change', notes: `Stage changed from ${previousStage?.name || 'Unknown'} to ${stage.name}` });
  });
  deal.stage = stage._id;
  deal.status = status;
  deal.wonAt = wonAt;
  deal.lostAt = lostAt;
  deal.lostReason = reason;
  deal.probability = stage.probability;
  deal.version = (deal.version || 0) + 1;
  await emitEvent('deal.stage_changed', deal, req.user._id);
  if (status === 'Won') await emitEvent('deal.won', deal, req.user._id);
  if (status === 'Lost') await emitEvent('deal.lost', deal, req.user._id);
  await dealPopulate(deal);
  res.json({ deal });
});

exports.addActivity = asyncHandler(async (req, res) => {
  const deal = await loadDeal(req.params.id, req.user);
  const { type = 'note', notes } = req.body || {};
  if (!['note', 'call', 'email', 'meeting'].includes(type)) throw new ApiError(400, 'Activity type must be note, call, email, or meeting');
  if (typeof notes !== 'string' || !notes.trim() || notes.trim().length > 5000) throw new ApiError(400, 'Activity details are required and must be 5,000 characters or fewer');
  const activity = await DealActivity.create({ deal: deal._id, user: req.user._id, type, notes: notes.trim() });
  await activity.populate('user', 'name');
  res.status(201).json({ activity });
});

exports.remove = asyncHandler(async (req, res) => {
  const deal = await loadDeal(req.params.id, req.user);
  const db = await connectDB();
  await db.transaction(async () => {
    await Task.updateMany({ deal: deal._id }, { $unset: { deal: 1 } });
    await deal.deleteOne();
  });
  res.json({ message: 'Deal deleted' });
});

exports.bulkRemove = asyncHandler(async (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100) throw new ApiError(400, 'Select between 1 and 100 deals');
  const uniqueIds = [...new Set(ids)];
  const deals = [];
  for (const id of uniqueIds) deals.push(await loadDeal(id, req.user));
  const db = await connectDB();
  await db.transaction(async () => {
    for (const deal of deals) {
      await Task.updateMany({ deal: deal._id }, { $unset: { deal: 1 } });
      await deal.deleteOne();
    }
  });
  res.json({ deleted: deals.length });
});

exports.analytics = asyncHandler(async (req, res) => {
  const { pipelineId, from, to, ownerId, status, stageId, source, timezone = 'UTC' } = req.query;
  const filter = { ...openScope(req.user) };
  if (pipelineId) { assertId(pipelineId, 'pipeline id'); filter.pipeline = pipelineId; }
  if (ownerId) { assertId(ownerId, 'owner id'); filter.owner = ownerId; }
  if (stageId) { assertId(stageId, 'stage id'); filter.stage = stageId; }
  if (status) { if (!['Open', 'Won', 'Lost'].includes(status)) throw new ApiError(400, 'Invalid deal status filter'); filter.status = status; }
  if (source) { if (typeof source !== 'string' || source.length > 80) throw new ApiError(400, 'Invalid deal source filter'); filter.source = source; }
  if (from || to) {
    filter.expectedCloseDate = {};
    if (from) filter.expectedCloseDate.$gte = dateBoundary(from, false, 'from', timezone);
    if (to) filter.expectedCloseDate.$lte = dateBoundary(to, true, 'to', timezone);
  }
  const deals = await Deal.find(filter).sort({ expectedCloseDate: 1 });
  const pipelines = await Pipeline.find(filter.pipeline ? { _id: filter.pipeline } : {}).sort({ name: 1 });
  const stages = await PipelineStage.find(filter.pipeline ? { pipeline: filter.pipeline } : {}).sort({ position: 1 });
  const amountByCurrency = (rows, field = 'amount') => {
    const totals = new Map();
    for (const row of rows) totals.set(row.currency || 'USD', (totals.get(row.currency || 'USD') || 0) + Number(row[field] || 0));
    return [...totals.entries()].map(([currency, amount]) => ({ currency, amount }));
  };
  const byStage = stages.map((stage) => {
    const rows = deals.filter((deal) => String(deal.stage) === String(stage._id));
    return { stageId: stage._id, stage: stage.name, outcome: stage.outcome, count: rows.length, values: amountByCurrency(rows) };
  });
  const won = deals.filter((deal) => deal.status === 'Won');
  const lost = deals.filter((deal) => deal.status === 'Lost');
  const open = deals.filter((deal) => deal.status === 'Open');
  const byCurrency = new Map();
  for (const deal of deals) {
    const key = deal.currency || 'USD';
    if (!byCurrency.has(key)) byCurrency.set(key, { currency: key, totalValue: 0, openValue: 0, weightedOpenValue: 0, wonValue: 0, lostValue: 0, dealCount: 0, wonCount: 0, lostCount: 0 });
    const row = byCurrency.get(key);
    row.dealCount += 1;
    row.totalValue += Number(deal.amount || 0);
    if (deal.status === 'Open') { row.openValue += Number(deal.amount || 0); row.weightedOpenValue += Number(deal.amount || 0) * Number(deal.probability || 0) / 100; }
    if (deal.status === 'Won') { row.wonValue += Number(deal.amount || 0); row.wonCount += 1; }
    if (deal.status === 'Lost') { row.lostValue += Number(deal.amount || 0); row.lostCount += 1; }
  }
  const expectedClosingMap = new Map();
  for (const deal of open) {
    if (!deal.expectedCloseDate) continue;
    const month = String(deal.expectedCloseDate).slice(0, 7);
    const key = `${month}:${deal.currency || 'USD'}`;
    if (!expectedClosingMap.has(key)) expectedClosingMap.set(key, { month, currency: deal.currency || 'USD', count: 0, value: 0, weightedValue: 0 });
    const row = expectedClosingMap.get(key); row.count += 1; row.value += Number(deal.amount || 0); row.weightedValue += Number(deal.amount || 0) * Number(deal.probability || 0) / 100;
  }
  const soonEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const closingSoon = open.filter((deal) => deal.expectedCloseDate && new Date(deal.expectedCloseDate) >= new Date() && new Date(deal.expectedCloseDate) <= soonEnd);
  const ownerIds = [...new Set(deals.map((deal) => deal.owner).filter(Boolean))];
  const memberships = await OrganizationMembership.find({ organization: req.organization._id, status: 'active', user: { $in: ownerIds } });
  const owners = memberships.length ? await User.find({ _id: { $in: memberships.map((item) => item.user) } }) : [];
  const byOwner = [...owners.map((owner) => ({ id: owner._id, name: owner.name })), ...(deals.some((deal) => !deal.owner) ? [{ id: null, name: 'Unassigned' }] : [])].map((owner) => {
    const rows = deals.filter((deal) => owner.id ? String(deal.owner) === String(owner.id) : !deal.owner);
    const wins = rows.filter((deal) => deal.status === 'Won');
    const losses = rows.filter((deal) => deal.status === 'Lost');
    const openDeals = rows.filter((deal) => deal.status === 'Open');
    const weightedOpen = openDeals.map((deal) => ({ currency: deal.currency, amount: Number(deal.amount || 0) * Number(deal.probability || 0) / 100 }));
    const decided = wins.length + losses.length;
    return { ownerId: owner.id, owner: owner.name, deals: rows.length, open: openDeals.length, won: wins.length, lost: losses.length, winRate: decided ? Math.round(wins.length / decided * 1000) / 10 : null, wonValues: amountByCurrency(wins), openValues: amountByCurrency(openDeals), weightedOpenValues: amountByCurrency(weightedOpen) };
  });
  const decidedCount = won.length + lost.length;
  const winAvg = new Map();
  for (const item of amountByCurrency(won)) winAvg.set(item.currency, { amount: item.amount / Math.max(1, won.filter((deal) => deal.currency === item.currency).length), count: won.filter((deal) => deal.currency === item.currency).length });
  const dealAvg = new Map();
  for (const item of amountByCurrency(deals)) dealAvg.set(item.currency, { amount: item.amount / Math.max(1, deals.filter((deal) => (deal.currency || 'USD') === item.currency).length), count: deals.filter((deal) => (deal.currency || 'USD') === item.currency).length });
  const cycleByCurrency = new Map();
  for (const deal of won) {
    if (!deal.wonAt || !deal.createdAt) continue;
    const currency = deal.currency || 'USD';
    const item = cycleByCurrency.get(currency) || { currency, totalDays: 0, count: 0 };
    item.totalDays += Math.max(0, (new Date(deal.wonAt) - new Date(deal.createdAt)) / 86400000);
    item.count += 1;
    cycleByCurrency.set(currency, item);
  }
  const closingSoonRecords = closingSoon.filter((deal) => new Date(deal.expectedCloseDate) <= soonEnd);
  for (const deal of closingSoonRecords) await deal.populate([{ path: 'contact', select: 'name organization' }, { path: 'owner', select: 'name' }, { path: 'stage', select: 'name color' }]);
  res.json({
    pipelines, byStage, currencies: [...byCurrency.values()],
    outcomes: { wonCount: won.length, lostCount: lost.length, openCount: open.length, winRate: decidedCount ? Math.round(won.length / decidedCount * 1000) / 10 : null, wonValues: amountByCurrency(won), lostValues: amountByCurrency(lost), averageDealSize: [...dealAvg.entries()].map(([currency, value]) => ({ currency, ...value })), averageWonDealSize: [...winAvg.entries()].map(([currency, value]) => ({ currency, ...value })), averageSalesCycleDays: [...cycleByCurrency.values()].map(({ currency, totalDays, count }) => ({ currency, days: Math.round(totalDays / count * 10) / 10, count })) },
    expectedClosing: [...expectedClosingMap.values()].sort((a, b) => a.month.localeCompare(b.month) || a.currency.localeCompare(b.currency)),
    closingSoonCount: closingSoonRecords.length, closingSoon: closingSoonRecords, closingSoonValues: amountByCurrency(closingSoonRecords), byOwner,
  });
});
