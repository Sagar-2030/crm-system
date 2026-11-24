const { randomUUID, randomBytes } = require('crypto');
const Organization = require('../models/Organization');
const OrganizationMembership = require('../models/OrganizationMembership');
const OrganizationInvitation = require('../models/OrganizationInvitation');
const User = require('../models/User');
const { ApiError, asyncHandler } = require('../middleware/error');
const { assertId, isValidEmail } = require('../utils/helpers');
const { connectDB } = require('../config/db');
const { hash, rotateSession } = require('../utils/authSession');
const { recordAudit } = require('../utils/audit');
const { ensureDefaultPipeline } = require('../utils/organizationSetup');
const { sendInvitationEmail, buildInvitationUrl } = require('../services/email');

const INVITATION_ROLES = ['admin', 'sales_manager', 'sales_rep', 'viewer'];
const isOwner = (req) => req.organizationRole === 'owner';
const canManage = (req) => ['owner', 'admin'].includes(req.organizationRole);
const slugFor = (name) => name.toLocaleLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);

exports.list = asyncHandler(async (req, res) => {
  const memberships = await OrganizationMembership.find({ user: req.user._id, status: 'active' }).populate('organization', 'name slug logo status timezone defaultCurrency').sort({ joinedAt: 1 });
  res.json({ organizations: memberships.filter((m) => m.organization).map((m) => ({ ...m.organization.toJSON(), role: m.role, membershipId: m._id })) });
});

exports.create = asyncHandler(async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name || name.length > 120) throw new ApiError(400, 'Organization name is required and must be 120 characters or fewer');
  const baseSlug = slugFor(req.body.slug || name);
  if (!baseSlug) throw new ApiError(400, 'Organization slug must include letters or numbers');
  const slug = `${baseSlug}-${randomUUID().slice(0, 6)}`;
  const db = await connectDB();
  const organization = await db.transaction(async () => {
    const org = await Organization.create({ name, slug, timezone: 'UTC', defaultCurrency: 'USD', status: 'active', createdBy: req.user._id });
    await OrganizationMembership.create({ organization: org._id, user: req.user._id, role: 'owner', status: 'active', invitedBy: req.user._id });
    await ensureDefaultPipeline(db, org._id);
    return org;
  });
  if (req.session) await rotateSession(req.user, organization._id, req.session.id, res);
  await recordAudit({ ...req, organization }, 'organization.created', 'organization', organization._id, { slug });
  res.status(201).json({ organization: { ...organization.toJSON(), role: 'owner' } });
});

exports.current = asyncHandler(async (req, res) => {
  res.json({ organization: req.organization, membership: { id: req.membership._id, role: req.membership.role } });
});

exports.switchCurrent = asyncHandler(async (req, res) => {
  const organizationId = req.body?.organizationId;
  assertId(organizationId, 'organization id');
  const membership = await OrganizationMembership.findOne({ organization: organizationId, user: req.user._id, status: 'active' });
  if (!membership) throw new ApiError(403, 'You do not belong to this organization');
  if (!req.session) throw new ApiError(401, 'A browser session is required to switch workspaces');
  await rotateSession(req.user, organizationId, req.session.id, res);
  const organization = await Organization.findById(organizationId);
  await recordAudit({ ...req, organization }, 'organization.switched', 'organization', organizationId);
  res.json({ organization, membership: { id: membership._id, role: membership.role } });
});

exports.update = asyncHandler(async (req, res) => {
  if (!canManage(req)) throw new ApiError(403, 'Organization owner or admin access is required');
  const allowed = ['name', 'logo', 'email', 'phone', 'website', 'address', 'industry', 'country', 'timezone', 'defaultCurrency', 'status'];
  for (const key of Object.keys(req.body || {})) if (!allowed.includes(key)) throw new ApiError(400, `Unsupported organization field: ${key}`);
  const data = req.body || {};
  if (data.name !== undefined && (typeof data.name !== 'string' || !data.name.trim() || data.name.trim().length > 120)) throw new ApiError(400, 'Organization name must be 120 characters or fewer');
  if (data.email && !isValidEmail(data.email)) throw new ApiError(400, 'Enter a valid organization email');
  if (data.timezone) { try { new Intl.DateTimeFormat('en-US', { timeZone: data.timezone }); } catch { throw new ApiError(400, 'Invalid IANA timezone'); } }
  if (data.defaultCurrency && !/^[A-Z]{3}$/.test(data.defaultCurrency)) throw new ApiError(400, 'Currency must be a three-letter code');
  if (data.status !== undefined && (!isOwner(req) || !['active', 'suspended'].includes(data.status))) throw new ApiError(403, 'Only an owner may change workspace status');
  for (const [key, value] of Object.entries(data)) {
    if (['name', 'status', 'defaultCurrency'].includes(key)) continue;
    if (value !== null && typeof value !== 'string') throw new ApiError(400, `${key} must be text`);
    if (typeof value === 'string' && value.length > (key === 'logo' ? 1000 : 500)) throw new ApiError(400, `${key} is too long`);
    if (['website', 'logo'].includes(key) && value) {
      try { if (!['http:', 'https:'].includes(new URL(value).protocol)) throw new Error(); }
      catch { throw new ApiError(400, `${key} must be a valid HTTP or HTTPS URL`); }
    }
  }
  Object.assign(req.organization, data, data.name ? { name: data.name.trim() } : {});
  await req.organization.save();
  await recordAudit(req, 'organization.settings_updated', 'organization', req.organization._id, { fields: Object.keys(data) });
  res.json({ organization: req.organization });
});

exports.members = asyncHandler(async (req, res) => {
  const memberships = await OrganizationMembership.find({ organization: req.organization._id }).populate('user', 'name email isActive emailVerified lastLogin profilePicture').sort({ joinedAt: 1 });
  res.json({ members: memberships.map((m) => ({ id: m._id, role: m.role, status: m.status, joinedAt: m.joinedAt, user: m.user ? { _id: m.user._id, name: m.user.name, email: m.user.email, profilePicture: m.user.profilePicture, isActive: m.user.isActive, emailVerified: m.user.emailVerified, lastLogin: m.user.lastLogin } : null })) });
});

exports.invite = asyncHandler(async (req, res) => {
  if (!canManage(req)) throw new ApiError(403, 'Organization owner or admin access is required');
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const role = req.body?.role || 'sales_rep';
  if (!isValidEmail(email)) throw new ApiError(400, 'Enter a valid invitation email');
  if (!INVITATION_ROLES.includes(role) || (role === 'admin' && !isOwner(req))) throw new ApiError(403, 'You cannot grant that organization role');
  const user = await User.findOne({ email });
  if (user && await OrganizationMembership.exists({ organization: req.organization._id, user: user._id })) throw new ApiError(409, 'This person is already an organization member');
  const pending = await OrganizationInvitation.findOne({ organization: req.organization._id, email, acceptedAt: null, revokedAt: null });
  if (pending && new Date(pending.expiresAt) > new Date()) throw new ApiError(409, 'A pending invitation already exists for this email');
  const rawToken = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const invitation = await OrganizationInvitation.create({ organization: req.organization._id, email, role, tokenHash: hash(rawToken), expiresAt, invitedBy: req.user._id });
  let emailSent;
  try {
    emailSent = Boolean(await sendInvitationEmail({ email, organizationName: req.organization.name, token: rawToken }));
  } catch (error) {
    await (await connectDB()).query("UPDATE organization_invitations SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=$1 AND accepted_at IS NULL AND revoked_at IS NULL", [invitation._id]);
    throw error;
  }
  await recordAudit(req, 'organization.member_invited', 'invitation', invitation._id, { email, role });
  res.status(201).json({
    message: emailSent ? 'Invitation email sent' : 'SMTP is not configured; copy the invitation link to share it',
    emailSent,
    invitation: { id: invitation._id, email, role, expiresAt },
    token: rawToken,
    invitationUrl: buildInvitationUrl(rawToken),
  });
});

exports.invitations = asyncHandler(async (req, res) => {
  if (!canManage(req)) throw new ApiError(403, 'Organization owner or admin access is required');
  const rows = await OrganizationInvitation.find({ organization: req.organization._id, acceptedAt: null, revokedAt: null }).sort({ createdAt: -1 });
  res.json({ invitations: rows.map(({ _id, email, role, expiresAt, createdAt }) => ({ id: _id, email, role, expiresAt, createdAt })) });
});

exports.revokeInvitation = asyncHandler(async (req, res) => {
  if (!canManage(req)) throw new ApiError(403, 'Organization owner or admin access is required');
  assertId(req.params.id, 'invitation id');
  const invitation = await OrganizationInvitation.findOne({ _id: req.params.id, organization: req.organization._id, acceptedAt: null, revokedAt: null });
  if (!invitation) throw new ApiError(404, 'Invitation not found');
  await (await connectDB()).query('UPDATE organization_invitations SET revoked_at=strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\') WHERE id=$1 AND organization_id=$2 AND revoked_at IS NULL', [invitation._id, req.organization._id]);
  await recordAudit(req, 'organization.invitation_revoked', 'invitation', invitation._id, { email: invitation.email });
  res.json({ message: 'Invitation revoked' });
});

exports.resendInvitation = asyncHandler(async (req, res) => {
  if (!canManage(req)) throw new ApiError(403, 'Organization owner or admin access is required');
  assertId(req.params.id, 'invitation id');
  const invitation = await OrganizationInvitation.findOne({ _id: req.params.id, organization: req.organization._id, acceptedAt: null, revokedAt: null });
  if (!invitation) throw new ApiError(404, 'Invitation not found');
  const rawToken = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  await (await connectDB()).query('UPDATE organization_invitations SET token_hash=$1, expires_at=$2 WHERE id=$3 AND organization_id=$4 AND accepted_at IS NULL AND revoked_at IS NULL', [hash(rawToken), expiresAt, invitation._id, req.organization._id]);
  let emailSent;
  try {
    emailSent = Boolean(await sendInvitationEmail({ email: invitation.email, organizationName: req.organization.name, token: rawToken }));
  } catch (error) {
    await (await connectDB()).query('UPDATE organization_invitations SET token_hash=$1, expires_at=$2 WHERE id=$3 AND organization_id=$4 AND accepted_at IS NULL AND revoked_at IS NULL', [invitation.tokenHash, invitation.expiresAt, invitation._id, req.organization._id]);
    throw error;
  }
  await recordAudit(req, 'organization.invitation_resent', 'invitation', invitation._id, { email: invitation.email });
  res.json({
    message: emailSent ? 'Invitation email sent again' : 'SMTP is not configured; copy the invitation link to share it',
    emailSent,
    invitation: { id: invitation._id, email: invitation.email, role: invitation.role, expiresAt },
    token: rawToken,
    invitationUrl: buildInvitationUrl(rawToken),
  });
});

exports.acceptInvitation = asyncHandler(async (req, res) => {
  const token = req.body?.token;
  if (typeof token !== 'string' || token.length < 32 || token.length > 200) throw new ApiError(400, 'Invitation token is invalid');
  const invitation = await OrganizationInvitation.findOne({ tokenHash: hash(token), acceptedAt: null, revokedAt: null });
  if (!invitation || new Date(invitation.expiresAt) <= new Date()) throw new ApiError(400, 'Invitation is invalid or expired');
  if (invitation.email.toLowerCase() !== req.user.email.toLowerCase()) throw new ApiError(403, 'Invitation email does not match your account');
  if (await OrganizationMembership.exists({ organization: invitation.organization, user: req.user._id })) throw new ApiError(409, 'You are already a member of this organization');
  const db = await connectDB();
  await db.transaction(async () => {
    const claimed = await db.query("UPDATE organization_invitations SET accepted_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=$1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')", [invitation._id]);
    if (!claimed.rowCount) throw new ApiError(400, 'Invitation is invalid, expired, or already used');
    await OrganizationMembership.create({ organization: invitation.organization, user: req.user._id, role: invitation.role, status: 'active', invitedBy: invitation.invitedBy });
  });
  await recordAudit({ ...req, organization: await Organization.findById(invitation.organization) }, 'organization.invitation_accepted', 'invitation', invitation._id, { organizationId: invitation.organization });
  res.json({ message: 'Invitation accepted', organizationId: invitation.organization });
});

exports.rejectInvitation = asyncHandler(async (req, res) => {
  const token = req.body?.token;
  if (typeof token !== 'string' || token.length < 32 || token.length > 200) throw new ApiError(400, 'Invitation token is invalid');
  const invitation = await OrganizationInvitation.findOne({ tokenHash: hash(token), acceptedAt: null, revokedAt: null });
  if (!invitation || new Date(invitation.expiresAt) <= new Date()) throw new ApiError(400, 'Invitation is invalid or expired');
  if (invitation.email.toLowerCase() !== req.user.email.toLowerCase()) throw new ApiError(403, 'Invitation email does not match your account');
  await (await connectDB()).query("UPDATE organization_invitations SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=$1 AND accepted_at IS NULL AND revoked_at IS NULL", [invitation._id]);
  await recordAudit({ ...req, organization: await Organization.findById(invitation.organization) }, 'organization.invitation_rejected', 'invitation', invitation._id);
  res.json({ message: 'Invitation rejected' });
});

exports.changeMemberRole = asyncHandler(async (req, res) => {
  if (!canManage(req)) throw new ApiError(403, 'Organization owner or admin access is required');
  assertId(req.params.id, 'membership id');
  const { role } = req.body || {};
  if (!INVITATION_ROLES.includes(role) && role !== 'owner') throw new ApiError(400, 'Invalid organization role');
  if ((role === 'owner' || role === 'admin') && !isOwner(req)) throw new ApiError(403, 'Only an owner may grant owner or admin roles');
  const target = await OrganizationMembership.findOne({ _id: req.params.id, organization: req.organization._id, status: 'active' });
  if (!target) throw new ApiError(404, 'Member not found');
  if (!isOwner(req) && ['owner', 'admin'].includes(target.role)) throw new ApiError(403, 'Only an owner may change an owner or admin role');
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

exports.removeMember = asyncHandler(async (req, res) => {
  if (!canManage(req)) throw new ApiError(403, 'Organization owner or admin access is required');
  assertId(req.params.id, 'membership id');
  const target = await OrganizationMembership.findOne({ _id: req.params.id, organization: req.organization._id, status: 'active' });
  if (!target) throw new ApiError(404, 'Member not found');
  if (target.role === 'owner') {
    const owners = await OrganizationMembership.countDocuments({ organization: req.organization._id, role: 'owner', status: 'active' });
    if (owners <= 1) throw new ApiError(400, 'An organization must retain at least one owner');
    if (!isOwner(req)) throw new ApiError(403, 'Only an owner may remove another owner');
  }
  if (!isOwner(req) && target.role === 'admin') throw new ApiError(403, 'Only an owner may remove an admin');
  const db = await connectDB();
  await db.transaction(async () => {
    await db.query('DELETE FROM organization_memberships WHERE id=$1 AND organization_id=$2', [target._id, req.organization._id]);
    await db.query("UPDATE auth_sessions SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id=$1 AND active_organization_id=$2 AND revoked_at IS NULL", [target.user, req.organization._id]);
  });
  await recordAudit(req, 'organization.member_removed', 'membership', target._id, { memberUserId: target.user });
  res.json({ message: 'Organization member removed' });
});
