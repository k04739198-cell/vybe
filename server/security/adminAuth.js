// ==============================================================================
// Vybe Admin Authentication Middleware (Constant-Time Shared Secret Verification)
// ==============================================================================

const crypto = require('crypto');

/**
 * Express middleware that fails closed unless `process.env.ADMIN_SECRET` is set
 * and matches the `x-admin-secret` request header in constant time.
 */
function requireAdmin(req, res, next) {
  const adminSecret = process.env.ADMIN_SECRET;
  if (!adminSecret || typeof adminSecret !== 'string' || adminSecret.length === 0) {
    return res.status(503).json({ error: 'Admin auth not configured' });
  }

  const provided = req.headers['x-admin-secret'];
  if (!provided || typeof provided !== 'string') {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(adminSecret, 'utf8');

  if (providedBuf.length !== expectedBuf.length) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  return next();
}

module.exports = {
  requireAdmin,
};
