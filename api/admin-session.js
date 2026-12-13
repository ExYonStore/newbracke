'use strict';

const { sendJson, hasAdminSession } = require('../lib/admin-auth');

module.exports = async function adminSession(req, res) {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method tidak diizinkan.' }, { Allow: 'GET' });
  return sendJson(res, 200, { authenticated: hasAdminSession(req) });
};
