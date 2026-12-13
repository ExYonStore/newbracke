'use strict';

const { sendJson, isSameOrigin, clearSessionCookie } = require('../lib/admin-auth');

module.exports = async function adminLogout(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method tidak diizinkan.' }, { Allow: 'POST' });
  if (!isSameOrigin(req)) return sendJson(res, 403, { error: 'Permintaan ditolak karena origin tidak cocok.' });
  clearSessionCookie(res);
  return sendJson(res, 200, { ok: true });
};
