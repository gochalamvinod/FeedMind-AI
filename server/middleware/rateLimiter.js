const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const env = require('../config/env');

/**
 * Create a dynamic rate limiter for AI endpoints (/api/ask, /api/search, summaries, digest).
 * Reads limits from env per request/creation so tests can adjust AI_RATE_LIMIT_MAX cleanly.
 */
function createAiRateLimiter(options = {}) {
  return rateLimit({
    windowMs: Number(options.windowMs ?? env.aiRateLimitWindowMs) || 60000,
    limit: () => options.max ?? env.aiRateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => {
      if (req.user?.id) return `user:${req.user.id}`;
      return ipKeyGenerator(req.ip || '127.0.0.1');
    },
    handler: (_req, res) => {
      res.status(429).json({
        error: 'Too many AI requests, please try again later.',
      });
    },
  });
}

const aiRateLimiter = createAiRateLimiter();

module.exports = {
  aiRateLimiter,
  createAiRateLimiter,
};
