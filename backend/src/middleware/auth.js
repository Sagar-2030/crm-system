const jwt = require('jsonwebtoken');
const { timingSafeEqual } = require('crypto');
const User = require('../models/User');
const { ApiError, asyncHandler } = require('./error');
const Organization = require('../models/Organization');
const OrganizationMembership = require('../models/OrganizationMembership');
const { connectDB } = require('../config/db');
const { runWithTenant } = require('../config/tenantContext');
const { SESSION_COOKIE, CSRF_COOKIE, hash, readCookie } = require('../utils/authSession');

// Verifies the JWT and attaches the current user to req.user
const protect = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const rawSession = readCookie(req, SESSION_COOKIE);
  let session = null;
  let payload = null;
  let user;
  if (rawSession) {
    const result = await (await connectDB()).query("SELECT * FROM auth_sessions WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')", [hash(rawSession)]);
    session = result.rows[0];
    if (!session) throw new ApiError(401, 'Session expired. Sign in again.');
    user = await User.findById(session.user_id).select('+tokenVersion');
  } else if (header.startsWith('Bearer ') && process.env.ALLOW_LEGACY_BEARER === 'true') {
    try { payload = jwt.verify(header.slice(7), process.env.JWT_SECRET); }
    catch { throw new ApiError(401, 'Invalid or expired token'); }
    user = await User.findById(payload.id).select('+tokenVersion');
  } else throw new ApiError(401, 'Authentication required');
  if (!user || !user.isActive) throw new ApiError(401, 'Account not found or disabled');
  if ((session && session.token_version !== (user.tokenVersion || 0)) || (payload && payload.tokenVersion !== (user.tokenVersion || 0))) throw new ApiError(401, 'Session has expired. Sign in again.');

  if (session && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const csrf = readCookie(req, CSRF_COOKIE);
    const sent = req.get('X-CSRF-Token') || '';
    const expectedHash = session.csrf_hash || '';
    const actualHash = csrf ? hash(csrf) : '';
    const equal = expectedHash.length === actualHash.length && expectedHash.length > 0 && timingSafeEqual(Buffer.from(expectedHash), Buffer.from(actualHash));
    const headerMatchesCookie = Boolean(csrf && sent) && Buffer.byteLength(csrf) === Buffer.byteLength(sent) && timingSafeEqual(Buffer.from(csrf), Buffer.from(sent));
    if (!equal || !headerMatchesCookie) throw new ApiError(403, 'CSRF validation failed');
  }

  // Cookie sessions switch workspaces through the rotating switch endpoint. The header is
  // retained only for explicitly enabled legacy bearer clients and is still membership-checked.
  const organizationId = session ? session.active_organization_id : (req.get('X-Organization-Id') || null);
  let membership = organizationId ? await OrganizationMembership.findOne({ organization: organizationId, user: user._id, status: 'active' }) : null;
  if (!membership && !organizationId && !session) membership = await OrganizationMembership.findOne({ user: user._id, status: 'active' });
  if (!membership) throw new ApiError(403, 'No active membership for this workspace');
  const organization = await Organization.findById(membership.organization);
  const requestPath = req.originalUrl.split('?')[0];
  const statusRecovery = (req.method === 'PATCH' && requestPath.endsWith('/organizations/current'))
    || (req.method === 'POST' && requestPath.endsWith('/organizations/switch'))
    || (req.method === 'GET' && requestPath.endsWith('/auth/me') && membership.role === 'owner')
    || (req.method === 'POST' && ['/auth/logout', '/auth/logout-all', '/auth/deactivate'].some((path) => requestPath.endsWith(path)));
  if (!organization || (organization.status !== 'active' && !statusRecovery)) throw new ApiError(403, 'This workspace is unavailable');
  if (session && String(session.active_organization_id || '') !== String(organization._id)) {
    await (await connectDB()).query('UPDATE auth_sessions SET active_organization_id=$1 WHERE id=$2', [organization._id, session.id]);
    session.active_organization_id = organization._id;
  }

  req.user = user;
  req.session = session;
  req.membership = membership;
  req.organization = organization;
  req.organizationRole = membership.role;
  Object.defineProperty(user, 'organizationRole', { value: membership.role, writable: true, configurable: true, enumerable: false });
  req.requestId = req.requestId || req.get('X-Request-Id') || require('crypto').randomUUID();
  res.set('X-Request-Id', req.requestId);
  runWithTenant(organization._id, next);
});

// Role-based gate: authorize('superadmin', 'manager')
const authorize =
  (...roles) =>
  (req, res, next) => {
    if (!req.user) {
      return next(new ApiError(403, 'You do not have permission to perform this action'));
    }
    const orgRole = req.organizationRole;
    const managementRoles = ['owner', 'admin', 'sales_manager'];
    const isManagerRoute = roles.includes('manager') || roles.includes('superadmin');
    const allowed = isManagerRoute ? managementRoles.includes(orgRole) : orgRole === 'owner' || orgRole === 'admin' || orgRole === 'sales_manager' || roles.includes('agent') && orgRole === 'sales_rep';
    if (!allowed) return next(new ApiError(403, 'You do not have permission to perform this action'));
    next();
  };

const isManagerOrAbove = (user) => ['owner', 'admin', 'sales_manager'].includes(user.organizationRole);

const preventViewerWrites = (req, res, next) => {
  if (req.organizationRole === 'viewer' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next(new ApiError(403, 'Viewer access is read-only'));
  }
  next();
};

module.exports = { protect, authorize, isManagerOrAbove, preventViewerWrites };
