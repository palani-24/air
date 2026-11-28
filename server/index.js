require('dotenv').config();
const app = require('./app');
const { connectDB } = require('./config/db');
const { isGeminiConfigured } = require('./config/security');
const mongoose = require('mongoose');

const PORT = Number(process.env.PORT) || 3000;

process.on('unhandledRejection', (reason) => {
  console.error('[Process] Unhandled promise rejection:', reason);
  // Never keep a production process alive after an unknown async failure.
  if (process.env.NODE_ENV === 'production') process.exit(1);
});
process.on('uncaughtException', (err) => {
  console.error('[Process] Uncaught exception:', err);
  process.exit(1);
});

const HOST = process.env.HOST || '0.0.0.0';

const startServer = async () => {
  // Retry database connection if database service is still booting up
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    try {
      const conn = await connectDB();
      if (conn && mongoose.connection.readyState === 1) break;
    } catch (_err) {}
    if (attempt < 6) {
      console.log(`[Database] Retrying connection in 2s (attempt ${attempt}/6)...`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }

  const server = app.listen(PORT, HOST, () => {
    console.log('=================================================');
    console.log('  AirGuard AI server running');
    console.log(`  Local URL: http://localhost:${PORT}`);
    console.log(`  Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`  Gemini AI: ${isGeminiConfigured() ? 'configured' : 'awaiting GEMINI_API_KEY'}`);
    console.log('=================================================');
  });

  server.on('error', (err) => {
    console.error('[Server] Failed to start:', err.message);
    process.exit(1);
  });

  let shuttingDown = false;
  const handleExit = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[Server] ${signal} received. Shutting down gracefully...`);
    const timer = setTimeout(() => process.exit(1), 10000);
    timer.unref();
    server.close(async () => {
      try {
        await mongoose.disconnect();
      } finally {
        clearTimeout(timer);
        process.exit(0);
      }
    });
  };

  process.on('SIGTERM', () => handleExit('SIGTERM'));
  process.on('SIGINT', () => handleExit('SIGINT'));
};

startServer().catch((err) => {
  console.error('[Server] Startup failed:', err.message);
  process.exit(1);
});
