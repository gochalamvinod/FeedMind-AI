const { GoogleGenAI } = require('@google/genai');
const { SimpleChatModel } = require('@langchain/core/language_models/chat_models');
const env = require('../../config/env');

function isTransientGeminiError(err) {
  const status = Number(err?.status || err?.code || 0);
  const msg = String(err?.message || '').toLowerCase();
  return (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 429 ||
    status === 504 ||
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('500') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('unavailable') ||
    msg.includes('rate limit') ||
    msg.includes('timed out') ||
    msg.includes('fetch failed') ||
    msg.includes('econnreset')
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout(promise, ms, label = 'Gemini request') {
  if (!ms || ms <= 0) return promise;
  let timer = null;
  return Promise.race([
    promise.finally(() => {
      if (timer) clearTimeout(timer);
    }),
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error(`${label} timed out after ${ms} ms`);
        err.status = 504;
        reject(err);
      }, ms);
    }),
  ]);
}

const FALLBACK_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.5-flash',
];

const DEGRADED_COOLDOWN_MS = 60000;
const degradedModelUntil = new Map();
const thinkingUnsupportedModels = new Set();

function isModelInCooldown(modelName) {
  if (process.env.NODE_ENV === 'test') return false;
  const until = degradedModelUntil.get(modelName);
  if (!until) return false;
  if (Date.now() >= until) {
    degradedModelUntil.delete(modelName);
    return false;
  }
  return true;
}

function markModelDegraded(modelName) {
  if (process.env.NODE_ENV === 'test' || !modelName) return;
  degradedModelUntil.set(modelName, Date.now() + DEGRADED_COOLDOWN_MS);
}

/**
 * LangChain SimpleChatModel wrapping @google/genai Gemini Flash/Flash-Lite models.
 * Automatically retries without thinkingConfig when rejected and fails over across live Gemini models before falling back offline.
 */
class GeminiFlashChatModel extends SimpleChatModel {
  constructor(fields = {}) {
    super(fields);
    const apiKey = fields.apiKey || process.env.GEMINI_API_KEY;
    if (!apiKey || !String(apiKey).trim()) {
      throw new Error('GEMINI_API_KEY is required for GeminiFlashChatModel');
    }
    this.client = fields.client || new GoogleGenAI({ apiKey: String(apiKey).trim() });
    this.modelName = fields.model || env.geminiModel || 'gemini-3.1-flash-lite';
    this.fallbackModels = Array.isArray(fields.fallbackModels)
      ? fields.fallbackModels
      : FALLBACK_GEMINI_MODELS;
    this.temperature = fields.temperature ?? 0.1;
    this.maxOutputTokens = fields.maxOutputTokens ?? 700;
    this.timeoutMs = fields.timeoutMs ?? 25000;
    this.maxAttempts = fields.maxAttempts ?? 2;
    this.disableThinking = fields.disableThinking !== false;
    this.lastUsage = null;
    this.resolvedModel = null;
  }

  _llmType() {
    return 'gemini-flash-lite-genai';
  }

  async _call(messages) {
    const systemParts = [];
    const contents = [];

    for (const msg of messages || []) {
      const text = typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content);
      const role = typeof msg._getType === 'function' ? msg._getType() : msg.role || 'human';
      if (role === 'system') {
        systemParts.push(text);
      } else {
        contents.push({
          role: role === 'ai' || role === 'assistant' ? 'model' : 'user',
          parts: [{ text }],
        });
      }
    }

    const allModels = Array.from(new Set([this.modelName, ...(this.fallbackModels || [])].filter(Boolean)));
    const readyModels = allModels.filter((m) => !isModelInCooldown(m));
    const candidateModels = readyModels.length > 0 ? readyModels : allModels;

    let lastErr = null;

    for (const activeModel of candidateModels) {
      let useThinkingZero =
        this.disableThinking &&
        (process.env.NODE_ENV === 'test' || !thinkingUnsupportedModels.has(activeModel));

      for (let attempt = 0; attempt < this.maxAttempts; attempt++) {
        try {
          const config = {
            temperature: this.temperature,
            maxOutputTokens: this.maxOutputTokens,
            ...(systemParts.length ? { systemInstruction: systemParts.join('\n\n') } : {}),
            ...(useThinkingZero ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
          };

          const res = await withTimeout(
            this.client.models.generateContent({
              model: activeModel,
              contents,
              config,
            }),
            this.timeoutMs,
            `GeminiFlashChatModel (${activeModel})`
          );

          if (res?.usageMetadata) {
            this.lastUsage = {
              promptTokenCount: res.usageMetadata.promptTokenCount ?? null,
              candidatesTokenCount: res.usageMetadata.candidatesTokenCount ?? null,
              totalTokenCount: res.usageMetadata.totalTokenCount ?? null,
            };
          }
          this.resolvedModel = activeModel;

          return res?.text || '';
        } catch (err) {
          lastErr = err;
          const status = Number(err?.status || err?.code || 0);

          // Retry cleanly without thinkingConfig whenever an endpoint returns 400 with it enabled (don't burn maxAttempts)
          if (useThinkingZero && status === 400) {
            useThinkingZero = false;
            if (process.env.NODE_ENV !== 'test') {
              thinkingUnsupportedModels.add(activeModel);
            }
            attempt--;
            continue;
          }

          const shouldSwitchModel = status === 404 || isTransientGeminiError(err);
          if (shouldSwitchModel && activeModel !== candidateModels[candidateModels.length - 1]) {
            markModelDegraded(activeModel);
            break;
          }

          if (!isTransientGeminiError(err) || attempt === this.maxAttempts - 1) {
            if (shouldSwitchModel) markModelDegraded(activeModel);
            throw err;
          }
          await sleep(250 * (attempt + 1));
        }
      }
    }

    throw lastErr;
  }
}

module.exports = {
  GeminiFlashChatModel,
  isTransientGeminiError,
  withTimeout,
};
