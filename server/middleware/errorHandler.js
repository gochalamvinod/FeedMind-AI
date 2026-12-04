/**
 * Centralized JSON error handler middleware.
 * Ensures stack traces and internal secrets are never leaked in responses.
 */
function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  let statusCode = err.statusCode || err.status || 500;
  let message = err.message || 'Internal server error';

  if (err.name === 'MulterError') {
    statusCode = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    if (err.code === 'LIMIT_FILE_SIZE') {
      message = 'Uploaded file exceeds the 15 MB per-file size limit';
    } else if (err.code === 'LIMIT_FILE_COUNT') {
      message = 'Too many files uploaded (maximum 5 files per request)';
    } else {
      message = err.message || 'Invalid file upload request';
    }
  } else if (err.name === 'ValidationError') {
    statusCode = 400;
    const messages = Object.values(err.errors || {}).map((e) => e.message);
    message = messages.length ? messages.join('; ') : 'Validation error';
  } else if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid identifier format for ${err.path || 'field'}`;
  } else if (err.code === 11000) {
    statusCode = 409;
    const dupField = Object.keys(err.keyValue || err.keyPattern || {})[0] || 'record';
    message = `Duplicate value for ${dupField}`;
  } else if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    statusCode = 401;
    message = 'Invalid or expired authentication token';
  }

  if (statusCode >= 500) {
    if (process.env.NODE_ENV !== 'test') {
      console.error(`[ErrorHandler] ${req.method} ${req.originalUrl} -> ${statusCode}:`, err.message);
    }
    if (!err.statusCode && !err.status && process.env.NODE_ENV === 'production') {
      message = 'Internal server error';
    }
  }

  return res.status(statusCode).json({
    error: message,
  });
}

module.exports = errorHandler;
