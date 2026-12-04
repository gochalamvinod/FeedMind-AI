const crypto = require('crypto');

let cachedFallbackSecret = null;
let warnedMissingSecret = false;

function getJwtSecret() {
  const configured = process.env.JWT_SECRET;
  if (configured && configured.trim().length > 0) {
    return configured;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET environment variable must be set in production');
  }

  if (!cachedFallbackSecret) {
    cachedFallbackSecret = crypto.randomBytes(48).toString('hex');
  }

  if (!warnedMissingSecret && process.env.NODE_ENV !== 'test') {
    warnedMissingSecret = true;
    console.warn(
      'WARNING: JWT_SECRET is not set. Using an ephemeral per-process random secret (tokens invalidate on restart).'
    );
  }

  return cachedFallbackSecret;
}

module.exports = getJwtSecret;
module.exports.getJwtSecret = getJwtSecret;
