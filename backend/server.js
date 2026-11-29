require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { connectDB } = require('./src/config/db');
const { notFound, errorHandler } = require('./src/middleware/error');
const { randomUUID } = require('crypto');

const app = express();
app.use(helmet());
const isSameOrigin = (req) => {
  const origin = req.get('Origin');
  if (!origin) return true;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host === req.get('host') && parsedOrigin.protocol === `${req.protocol}:`;
  } catch { return false; }
};
const corsMiddleware = cors({
    origin(origin, callback) {
      const configuredOrigins = (process.env.CLIENT_ORIGIN || '')
        .split(',').map((value) => value.trim()).filter(Boolean);
      const developmentOrigins = process.env.NODE_ENV === 'production'
        ? []
        : ['http://localhost:5173', 'http://127.0.0.1:5173'];
      if (!origin || configuredOrigins.includes(origin) || developmentOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin is not allowed by CORS'));
    },
    credentials: true,
  });
app.use((req, res, next) => (isSameOrigin(req) ? next() : corsMiddleware(req, res, next)));
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => {
  req.requestId = req.get('X-Request-Id') || randomUUID();
  res.set('X-Request-Id', req.requestId);
  next();
});

// Initialize the local SQLite database before handling API requests.
app.use((req, res, next) => {
  if (process.env.ALLOW_LEGACY_BEARER === 'true' && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || process.env.NODE_ENV === 'production')) return next(new Error('Legacy bearer compatibility requires a 32-character JWT_SECRET and is disabled in production'));
  connectDB().then(() => next()).catch(next);
});

// Throttle login attempts to slow down brute-force guessing
app.use(
  '/api/auth/login',
  rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false })
);
app.use(
  '/api/auth/forgot-password',
  rateLimit({ windowMs: 15 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false })
);
app.use(
  '/api/auth/reset-password',
  rateLimit({ windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false })
);
app.use(
  '/api/auth/signup',
  rateLimit({ windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false })
);
app.use(
  '/api/auth/bootstrap',
  rateLimit({ windowMs: 60 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false })
);
app.use(
  '/api/organizations/invitations',
  rateLimit({ windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false })
);

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/organizations', require('./src/routes/organizations'));
app.use('/api/users', require('./src/routes/users'));
app.use('/api/leads', require('./src/routes/leads'));
app.use('/api/contacts', require('./src/routes/contacts'));
app.use('/api/pipelines', require('./src/routes/pipelines'));
app.use('/api/deals', require('./src/routes/deals'));
app.use('/api/tasks', require('./src/routes/tasks'));
app.use('/api/dashboard', require('./src/routes/dashboard'));
app.use('/api/reports', require('./src/routes/reports'));
app.use('/api/settings', require('./src/routes/settings'));
app.use('/api/automation', require('./src/routes/automation'));
app.use('/api/v1', rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false }));
app.use('/api/v1', require('./src/routes/publicApi'));

app.use(notFound);
app.use(errorHandler);

if (require.main === module) {
  const PORT = process.env.PORT || 5000;
  connectDB()
    .then(() => {
      const server = app.listen(PORT, () => console.log(`CRM API listening on port ${PORT}`));
      const shutdown = () => server.close(() => process.exit(0));
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
      server.on('error', (error) => {
        if (error.code === 'EADDRINUSE') {
          console.error(`CRM API could not start: port ${PORT} is already in use. Close the existing backend or set a different PORT.`);
        } else {
          console.error(`CRM API failed to listen: ${error.message}`);
        }
        process.exitCode = 1;
      });
    })
    .catch((error) => {
      console.error(`CRM API startup failed: ${error.message}`);
      process.exitCode = 1;
    });
}

module.exports = app;
