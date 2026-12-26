/*
 * Demo catalogue for a client demonstration.
 *
 * Usage:
 *   node database/seed-demo.js            add the demo medicines
 *   node database/seed-demo.js --remove   remove them again
 *
 * Only rows with a code that starts with DEMO- are added or removed. Real
 * medicines, staff, sales and purchases are never touched. Run the script
 * twice: the second run changes nothing.
 *
 * Every demo medicine gets its image at once: a real photo when the name,
 * strength and dosage form match a file in frontend/images/medicines/,
 * otherwise a label card drawn by medicineImageService.
 */
require('dotenv').config();

const { pool } = require('../config/db');
const medicineImage = require('../services/medicineImageService');

const CATEGORIES = [
  ['Analgesics', 'Pain and fever relief'],
  ['Antibiotics', 'Bacterial infection treatment'],
  ['Antihistamines', 'Allergy relief'],
  ['Gastrointestinal', 'Stomach and digestion'],
  ['Cardiovascular', 'Heart and blood pressure'],
  ['Antidiabetics', 'Diabetes care'],
  ['Antimalarials', 'Malaria treatment'],
  ['Vitamins', 'Supplements'],
  ['Respiratory', 'Asthma and breathing'],
  ['Dermatology', 'Skin care'],
];

const MANUFACTURERS = [
  ['Cadila Pharmaceuticals', 'India'],
  ['GSK', 'United Kingdom'],
  ['Julphar', 'United Arab Emirates'],
  ['Sheba Pharmaceuticals', 'Ethiopia'],
  ['Beker Laboratories', 'Ethiopia'],
  ['Sanofi', 'France'],
  ['East African Pharmaceuticals', 'Ethiopia'],
];

/* code, name, generic, brand, category, manufacturer, form, strength, unit,
   price, cost, min stock, prescription, description */
const MEDICINES = [
  ['DEMO-001', 'Paracetamol', 'Paracetamol', 'Panadol', 'Analgesics', 'GSK', 'Tablet', '500 mg', 'Tablet', 2.5, 1.2, 40, 'otc', 'For pain and fever.'],
  ['DEMO-002', 'Paracetamol Syrup', 'Paracetamol', 'Panadol Syrup', 'Analgesics', 'GSK', 'Syrup', '120 mg/5 ml', 'Bottle', 45, 28, 10, 'otc', 'For children.'],
  ['DEMO-003', 'Amoxicillin', 'Amoxicillin', 'Amoxil', 'Antibiotics', 'GSK', 'Capsule', '500 mg', 'Capsule', 6, 3.2, 30, 'prescription', 'Antibiotic capsule.'],
  ['DEMO-004', 'Amoxicillin', 'Amoxicillin', 'Amoxil', 'Antibiotics', 'GSK', 'Capsule', '250 mg', 'Capsule', 4, 2, 30, 'prescription', 'Antibiotic capsule.'],
  ['DEMO-005', 'Amoxicillin Suspension', 'Amoxicillin', 'Amoxil Syrup', 'Antibiotics', 'GSK', 'Suspension', '125 mg/5 ml', 'Bottle', 55, 34, 10, 'prescription', 'Antibiotic for children.'],
  ['DEMO-006', 'Azithromycin', 'Azithromycin', 'Zithromax', 'Antibiotics', 'Julphar', 'Tablet', '500 mg', 'Tablet', 28, 18, 15, 'prescription', 'Three-day antibiotic course.'],
  ['DEMO-007', 'Ciprofloxacin', 'Ciprofloxacin', 'Cifran', 'Antibiotics', 'Cadila Pharmaceuticals', 'Tablet', '500 mg', 'Tablet', 9, 5, 20, 'prescription', 'Broad-spectrum antibiotic.'],
  ['DEMO-008', 'Metronidazole', 'Metronidazole', 'Flagyl', 'Antibiotics', 'Sanofi', 'Tablet', '400 mg', 'Tablet', 4.5, 2.4, 25, 'prescription', 'For gut and dental infections.'],
  ['DEMO-009', 'Ibuprofen', 'Ibuprofen', 'Brufen', 'Analgesics', 'Sheba Pharmaceuticals', 'Tablet', '400 mg', 'Tablet', 3.5, 1.8, 30, 'otc', 'Pain, fever and swelling.'],
  ['DEMO-010', 'Diclofenac', 'Diclofenac Sodium', 'Voltaren', 'Analgesics', 'Julphar', 'Tablet', '50 mg', 'Tablet', 3, 1.5, 30, 'prescription', 'For joint and muscle pain.'],
  ['DEMO-011', 'Cetirizine', 'Cetirizine', 'Zyrtec', 'Antihistamines', 'Julphar', 'Tablet', '10 mg', 'Tablet', 3, 1.4, 25, 'otc', 'Allergy relief, once a day.'],
  ['DEMO-012', 'Loratadine', 'Loratadine', 'Clarityne', 'Antihistamines', 'Cadila Pharmaceuticals', 'Tablet', '10 mg', 'Tablet', 4, 2, 20, 'otc', 'Allergy relief that does not cause sleep.'],
  ['DEMO-013', 'Omeprazole', 'Omeprazole', 'Losec', 'Gastrointestinal', 'Sanofi', 'Capsule', '20 mg', 'Capsule', 7, 4, 20, 'prescription', 'For heartburn and ulcers.'],
  ['DEMO-014', 'Ranitidine', 'Ranitidine', 'Zantac', 'Gastrointestinal', 'GSK', 'Tablet', '150 mg', 'Tablet', 4, 2, 20, 'prescription', 'Reduces stomach acid.'],
  ['DEMO-015', 'Oral Rehydration Salt', 'Oral Rehydration Salts', 'ORS', 'Gastrointestinal', 'Beker Laboratories', 'Sachet', '20.5 g', 'Sachet', 8, 4, 40, 'otc', 'For dehydration from diarrhoea.'],
  ['DEMO-016', 'Amlodipine', 'Amlodipine', 'Norvasc', 'Cardiovascular', 'Julphar', 'Tablet', '5 mg', 'Tablet', 5, 2.5, 25, 'prescription', 'For high blood pressure.'],
  ['DEMO-017', 'Enalapril', 'Enalapril Maleate', 'Renitec', 'Cardiovascular', 'Julphar', 'Tablet', '10 mg', 'Tablet', 5.5, 3, 25, 'prescription', 'For high blood pressure.'],
  ['DEMO-018', 'Metformin', 'Metformin Hydrochloride', 'Glucophage', 'Antidiabetics', 'Sanofi', 'Tablet', '500 mg', 'Tablet', 4, 2, 30, 'prescription', 'For type 2 diabetes.'],
  ['DEMO-019', 'Glibenclamide', 'Glibenclamide', 'Daonil', 'Antidiabetics', 'Sanofi', 'Tablet', '5 mg', 'Tablet', 3, 1.4, 20, 'prescription', 'For type 2 diabetes.'],
  ['DEMO-020', 'Artemether/Lumefantrine', 'Artemether/Lumefantrine', 'Coartem', 'Antimalarials', 'Julphar', 'Tablet', '20/120 mg', 'Tablet', 18, 11, 20, 'prescription', 'Malaria treatment course.'],
  ['DEMO-021', 'Vitamin C', 'Ascorbic Acid', 'Redoxon', 'Vitamins', 'Cadila Pharmaceuticals', 'Tablet', '500 mg', 'Tablet', 2, 0.8, 40, 'otc', 'Vitamin supplement.'],
  ['DEMO-022', 'Ferrous Sulphate', 'Ferrous Sulphate', 'Ferro-F', 'Vitamins', 'Beker Laboratories', 'Tablet', '200 mg', 'Tablet', 2.5, 1.1, 40, 'otc', 'Iron for anaemia.'],
  ['DEMO-023', 'Salbutamol Inhaler', 'Salbutamol', 'Ventolin', 'Respiratory', 'GSK', 'Inhaler', '100 mcg', 'Piece', 180, 120, 8, 'prescription', 'For asthma relief.'],
  ['DEMO-024', 'Hydrocortisone Cream', 'Hydrocortisone', 'Cortaid', 'Dermatology', 'Julphar', 'Cream', '1%', 'Tube', 35, 20, 12, 'otc', 'For itchy skin.'],
  ['DEMO-025', 'Gentamicin Eye Drops', 'Gentamicin', 'Genoptic', 'Antibiotics', 'Julphar', 'Drops', '0.3%', 'Piece', 38, 22, 10, 'prescription', 'For eye infection.'],
  ['DEMO-026', 'Cough Syrup', 'Dextromethorphan', 'Bronchicum', 'Respiratory', 'Beker Laboratories', 'Syrup', '100 ml', 'Bottle', 60, 38, 10, 'otc', 'For dry cough.'],
];

const DEMO_PREFIX = 'DEMO-%';

function addDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

async function removeDemo() {
  const [rows] = await pool.query('SELECT id FROM medicines WHERE code LIKE ?', [DEMO_PREFIX]);
  if (rows.length === 0) {
    console.log('No demo medicine is present. Nothing changed.');
    return;
  }
  const ids = rows.map((row) => row.id);
  await pool.query('DELETE FROM stock_movements WHERE medicine_id IN (?)', [ids]);
  await pool.query('DELETE FROM medicine_batches WHERE medicine_id IN (?)', [ids]);
  await pool.query('DELETE FROM medicines WHERE id IN (?)', [ids]);
  console.log(`Removed ${ids.length} demo medicine record(s).`);
}

async function addDemo() {
  for (const [name, description] of CATEGORIES) {
    await pool.query('INSERT IGNORE INTO categories (name, description) VALUES (?, ?)', [name, description]);
  }
  for (const [name, country] of MANUFACTURERS) {
    await pool.query('INSERT IGNORE INTO manufacturers (name, country) VALUES (?, ?)', [name, country]);
  }

  const [categoryRows] = await pool.query('SELECT id, name FROM categories');
  const [manufacturerRows] = await pool.query('SELECT id, name FROM manufacturers');
  const categoryId = new Map(categoryRows.map((row) => [row.name, row.id]));
  const manufacturerId = new Map(manufacturerRows.map((row) => [row.name, row.id]));

  let added = 0;
  for (const [code, name, generic, brand, category, manufacturer, form, strength, unit, price, cost, minStock, type, description] of MEDICINES) {
    const [existing] = await pool.query('SELECT id FROM medicines WHERE code = ?', [code]);
    if (existing.length > 0) continue;

    const [result] = await pool.query(
      `INSERT INTO medicines
        (code, name, generic_name, brand_name, category_id, manufacturer_id,
         dosage_form, strength, unit, description, prescription_type,
         selling_price, purchase_cost, min_stock_level, requires_prescription, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        code,
        name,
        generic,
        brand,
        categoryId.get(category) || null,
        manufacturerId.get(manufacturer) || null,
        form,
        strength,
        unit,
        description,
        type,
        price,
        cost,
        minStock,
        type === 'prescription' ? 1 : 0,
      ]
    );
    const medicineId = result.insertId;

    /* One batch with real stock, so the POS and the reports show activity.
       A few rows are low on stock, and one batch is close to expiry. */
    const quantity = ['DEMO-001', 'DEMO-009', 'DEMO-015'].includes(code)
      ? Math.max(2, Math.floor(minStock / 2))
      : minStock * 3;
    const expiry = code === 'DEMO-013' ? addDays(40) : addDays(420 + (medicineId % 9) * 30);
    const [batch] = await pool.query(
      `INSERT INTO medicine_batches
        (medicine_id, batch_number, manufacture_date, expiry_date, quantity_received,
         quantity_available, purchase_price, selling_price, status, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', NOW())`,
      [medicineId, `DEMO-B${String(medicineId).padStart(3, '0')}`, addDays(-300), expiry, quantity, quantity, cost, price]
    );
    await pool.query(
      `INSERT INTO stock_movements
        (medicine_id, batch_id, type, quantity_change, quantity_before, quantity_after,
         reason, reference_type, reference_id)
       VALUES (?, ?, 'purchase', ?, 0, ?, 'Demo opening stock', 'opening', ?)`,
      [medicineId, batch.insertId, quantity, quantity, medicineId]
    );

    /* The image: a correct photo, or a label card drawn for this medicine. */
    const image = medicineImage.storedImageFor({ id: medicineId, name, brand_name: brand, strength, dosage_form: form, unit });
    await pool.query('UPDATE medicines SET image_url = ? WHERE id = ?', [image, medicineId]);
    added += 1;
  }

  const [counts] = await pool.query(
    `SELECT COUNT(*) AS total,
            SUM(image_url IS NOT NULL AND image_url <> '') AS with_image
       FROM medicines`
  );
  console.log(`Added ${added} demo medicine(s).`);
  console.log(`Medicines in the database: ${counts[0].total}, with an image: ${counts[0].with_image}.`);
}

async function main() {
  if (process.argv.includes('--remove')) await removeDemo();
  else await addDemo();
}

main()
  .catch((err) => {
    console.error('Demo seed failed.');
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
