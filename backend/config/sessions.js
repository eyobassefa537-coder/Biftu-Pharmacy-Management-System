const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);

const EIGHT_HOURS = 8 * 60 * 60 * 1000;

function tableSchema(tableName) {
  return {
    createDatabaseTable: false,
    clearExpired: true,
    checkExpirationInterval: 15 * 60 * 1000,
    expiration: EIGHT_HOURS,
    // Both stores share the app pool. A store must never end that pool.
    endConnectionOnClose: false,
    schema: {
      tableName,
      columnNames: { session_id: 'session_id', expires: 'expires', data: 'data' },
    },
  };
}

function makeStore(pool, tableName) {
  const store = new MySQLStore(tableSchema(tableName), pool);
  store.on('error', (err) => console.error(`Session store (${tableName}) error:`, err.message));
  return store;
}

/*
 * Two separate sessions, two cookies, two tables.
 * A staff cookie cannot open a customer session, and the reverse is true.
 */
function buildSessions(options) {
  const { pool, isProduction } = options;
  const secret = process.env.SESSION_SECRET;
  const configuredCustomerSecret = process.env.CUSTOMER_SESSION_SECRET;
  const customerSecret = configuredCustomerSecret || (secret ? `${secret}:customer` : null);

  if (isProduction && configuredCustomerSecret && configuredCustomerSecret.length < 32) {
    throw new Error('CUSTOMER_SESSION_SECRET must be at least 32 characters in production.');
  }

  if (isProduction && (!secret || secret.length < 32)) {
    throw new Error('SESSION_SECRET must be set and at least 32 characters in production.');
  }

  const baseSecret = secret || 'biftu-pharmacy-development-secret';
  const staffStore = makeStore(pool, 'sessions');
  const customerStore = makeStore(pool, 'customer_sessions');

  const cookieBase = {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction,
    maxAge: EIGHT_HOURS,
  };

  const staffSession = session({
    name: 'biftu.sid',
    secret: baseSecret,
    store: staffStore,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: cookieBase,
  });

  const customerSession = session({
    name: 'biftu.cust.sid',
    secret: customerSecret || baseSecret,
    store: customerStore,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: cookieBase,
  });

  return { staffSession, customerSession, staffStore, customerStore };
}

module.exports = { buildSessions };
