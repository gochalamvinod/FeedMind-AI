const cron = require('node-cron');
const { ingestAllActiveSources } = require('../services/ingestion/ingestionPipeline');

let scheduledTask = null;
let isRunning = false;

/**
 * Start node-cron ingestion scheduler with non-overlapping execution guard.
 */
function startIngestScheduler(cronExpression = process.env.INGEST_CRON || '*/15 * * * *') {
  if (scheduledTask) {
    return scheduledTask;
  }

  scheduledTask = cron.schedule(
    cronExpression,
    async () => {
      if (isRunning) {
        return;
      }
      isRunning = true;
      try {
        await ingestAllActiveSources({ respectInterval: true });
      } catch (err) {
        console.error('[IngestScheduler] Error during scheduled fetch:', err.message);
      } finally {
        isRunning = false;
      }
    },
    {
      scheduled: true,
    }
  );

  return scheduledTask;
}

function stopIngestScheduler() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}

module.exports = {
  startIngestScheduler,
  stopIngestScheduler,
};
