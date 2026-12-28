const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const { createApp } = require('./app');
const { ping } = require('./config/db');
const { runMigrations } = require('./database/migrate');
const settingsService = require('./services/settingsService');

const PORT = Number(process.env.PORT) || 4000;
const isProduction = process.env.NODE_ENV === 'production';

async function start() {
  /* Bring the schema up to date before the first request. This also repairs
     a database where an earlier migration stopped halfway. A migration
     failure stops the start so the error is visible in the server log. */
  try {
    await runMigrations();
  } catch (err) {
    console.error('Database migration failed:', err.message);
    process.exit(1);
  }

  const dbReady = await ping();
  if (!dbReady) {
    const host = process.env.DB_HOST || '127.0.0.1';
    const port = process.env.DB_PORT || 3306;
    console.error(`The database is not reachable at ${host}:${port}. The server did not start.`);
    if (isProduction) {
      console.error('Check the database server and the values in backend/.env.');
    } else {
      console.error('Start the development database with: bash scripts/dev-db.sh start');
    }
    process.exit(1);
  }

  try {
    const settings = await settingsService.loadStartupSettings();
    console.log(`Pharmacy settings loaded: ${settings.name}`);
  } catch (err) {
    console.error('Pharmacy settings could not be loaded:', err.message);
    process.exit(1);
  }

  const app = createApp();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Biftu Pharmacy System is running on port ${PORT}`);
    console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
  });
}

start();
