const Lead = require('../models/Lead');
const Task = require('../models/Task');
const Activity = require('../models/Activity');
const ContactActivity = require('../models/ContactActivity');
const Contact = require('../models/Contact');
const { STAGES } = require('../config/constants');
const { asyncHandler } = require('../middleware/error');
const { isManagerOrAbove } = require('../middleware/auth');
const { leadScope } = require('../utils/helpers');

const monthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

exports.summary = asyncHandler(async (req, res) => {
  const manager = isManagerOrAbove(req.user);
  const leadFilter = leadScope(req.user);
  const taskFilter = manager ? {} : { assignedTo: req.user._id };
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrowStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const previousMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const previousMonthDays = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
  const previousPeriodEnd = new Date(now.getFullYear(), now.getMonth() - 1, Math.min(now.getDate(), previousMonthDays), now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds());
  const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const trendStart = new Date(now.getFullYear(), now.getMonth() - 11, 1);
  const activityStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [stageAgg, pendingTasks, overdueTasks, leadIds, forecast] = await Promise.all([
    Lead.aggregate([{ $match: leadFilter }, { $group: { _id: '$stage', count: { $sum: 1 } } }]),
    Task.countDocuments({ ...taskFilter, status: { $ne: 'Completed' } }),
    Task.countDocuments({ ...taskFilter, status: { $ne: 'Completed' }, dueDate: { $lt: todayStart } }),
    manager ? Promise.resolve(null) : Lead.find(leadFilter).distinct('_id'),
    Lead.aggregate([{ $match: leadFilter }, { $group: { _id: null, pipelineValue: { $sum: { $cond: [{ $not: [{ $in: ['$stage', ['Converted', 'Lost']] }] }, { $ifNull: ['$dealValue', 0] }, 0] } }, weightedForecast: { $sum: { $cond: [{ $not: [{ $in: ['$stage', ['Converted', 'Lost']] }] }, { $multiply: [{ $ifNull: ['$dealValue', 0] }, { $divide: [{ $ifNull: ['$probability', 20] }, 100] }] }, 0] } } } }]),
  ]);

  const byStage = Object.fromEntries(STAGES.map((stage) => [stage, 0]));
  stageAgg.forEach((row) => { byStage[row._id] = row.count; });
  const totalLeads = Object.values(byStage).reduce((sum, count) => sum + count, 0);
  const converted = byStage.Converted;
  const closed = converted + byStage.Lost;
  const conversionRate = closed > 0 ? Math.round((converted / closed) * 1000) / 10 : null;

  const activityFilter = manager ? {} : { lead: { $in: leadIds } };
  const customerFilter = manager ? {} : { $or: [{ createdBy: req.user._id }, { lead: { $in: leadIds } }] };
  const customerMatch = { ...customerFilter, $and: [...(customerFilter.$and || []), { $or: [{ category: 'Customer' }, { category: { $exists: false } }] }] };
  const contactFilter = manager ? {} : { $or: [{ createdBy: req.user._id }, { lead: { $in: leadIds } }] };
  const trendRange = { $gte: trendStart, $lt: nextMonthStart };

  const [
    customers, totalContacts, bookedRevenue, customerHealth, recentCustomers, currentPeriodRevenue,
    previousPeriodRevenue, revenueAgg, bySourceAgg, leadMonthlyAgg, contactMonthlyAgg, taskCompletionMonthlyAgg,
    recentLeads, recentContacts, contactIds, todayTasks, upcomingTasks, overdueTaskItems,
    completedTaskItems, todayTaskCount, upcomingTaskCount, completedTasks,
    recentCreatedTasks, recentCompletedTasks, currentPeriodNewLeads, previousPeriodNewLeads,
    currentPeriodContacts, previousPeriodContacts, currentPeriodCompletedTasks, previousPeriodCompletedTasks,
  ] = await Promise.all([
    Contact.countDocuments(customerMatch),
    Contact.countDocuments(contactFilter),
    Lead.aggregate([{ $match: { ...leadFilter, stage: 'Converted' } }, { $group: { _id: null, total: { $sum: { $ifNull: ['$dealValue', 0] } } } }]),
    Contact.aggregate([{ $match: customerMatch }, { $group: { _id: null, mrr: { $sum: { $cond: [{ $eq: [{ $ifNull: ['$status', 'Active'] }, 'Active'] }, { $ifNull: ['$monthlyRecurringRevenue', 0] }, 0] } }, retained: { $sum: { $cond: [{ $in: [{ $ifNull: ['$status', 'Active'] }, ['Active', 'At Risk']] }, 1, 0] } }, total: { $sum: 1 } } }]),
    Contact.find(customerMatch).populate('assignedTo', 'name').sort({ createdAt: -1 }).limit(5),
    Lead.aggregate([{ $match: { ...leadFilter, stage: 'Converted', convertedAt: { $gte: monthStart, $lte: now } } }, { $group: { _id: null, total: { $sum: { $ifNull: ['$dealValue', 0] } } } }]),
    Lead.aggregate([{ $match: { ...leadFilter, stage: 'Converted', convertedAt: { $gte: previousMonthStart, $lt: previousPeriodEnd } } }, { $group: { _id: null, total: { $sum: { $ifNull: ['$dealValue', 0] } } } }]),
    Lead.aggregate([{ $match: { ...leadFilter, stage: 'Converted', convertedAt: { $gte: trendStart, $lt: nextMonthStart } } }, { $group: { _id: { y: { $year: '$convertedAt' }, m: { $month: '$convertedAt' } }, revenue: { $sum: { $ifNull: ['$dealValue', 0] } }, deals: { $sum: 1 } } }, { $sort: { '_id.y': 1, '_id.m': 1 } }]),
    Lead.aggregate([{ $match: leadFilter }, { $group: { _id: '$source', total: { $sum: 1 }, converted: { $sum: { $cond: [{ $eq: ['$stage', 'Converted'] }, 1, 0] } } } }, { $sort: { total: -1 } }]),
    Lead.aggregate([{ $match: { ...leadFilter, createdAt: trendRange } }, { $group: { _id: { y: { $year: '$createdAt' }, m: { $month: '$createdAt' } }, count: { $sum: 1 } } }, { $sort: { '_id.y': 1, '_id.m': 1 } }]),
    Contact.aggregate([{ $match: { ...contactFilter, createdAt: trendRange } }, { $group: { _id: { y: { $year: '$createdAt' }, m: { $month: '$createdAt' } }, count: { $sum: 1 } } }, { $sort: { '_id.y': 1, '_id.m': 1 } }]),
    Task.aggregate([{ $match: { ...taskFilter, status: 'Completed', completedAt: trendRange } }, { $group: { _id: { y: { $year: '$completedAt' }, m: { $month: '$completedAt' } }, count: { $sum: 1 } } }, { $sort: { '_id.y': 1, '_id.m': 1 } }]),
    Lead.find(leadFilter).populate('assignedTo', 'name').sort({ createdAt: -1 }).limit(5),
    Contact.find(contactFilter).populate('assignedTo', 'name').populate('lead', 'name').sort({ createdAt: -1 }).limit(5),
    manager ? Promise.resolve(null) : Contact.find(contactFilter).distinct('_id'),
    Task.find({ ...taskFilter, status: { $ne: 'Completed' }, dueDate: { $gte: todayStart, $lt: tomorrowStart } }).populate('lead', 'name').populate('assignedTo', 'name').sort({ dueDate: 1 }).limit(8),
    Task.find({ ...taskFilter, status: { $ne: 'Completed' }, dueDate: { $gte: tomorrowStart } }).populate('lead', 'name').populate('assignedTo', 'name').sort({ dueDate: 1 }).limit(8),
    Task.find({ ...taskFilter, status: { $ne: 'Completed' }, dueDate: { $lt: todayStart } }).populate('lead', 'name').populate('assignedTo', 'name').sort({ dueDate: 1 }).limit(8),
    Task.find({ ...taskFilter, status: 'Completed' }).populate('lead', 'name').populate('assignedTo', 'name').sort({ completedAt: -1 }).limit(8),
    Task.countDocuments({ ...taskFilter, status: { $ne: 'Completed' }, dueDate: { $gte: todayStart, $lt: tomorrowStart } }),
    Task.countDocuments({ ...taskFilter, status: { $ne: 'Completed' }, dueDate: { $gte: tomorrowStart } }),
    Task.countDocuments({ ...taskFilter, status: 'Completed' }),
    Task.find({ ...taskFilter, createdAt: { $gte: activityStart } }).populate('lead', 'name').sort({ createdAt: -1 }).limit(8),
    Task.find({ ...taskFilter, status: 'Completed', completedAt: { $gte: activityStart } }).populate('lead', 'name').sort({ completedAt: -1 }).limit(8),
    Lead.countDocuments({ ...leadFilter, createdAt: { $gte: monthStart, $lte: now } }),
    Lead.countDocuments({ ...leadFilter, createdAt: { $gte: previousMonthStart, $lt: previousPeriodEnd } }),
    Contact.countDocuments({ ...contactFilter, createdAt: { $gte: monthStart, $lte: now } }),
    Contact.countDocuments({ ...contactFilter, createdAt: { $gte: previousMonthStart, $lt: previousPeriodEnd } }),
    Task.countDocuments({ ...taskFilter, status: 'Completed', completedAt: { $gte: monthStart, $lte: now } }),
    Task.countDocuments({ ...taskFilter, status: 'Completed', completedAt: { $gte: previousMonthStart, $lt: previousPeriodEnd } }),
  ]);

  const recentActivity = await Activity.find(activityFilter)
    .populate('user', 'name').populate('lead', 'name').sort({ createdAt: -1 }).limit(10);
  const recentContactActivity = await ContactActivity.find(manager ? {} : { contact: { $in: contactIds || [] } })
    .populate('user', 'name').populate('contact', 'name').sort({ createdAt: -1 }).limit(8);
  const [upcomingMeetings] = await Promise.all([
    Task.find({ ...taskFilter, type: 'Meeting', status: { $ne: 'Completed' }, dueDate: { $gte: now } }).populate('lead', 'name').sort({ dueDate: 1 }).limit(5),
  ]);

  const trendMonths = Array.from({ length: 12 }, (_, index) => monthKey(new Date(now.getFullYear(), now.getMonth() - 11 + index, 1)));
  const indexed = (rows, field) => Object.fromEntries(rows.map((row) => [`${row._id.y}-${String(row._id.m).padStart(2, '0')}`, Number(row[field]) || 0]));
  const leadsByMonth = indexed(leadMonthlyAgg, 'count');
  const contactsByMonth = indexed(contactMonthlyAgg, 'count');
  const tasksByMonth = indexed(taskCompletionMonthlyAgg, 'count');
  const revenueByMonth = indexed(revenueAgg, 'revenue');
  const revenueDealsByMonth = indexed(revenueAgg, 'deals');
  const leadsTrend = trendMonths.map((month) => ({ month, leads: leadsByMonth[month] || 0 }));
  const contactsTrend = trendMonths.map((month) => ({ month, contacts: contactsByMonth[month] || 0 }));
  const taskCompletionTrend = trendMonths.map((month) => ({ month, completed: tasksByMonth[month] || 0 }));
  const revenueTrend = trendMonths.map((month) => ({ month, revenue: revenueByMonth[month] || 0, deals: revenueDealsByMonth[month] || 0 }));
  res.json({
    totals: {
      leads: totalLeads,
      customers,
      totalContacts,
      revenue: bookedRevenue[0]?.total || 0,
      revenueGrowth: previousPeriodRevenue[0]?.total > 0 ? Math.round((((currentPeriodRevenue[0]?.total || 0) - previousPeriodRevenue[0].total) / previousPeriodRevenue[0].total) * 1000) / 10 : null,
      mrr: customerHealth[0]?.mrr || 0,
      retentionRate: customerHealth[0]?.total ? Math.round((customerHealth[0].retained / customerHealth[0].total) * 100) : null,
      converted,
      pendingTasks,
      overdueTasks,
      completedTasks,
      newLeadsThisMonth: currentPeriodNewLeads,
      newLeadsPreviousMonth: previousPeriodNewLeads,
      contactsAddedThisMonth: currentPeriodContacts,
      contactsAddedPreviousMonth: previousPeriodContacts,
      tasksCompletedThisMonth: currentPeriodCompletedTasks,
      tasksCompletedPreviousMonth: previousPeriodCompletedTasks,
      conversionRate,
      pipelineValue: forecast[0]?.pipelineValue || 0,
      weightedForecast: forecast[0]?.weightedForecast || 0,
    },
    revenueTrend,
    trends: { leads: leadsTrend, contacts: contactsTrend, taskCompletions: taskCompletionTrend },
    byStage,
    bySource: bySourceAgg.map((row) => ({ source: row._id || 'Other', total: row.total, converted: row.converted })),
    recentActivity,
    recentContactActivity,
    recentCreatedTasks,
    recentCompletedTasks,
    upcomingTasks,
    todayTasks,
    overdueTaskItems,
    completedTaskItems,
    taskOverview: { today: todayTaskCount, upcoming: upcomingTaskCount, overdue: overdueTasks, completed: completedTasks },
    recentLeads,
    recentContacts,
    recentCustomers,
    upcomingMeetings,
  });
});
