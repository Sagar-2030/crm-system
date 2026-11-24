class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const notFound = (req, res, next) => next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  let status = err.status || 500;
  let message = err.message || 'Server error';
  let details = err.details;

  if (err.name === 'ValidationError') {
    status = 400;
    message = 'Validation failed';
    details = Object.values(err.errors).map((e) => e.message);
  } else if (err.name === 'CastError') {
    status = 400;
    message = `Invalid value for ${err.path}`;
  } else if (err.code === 11000 || err.code === '23505') {
    status = 409;
    message = 'A record with that value already exists';
  } else if (err.code === '22P02' || err.code === '23503') {
    status = 400;
    message = 'Invalid record value';
  }

  if (status >= 500) {
    // Keep credentials, request bodies, and database error details out of logs.
    console.error('API request failed', { name: err.name, method: req.method, path: req.path });
    if (!err.expose) message = 'Internal server error';
    details = undefined;
  }

  res.status(status).json({ message, ...(details ? { details } : {}) });
};

module.exports = { ApiError, asyncHandler, notFound, errorHandler };
