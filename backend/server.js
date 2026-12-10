require('dotenv').config();

const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const MySQLStore = require('express-mysql-session')(session);

const { pool, ping } = require('./src/config/db');

const app = express();
const PORT = Number(process.env.PORT) || 4000;
const isProduction = process.env.NODE_ENV === 'production';

if (isProduction) app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);

app.use(express.json({ limit: '200kb' }));
app.use(express.urlencoded({ extended: false }));

const sessionOptions = {
  key: 'biftu.sid',
  secret: process.env.SESSION_SECRET || 'biftu-pharmacy-development-secret',
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction,
    maxAge: 8 * 60 * 60 * 1000,
  },
};

if (isProduction && !process.env.SESSION_SECRET) {
  console.warn('WARNING: SESSION_SECRET is not set. Set it before you go live.');
}

let sessionStore;
try {
  sessionStore = new MySQLStore(
    {
      createDatabaseTable: true,
      schema: { tableName: 'sessions', columnNames: { session_id: 'session_id', expires: 'expires', data: 'data' } },
      clearExpired: true,
      checkExpirationInterval: 15 * 60 * 1000,
      expiration: 8 * 60 * 60 * 1000,
    },
    pool
  );
  sessionStore.on('error', (err) => console.error('Session store error:', err.message));
} catch (err) {
  console.warn('MySQL session store is not available. Using memory store:', err.message);
  sessionStore = undefined;
}

app.use(session({ ...sessionOptions, store: sessionStore }));

app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/dashboard', require('./src/routes/dashboard'));
app.use('/api/medicines', require('./src/routes/medicines'));
app.use('/api/suppliers', require('./src/routes/suppliers'));
app.use('/api/sales', require('./src/routes/sales'));
app.use('/api/stock', require('./src/routes/stock'));
app.use('/api/users', require('./src/routes/users'));
app.use('/api/reports', require('./src/routes/reports'));

app.get(
  '/api/health',
  async (req, res) => {
    const db = await ping();
    res.status(db ? 200 : 503).json({ status: db ? 'ok' : 'database_unavailable', database: db, time: new Date().toISOString() });
  }
);

app.use('/api', (req, res) => {
  res.status(404).json({ message: 'The requested endpoint does not exist.' });
});

const frontendDir = path.join(__dirname, '..', 'frontend');
app.use(express.static(frontendDir, { extensions: ['html'] }));

app.get('/', (req, res) => {
  res.sendFile(path.join(frontendDir, 'index.html'));
});

app.use((req, res) => {
  res.status(404).sendFile(path.join(frontendDir, '404.html'));
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
    return res.status(400).json({ message: 'The request body is not valid JSON.' });
  }
  if (err && err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ message: 'This record already exists.' });
  }
  console.error(err);
  return res.status(500).json({ message: 'Something went wrong on the server. Try again.' });
});

app.listen(PORT, () => {
  console.log(`Biftu Pharmacy System is running on http://localhost:${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
});
