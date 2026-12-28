const path = require('path');
const express = require('express');
const helmet = require('helmet');

const { pool, ping } = require('./config/db');
const { buildSessions } = require('./config/sessions');
const { sameOrigin } = require('./middleware/sameOrigin');
const { currentStaff } = require('./middleware/permissions');
const { ApiError } = require('./utils/errors');
const setupService = require('./services/setupService');

const DATABASE_ERRORS = new Set([
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'PROTOCOL_CONNECTION_LOST',
  'ER_ACCESS_DENIED_ERROR',
  'ER_DBACCESS_DENIED_ERROR',
  'ER_BAD_DB_ERROR',
  'ER_CON_COUNT_ERROR',
]);

/*
 * Middleware order is fixed and must stay in this order:
 *   1. security headers
 *   2. body parsers
 *   3. health check (public, no session)
 *   4. API time limit
 *   5. CSRF guard
 *   6. sessions (customer, then staff)
 *   7. API routes
 *   8. API 404
 *   9. protected pages
 *  10. static pages
 *  11. page 404
 *  12. error handler (last)
 */
function createApp() {
  const app = express();
  const isProduction = process.env.NODE_ENV === 'production';
  const sessions = buildSessions({ pool, isProduction });

  if (isProduction) app.set('trust proxy', 1);

  /* 1. Security headers */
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

  /* 2. Body parsers. The customer order submit may carry a Base64 payment
     proof (max 5 MB file). Only that exact route gets a larger limit; the
     proof service still checks the real bytes and the 5 MB size. */
  const jsonSmall = express.json({ limit: '200kb' });
  const jsonOrder = express.json({ limit: '8mb' });
  const jsonSettings = express.json({ limit: '3mb' });
  app.use((req, res, next) => {
    if (req.method === 'POST' && (req.path === '/api/customer/orders' || req.path === '/api/customer/orders/')) {
      return jsonOrder(req, res, next);
    }
    if (req.method === 'PUT' && (req.path === '/api/settings' || req.path === '/api/settings/')) {
      return jsonSettings(req, res, next);
    }
    return jsonSmall(req, res, next);
  });
  app.use(express.urlencoded({ extended: false }));

  /* Chapa payment webhook. It comes from the payment provider, so it is
     mounted before the same-origin guard. The handler always verifies the
     payment with Chapa on the server before it marks an order paid. */
  app.post('/api/payments/chapa/webhook', require('./controllers/orderController').chapaWebhook);

  /* 3. Health check. It must not open a session. */
  app.get('/api/health', async (req, res) => {
    const db = await ping();
    res
      .status(db ? 200 : 503)
      .json({ status: db ? 'ok' : 'database_unavailable', database: db, time: new Date().toISOString() });
  });

  /* 4. Safety net: a database that does not answer must never leave a request
     open. After 10 seconds the client gets a clear 503. */
  app.use('/api', (req, res, next) => {
    const timer = setTimeout(() => {
      if (!res.headersSent) {
        res.status(503).json({ message: 'The database did not answer. Try again.' });
      }
    }, 10000);
    timer.unref();
    res.on('finish', () => clearTimeout(timer));
    res.on('close', () => clearTimeout(timer));
    next();
  });

  /* 5. CSRF guard */
  app.use('/api', sameOrigin);

  /* 6. Sessions. Customer session first. The staff session is skipped for /customer,
     so a browser never gets both cookies on one route. */
  app.use('/api/customer', sessions.customerSession);
  app.use('/api', (req, res, next) =>
    req.path === '/customer' || req.path.startsWith('/customer/')
      ? next()
      : sessions.staffSession(req, res, next)
  );

  /* 7. API routes. The setup route needs the staff session, so it signs the
     first owner in at once and sends the browser to the dashboard. */
  app.use('/api/setup', require('./routes/setup'));
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/security', require('./routes/security'));
  app.use('/api/customer/auth', require('./routes/customerAuth'));
  app.use('/api/customer/orders', require('./routes/customerOrders'));
  app.use('/api/customer/notifications', require('./routes/customerNotifications'));
  app.use('/api/medicines', require('./routes/medicines'));
  app.use('/api/inventory', require('./routes/inventory'));
  app.use('/api/sales', require('./routes/sales'));
  app.use('/api/returns', require('./routes/returns'));
  app.use('/api/orders', require('./routes/orders'));
  app.use('/api/purchases', require('./routes/purchases'));
  app.use('/api/suppliers', require('./routes/suppliers'));
  app.use('/api/reports', require('./routes/reports'));
  app.use('/api/notifications', require('./routes/notifications'));
  app.use('/api/customers', require('./routes/customers'));
  app.use('/api/settings', require('./routes/settings'));
  app.use('/api/users', require('./routes/users'));

  /* 8. Unknown API route */
  app.use('/api', (req, res) => {
    res.status(404).json({ message: 'The requested endpoint does not exist.' });
  });

  /* 9. Protected pages. The session holds the user id only. The account row,
     the active flag and must_change_password are read from the database on
     every page request, so a change in the database takes effect at once. */
  async function requireStaffPage(req, res, next) {
    if (!req.session || !req.session.staff) return res.redirect('/');

    let staff;
    try {
      staff = await currentStaff(req);
    } catch (err) {
      return next(err);
    }

    /* A closed account, an idle session or an account that is gone cannot
       open a page. The idle check may already have ended the session. */
    if (!staff) {
      if (req.session) return req.session.destroy(() => res.redirect('/'));
      return res.redirect('/');
    }

    /* A first-login user can open the password page only. */
    const changingPassword = req.path === '/password' || req.path === '/password.html';
    if (staff.must_change_password && !changingPassword) {
      return res.redirect('/password.html');
    }

    return next();
  }
  app.get(
    ['/dashboard', '/dashboard.html', '/password', '/password.html'],
    sessions.staffSession,
    requireStaffPage
  );

  /* Customer pages use the customer session only. A staff cookie cannot open
     them, and an expired customer session goes back to the customer sign-in. */
  async function requireCustomerPage(req, res, next) {
    if (!req.session || !req.session.customer) {
      return res.redirect('/customer-signin.html');
    }


    let customer;
    try {
      const [rows] = await pool.query(
        'SELECT id, is_active FROM customers WHERE id = ?',
        [req.session.customer.id]
      );
      customer = rows[0];
    } catch (err) {
      return next(err);
    }

    if (!customer || !customer.is_active) {
      return req.session.destroy(() => res.redirect('/customer-signin.html'));
    }

    return next();
  }

  app.get(
    [
      '/customer-dashboard',
      '/customer-dashboard.html',
      '/cart',
      '/cart.html',
      '/my-orders',
      '/my-orders.html',
    ],
    sessions.customerSession,
    requireCustomerPage
  );

  /* 10. Static frontend files. The home page shows the first owner setup page
     while no active owner exists, so a new installation cannot look like a
     normal sign-in page. */
  const frontendDir = path.join(__dirname, '..', 'frontend');

  app.get(['/', '/index.html'], async (req, res, next) => {
    try {
      if (await setupService.setupRequired()) return res.redirect('/setup.html');
    } catch (err) {
      return next(err);
    }
    return res.sendFile(path.join(frontendDir, 'index.html'));
  });

  app.use(express.static(frontendDir, { extensions: ['html'] }));

  /* 11. Page not found */
  app.use((req, res) => {
    res.status(404).sendFile(path.join(frontendDir, '404.html'));
  });

  /* 12. Error handler. It must stay last. */
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof ApiError) {
      return res.status(err.status).json({ message: err.message, code: err.code });
    }
    if (err && DATABASE_ERRORS.has(err.code)) {
      console.error('Database error:', err.code, err.message);
      return res.status(503).json({ message: 'The database is not available. Try again.' });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ message: 'The proof file must be 5 MB or smaller.', code: 'file_too_large' });
    }
    if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
      return res.status(400).json({ message: 'The request body is not valid JSON.' });
    }
    if (err && err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'This record already exists.' });
    }
    console.error(err);
    return res.status(500).json({ message: 'Something went wrong on the server. Try again.' });
  });

  /* The server and the tests close the session timers through this handle. */
  app.locals.sessionStores = { staff: sessions.staffStore, customer: sessions.customerStore };

  return app;
}

module.exports = { createApp };
