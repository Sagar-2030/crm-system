const { randomBytes, randomUUID, timingSafeEqual } = require('crypto');
const User = require('../models/User');
const Organization = require('../models/Organization');
const OrganizationMembership = require('../models/OrganizationMembership');
const OrganizationInvitation = require('../models/OrganizationInvitation');
const { ApiError, asyncHandler } = require('../middleware/error');
const { connectDB } = require('../config/db');
const { createSession, clearSessionCookies, hash } = require('../utils/authSession');
const { recordAudit } = require('../utils/audit');
const { ensureDefaultPipeline } = require('../utils/organizationSetup');
const { isValidEmail } = require('../utils/helpers');
const { assertPasswordResetEmailConfigured, sendPasswordResetEmail } = require('../services/email');

const legacyRole = (role) => ({ owner: 'superadmin', admin: 'manager', sales_manager: 'manager', sales_rep: 'agent', viewer: 'agent' }[role] || 'agent');
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
const PASSWORD_RESET_REQUEST_MESSAGE = 'If an active account uses that email, a password reset link will be sent. If you do not receive it, check your email address and ask an administrator to verify SMTP settings.';
const safeUser = (user, role) => ({
  _id: user._id,
  id: user._id,
  name: user.name,
  email: user.email,
  profilePicture: user.profilePicture || null,
  isActive: user.isActive,
  emailVerified: user.emailVerified,
  createdAt: user.createdAt,
  lastLogin: user.lastLogin || null,
  role: legacyRole(role),
  organizationRole: role,
});
const passwordIsValid = (value) => typeof value === 'string' && value.length >= 10 && Buffer.byteLength(value, 'utf8') <= 72;
const safeSecretEqual = (expected, received) => {
  if (!expected || !received) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
};

async function activeMemberships(userId) {
  const memberships = await OrganizationMembership.find({ user: userId, status: 'active' }).sort({ joinedAt: 1 });
  const organizations = [];
  for (const membership of memberships) {
    const organization = await Organization.findById(membership.organization);
    if (organization?.status === 'active' || (organization?.status === 'suspended' && membership.role === 'owner')) organizations.push({ ...organization.toJSON(), role: membership.role, membershipId: membership._id });
  }
  return organizations;
}

async function establishSession(user, organization, res) {
  const organizations = await activeMemberships(user._id);
  const selected = organizations.find((item) => String(item._id) === String(organization)) || organizations[0];
  if (!selected) throw new ApiError(403, 'This account has no active organization membership');
  await createSession(user, selected._id, res);
  return { organizations, activeOrganization: selected, user: safeUser(user, selected.role) };
}

exports.login = asyncHandler(async (req, res) => {
  const { password } = req.body || {};
  const identifier = req.body?.identifier ?? req.body?.email;
  if (typeof identifier !== 'string' || !identifier.trim() || typeof password !== 'string' || Buffer.byteLength(password, 'utf8') > 72) throw new ApiError(400, 'A username or email and password are required');
  const normalized = identifier.trim().toLowerCase();
  const user = await User.findOne({ $or: [{ email: normalized }, { username: normalized }] }).select('+password +tokenVersion');
  if (!user || !(await user.comparePassword(password))) {
    await recordAudit(req, 'auth.login_failed', 'user', null, { reason: 'invalid_credentials' });
    throw new ApiError(401, 'Invalid username/email or password');
  }
  if (!user.isActive) {
    await recordAudit(req, 'auth.login_failed', 'user', user._id, { reason: 'account_disabled' });
    throw new ApiError(403, 'This account has been disabled');
  }
  user.lastLogin = new Date();
  await user.save();
  const session = await establishSession(user, null, res);
  await recordAudit({ ...req, organization: session.activeOrganization }, 'auth.login', 'user', user._id);
  res.json(session);
});

exports.requestPasswordReset = asyncHandler(async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!isValidEmail(email)) throw new ApiError(400, 'Enter a valid email address');

  assertPasswordResetEmailConfigured();
  const user = await User.findOne({ email });
  if (user?.isActive) {
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = hash(rawToken);
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS).toISOString();
    const db = await connectDB();
    await db.transaction(async () => {
      await db.query('UPDATE password_reset_tokens SET used_at=NOW() WHERE user_id=$1 AND used_at IS NULL', [user._id]);
      await db.query('INSERT INTO password_reset_tokens (id,user_id,token_hash,expires_at) VALUES ($1,$2,$3,$4)', [randomUUID(), user._id, tokenHash, expiresAt]);
    });

    const delivery = await sendPasswordResetEmail({ email: user.email, token: rawToken });
    if (!delivery) {
      await db.query('UPDATE password_reset_tokens SET used_at=NOW() WHERE token_hash=$1 AND used_at IS NULL', [tokenHash]);
    } else {
      await recordAudit(req, 'auth.password_reset_requested', 'user', user._id);
    }
  }
  res.status(202).json({ message: PASSWORD_RESET_REQUEST_MESSAGE });
});

exports.resetPassword = asyncHandler(async (req, res) => {
  const { token, password } = req.body || {};
  if (typeof token !== 'string' || token.length < 32 || token.length > 200) throw new ApiError(400, 'Password reset link is invalid or expired');
  if (!passwordIsValid(password)) throw new ApiError(400, 'Password must be between 10 and 128 characters');

  const db = await connectDB();
  let user;
  await db.transaction(async () => {
    const result = await db.query('SELECT id,user_id FROM password_reset_tokens WHERE token_hash=$1 AND used_at IS NULL AND expires_at > NOW()', [hash(token)]);
    const reset = result.rows[0];
    if (!reset) throw new ApiError(400, 'Password reset link is invalid or expired');
    user = await User.findById(reset.user_id).select('+password +tokenVersion');
    if (!user?.isActive) throw new ApiError(400, 'Password reset link is invalid or expired');
    const claimed = await db.query('UPDATE password_reset_tokens SET used_at=NOW() WHERE id=$1 AND used_at IS NULL AND expires_at > NOW()', [reset.id]);
    if (!claimed.rowCount) throw new ApiError(400, 'Password reset link is invalid or expired');

    user.password = password;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();
    await db.query('UPDATE password_reset_tokens SET used_at=NOW() WHERE user_id=$1 AND used_at IS NULL', [user._id]);
    await db.query("UPDATE auth_sessions SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL", [user._id]);
  });
  clearSessionCookies(res);
  await recordAudit(req, 'auth.password_reset_completed', 'user', user._id);
  res.json({ message: 'Password updated. Sign in with your new password.' });
});

exports.signup = asyncHandler(async (req, res) => {
  const { name, email, password, invitationToken } = req.body || {};
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) throw new ApiError(400, 'Name is required and must be under 100 characters');
  if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) throw new ApiError(400, 'Enter a valid email address');
  if (!passwordIsValid(password)) throw new ApiError(400, 'Password must be between 10 and 128 characters');
  if (typeof invitationToken !== 'string' || invitationToken.length < 32 || invitationToken.length > 200) throw new ApiError(403, 'An active organization invitation is required to create an account');
  const invitation = await OrganizationInvitation.findOne({ tokenHash: hash(invitationToken), email: normalizedEmail, acceptedAt: null, revokedAt: null });
  if (!invitation || new Date(invitation.expiresAt) <= new Date()) throw new ApiError(403, 'The invitation is invalid or expired');
  if (await User.findOne({ email: normalizedEmail })) throw new ApiError(409, 'An account with this email already exists. Sign in to accept the invitation.');

  const db = await connectDB();
  let user;
  await db.transaction(async () => {
    const claimed = await db.query("UPDATE organization_invitations SET accepted_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=$1 AND token_hash=$2 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')", [invitation._id, hash(invitationToken)]);
    if (!claimed.rowCount) throw new ApiError(403, 'The invitation is invalid, expired, or already used');
    user = await User.create({ name: name.trim(), email: normalizedEmail, password, role: 'agent', isActive: true, emailVerified: false });
    await OrganizationMembership.create({ organization: invitation.organization, user: user._id, role: invitation.role, status: 'active', invitedBy: invitation.invitedBy });
  });
  const session = await establishSession(user, invitation.organization, res);
  await recordAudit({ ...req, organization: session.activeOrganization, user }, 'auth.account_created', 'user', user._id);
  res.status(201).json(session);
});

exports.bootstrap = asyncHandler(async (req, res) => {
  const configuredSecret = process.env.BOOTSTRAP_SECRET;
  if (!configuredSecret || configuredSecret.length < 32 || !safeSecretEqual(configuredSecret, req.body?.bootstrapSecret)) throw new ApiError(404, 'Bootstrap is unavailable');
  const { name, email, password, organizationName } = req.body || {};
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const orgName = typeof organizationName === 'string' ? organizationName.trim() : '';
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) throw new ApiError(400, 'Name is required and must be under 100 characters');
  if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) throw new ApiError(400, 'Enter a valid email address');
  if (!orgName || orgName.length > 120) throw new ApiError(400, 'Organization name is required and must be under 120 characters');
  if (!passwordIsValid(password)) throw new ApiError(400, 'Password must be between 10 and 128 characters');

  const db = await connectDB();
  let user;
  let organization;
  await db.transaction(async () => {
    const existingUsers = await db.query('SELECT COUNT(*) AS count FROM users');
    const used = await db.query("SELECT key FROM bootstrap_state WHERE key='first_admin'");
    if (Number(existingUsers.rows[0].count) !== 0 || used.rows.length) throw new ApiError(409, 'First administrator setup has already been completed');
    user = await User.create({ name: name.trim(), email: normalizedEmail, password, role: 'superadmin', isActive: true, emailVerified: false });
    const baseSlug = orgName.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'workspace';
    organization = await Organization.create({ name: orgName, slug: `${baseSlug}-${randomBytes(3).toString('hex')}`, createdBy: user._id, status: 'active' });
    await OrganizationMembership.create({ organization: organization._id, user: user._id, role: 'owner', status: 'active', invitedBy: user._id });
    await ensureDefaultPipeline(db, organization._id);
    await db.query("INSERT INTO bootstrap_state (key,user_id) VALUES ('first_admin',$1)", [user._id]);
  });
  const session = await establishSession(user, organization._id, res);
  await recordAudit({ ...req, organization: session.activeOrganization, user }, 'auth.bootstrap_completed', 'organization', organization._id);
  res.status(201).json(session);
});

exports.me = asyncHandler(async (req, res) => {
  const organizations = await activeMemberships(req.user._id);
  res.json({
    user: safeUser(req.user, req.organizationRole),
    organizations,
    activeOrganization: organizations.find((item) => String(item._id) === String(req.organization._id)) || null,
    session: { expiresAt: req.session?.expires_at || null },
  });
});

exports.logout = asyncHandler(async (req, res) => {
  if (req.session) await (await connectDB()).query("UPDATE auth_sessions SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=$1 AND revoked_at IS NULL", [req.session.id]);
  await recordAudit(req, 'auth.logout', 'user', req.user._id);
  clearSessionCookies(res);
  res.json({ message: 'Signed out' });
});

exports.logoutAll = asyncHandler(async (req, res) => {
  await (await connectDB()).query("UPDATE auth_sessions SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id=$1 AND revoked_at IS NULL", [req.user._id]);
  await recordAudit(req, 'auth.logout_all', 'user', req.user._id);
  clearSessionCookies(res);
  res.json({ message: 'All sessions signed out' });
});

exports.updateProfile = asyncHandler(async (req, res) => {
  const name = req.body?.name;
  const requestedEmail = req.body?.email;
  const normalizedEmail = typeof requestedEmail === 'string' ? requestedEmail.trim().toLowerCase() : undefined;
  const profilePicture = req.body?.profilePicture;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) throw new ApiError(400, 'Name is required and must be under 100 characters');
  if (requestedEmail !== undefined && !isValidEmail(normalizedEmail)) throw new ApiError(400, 'Enter a valid email address');
  if (profilePicture !== undefined && profilePicture !== null && (typeof profilePicture !== 'string' || profilePicture.length > 1000 || !/^https:\/\//i.test(profilePicture))) throw new ApiError(400, 'Profile picture must be an HTTPS URL');
  const user = await User.findById(req.user._id);
  if (!user) throw new ApiError(404, 'User not found');
  const emailChanged = normalizedEmail !== undefined && normalizedEmail !== user.email;
  if (emailChanged) {
    if (typeof req.body?.currentPassword !== 'string' || !(await user.comparePassword(req.body.currentPassword))) throw new ApiError(401, 'Current password is incorrect');
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing && String(existing._id) !== String(user._id)) throw new ApiError(409, 'An account with this email already exists');
    user.email = normalizedEmail;
    user.emailVerified = false;
  }
  user.name = name.trim();
  if (profilePicture !== undefined) user.profilePicture = profilePicture || null;
  await user.save();
  await recordAudit(req, 'auth.profile_updated', 'user', user._id, { fields: Object.keys(req.body || {}) });
  res.json({ user: safeUser(user, req.organizationRole) });
});

exports.changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!passwordIsValid(newPassword)) throw new ApiError(400, 'New password must be between 10 and 128 characters');
  const user = await User.findById(req.user._id).select('+password +tokenVersion');
  if (!user || !(await user.comparePassword(currentPassword || ''))) throw new ApiError(401, 'Current password is incorrect');
  user.password = newPassword;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  const db = await connectDB();
  await db.query("UPDATE auth_sessions SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id=$1 AND revoked_at IS NULL", [user._id]);
  await createSession(user, req.organization._id, res);
  await recordAudit(req, 'auth.password_changed', 'user', user._id);
  res.json({ message: 'Password updated. Other sessions have been signed out.' });
});

exports.deactivateAccount = asyncHandler(async (req, res) => {
  const { password } = req.body || {};
  const user = await User.findById(req.user._id).select('+password +tokenVersion');
  if (!user || typeof password !== 'string' || !(await user.comparePassword(password))) throw new ApiError(401, 'Password is incorrect');
  const ownerMemberships = await OrganizationMembership.find({ user: user._id, role: 'owner', status: 'active' });
  for (const membership of ownerMemberships) {
    const owners = await OrganizationMembership.countDocuments({ organization: membership.organization, role: 'owner', status: 'active' });
    if (owners <= 1) throw new ApiError(400, 'Transfer ownership before deactivating the only owner of a workspace');
  }
  user.isActive = false;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  await (await connectDB()).query("UPDATE auth_sessions SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id=$1 AND revoked_at IS NULL", [user._id]);
  await recordAudit(req, 'auth.account_deactivated', 'user', user._id);
  clearSessionCookies(res);
  res.json({ message: 'Account deactivated' });
});
