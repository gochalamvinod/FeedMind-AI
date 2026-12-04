const mongoose = require('mongoose');
const env = require('../config/env');
const { checkChromaHealth, getAiMode } = require('../services/ai/provider');

async function getHealth(_req, res) {
  const mongoOk = mongoose.connection.readyState === 1;
  const chroma = await checkChromaHealth();

  return res.status(200).json({
    status: mongoOk ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    mongodb: {
      ok: mongoOk,
      readyState: mongoose.connection.readyState,
      database: mongoose.connection.name || null,
    },
    chroma: {
      ok: chroma.ok,
      collection: chroma.collection,
      vectorCount: chroma.vectorCount,
    },
    ai: {
      mode: getAiMode(),
      geminiConfigured: env.isGeminiConfigured(),
      embeddingModel: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-2',
      generationModel: env.geminiModel,
    },
  });
}

module.exports = {
  getHealth,
};
