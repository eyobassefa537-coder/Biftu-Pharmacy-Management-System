const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { pool } = require('./config/db');
(async () => {
  const [rows] = await pool.query('SELECT id,name,generic_name,brand_name,strength,dosage_form,image_url,category_id,manufacturer_id FROM medicines ORDER BY id');
  console.log(JSON.stringify(rows, null, 2));
  await pool.end();
})();