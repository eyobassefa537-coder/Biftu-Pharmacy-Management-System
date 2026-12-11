require('dotenv').config();

const { createApp } = require('./app');
const { ping } = require('./config/db');

const PORT = Number(process.env.PORT) || 4000;
const isProduction = process.env.NODE_ENV === 'production';

const app = createApp();

async function start() {
  const dbReady = await ping();

  if (!dbReady) {
    if (isProduction) {
      console.error('The database is not reachable. The server will not start in production.');
      process.exit(1);
    }
    console.warn('WARNING: the database is not reachable. Sessions and sign-in will fail until it is.');
  }

  app.listen(PORT, '127.0.0.1', () => {
    console.log(`Biftu Pharmacy System is running on http://127.0.0.1:${PORT}`);
    console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
  });
}

start();
