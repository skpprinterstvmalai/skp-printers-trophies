const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const bcrypt = require('bcryptjs');

const dataDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.join(dataDir, 'skp.db');
const catalogPath = path.join(dataDir, 'skptrophies_catalog.json');

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer',
      address TEXT DEFAULT '',
      city TEXT DEFAULT '',
      pincode TEXT DEFAULT '',
      gstin TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      name_en TEXT NOT NULL,
      name_ta TEXT NOT NULL,
      icon TEXT NOT NULL,
      image_url TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku TEXT UNIQUE NOT NULL,
      category_slug TEXT NOT NULL,
      name_en TEXT NOT NULL,
      name_ta TEXT NOT NULL,
      desc_en TEXT NOT NULL,
      desc_ta TEXT NOT NULL,
      material_en TEXT DEFAULT '',
      material_ta TEXT DEFAULT '',
      best_for_en TEXT DEFAULT '',
      best_for_ta TEXT DEFAULT '',
      size_label TEXT DEFAULT '',
      price INTEGER NOT NULL,
      mrp INTEGER NOT NULL,
      printing_charge INTEGER NOT NULL DEFAULT 0,
      stock_qty INTEGER NOT NULL DEFAULT 0,
      variants_json TEXT NOT NULL DEFAULT '[]',
      bulk_tiers_json TEXT NOT NULL DEFAULT '[]',
      customizable INTEGER NOT NULL DEFAULT 1,
      featured INTEGER NOT NULL DEFAULT 0,
      image_url TEXT NOT NULL,
      product_url TEXT DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT UNIQUE NOT NULL,
      user_id INTEGER,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      customer_email TEXT DEFAULT '',
      delivery_mode TEXT NOT NULL DEFAULT 'courier',
      address TEXT DEFAULT '',
      city TEXT DEFAULT '',
      pincode TEXT DEFAULT '',
      gstin TEXT DEFAULT '',
      payment_method TEXT NOT NULL DEFAULT 'upi',
      payment_status TEXT NOT NULL DEFAULT 'pending',
      status TEXT NOT NULL DEFAULT 'placed',
      courier_name TEXT DEFAULT '',
      tracking_code TEXT DEFAULT '',
      subtotal INTEGER NOT NULL,
      printing_total INTEGER NOT NULL DEFAULT 0,
      shipping_fee INTEGER NOT NULL DEFAULT 0,
      gst_amount INTEGER NOT NULL DEFAULT 0,
      total_amount INTEGER NOT NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER,
      sku TEXT NOT NULL,
      name_en TEXT NOT NULL,
      name_ta TEXT NOT NULL,
      image_url TEXT NOT NULL,
      variant_label TEXT DEFAULT '',
      quantity INTEGER NOT NULL,
      unit_price INTEGER NOT NULL,
      include_printing INTEGER NOT NULL DEFAULT 0,
      printing_sheet TEXT DEFAULT 'gold',
      printing_charge_unit INTEGER NOT NULL DEFAULT 0,
      custom_text TEXT DEFAULT '',
      logo_url TEXT DEFAULT '',
      line_total INTEGER NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      note_en TEXT NOT NULL,
      note_ta TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS testimonials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      role_en TEXT NOT NULL,
      role_ta TEXT NOT NULL,
      rating REAL NOT NULL DEFAULT 5.0,
      quote TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Ensure product_url column exists on existing DBs
  const cols = db.prepare('PRAGMA table_info(products)').all().map((c) => c.name);
  if (!cols.includes('product_url')) {
    db.exec("ALTER TABLE products ADD COLUMN product_url TEXT DEFAULT '';");
  }
}

const FEATURED_SKUS = new Set([
  '1164-No.3',
  '1163-No.4',
  '1547-No.7',
  '331-No.1',
  '522-No.3',
  'Olimbic-Gold-3',
  'No.1-Gold-2.5',
  'Yellow-Star-No.3',
]);

function buildProductMeta(sku, mrp, price, size, stockQty, catSlug, imgUrl, prodUrl) {
  let descEn = '';
  let descTa = '';
  let matEn = '';
  let matTa = '';
  let bestEn = '';
  let bestTa = '';
  let nameTa = sku;

  if (catSlug === 'memento') {
    nameTa = `நினைவுப் பரிசு ${sku}`;
    matEn = 'Premium Wooden Base with Gold Sheet finish';
    matTa = 'உயர்தர மர அடித்தளம் & தங்கத் தகடு';
    descEn = `Model ${sku} (${size}) from SKP Printers & Trophies at wholesale price. Best for Chief Guest honoring, schools, colleges, sports tournaments, and corporate felicitations. Custom Golden/Silver sheet printing available (printing charges extra — send matter via WhatsApp).`;
    descTa = `SKP பிரிண்டர்ஸ் & டிராபீஸின் ${sku} (${size}) நினைவுப் பரிசு மொத்த விலையில். சிறப்பு விருந்தினர் கௌரவிப்பு, பள்ளி/கல்லூரி & விளையாட்டு விழாக்களுக்கு சிறந்தது. தங்க/வெள்ளி தகடு அச்சிடும் வசதி உண்டு (பிரிண்டிங் கட்டணம் தனி).`;
    bestEn = 'Chief Guest Honoring, Schools, Colleges, Sports & Corporate Events';
    bestTa = 'சிறப்பு விருந்தினர், பள்ளி/கல்லூரி, விளையாட்டு & நிறுவன விழாக்கள்';
  } else if (catSlug === 'trophy') {
    nameTa = `கோப்பை ${sku}`;
    matEn = 'Durable Championship Trophy Finish';
    matTa = 'உயர்தர சாம்பியன்ஷிப் கோப்பை';
    descEn = `Model ${sku} (${size}) trophy from SKP Printers & Trophies at wholesale price. Ideal for cricket, football, kabaddi, athletics, and annual day winners. Custom Golden/Silver sheet printing available (printing charges extra — send matter via WhatsApp).`;
    descTa = `SKP பிரிண்டர்ஸ் & டிராபீஸின் ${sku} (${size}) கோப்பை மொத்த விலையில். கிரிக்கெட், கால்பந்து, கபடி & ஆண்டு விழா வெற்றியாளர்களுக்கு சிறந்தது. தங்க/வெள்ளி தகடு அச்சிடும் வசதி உண்டு (பிரிண்டிங் கட்டணம் தனி).`;
    bestEn = 'Sports Tournaments, Championship Winners, Annual Day';
    bestTa = 'விளையாட்டுப் போட்டிகள், சாம்பியன் வெற்றியாளர்கள், ஆண்டு விழா';
  } else {
    nameTa = `பதக்கம் ${sku}`;
    matEn = 'Embossed Medal with Ribbon Slot';
    matTa = 'உலோகப் பதக்கம்';
    descEn = `${sku} (${size}) sports medal from SKP Printers & Trophies at wholesale price. Ideal for school sports day, marathons, and tournaments. Custom logo sticker printing available (printing charges extra — send matter via WhatsApp).`;
    descTa = `SKP பிரிண்டர்ஸ் & டிராபீஸின் ${sku} (${size}) விளையாட்டுப் பதக்கம் மொத்த விலையில். பள்ளி விளையாட்டு நாள், மாரத்தான் & போட்டிகளுக்கு சிறந்தது. லோகோ ஸ்டிக்கர் அச்சிடும் வசதி உண்டு (பிரிண்டிங் கட்டணம் தனி).`;
    bestEn = 'School Sports Day, Marathons, Tournaments';
    bestTa = 'பள்ளி விளையாட்டு நாள், மாரத்தான், போட்டிகள்';
  }

  return {
    sku,
    category_slug: catSlug,
    name_en: sku,
    name_ta: nameTa,
    desc_en: descEn,
    desc_ta: descTa,
    material_en: matEn,
    material_ta: matTa,
    best_for_en: bestEn,
    best_for_ta: bestTa,
    size_label: size,
    price: Number(price),
    mrp: Number(mrp),
    printing_charge: 0, // Printing charges extra — confirmed via WhatsApp just like skptrophies.in
    stock_qty: Number(stockQty),
    variants_json: JSON.stringify([{ label: size, delta: 0 }]),
    bulk_tiers_json: JSON.stringify([{ minQty: 1, price: Number(price) }]),
    customizable: 1,
    featured: FEATURED_SKUS.has(sku) ? 1 : 0,
    image_url: imgUrl,
    product_url: prodUrl,
  };
}

function seedData() {
  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount === 0) {
    const insertUser = db.prepare(`
      INSERT INTO users (name, email, phone, password_hash, role, address, city, pincode)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertUser.run(
      'SKP Admin',
      'admin@skptrophies.in',
      '9876543210',
      bcrypt.hashSync('skpadmin123', 10),
      'admin',
      'SKP Printers & Trophies Showroom',
      'Tamil Nadu',
      '600001'
    );
    insertUser.run(
      'Lakshmi Narayanan',
      'lakshmi@school.in',
      '9443012345',
      bcrypt.hashSync('demo1234', 10),
      'customer',
      '14 Bharathiar Street, Gandhi Nagar',
      'Coimbatore',
      '641012'
    );
  }

  const settingsEntries = [
    ['store_name', 'SKP Printers & Trophies'],
    ['website_url', 'https://skptrophies.in'],
    ['whatsapp_number', '919486171001'],
    ['support_phone', '+91 94862 47284'],
    ['support_phone_alt', '+91 94861 71001'],
    ['support_email', 'orders@skptrophies.in'],
    ['upi_id', 'skptrophies@upi'],
    ['experience_years', '18'],
    ['shipping_flat', '120'],
    ['free_shipping_above', '3000'],
    ['gst_rate_percent', '18'],
    ['store_hours_en', 'Mon – Sat: 9:30 AM – 8:30 PM'],
    ['store_hours_ta', 'திங்கள் – சனி: காலை 9:30 – இரவு 8:30'],
    ['address_en', 'SKP Printers & Trophies • skptrophies.in'],
    ['address_ta', 'SKP பிரிண்டர்ஸ் & டிராபீஸ் • skptrophies.in'],
    ['woocommerce_url', 'https://skptrophies.in'],
  ];
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of settingsEntries) insertSetting.run(k, v);

  // Sync exact 3 categories present on skptrophies.in (Memento: 100, Trophy: 26, Medal: 13)
  db.exec('DELETE FROM categories;');
  const insertCat = db.prepare(`
    INSERT INTO categories (slug, name_en, name_ta, icon, image_url, sort_order)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertCat.run(
    'memento',
    'Memento',
    'நினைவுப் பரிசுகள்',
    'ribbon-outline',
    'https://skptrophies.in/wp-content/uploads/2026/09/1164-No.3-200x267.webp',
    1
  );
  insertCat.run(
    'trophy',
    'Trophy',
    'கோப்பைகள்',
    'trophy-outline',
    'https://skptrophies.in/wp-content/uploads/2026/09/331-No.1-200x267.webp',
    2
  );
  insertCat.run(
    'medal',
    'Medal',
    'பதக்கங்கள்',
    'medal-outline',
    'https://skptrophies.in/wp-content/uploads/2026/09/Olimbic-Gold-3-200x283.webp',
    3
  );

  // Load ONLY the 139 verified products from skptrophies.in
  const rawCatalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const validSkus = new Set(rawCatalog.map((r) => r[0]));

  db.exec('BEGIN TRANSACTION;');
  try {
    // Remove any non-website placeholder SKUs
    const existingRows = db.prepare('SELECT id, sku FROM products').all();
    for (const row of existingRows) {
      if (!validSkus.has(row.sku)) {
        db.prepare('DELETE FROM products WHERE id = ?').run(row.id);
      }
    }

    const upsert = db.prepare(`
      INSERT INTO products (
        sku, category_slug, name_en, name_ta, desc_en, desc_ta,
        material_en, material_ta, best_for_en, best_for_ta,
        size_label, price, mrp, printing_charge, stock_qty,
        variants_json, bulk_tiers_json, customizable, featured, image_url, product_url, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT(sku) DO UPDATE SET
        category_slug = excluded.category_slug,
        name_en = excluded.name_en,
        name_ta = excluded.name_ta,
        desc_en = excluded.desc_en,
        desc_ta = excluded.desc_ta,
        material_en = excluded.material_en,
        material_ta = excluded.material_ta,
        best_for_en = excluded.best_for_en,
        best_for_ta = excluded.best_for_ta,
        size_label = excluded.size_label,
        price = excluded.price,
        mrp = excluded.mrp,
        printing_charge = excluded.printing_charge,
        stock_qty = excluded.stock_qty,
        variants_json = excluded.variants_json,
        bulk_tiers_json = excluded.bulk_tiers_json,
        featured = excluded.featured,
        image_url = excluded.image_url,
        product_url = excluded.product_url,
        active = 1,
        updated_at = datetime('now')
    `);

    for (const [sku, mrp, price, size, stockQty, catSlug, imgUrl, prodUrl] of rawCatalog) {
      const m = buildProductMeta(sku, mrp, price, size, stockQty, catSlug, imgUrl, prodUrl);
      upsert.run(
        m.sku, m.category_slug, m.name_en, m.name_ta, m.desc_en, m.desc_ta,
        m.material_en, m.material_ta, m.best_for_en, m.best_for_ta,
        m.size_label, m.price, m.mrp, m.printing_charge, m.stock_qty,
        m.variants_json, m.bulk_tiers_json, m.customizable, m.featured, m.image_url, m.product_url
      );
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  const testCount = db.prepare('SELECT COUNT(*) AS count FROM testimonials').get().count;
  if (testCount === 0) {
    const insertTest = db.prepare(`
      INSERT INTO testimonials (name, role_en, role_ta, rating, quote, sort_order)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertTest.run(
      'Lakshmi',
      'School Coordinator',
      'பள்ளி ஒருங்கிணைப்பாளர்',
      4.5,
      'Chief Guest memento design மிகவும் அழகாக இருந்தது. Quality super, Timeக்கு delivery கொடுத்தார்கள்.',
      1
    );
    insertTest.run(
      'Rekha',
      'Event Manager',
      'நிகழ்ச்சி மேலாளர்',
      5.0,
      'Premium finish and perfect printing. Our corporate event trophies were appreciated by everyone.',
      2
    );
    insertTest.run(
      'Kalavathi',
      'Verified Customer',
      'சரிபார்க்கப்பட்ட வாடிக்கையாளர்',
      5.0,
      'Best place for custom mementos. Good pricing, fast delivery, and neat work.',
      3
    );
  }

  // Re-seed sample orders using ONLY real skptrophies.in SKUs (1164-No.3 & Olimbic-Gold-2.5)
  db.exec('DELETE FROM order_events; DELETE FROM order_items; DELETE FROM orders;');
  const customer = db.prepare("SELECT id FROM users WHERE email = 'lakshmi@school.in'").get();
  const p1 = db.prepare("SELECT * FROM products WHERE sku = '1164-No.3'").get();
  const p2 = db.prepare("SELECT * FROM products WHERE sku = 'Olimbic-Gold-2.5'").get();

  const insertOrder = db.prepare(`
    INSERT INTO orders (
      order_number, user_id, customer_name, customer_phone, customer_email,
      delivery_mode, address, city, pincode, gstin, payment_method, payment_status,
      status, courier_name, tracking_code, subtotal, printing_total, shipping_fee,
      gst_amount, total_amount, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const r1 = insertOrder.run(
    'SKP-2026-1001',
    customer ? customer.id : null,
    'Lakshmi Narayanan',
    '9443012345',
    'lakshmi@school.in',
    'courier',
    '14 Bharathiar Street, Gandhi Nagar',
    'Coimbatore',
    '641012',
    '',
    'upi',
    'paid',
    'in_production',
    'ST Courier',
    'STC88492014',
    2600,
    0,
    120,
    468,
    3188,
    'Printing matter sent on WhatsApp (Printing Charges Extra).'
  );

  const insertItem = db.prepare(`
    INSERT INTO order_items (
      order_id, product_id, sku, name_en, name_ta, image_url, variant_label,
      quantity, unit_price, include_printing, printing_sheet, printing_charge_unit,
      custom_text, logo_url, line_total
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertItem.run(
    r1.lastInsertRowid,
    p1.id,
    p1.sku,
    p1.name_en,
    p1.name_ta,
    p1.image_url,
    '15 inch',
    2,
    1300,
    1,
    'gold',
    0,
    'Sri Vidya Matric Hr Sec School — Chief Guest Honour 2026',
    '',
    2600
  );

  const insertEvent = db.prepare(`
    INSERT INTO order_events (order_id, status, note_en, note_ta)
    VALUES (?, ?, ?, ?)
  `);
  insertEvent.run(
    r1.lastInsertRowid,
    'placed',
    'Order received by SKP Printers & Trophies.',
    'SKP பிரிண்டர்ஸ் & டிராபீஸால் ஆர்டர் பெறப்பட்டது.'
  );
  insertEvent.run(
    r1.lastInsertRowid,
    'design_proof',
    'Golden sheet engraving proof approved on WhatsApp.',
    'வாட்ஸ்அப்பில் தங்கத் தகடு வடிவமைப்பு உறுதி செய்யப்பட்டது.'
  );
  insertEvent.run(
    r1.lastInsertRowid,
    'in_production',
    'Mementos are in finishing & plate assembly.',
    'நினைவுப் பரிசுகளில் தகடு பொருத்தும் பணி நடைபெறுகிறது.'
  );

  const r2 = insertOrder.run(
    'SKP-2026-1002',
    customer ? customer.id : null,
    'Karthik Sports Club',
    '9894011223',
    'karthik@sportsclub.in',
    'pickup',
    'Store Pickup',
    'Tamil Nadu',
    '600001',
    '',
    'cod',
    'pending',
    'delivered',
    'Self Pickup',
    'PICKUP-1002',
    2500,
    0,
    0,
    450,
    2950,
    'Olimbic-Gold-2.5 batch order.'
  );
  insertItem.run(
    r2.lastInsertRowid,
    p2.id,
    p2.sku,
    p2.name_en,
    p2.name_ta,
    p2.image_url,
    '2.5 inch',
    100,
    25,
    0,
    'gold',
    0,
    'District Athletics Meet 2026',
    '',
    2500
  );
  insertEvent.run(
    r2.lastInsertRowid,
    'placed',
    'Bulk medal order placed.',
    'மொத்தப் பதக்க ஆர்டர் பதிவு செய்யப்பட்டது.'
  );
  insertEvent.run(
    r2.lastInsertRowid,
    'delivered',
    'Picked up from SKP Showroom on time.',
    'SKP ஷோரூமில் குறித்த நேரத்தில் வழங்கப்பட்டது.'
  );
}

initSchema();
seedData();

function getSettingMap() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const map = {};
  for (const row of rows) map[row.key] = row.value;
  return map;
}

function hydrateProduct(row) {
  if (!row) return null;
  let variants = [];
  let bulkTiers = [];
  try { variants = JSON.parse(row.variants_json || '[]'); } catch {}
  try { bulkTiers = JSON.parse(row.bulk_tiers_json || '[]'); } catch {}
  const discountPercent = row.mrp > row.price
    ? Math.round(((row.mrp - row.price) / row.mrp) * 100)
    : 0;
  return {
    id: row.id,
    sku: row.sku,
    category_slug: row.category_slug,
    name_en: row.name_en,
    name_ta: row.name_ta,
    desc_en: row.desc_en,
    desc_ta: row.desc_ta,
    material_en: row.material_en,
    material_ta: row.material_ta,
    best_for_en: row.best_for_en,
    best_for_ta: row.best_for_ta,
    size_label: row.size_label,
    price: row.price,
    mrp: row.mrp,
    discount_percent: discountPercent,
    printing_charge: row.printing_charge,
    stock_qty: row.stock_qty,
    variants,
    bulk_tiers: bulkTiers,
    customizable: Boolean(row.customizable),
    featured: Boolean(row.featured),
    image_url: row.image_url,
    product_url: row.product_url || '',
    active: Boolean(row.active),
  };
}

module.exports = { db, getSettingMap, hydrateProduct };
