const express = require('express');
const cors = require('cors');
const path = require('node:path');
const fs = require('node:fs');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const { db, getSettingMap, hydrateProduct } = require('./db');
const { signToken, optionalAuth, requireAuth, requireAdmin } = require('./auth');

const app = express();
const PORT = Number(process.env.PORT || 4000);

const publicDir = path.join(__dirname, '..', 'public');
const uploadsDir = path.join(__dirname, '..', 'uploads');
const webDistDir = path.join(__dirname, '..', '..', 'app', 'dist');
fs.mkdirSync(uploadsDir, { recursive: true });

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use('/images', express.static(path.join(publicDir, 'images')));
app.use('/uploads', express.static(uploadsDir));

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.png';
    const safeExt = ['.png', '.jpg', '.jpeg', '.webp', '.svg', '.pdf'].includes(ext) ? ext : '.png';
    cb(null, `skp-logo-${Date.now()}-${Math.round(Math.random() * 1e6)}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024 },
});

const STATUS_META = {
  placed: {
    en: 'Order Placed',
    ta: 'ஆர்டர் பதிவு',
    note_en: 'Order received by SKP Printers & Trophies.',
    note_ta: 'SKP பிரிண்டர்ஸ் & டிராபீஸால் ஆர்டர் பெறப்பட்டது.',
  },
  design_proof: {
    en: 'Design Proof',
    ta: 'வடிவமைப்பு சரிபார்ப்பு',
    note_en: 'Custom engraving/printing proof is ready for approval.',
    note_ta: 'அச்சிடும் வடிவமைப்பு உங்கள் ஒப்புதலுக்குத் தயாராக உள்ளது.',
  },
  in_production: {
    en: 'In Production',
    ta: 'தயாரிப்பில்',
    note_en: 'Mementos & printing are being crafted in our workshop.',
    note_ta: 'நினைவுப் பரிசுகள் மற்றும் அச்சுப் பணி நடைபெற்று வருகிறது.',
  },
  shipped: {
    en: 'Ready / Shipped',
    ta: 'தயார் / அனுப்பப்பட்டது',
    note_en: 'Packed securely and dispatched or ready for pickup.',
    note_ta: 'பாதுகாப்பாக பேக் செய்யப்பட்டு அனுப்பப்பட்டது / எடுக்கத் தயார்.',
  },
  delivered: {
    en: 'Delivered',
    ta: 'வழங்கப்பட்டது',
    note_en: 'Order completed and delivered on time.',
    note_ta: 'ஆர்டர் குறித்த நேரத்தில் வெற்றிகரமாக வழங்கப்பட்டது.',
  },
  cancelled: {
    en: 'Cancelled',
    ta: 'ரத்து',
    note_en: 'Order was cancelled.',
    note_ta: 'ஆர்டர் ரத்து செய்யப்பட்டது.',
  },
};

function computeBulkUnitPrice(product, variantDelta, qty) {
  let baseUnit = product.price;
  if (Array.isArray(product.bulk_tiers) && product.bulk_tiers.length > 0) {
    const sorted = [...product.bulk_tiers].sort((a, b) => Number(a.minQty) - Number(b.minQty));
    for (const tier of sorted) {
      if (qty >= Number(tier.minQty)) baseUnit = Number(tier.price);
    }
  }
  return Math.max(10, baseUnit + (Number(variantDelta) || 0));
}

function hydrateOrder(row) {
  if (!row) return null;
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC').all(row.id);
  const events = db.prepare('SELECT * FROM order_events WHERE order_id = ? ORDER BY id ASC').all(row.id);
  return { ...row, items, events };
}

function buildWhatsAppUrl(order, settings) {
  const num = (settings.whatsapp_number || '919486171001').replace(/[^\d]/g, '');
  const siteUrl = (settings.website_url || 'https://skptrophies.in').replace(/\/$/, '');
  const lines = [
    `*SKP Printers & Trophies — Order Bill*`,
    `━━━━━━━━━━━━━━━━━━`,
    `*Order ID:* ${order.order_number}`,
    `*Customer:* ${order.customer_name} (${order.customer_phone})`,
    `*Delivery:* ${
      order.delivery_mode === 'pickup'
        ? 'Store Pickup'
        : `${order.address || ''}${order.city ? `, ${order.city}` : ''}${order.pincode ? ` - ${order.pincode}` : ''}`
    }`,
    order.gstin ? `*GSTIN:* ${order.gstin}` : '',
    `━━━━━━━━━━━━━━━━━━`,
    `*Items Ordered:*`,
    ...order.items.flatMap((it, idx) => {
      const displayName =
        it.name_en && it.name_en.trim().toLowerCase() !== String(it.sku || '').trim().toLowerCase()
          ? `${it.name_en} (${it.sku})`
          : `${it.sku || it.name_en}`;
      const sizeText = it.size_label || it.variant_label || '';
      const stockInfo =
        it.stock_qty !== undefined
          ? `Stock Available: ${it.stock_qty} Qty${
              it.stock_remaining !== undefined ? ` (${it.stock_remaining} left)` : ''
            }`
          : '';
      const prodLink = it.product_url || `${siteUrl}/product/${String(it.sku || '').toLowerCase()}/`;
      return [
        `${idx + 1}. *${displayName}*${sizeText ? ` • ${sizeText}` : ''}`,
        `   Qty: ${it.quantity} × ₹${it.unit_price} = *₹${it.line_total}*`,
        stockInfo ? `   📦 ${stockInfo}` : '',
        it.include_printing ? `   🖨 Print: ${String(it.printing_sheet || 'gold').toUpperCase()} sheet` : '',
        it.custom_text ? `   📝 Matter: ${it.custom_text}` : '',
        `   🔗 Link: ${prodLink}`,
      ].filter(Boolean);
    }),
    `━━━━━━━━━━━━━━━━━━`,
    order.subtotal !== undefined ? `Subtotal: ₹${order.subtotal}` : '',
    order.printing_total > 0 ? `Printing: ₹${order.printing_total}` : '',
    order.shipping_fee !== undefined
      ? `Shipping: ${order.shipping_fee === 0 ? 'FREE' : `₹${order.shipping_fee}`}`
      : '',
    order.gst_amount !== undefined ? `GST (18%): ₹${order.gst_amount}` : '',
    `*Grand Total: ₹${order.total_amount}* (${String(order.payment_method || 'upi').toUpperCase()})`,
    order.notes ? `Notes: ${order.notes}` : '',
    `━━━━━━━━━━━━━━━━━━`,
    `🌐 Order Site: ${siteUrl}`,
    `📞 Contact: 9486247284 / 9486171001`,
    `💬 WhatsApp: 9486171001`,
  ].filter(Boolean);
  return `https://wa.me/${num}?text=${encodeURIComponent(lines.join('\n'))}`;
}

// Health
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'skp-printers-trophies-api', timestamp: new Date().toISOString() });
});

// Storefront summary (mirrors skptrophies.in/home/)
app.get('/api/storefront', (_req, res) => {
  const settings = getSettingMap();
  const categories = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC').all();
  const featured = db
    .prepare('SELECT * FROM products WHERE active = 1 AND featured = 1 ORDER BY id ASC LIMIT 8')
    .all()
    .map(hydrateProduct);
  const allActive = db
    .prepare('SELECT * FROM products WHERE active = 1 ORDER BY stock_qty DESC, id ASC LIMIT 6')
    .all()
    .map(hydrateProduct);
  const testimonials = db.prepare('SELECT * FROM testimonials ORDER BY sort_order ASC').all();
  res.json({
    settings,
    hero_image: '/images/hero-banner.jpg',
    categories,
    featured_products: featured,
    popular_products: allActive,
    testimonials,
  });
});

// Categories
app.get('/api/categories', (_req, res) => {
  const rows = db.prepare(`
    SELECT c.*, COUNT(p.id) AS product_count
    FROM categories c
    LEFT JOIN products p ON p.category_slug = c.slug AND p.active = 1
    GROUP BY c.id
    ORDER BY c.sort_order ASC
  `).all();
  res.json({ categories: rows });
});

// Products listing
app.get('/api/products', (req, res) => {
  const { category, search, featured, sort = 'popular', includeInactive } = req.query;
  const where = [];
  const params = [];

  if (includeInactive !== 'true') where.push('active = 1');
  if (category && category !== 'all') {
    where.push('category_slug = ?');
    params.push(String(category));
  }
  if (featured === 'true') where.push('featured = 1');
  if (search && String(search).trim()) {
    const q = `%${String(search).trim().toLowerCase()}%`;
    where.push(
      '(LOWER(name_en) LIKE ? OR LOWER(name_ta) LIKE ? OR LOWER(sku) LIKE ? OR LOWER(desc_en) LIKE ? OR LOWER(desc_ta) LIKE ?)'
    );
    params.push(q, q, q, q, q);
  }

  let orderBy = 'featured DESC, id ASC';
  if (sort === 'price_asc') orderBy = 'price ASC';
  else if (sort === 'price_desc') orderBy = 'price DESC';
  else if (sort === 'newest') orderBy = 'id DESC';

  const sql = `SELECT * FROM products ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${orderBy}`;
  const products = db.prepare(sql).all(...params).map(hydrateProduct);
  res.json({ products });
});

// Single product + related
app.get('/api/products/:id', (req, res) => {
  const id = Number(req.params.id);
  const row = Number.isFinite(id)
    ? db.prepare('SELECT * FROM products WHERE id = ?').get(id)
    : db.prepare('SELECT * FROM products WHERE sku = ?').get(String(req.params.id));
  if (!row) return res.status(404).json({ error: 'Product not found' });

  const product = hydrateProduct(row);
  const related = db
    .prepare('SELECT * FROM products WHERE active = 1 AND category_slug = ? AND id != ? LIMIT 6')
    .all(product.category_slug, product.id)
    .map(hydrateProduct);

  res.json({ product, related });
});

// Artwork / logo upload
app.post('/api/uploads', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  res.json({
    url: `/uploads/${req.file.filename}`,
    original_name: req.file.originalname,
    size: req.file.size,
  });
});

// Auth
app.post('/api/auth/register', (req, res) => {
  const { name, email, phone = '', password } = req.body || {};
  if (!name || !email || !password || String(password).length < 6) {
    return res.status(400).json({ error: 'Name, valid email, and password (6+ chars) are required' });
  }
  const cleanEmail = String(email).trim().toLowerCase();
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
  if (exists) return res.status(409).json({ error: 'Email already registered' });

  const hash = bcrypt.hashSync(String(password), 10);
  const r = db
    .prepare('INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)')
    .run(String(name).trim(), cleanEmail, String(phone).trim(), hash, 'customer');

  const user = db
    .prepare('SELECT id, name, email, phone, role, address, city, pincode, gstin, created_at FROM users WHERE id = ?')
    .get(r.lastInsertRowid);
  res.status(201).json({ token: signToken(user), user });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).trim().toLowerCase());
  if (!row || !bcrypt.compareSync(String(password), row.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  const user = {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    address: row.address,
    city: row.city,
    pincode: row.pincode,
    gstin: row.gstin,
    created_at: row.created_at,
  };
  res.json({ token: signToken(user), user });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

app.put('/api/auth/profile', requireAuth, (req, res) => {
  const { name, phone = '', address = '', city = '', pincode = '', gstin = '' } = req.body || {};
  db.prepare(`
    UPDATE users SET name = ?, phone = ?, address = ?, city = ?, pincode = ?, gstin = ?
    WHERE id = ?
  `).run(
    String(name || req.user.name).trim(),
    String(phone).trim(),
    String(address).trim(),
    String(city).trim(),
    String(pincode).trim(),
    String(gstin).trim(),
    req.user.id
  );
  const updated = db
    .prepare('SELECT id, name, email, phone, role, address, city, pincode, gstin, created_at FROM users WHERE id = ?')
    .get(req.user.id);
  res.json({ user: updated });
});

// Create Order (guest or logged-in)
app.post('/api/orders', optionalAuth, (req, res) => {
  const {
    customer_name,
    customer_phone,
    customer_email = '',
    delivery_mode = 'courier',
    address = '',
    city = '',
    pincode = '',
    gstin = '',
    payment_method = 'upi',
    notes = '',
    items = [],
  } = req.body || {};

  if (!customer_name || !customer_phone || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Customer name, phone, and at least one item are required' });
  }
  if (delivery_mode === 'courier' && !String(address).trim()) {
    return res.status(400).json({ error: 'Delivery address is required for courier shipping' });
  }

  const settings = getSettingMap();
  const freeAbove = Number(settings.free_shipping_above || 3000);
  const flatShipping = Number(settings.shipping_flat || 120);
  const gstRate = Number(settings.gst_rate_percent || 18);

  const preparedItems = [];
  let subtotal = 0;
  let printingTotal = 0;

  for (const raw of items) {
    const prodRow = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(Number(raw.product_id));
    if (!prodRow) return res.status(400).json({ error: `Product unavailable: ${raw.product_id}` });
    const product = hydrateProduct(prodRow);
    const qty = Math.max(1, Number(raw.quantity || 1));

    const variant = product.variants.find((v) => v.label === raw.variant_label) || product.variants[0] || { label: product.size_label, delta: 0 };
    const unitPrice = computeBulkUnitPrice(product, variant.delta, qty);
    const includePrinting = Boolean(raw.include_printing);
    const printingUnit = includePrinting ? Number(product.printing_charge || 0) : 0;
    const itemSubtotal = unitPrice * qty;
    const itemPrintTotal = printingUnit * qty;
    const lineTotal = itemSubtotal + itemPrintTotal;

    subtotal += itemSubtotal;
    printingTotal += itemPrintTotal;

    preparedItems.push({
      product,
      variant_label: variant.label || product.size_label,
      quantity: qty,
      unit_price: unitPrice,
      include_printing: includePrinting ? 1 : 0,
      printing_sheet: raw.printing_sheet === 'silver' ? 'silver' : 'gold',
      printing_charge_unit: printingUnit,
      custom_text: String(raw.custom_text || '').trim(),
      logo_url: String(raw.logo_url || '').trim(),
      line_total: lineTotal,
    });
  }

  const taxable = subtotal + printingTotal;
  const shippingFee = delivery_mode === 'pickup' || taxable >= freeAbove ? 0 : flatShipping;
  const gstAmount = Math.round((taxable * gstRate) / 100);
  const totalAmount = taxable + shippingFee + gstAmount;

  const seq = db.prepare('SELECT COALESCE(MAX(id), 0) + 1001 AS next_num FROM orders').get().next_num;
  const orderNumber = `SKP-2026-${seq}`;

  db.exec('BEGIN TRANSACTION;');
  try {
    const orderResult = db.prepare(`
      INSERT INTO orders (
        order_number, user_id, customer_name, customer_phone, customer_email,
        delivery_mode, address, city, pincode, gstin, payment_method, payment_status,
        status, courier_name, tracking_code, subtotal, printing_total, shipping_fee,
        gst_amount, total_amount, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderNumber,
      req.user ? req.user.id : null,
      String(customer_name).trim(),
      String(customer_phone).trim(),
      String(customer_email || (req.user ? req.user.email : '')).trim(),
      delivery_mode === 'pickup' ? 'pickup' : 'courier',
      String(address).trim(),
      String(city).trim(),
      String(pincode).trim(),
      String(gstin).trim().toUpperCase(),
      payment_method === 'cod' ? 'cod' : 'upi',
      payment_method === 'cod' ? 'pending' : 'awaiting_upi',
      'placed',
      delivery_mode === 'pickup' ? 'Store Pickup' : 'To Be Assigned',
      delivery_mode === 'pickup' ? `PICKUP-${seq}` : '',
      subtotal,
      printingTotal,
      shippingFee,
      gstAmount,
      totalAmount,
      String(notes).trim()
    );

    const orderId = orderResult.lastInsertRowid;
    const insertItem = db.prepare(`
      INSERT INTO order_items (
        order_id, product_id, sku, name_en, name_ta, image_url, variant_label,
        quantity, unit_price, include_printing, printing_sheet, printing_charge_unit,
        custom_text, logo_url, line_total
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const decStock = db.prepare('UPDATE products SET stock_qty = MAX(0, stock_qty - ?) WHERE id = ?');

    for (const item of preparedItems) {
      insertItem.run(
        orderId,
        item.product.id,
        item.product.sku,
        item.product.name_en,
        item.product.name_ta,
        item.product.image_url,
        item.variant_label,
        item.quantity,
        item.unit_price,
        item.include_printing,
        item.printing_sheet,
        item.printing_charge_unit,
        item.custom_text,
        item.logo_url,
        item.line_total
      );
      decStock.run(item.quantity, item.product.id);
    }

    db.prepare('INSERT INTO order_events (order_id, status, note_en, note_ta) VALUES (?, ?, ?, ?)').run(
      orderId,
      'placed',
      STATUS_META.placed.note_en,
      STATUS_META.placed.note_ta
    );

    db.exec('COMMIT;');
    const created = hydrateOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId));
    created.items = created.items.map((it, idx) => {
      const p = preparedItems[idx]?.product;
      const before = p ? Number(p.stock_qty || 0) : undefined;
      const after = before !== undefined ? Math.max(0, before - Number(it.quantity || 1)) : undefined;
      return {
        ...it,
        size_label: p?.size_label || it.variant_label,
        stock_qty: before,
        stock_remaining: after,
        product_url: p?.product_url || `https://skptrophies.in/product/${String(it.sku || '').toLowerCase()}/`,
      };
    });
    res.status(201).json({ order: created, whatsapp_url: buildWhatsAppUrl(created, settings) });
  } catch (err) {
    db.exec('ROLLBACK;');
    console.error('Order creation failed:', err);
    res.status(500).json({ error: 'Could not create order' });
  }
});

// My orders
app.get('/api/orders/mine', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  res.json({ orders: rows.map(hydrateOrder) });
});

// Public shipment tracking (mirrors skptrophies.in/shipment-tracking/)
app.get('/api/orders/track/:orderNumber', (req, res) => {
  const num = String(req.params.orderNumber || '').trim().toUpperCase();
  const row = db
    .prepare('SELECT * FROM orders WHERE UPPER(order_number) = ? OR UPPER(tracking_code) = ?')
    .get(num, num);
  if (!row) return res.status(404).json({ error: 'Order or tracking code not found' });
  const order = hydrateOrder(row);
  res.json({
    order: {
      id: order.id,
      order_number: order.order_number,
      customer_name: order.customer_name,
      delivery_mode: order.delivery_mode,
      city: order.city,
      status: order.status,
      courier_name: order.courier_name,
      tracking_code: order.tracking_code,
      total_amount: order.total_amount,
      created_at: order.created_at,
      items: order.items,
      events: order.events,
    },
  });
});

// Admin stats
app.get('/api/admin/stats', requireAdmin, (_req, res) => {
  const revenue = db
    .prepare("SELECT COALESCE(SUM(total_amount), 0) AS total FROM orders WHERE status != 'cancelled'")
    .get().total;
  const totalOrders = db.prepare('SELECT COUNT(*) AS count FROM orders').get().count;
  const pendingOrders = db
    .prepare("SELECT COUNT(*) AS count FROM orders WHERE status IN ('placed', 'design_proof', 'in_production')")
    .get().count;
  const lowStock = db
    .prepare('SELECT COUNT(*) AS count FROM products WHERE active = 1 AND stock_qty <= 15')
    .get().count;
  const totalProducts = db.prepare('SELECT COUNT(*) AS count FROM products WHERE active = 1').get().count;
  res.json({
    revenue,
    total_orders: totalOrders,
    pending_orders: pendingOrders,
    low_stock: lowStock,
    total_products: totalProducts,
  });
});

// Admin orders
app.get('/api/admin/orders', requireAdmin, (req, res) => {
  const { status } = req.query;
  const rows = status && status !== 'all'
    ? db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY id DESC').all(String(status))
    : db.prepare('SELECT * FROM orders ORDER BY id DESC').all();
  res.json({ orders: rows.map(hydrateOrder) });
});

app.patch('/api/admin/orders/:id/status', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const { status, courier_name, tracking_code, note_en, note_ta, payment_status } = req.body || {};
  const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Order not found' });
  if (!STATUS_META[status]) return res.status(400).json({ error: 'Invalid status' });

  db.prepare(`
    UPDATE orders
    SET status = ?,
        courier_name = COALESCE(?, courier_name),
        tracking_code = COALESCE(?, tracking_code),
        payment_status = COALESCE(?, payment_status),
        updated_at = datetime('now')
    WHERE id = ?
  `).run(
    status,
    courier_name !== undefined ? String(courier_name).trim() : null,
    tracking_code !== undefined ? String(tracking_code).trim() : null,
    payment_status !== undefined ? String(payment_status).trim() : null,
    id
  );

  db.prepare('INSERT INTO order_events (order_id, status, note_en, note_ta) VALUES (?, ?, ?, ?)').run(
    id,
    status,
    note_en || STATUS_META[status].note_en,
    note_ta || STATUS_META[status].note_ta
  );

  const updated = hydrateOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(id));
  res.json({ order: updated });
});

// Admin products CRUD
app.post('/api/admin/products', requireAdmin, (req, res) => {
  const body = req.body || {};
  if (!body.sku || !body.name_en || !body.price) {
    return res.status(400).json({ error: 'SKU, name_en, and price are required' });
  }
  const exists = db.prepare('SELECT id FROM products WHERE sku = ?').get(String(body.sku).trim());
  if (exists) return res.status(409).json({ error: 'SKU already exists' });

  const price = Math.max(1, Number(body.price));
  const mrp = Math.max(price, Number(body.mrp || price));
  const r = db.prepare(`
    INSERT INTO products (
      sku, category_slug, name_en, name_ta, desc_en, desc_ta,
      material_en, material_ta, best_for_en, best_for_ta,
      size_label, price, mrp, printing_charge, stock_qty,
      variants_json, bulk_tiers_json, customizable, featured, image_url
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    String(body.sku).trim(),
    String(body.category_slug || 'memento'),
    String(body.name_en).trim(),
    String(body.name_ta || body.name_en).trim(),
    String(body.desc_en || '').trim(),
    String(body.desc_ta || body.desc_en || '').trim(),
    String(body.material_en || 'Premium Wood & Gold Sheet').trim(),
    String(body.material_ta || 'உயர்தர மரம் & தங்கத் தகடு').trim(),
    String(body.best_for_en || 'Events & Awards').trim(),
    String(body.best_for_ta || 'விழாக்கள் & விருதுகள்').trim(),
    String(body.size_label || 'Standard').trim(),
    price,
    mrp,
    Math.max(0, Number(body.printing_charge || 0)),
    Math.max(0, Number(body.stock_qty || 0)),
    JSON.stringify(body.variants || [{ label: body.size_label || 'Standard', delta: 0 }]),
    JSON.stringify(body.bulk_tiers || [{ minQty: 1, price }]),
    body.customizable === false ? 0 : 1,
    body.featured ? 1 : 0,
    String(body.image_url || '/images/wood-memento.jpg')
  );

  res.status(201).json({ product: hydrateProduct(db.prepare('SELECT * FROM products WHERE id = ?').get(r.lastInsertRowid)) });
});

app.put('/api/admin/products/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Product not found' });
  const b = req.body || {};

  const price = b.price !== undefined ? Math.max(1, Number(b.price)) : existing.price;
  const mrp = b.mrp !== undefined ? Math.max(price, Number(b.mrp)) : existing.mrp;

  db.prepare(`
    UPDATE products
    SET name_en = ?, name_ta = ?, category_slug = ?, size_label = ?,
        price = ?, mrp = ?, printing_charge = ?, stock_qty = ?,
        featured = ?, active = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    b.name_en !== undefined ? String(b.name_en).trim() : existing.name_en,
    b.name_ta !== undefined ? String(b.name_ta).trim() : existing.name_ta,
    b.category_slug !== undefined ? String(b.category_slug) : existing.category_slug,
    b.size_label !== undefined ? String(b.size_label) : existing.size_label,
    price,
    mrp,
    b.printing_charge !== undefined ? Math.max(0, Number(b.printing_charge)) : existing.printing_charge,
    b.stock_qty !== undefined ? Math.max(0, Number(b.stock_qty)) : existing.stock_qty,
    b.featured !== undefined ? (b.featured ? 1 : 0) : existing.featured,
    b.active !== undefined ? (b.active ? 1 : 0) : existing.active,
    id
  );

  res.json({ product: hydrateProduct(db.prepare('SELECT * FROM products WHERE id = ?').get(id)) });
});

app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE products SET active = 0 WHERE id = ?').run(id);
  res.json({ ok: true });
});

app.get('/api/admin/settings', requireAdmin, (_req, res) => {
  res.json({ settings: getSettingMap() });
});

app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const updates = req.body || {};
  const stmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(updates)) {
    stmt.run(String(k), String(v ?? ''));
  }
  res.json({ settings: getSettingMap() });
});

// Optional live WooCommerce sync endpoint for skptrophies.in
app.post('/api/admin/sync-woocommerce', requireAdmin, async (req, res) => {
  const settings = getSettingMap();
  const baseUrl = String(req.body?.url || settings.woocommerce_url || 'https://skptrophies.in').replace(/\/$/, '');
  try {
    const resp = await fetch(`${baseUrl}/wp-json/wc/store/v1/products?per_page=50`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      return res.status(502).json({ error: `WooCommerce API returned HTTP ${resp.status}` });
    }
    const items = await resp.json();
    let synced = 0;
    const upsert = db.prepare(`
      INSERT INTO products (sku, category_slug, name_en, name_ta, desc_en, desc_ta, size_label, price, mrp, stock_qty, image_url, printing_charge)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(sku) DO UPDATE SET
        name_en = excluded.name_en,
        price = excluded.price,
        mrp = excluded.mrp,
        stock_qty = excluded.stock_qty,
        updated_at = datetime('now')
    `);
    for (const item of items) {
      if (!item || !item.name) continue;
      const sku = item.sku || `WC-${item.id}`;
      const price = Math.round(Number(item.prices?.price || 0) / 100) || 100;
      const mrp = Math.round(Number(item.prices?.regular_price || price * 100) / 100) || price;
      const cat = (item.categories?.[0]?.slug || 'memento').toLowerCase();
      const mappedCat = cat.includes('trophy') ? 'trophy' : (cat.includes('medal') || cat === 'c') ? 'medal' : 'memento';
      const plainDesc = String(item.short_description || item.description || '').replace(/<[^>]+>/g, '').trim();
      const img = item.images?.[0]?.src || '/images/wood-memento.jpg';
      upsert.run(sku, mappedCat, item.name, item.name, plainDesc, plainDesc, '', price, mrp, item.is_in_stock ? 20 : 0, img, 50);
      synced++;
    }
    res.json({ ok: true, synced, source: baseUrl });
  } catch (err) {
    res.status(502).json({ error: `Could not reach ${baseUrl} WooCommerce API: ${err.message}` });
  }
});

// Serve exported Expo web build if present
if (fs.existsSync(webDistDir)) {
  app.use(express.static(webDistDir));
  app.use((req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/images') || req.path.startsWith('/uploads')) {
      return next();
    }
    res.sendFile(path.join(webDistDir, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`SKP Printers & Trophies API running on http://localhost:${PORT}`);
});
