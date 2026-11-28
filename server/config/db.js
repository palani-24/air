const mongoose = require('mongoose');

let isConnected = false;
let connectionError = null;

const connectDB = async () => {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/airguard';
  try {
    const conn = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 4000,
    });
    isConnected = true;
    connectionError = null;
    console.log(`[Database] MongoDB Connected: ${conn.connection.host}/${conn.connection.name}`);
    return conn;
  } catch (err) {
    console.warn(`[Database Warning] Primary MongoDB connection failed (${err.message}). Attempting local fallback...`);
    // Attempt local fallback if primary URI (e.g. Atlas IP not whitelisted) failed
    if (uri !== 'mongodb://127.0.0.1:27017/airguard') {
      try {
        const localConn = await mongoose.connect('mongodb://127.0.0.1:27017/airguard', {
          serverSelectionTimeoutMS: 3000
        });
        isConnected = true;
        connectionError = null;
        console.log(`[Database] Fallback Connected: local MongoDB (127.0.0.1:27017/airguard)`);
        return localConn;
      } catch (localErr) {
        console.error(`[Database Error] Local fallback also unreachable: ${localErr.message}`);
      }
    }
    isConnected = false;
    connectionError = err.message;
  }
};

mongoose.connection.on('disconnected', () => {
  isConnected = false;
  console.warn('[Database] MongoDB disconnected.');
});

mongoose.connection.on('reconnected', () => {
  isConnected = true;
  connectionError = null;
  console.log('[Database] MongoDB reconnected.');
});

const getDBStatus = () => ({
  connected: mongoose.connection.readyState === 1,
  readyState: mongoose.connection.readyState,
  host: mongoose.connection.host || null,
  name: mongoose.connection.name || null,
  error: connectionError
});

module.exports = { connectDB, getDBStatus };
