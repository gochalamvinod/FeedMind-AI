const env = require('../../config/env');
const { DeterministicEmbeddings, DeterministicChatModel } = require('./deterministicFallback');
const { GeminiEmbeddings } = require('./geminiEmbeddings');
const { GeminiFlashChatModel } = require('./geminiChatModel');
const { getChromaCollection, checkChromaHealth } = require('./chromaClient');

let forcedFailure = false;

/**
 * Enable or disable simulated AI failures in test environment for resilience verification.
 */
function simulateFailure(flag) {
  if (process.env.NODE_ENV !== 'test') {
    return;
  }
  forcedFailure = Boolean(flag);
}

function isForceFail() {
  if (process.env.NODE_ENV !== 'test') {
    return false;
  }
  return forcedFailure || process.env.AI_FORCE_FAIL === 'true';
}

function assertAiAvailable() {
  if (isForceFail()) {
    const err = new Error('Simulated AI provider outage');
    err.statusCode = 503;
    throw err;
  }
}

/**
 * Resolve active AI mode ('gemini' or 'deterministic').
 * Live Gemini is used when GEMINI_API_KEY is present and AI_MODE !== 'mock'.
 */
function getAiMode() {
  const mode = (env.aiMode || 'auto').toLowerCase();
  if (mode === 'mock' || mode === 'deterministic') {
    return 'deterministic';
  }
  if (env.isGeminiConfigured()) {
    return 'gemini';
  }
  return 'deterministic';
}

function getEmbeddings() {
  assertAiAvailable();
  if (getAiMode() === 'gemini') {
    return new GeminiEmbeddings();
  }
  return new DeterministicEmbeddings();
}

function getChatModel(fields = {}) {
  assertAiAvailable();
  if (getAiMode() === 'gemini') {
    return new GeminiFlashChatModel(fields);
  }
  return new DeterministicChatModel();
}

module.exports = {
  getAiMode,
  getEmbeddings,
  getChatModel,
  getChromaCollection,
  checkChromaHealth,
  simulateFailure,
  isForceFail,
  assertAiAvailable,
};
