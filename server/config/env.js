const path = require('path');
const dotenv = require('dotenv');

// Load server/.env first, then fallback to root .env without overwriting existing env vars
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const env = {
  get port() {
    return Number(process.env.PORT) || 5000;
  },
  get nodeEnv() {
    return process.env.NODE_ENV || 'development';
  },
  get mongodbUri() {
    return process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/feedmind';
  },
  get chromaUrl() {
    return process.env.CHROMA_URL || 'http://localhost:8000';
  },
  get clientUrl() {
    return process.env.CLIENT_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:5173';
  },
  get jwtExpire() {
    return process.env.JWT_EXPIRE || process.env.JWT_EXPIRES_IN || '7d';
  },
  get aiMode() {
    return process.env.AI_MODE || 'auto';
  },
  get geminiModel() {
    return process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
  },
  get aiRateLimitMax() {
    return Number(process.env.AI_RATE_LIMIT_MAX) || 30;
  },
  get aiRateLimitWindowMs() {
    return Number(process.env.AI_RATE_LIMIT_WINDOW_MS) || 60000;
  },
  isGeminiConfigured() {
    return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
  },
  hasAdminInviteCode() {
    return Boolean(process.env.ADMIN_INVITE_CODE && process.env.ADMIN_INVITE_CODE.trim().length > 0);
  },
  toJSON() {
    return {
      port: this.port,
      nodeEnv: this.nodeEnv,
      chromaUrl: this.chromaUrl,
      clientUrl: this.clientUrl,
      aiMode: this.aiMode,
      geminiModel: this.geminiModel,
      aiRateLimitMax: this.aiRateLimitMax,
      aiRateLimitWindowMs: this.aiRateLimitWindowMs,
      geminiConfigured: this.isGeminiConfigured(),
    };
  },
};

module.exports = env;
