const nodemailer = require('nodemailer');
const { ApiError } = require('../middleware/error');

function configurationError(message = 'Invitation email is not configured. Check SMTP settings and try again.') {
  const error = new ApiError(503, message);
  error.expose = true;
  return error;
}

function getClientOrigin() {
  const configuredOrigin = (process.env.CLIENT_ORIGIN || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5173'))
    .split(',')[0].trim();
  if (!configuredOrigin) throw configurationError();

  let parsed;
  try { parsed = new URL(configuredOrigin); } catch { throw configurationError(); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw configurationError();
  }
  if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') throw configurationError();
  return parsed.origin;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function buildInvitationUrl(token) {
  return new URL(`/login?invite=${encodeURIComponent(token)}`, getClientOrigin()).toString();
}

function buildInvitationMessage({ email, organizationName, token }) {
  const invitationUrl = buildInvitationUrl(token);
  const from = process.env.SMTP_FROM || (process.env.NODE_ENV === 'test' ? 'Northstar CRM <no-reply@localhost>' : '');
  if (!from) throw configurationError();
  const organization = String(organizationName || 'your workspace');

  return {
    from,
    to: email,
    subject: `Invitation to join ${organization}`,
    text: `You have been invited to join ${organization} on Northstar CRM. Create your account using this link: ${invitationUrl}\n\nThis invitation expires in seven days and can only be used once.`,
    html: `<p>You have been invited to join <strong>${escapeHtml(organization)}</strong> on Northstar CRM.</p><p><a href="${escapeHtml(invitationUrl)}">Create your account</a></p><p>This invitation expires in seven days and can only be used once.</p>`,
  };
}

function buildPasswordResetUrl(token) {
  return new URL(`/login?reset=${encodeURIComponent(token)}`, getClientOrigin()).toString();
}

function assertPasswordResetEmailConfigured() {
  const config = getSmtpConfig();
  if (!config) throw configurationError('Password reset email is unavailable until SMTP is configured.');
  getClientOrigin();
  if (!config.test && !process.env.SMTP_FROM?.trim()) {
    throw configurationError('SMTP_FROM is required to send password reset email.');
  }
}

function buildPasswordResetMessage({ email, token }) {
  const resetUrl = buildPasswordResetUrl(token);
  const from = process.env.SMTP_FROM || (process.env.NODE_ENV === 'test' ? 'Northstar CRM <no-reply@localhost>' : '');
  if (!from) throw configurationError('SMTP_FROM is required to send password reset email.');
  return {
    from,
    to: email,
    subject: 'Reset your Northstar CRM password',
    text: `Use this link to reset your Northstar CRM password: ${resetUrl}\n\nThis link expires in one hour and can only be used once. If you did not request a reset, you can ignore this email.`,
    html: `<p>Use the link below to reset your Northstar CRM password.</p><p><a href="${escapeHtml(resetUrl)}">Reset password</a></p><p>This link expires in one hour and can only be used once. If you did not request a reset, you can ignore this email.</p>`,
  };
}

function getSmtpConfig() {
  if (process.env.NODE_ENV === 'test') {
    return { test: true };
  }

  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const password = process.env.SMTP_PASSWORD;
  const from = process.env.SMTP_FROM?.trim();
  const configuredValues = [host, user, password, from].filter(Boolean).length;
  if (!configuredValues) return null;
  if (configuredValues !== 4) {
    throw configurationError('SMTP settings are incomplete. Set SMTP_HOST, SMTP_USER, SMTP_PASSWORD, and SMTP_FROM.');
  }
  const port = Number(process.env.SMTP_PORT || 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw configurationError('SMTP_PORT must be a valid port number.');
  return { host, user, password, from, port, secure: process.env.SMTP_SECURE === 'true' };
}

function createTransport(config) {
  if (config.test) return nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.password },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}

async function sendInvitationEmail(invitation) {
  const config = getSmtpConfig();
  if (!config) return null;
  const message = buildInvitationMessage(invitation);
  try {
    return await createTransport(config).sendMail(message);
  } catch (error) {
    console.error('Invitation email delivery failed', { code: error.code || error.name });
    const deliveryError = new ApiError(503, 'Invitation email could not be delivered. Check SMTP settings and try again.');
    deliveryError.expose = true;
    throw deliveryError;
  }
}

async function sendPasswordResetEmail(reset) {
  const config = getSmtpConfig();
  if (!config) throw configurationError('Password reset email is unavailable until SMTP is configured.');
  const message = buildPasswordResetMessage(reset);
  try {
    return await createTransport(config).sendMail(message);
  } catch (error) {
    console.error('Password reset email delivery failed', { code: error.code || error.name });
    return null;
  }
}

module.exports = {
  sendInvitationEmail,
  buildInvitationMessage,
  buildInvitationUrl,
  assertPasswordResetEmailConfigured,
  sendPasswordResetEmail,
  buildPasswordResetMessage,
  buildPasswordResetUrl,
};
