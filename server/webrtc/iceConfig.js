// ==============================================================================
// Vybe WebRTC ICE / TURN Configuration Service (Zero Client-Side Credentials)
// ==============================================================================

const crypto = require('crypto');

/**
 * Default high-availability Google STUN servers (no credentials required)
 */
const DEFAULT_STUN_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
];

// Short-lived in-memory cache for Metered.ca REST TURN credentials (5 minutes)
let cachedMeteredIce = null;
let cachedMeteredExpiresAt = 0;

/**
 * Normalize Metered domain/app name to `<app>.metered.live`
 */
function normalizeMeteredHost(domainOrApp) {
  const cleaned = domainOrApp.replace(/^https?:\/\//, '').replace(/\/+$/, '').trim();
  return cleaned.includes('.') ? cleaned : `${cleaned}.metered.live`;
}

/**
 * Generate or fetch ephemeral, time-limited TURN credentials from Metered.ca,
 * Coturn, or configured TURN env vars. Static API secrets NEVER leave the backend.
 */
async function getIceServers() {
  const coturnSecret = process.env.COTURN_SECRET;
  const coturnHost = process.env.COTURN_HOST;

  // Option A: Self-hosted Coturn with HMAC-SHA1 shared secret (RFC 5766)
  if (coturnSecret && coturnHost) {
    const ttlSeconds = 86400; // 24 hours
    const expiry = Math.floor(Date.now() / 1000) + ttlSeconds;
    const username = `${expiry}:vybe_ephemeral_${Math.random().toString(36).substring(7)}`;
    const hmac = crypto.createHmac('sha1', coturnSecret);
    hmac.update(username);
    const credential = hmac.digest('base64');

    return [
      ...DEFAULT_STUN_SERVERS,
      {
        urls: [
          `turn:${coturnHost}:3478?transport=udp`,
          `turn:${coturnHost}:3478?transport=tcp`,
          `turns:${coturnHost}:5349?transport=tcp`,
        ],
        username,
        credential,
      },
    ];
  }

  // Option B: Metered.ca TURN REST API (fetches temporary rotating TURN credentials)
  const meteredApiKey = process.env.METERED_API_KEY;
  const meteredDomain = process.env.METERED_DOMAIN || process.env.METERED_APP_NAME;
  if (meteredApiKey && meteredDomain) {
    const now = Date.now();
    if (cachedMeteredIce && now < cachedMeteredExpiresAt) {
      return cachedMeteredIce;
    }

    try {
      const host = normalizeMeteredHost(meteredDomain);
      const url = `https://${host}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredApiKey)}`;
      const response = await fetch(url);
      if (response.ok) {
        const turnServers = await response.json();
        if (Array.isArray(turnServers) && turnServers.length > 0) {
          cachedMeteredIce = [...DEFAULT_STUN_SERVERS, ...turnServers];
          cachedMeteredExpiresAt = now + 5 * 60 * 1000; // 5 min cache
          return cachedMeteredIce;
        }
      } else {
        console.warn(`[WEBRTC] Metered TURN API returned HTTP ${response.status}`);
      }
    } catch (err) {
      console.warn('[WEBRTC] Failed to fetch Metered TURN credentials:', err.message);
    }
  }

  // Option C: Static TURN env vars (server-injected at call setup)
  if (process.env.TURN_URL && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
    return [
      ...DEFAULT_STUN_SERVERS,
      {
        urls: process.env.TURN_URL.split(',').map((u) => u.trim()),
        username: process.env.TURN_USERNAME,
        credential: process.env.TURN_CREDENTIAL,
      },
    ];
  }

  // Default fallback: STUN servers
  return DEFAULT_STUN_SERVERS;
}

module.exports = {
  getIceServers,
};
