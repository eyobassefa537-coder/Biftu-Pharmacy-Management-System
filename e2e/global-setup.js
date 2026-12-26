const db = require('../tests/helpers/db');

module.exports = async function globalSetup() {
  process.env.NODE_ENV = 'test';
  process.env.TEST_DB_NAME = 'biftu_pharmacy_test';
  process.env.DB_NAME = 'biftu_pharmacy_test';
  process.env.SESSION_SECRET = 'biftu-test-session-secret-0123456789abcdef';
  process.env.CUSTOMER_SESSION_SECRET = 'biftu-test-customer-secret-0123456789abcdef';

  await db.ensureSchema();
  await db.reset();
  await db.createStaff({
    username: 'admin',
    password: 'Admin#123456',
    role: 'owner',
    mustChange: 0,
    fullName: 'Test Admin',
  });
  await db.createStaff({
    username: 'cashierbrowser',
    password: 'Secret#123456',
    role: 'cashier',
    mustChange: 0,
    fullName: 'Cashier User',
  });
  /* One ready customer for the redesigned dashboard journey, so the browser
     test does not spend the registration rate limit of the shared server. */
  await db.createCustomer({
    phone: '+251911223355',
    password: 'Customer#1234',
    fullName: 'Redesign Customer',
  });
  await db.close();
};