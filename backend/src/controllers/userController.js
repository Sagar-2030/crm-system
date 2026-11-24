const { randomBytes, randomUUID } = require('crypto');
const User = require('../models/User');
const OrganizationMembership = require('../models/OrganizationMembership');
const OrganizationInvitation = require('../models/OrganizationInvitation');
const { ApiError, asyncHandler } = require('../middleware/error');
const { assertId, isValidEmail, escapeRegex } = require('../utils/helpers');
const { hash } = require('../utils/authSession');
const { connectDB } = require('../config/db');
const { recordAudit } = require('../utils/audit');
const { sendInvitationEmail, buildInvitationUrl } = require('../services/email');

const inviteRoles = ['sales_manager', 'sales_rep', 'viewer', 'admin'];
const legacyRole = (role) => ({ owner: 'superadmin', admin: 'manager', sales_manager: 'manager', sales_rep: 'agent', viewer: 'agent' }[role] || 'agent');
const canManage = (req) => ['owner', 'admin'].includes(req.organizationRole);

exports.list = asyncHandler(async (req, res) => {
  const memberships = await OrganizationMembership.find({ organization: req.organization._id, status: 'active' }).sort({ joinedAt: 1 });
  const ids = memberships.map((item) => item.user);
  const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const filter = { _id: { $in: ids }, isActive: req.query.active === 'false' ? false : true };
  if (req.query.role && ['superadmin', 'manager', 'agent'].includes(req.query.role)) {
    const roles = memberships.filter((membership) => legacyRole(membership.role) === req.query.role).map((membership) => membership.user);
    filter._id = { $in: roles };
  }
  if (search) {
    const rx = new RegExp(escapeRegex(search.slice(0, 100)), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { department: rx }, { jobTitle: rx }];
  }
  const users = ids.length ? await User.find(filter).sort({ name: 1 }) : [];
  const roleByUser = new Map(memberships.map((item) => [String(item.user), item.role]));
  res.json({ users: users.map((user) => ({
    _id: user._id, name: user.name, email: user.email, profilePicture: user.profilePicture || null,
    isActive: user.isActive, emailVerified: user.emailVerified, lastLogin: user.lastLogin || null,
    role: legacyRole(roleByUser.get(String(user._id))), organizationRole: roleByUser.get(String(user._id)),
  })) });
});

exports.create = asyncHandler(async (req, res) => {
  if (!canManage(req)) throw new ApiError(403, 'Organization owner or admin access is required');
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const role = req.body?.role === 'agent' ? 'sales_rep' : (req.body?.role || 'sales_rep');
  if (!isValidEmail(email)) throw new ApiError(400, 'Enter a valid email address');
  if (!inviteRoles.includes(role) || (role === 'admin' && req.organizationRole !== 'owner')) throw new ApiError(403, 'You cannot grant that organization role');
  const existing = await User.findOne({ email });
  if (existing && await OrganizationMembership.exists({ organization: req.organization._id, user: existing._id, status: 'active' })) throw new ApiError(409, 'This person is already an organization member');
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const invitation = await OrganizationInvitation.create({ organization: req.organization._id, email, role, tokenHash: hash(token), expiresAt, invitedBy: req.user._id });
  let emailSent;
  try {
    emailSent = Boolean(await sendInvitationEmail({ email, organizationName: req.organization.name, token }));
  } catch (error) {
    await (await connectDB()).query("UPDATE organization_invitations SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=$1 AND accepted_at IS NULL AND revoked_at IS NULL", [invitation._id]);
    throw error;
  }
  await recordAudit(req, 'organization.member_invited', 'invitation', invitation._id, { email, role });
  res.status(201).json({
    message: emailSent ? 'Invitation email sent' : 'SMTP is not configured; copy the invitation link to share it',
    emailSent,
    invitation: { id: invitation._id, email, role, expiresAt },
    token,
    invitationUrl: buildInvitationUrl(token),
  });
});

exports.update = asyncHandler(async (req, res) => {
  if (!canManage(req)) throw new ApiError(403, 'Organization owner or admin access is required');
  assertId(req.params.id, 'user id');
  if (req.body?.isActive !== undefined || req.body?.password !== undefined || req.body?.email !== undefined) throw new ApiError(400, 'Account credentials and account status cannot be changed from workspace member management');
  const target = await OrganizationMembership.findOne({ organization: req.organization._id, user: req.params.id, status: 'active' });
  if (!target) throw new ApiError(404, 'Workspace member not found');
  const role = req.body?.role === 'agent' ? 'sales_rep' : req.body?.role;
  if (!inviteRoles.includes(role) && role !== 'owner') throw new ApiError(400, 'Invalid organization role');
  if (role === 'owner' || role === 'admin' || target.role === 'owner' || target.role === 'admin') {
    if (req.organizationRole !== 'owner') throw new ApiError(403, 'Only an owner may change an owner or admin role');
  }
  if (target.role === 'owner' && role !== 'owner') {
    const owners = await OrganizationMembership.countDocuments({ organization: req.organization._id, role: 'owner', status: 'active' });
    if (owners <= 1) throw new ApiError(400, 'An organization must retain at least one owner');
  }
  const db = await connectDB();
  await db.transaction(async () => {
    await db.query('UPDATE organization_memberships SET role=$1 WHERE id=$2 AND organization_id=$3', [role, target._id, req.organization._id]);
    await db.query("UPDATE auth_sessions SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id=$1 AND revoked_at IS NULL", [target.user]);
  });
  await recordAudit(req, 'organization.member_role_changed', 'membership', target._id, { role });
  res.json({ message: 'Member role updated' });
});
