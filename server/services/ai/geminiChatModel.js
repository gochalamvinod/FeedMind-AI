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

/**
 * LangChain SimpleChatModel wrapping @google/genai Gemini 3.1 Flash-Lite for ultra-low-token generation.
 * Implemented without LangGraph — strictly pure LangChain Core + @google/genai.
 */
class GeminiFlashChatModel extends SimpleChatModel {
  constructor(fields = {}) {
    super(fields);
    const apiKey = fields.apiKey || process.env.GEMINI_API_KEY;
    if (!apiKey || !String(apiKey).trim()) {
      throw new Error('GEMINI_API_KEY is required for GeminiFlashChatModel');
    }
    this.client = new GoogleGenAI({ apiKey: String(apiKey).trim() });
    this.modelName = fields.model || env.geminiModel || 'gemini-3.1-flash-lite';
    this.temperature = fields.temperature ?? 0.1;
    this.maxOutputTokens = fields.maxOutputTokens ?? 700;
    this.timeoutMs = fields.timeoutMs ?? 25000;
    this.maxAttempts = fields.maxAttempts ?? 2;
    this.disableThinking = fields.disableThinking !== false;
    this.lastUsage = null;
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

    let useThinkingZero = this.disableThinking;
    let lastErr = null;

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
            model: this.modelName,
            contents,
            config,
          }),
          this.timeoutMs,
          'GeminiFlashChatModel'
        );

        if (res?.usageMetadata) {
          this.lastUsage = {
            promptTokenCount: res.usageMetadata.promptTokenCount ?? null,
            candidatesTokenCount: res.usageMetadata.candidatesTokenCount ?? null,
            totalTokenCount: res.usageMetadata.totalTokenCount ?? null,
          };
        }

        return res?.text || '';
      } catch (err) {
        lastErr = err;
        // If endpoint rejects thinkingConfig, retry cleanly without thinkingConfig
        if (useThinkingZero && Number(err?.status) === 400 && /thinking/i.test(err?.message || '')) {
          useThinkingZero = false;
          continue;
        }
        if (!isTransientGeminiError(err) || attempt === this.maxAttempts - 1) {
          throw err;
        }
        await sleep(250 * (attempt + 1));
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
