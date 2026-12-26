const jwt = require('jsonwebtoken');
const { db } = require('./db');

const JWT_SECRET = process.env.JWT_SECRET || 'skp-printers-trophies-dev-secret-2026';

function signToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: '14d' }
  );
}

function parseUserFromHeader(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token) return null;
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db.prepare(
      'SELECT id, name, email, phone, role, address, city, pincode, gstin, created_at FROM users WHERE id = ?'
    ).get(payload.sub);
    return user || null;
  } catch {
    return null;
  }
}

function optionalAuth(req, _res, next) {
  req.user = parseUserFromHeader(req);
  next();
}

function requireAuth(req, res, next) {
  req.user = parseUserFromHeader(req);
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}

function requireAdmin(req, res, next) {
  req.user = parseUserFromHeader(req);
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

module.exports = { signToken, optionalAuth, requireAuth, requireAdmin };
