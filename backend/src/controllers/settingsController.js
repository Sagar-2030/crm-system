const { ApiError, asyncHandler } = require('../middleware/error');
const { isValidEmail } = require('../utils/helpers');
const { recordAudit } = require('../utils/audit');

const toSettings = (organization) => ({
  companyName: organization.name,
  website: organization.website || '',
  supportEmail: organization.email || '',
  phone: organization.phone || '',
  address: organization.address || '',
  currency: organization.defaultCurrency || 'USD',
  timezone: organization.timezone || 'UTC',
  industry: organization.industry || '',
  country: organization.country || '',
  logo: organization.logo || '',
});

exports.get = asyncHandler(async (req, res) => {
  res.json({ settings: toSettings(req.organization), organization: req.organization, membership: { role: req.organizationRole } });
});

exports.update = asyncHandler(async (req, res) => {
  if (!['owner', 'admin'].includes(req.organizationRole)) throw new ApiError(403, 'Organization owner or admin access is required');
  const input = req.body || {};
  const mapping = { companyName: 'name', website: 'website', supportEmail: 'email', phone: 'phone', address: 'address', currency: 'defaultCurrency', timezone: 'timezone', industry: 'industry', country: 'country', logo: 'logo' };
  for (const key of Object.keys(input)) if (!Object.hasOwn(mapping, key)) throw new ApiError(400, `Unsupported setting: ${key}`);
  if (input.companyName !== undefined && (typeof input.companyName !== 'string' || !input.companyName.trim() || input.companyName.trim().length > 120)) throw new ApiError(400, 'Company name is required and must be under 120 characters');
  if (input.supportEmail && !isValidEmail(input.supportEmail)) throw new ApiError(400, 'Enter a valid support email');
  if (input.currency && !/^[A-Z]{3}$/.test(input.currency)) throw new ApiError(400, 'Currency must be a three-letter code');
  for (const key of ['website', 'logo']) if (input[key]) {
    try { if (!['http:', 'https:'].includes(new URL(input[key]).protocol)) throw new Error(); }
    catch { throw new ApiError(400, `${key} must be a valid HTTP or HTTPS URL`); }
  }
  if (input.timezone) { try { new Intl.DateTimeFormat('en-US', { timeZone: input.timezone }); } catch { throw new ApiError(400, 'Enter a valid IANA timezone, such as Asia/Kolkata'); } }
  for (const [key, value] of Object.entries(input)) {
    const field = mapping[key];
    if (typeof value === 'string' && value.length > (field === 'logo' ? 1000 : 500)) throw new ApiError(400, `${key} is too long`);
    req.organization[field] = key === 'companyName' ? value.trim() : (value || null);
  }
  await req.organization.save();
  await recordAudit(req, 'organization.settings_updated', 'organization', req.organization._id, { fields: Object.keys(input) });
  res.json({ settings: toSettings(req.organization), organization: req.organization });
});
