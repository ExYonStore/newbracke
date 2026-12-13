'use strict';

const loginAttempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;

const {
  sendJson,
  safeEqual,
  isSameOrigin,
  configurationError,
  setSessionCookie,
} = require('../lib/admin-auth');

module.exports = async function adminLogin(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method tidak diizinkan.' }, { Allow: 'POST' });
  if (!isSameOrigin(req)) return sendJson(res, 403, { error: 'Permintaan ditolak karena origin tidak cocok.' });

  const configError = configurationError();
  if (configError) return sendJson(res, 503, { error: configError });

  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const recent = (loginAttempts.get(ip) || []).filter((stamp) => now - stamp < WINDOW_MS);
  if (recent.length >= MAX_ATTEMPTS) return sendJson(res, 429, { error: 'Terlalu banyak percobaan login. Coba lagi sekitar 15 menit.' });

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const username = String(body.username || '').trim();
  const password = String(body.password || '');
  const valid = safeEqual(username, process.env.ADMIN_USERNAME) && safeEqual(password, process.env.ADMIN_PASSWORD);
  if (!valid) {
    recent.push(now); loginAttempts.set(ip, recent);
    return sendJson(res, 401, { error: 'Username atau password Admin salah.' });
  }
  loginAttempts.delete(ip);

  setSessionCookie(res);
  return sendJson(res, 200, { ok: true, message: 'Admin berhasil dibuka.' });
};
