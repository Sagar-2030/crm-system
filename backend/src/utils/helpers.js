const { ApiError } = require('../middleware/error');
const { isManagerOrAbove } = require('../middleware/auth');
const User = require('../models/User');
const Lead = require('../models/Lead');
const OrganizationMembership = require('../models/OrganizationMembership');
const { getTenantId } = require('../config/tenantContext');

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const dateAtTimezone = (value, endOfDay = false, timezone = 'UTC') => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) throw new ApiError(400, 'Dates must use YYYY-MM-DD');
  const day = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== value) throw new ApiError(400, 'Invalid report date');
  if (typeof timezone !== 'string' || !timezone || timezone.length > 80) throw new ApiError(400, 'Invalid timezone');
  let formatter;
  try { formatter = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }); }
  catch { throw new ApiError(400, 'Invalid timezone'); }
  const [year, month, date] = value.split('-').map(Number);
  const target = Date.UTC(year, month - 1, date, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0);
  let timestamp = target;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(timestamp)).map((part) => [part.type, part.value]));
    const localAsUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second), endOfDay ? 0 : 0);
    const targetWholeSecond = target - (endOfDay ? 999 : 0);
    const delta = targetWholeSecond - localAsUtc;
    if (!delta) break;
    timestamp += delta;
  }
  return new Date(timestamp);
};

const assertId = (id, label = 'id') => {
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new ApiError(400, `Invalid ${label}`);
};

const isValidEmail = (v) => /^\S+@\S+\.\S+$/.test(v);

// Agents only see leads assigned to them; managers and super admins see all.
const leadScope = (user) => (isManagerOrAbove(user) ? {} : { assignedTo: user._id });

// Loads a lead and enforces record-level access.
const getAccessibleLead = async (id, user) => {
  assertId(id, 'lead id');
  const lead = await Lead.findById(id);
  if (!lead) throw new ApiError(404, 'Lead not found');
  if (!isManagerOrAbove(user) && String(lead.assignedTo) !== String(user._id)) {
    throw new ApiError(403, 'You do not have access to this lead');
  }
  return lead;
};

// Confirms an assignee has an active membership in the current workspace.
const getAssignableUser = async (id) => {
  assertId(id, 'user id');
  const organizationId = getTenantId();
  if (!organizationId) throw new ApiError(500, 'Organization context is required');
  const u = await User.findById(id);
  if (!u || !u.isActive) throw new ApiError(400, 'Assignee does not exist or is inactive');
  const membership = await OrganizationMembership.findOne({ organization: organizationId, user: id, status: 'active' });
  if (!membership) throw new ApiError(400, 'Assignee is not an active member of this workspace');
  return u;
};

// Basic pagination from query string
const paginate = (query) => {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 100);
  return { page, limit, skip: (page - 1) * limit };
};

// Copy only whitelisted keys that are present in the body
const pick = (obj, keys) => keys.reduce((acc, k) => (obj[k] !== undefined ? { ...acc, [k]: obj[k] } : acc), {});

module.exports = { escapeRegex, assertId, isValidEmail, leadScope, getAccessibleLead, getAssignableUser, paginate, pick, dateAtTimezone };
