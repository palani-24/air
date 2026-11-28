require('dotenv').config();
const app = require('./app');
const { connectDB } = require('./config/db');

const PORT = process.env.PORT || 3000;

const startServer = async () => {
  // Connect to database
  await connectDB();

  const server = app.listen(PORT, () => {
    console.log(`=================================================`);
    console.log(`  🌿 AirGuard AI Production Server Running`);
    console.log(`  🌐 Local URL: http://localhost:${PORT}`);
    console.log(`  🕒 Node Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`  🤖 Gemini AI: ${process.env.GEMINI_API_KEY ? 'Configured' : 'Awaiting GEMINI_API_KEY in .env'}`);
    console.log(`=================================================`);
  });

  // Handle graceful shutdown
  const handleExit = () => {
    console.log('\n[Server] Shutting down gracefully...');
    server.close(() => {
      console.log('[Server] Process terminated.');
      process.exit(0);
    });
  };

  process.on('SIGTERM', handleExit);
  process.on('SIGINT', handleExit);
};

startServer();
