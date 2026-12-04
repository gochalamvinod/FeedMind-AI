const mongoose = require('mongoose');

function sanitizeMongoUri(uri) {
  if (!uri || typeof uri !== 'string') return '';
  return uri.replace(/\/\/[^@]+@/, '//***:***@');
}

async function connectDB(uriOverride) {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (mongoose.connection.readyState === 2) {
    return mongoose.connection.asPromise();
  }

  const uri = uriOverride || process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/feedmind';

  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
    });
    if (process.env.NODE_ENV !== 'test') {
      console.log(`MongoDB connected: ${sanitizeMongoUri(uri)}`);
    }
    return mongoose.connection;
  } catch (err) {
    console.error(`MongoDB connection failed (${sanitizeMongoUri(uri)}): ${err.message}`);
    throw err;
  }
}

async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

module.exports = {
  connectDB,
  disconnectDB,
  sanitizeMongoUri,
};
