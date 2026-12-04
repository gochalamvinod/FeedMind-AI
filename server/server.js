require('./config/env');
const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { initAdminUser } = require('./config/initAdmin');
const { createApp } = require('./app');
const { startIngestScheduler, stopIngestScheduler } = require('./jobs/ingestJob');
const { syncMissingChromaVectors } = require('./services/ingestion/ingestionPipeline');

const app = createApp();
let server = null;

async function startServer() {
  await connectDB();
  await initAdminUser();

  if (env.nodeEnv !== 'test') {
    startIngestScheduler();
    // Recover vectors non-blockingly if ChromaDB restarted with empty ephemeral storage
    syncMissingChromaVectors().catch(() => {});
  }

  server = app.listen(env.port, () => {
    console.log('====================================================');
    console.log(`  FeedMind AI Server running on port: ${env.port}`);
    console.log(`  Environment: ${env.nodeEnv}`);
    console.log(`  ChromaDB URL: ${env.chromaUrl}`);
    console.log(`  AI Mode: ${env.isGeminiConfigured() ? 'Gemini Live' : 'Deterministic Fallback'}`);
    console.log(`  Health Check: http://localhost:${env.port}/api/health`);
    console.log('====================================================');
  });

  const shutdown = async () => {
    stopIngestScheduler();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDB().catch(() => {});
    process.exit(0);
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  return server;
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('[Server] Startup failed:', err.message);
    process.exit(1);
  });
}

module.exports = {
  app,
  startServer,
};
