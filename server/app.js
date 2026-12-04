const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const env = require('./config/env');
const errorHandler = require('./middleware/errorHandler');

function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        try {
          const parsedOrigin = new URL(origin);
          const host = parsedOrigin.hostname.toLowerCase();
          let configuredOrigin = null;
          if (env.clientUrl) {
            try {
              configuredOrigin = new URL(env.clientUrl).origin;
            } catch {
              configuredOrigin = env.clientUrl;
            }
          }
          if (
            host === 'localhost' ||
            host === '127.0.0.1' ||
            host === '::1' ||
            host === '[::1]' ||
            host.endsWith('.vercel.app') ||
            host.endsWith('.onrender.com') ||
            (configuredOrigin && parsedOrigin.origin === configuredOrigin)
          ) {
            return callback(null, true);
          }
        } catch {
          return callback(null, false);
        }
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Core API routes
  app.use('/api/health', require('./routes/health'));
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/sources', require('./routes/sources'));
  app.use('/api/feed', require('./routes/feed'));
  app.use('/api/bookmarks', require('./routes/bookmarks'));
  app.use('/api/search', require('./routes/search'));
  app.use('/api/ask', require('./routes/ask'));
  app.use('/api/chats', require('./routes/chats'));
  app.use('/api/ingest', require('./routes/ingest'));
  app.use('/api/articles', require('./routes/articles'));
  app.use('/api/digest', require('./routes/digest'));
  app.use('/api/admin', require('./routes/admin'));

  // Serve built React SPA in single-service deployments (e.g., Render)
  const clientDistPath = path.resolve(__dirname, '../client/dist');
  if (fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get('*', (req, res) => {
      if (req.originalUrl.startsWith('/api')) {
        return res.status(404).json({ error: `Cannot ${req.method} ${req.originalUrl}` });
      }
      return res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  } else {
    app.use('/api/*', (req, res) => {
      res.status(404).json({ error: `Cannot ${req.method} ${req.originalUrl}` });
    });
  }

  app.use(errorHandler);
  return app;
}

module.exports = {
  createApp,
};
