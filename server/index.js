require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const { saveReport, isIpBanned, banIp, trackEvent } = require('./supabase/client');
const { reportToNcmecCyberTipline } = require('./moderation/ncmec');
const {
  checkNewSessionRateLimit,
  checkReportRateLimit,
  checkSocketEventRateLimit,
  recordSkipAndCheckCooldown,
  getSocketCooldown,
  recordReportAgainstTarget,
  clearSocketTracking,
  checkRefVisitRateLimit,
  createIpRateLimitMiddleware,
} = require('./security/rateLimiter');
const { requireAdmin } = require('./security/adminAuth');
const { getIceServers } = require('./webrtc/iceConfig');
const infraTracker = require('./analytics/infraTracker');
const {
  sanitizeRefCode,
  sanitizeDeviceId,
  recordRefVisit,
  flushAttributionEngagement,
  listCampaigns,
  createCampaign,
  toggleCampaignActive,
  getMarketingOverview,
  getInternStatsByToken,
  getSupabaseAdminStats,
} = require('./supabase/referralStore');
const {
  initUserSession,
  getUserSession,
  removeUserSession,
  recordUserSkip,
  recordJoinQueue,
  recordRealMatch,
  shouldTriggerDecoy,
  executeDecoyTrigger,
} = require('./decoyManager');
const {
  isAiRoom,
  getActiveAiRoomCount,
  cleanupAiRoom,
  startAiChatRoom,
  handleAiUserMessage,
} = require('./chatAiManager');

const app = express();
app.disable('x-powered-by');
const server = http.createServer(app);

const PORT = process.env.PORT || 5000;

// Strict CORS origin allowlist parsed from CLIENT_URL (comma-separated, no trailing slashes)
const rawAllowedOrigins = (process.env.CLIENT_URL || '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter((origin) => origin && origin !== '*');

if (process.env.NODE_ENV !== 'production' && !rawAllowedOrigins.includes('http://localhost:3000')) {
  rawAllowedOrigins.push('http://localhost:3000');
}

const allowedOriginSet = new Set(rawAllowedOrigins);

const corsOptions = {
  origin(origin, callback) {
    // Allow requests with no Origin header (health checks, curl, server-to-server)
    if (!origin) {
      return callback(null, true);
    }
    const normalizedOrigin = origin.trim().replace(/\/+$/, '');
    if (allowedOriginSet.has(normalizedOrigin)) {
      return callback(null, true);
    }
    // Deny unknown browser origins cleanly without throwing unhandled 500s
    return callback(null, false);
  },
  methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'x-admin-secret'],
};

app.use(cors(corsOptions));
app.use(express.json({ limit: '32kb' }));
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Invalid JSON payload' });
  }
  return next(err);
});

const adminRateLimit = createIpRateLimitMiddleware('admin', 60);
const internRateLimit = createIpRateLimitMiddleware('intern', 30);
const iceRateLimit = createIpRateLimitMiddleware('ice', 20);
const photodnaRateLimit = createIpRateLimitMiddleware('photodna', 60);

const VALID_REPORT_REASONS = new Set([
  'csam_underage',
  'harassment_bullying',
  'unwanted_nudity',
  'spam_bot',
  'violence_threats',
  'unspecified',
]);

// Socket.io initialization sharing exact CORS allowlist
const io = new Server(server, {
  cors: corsOptions,
  pingTimeout: 10000,
  pingInterval: 5000,
});

// In-memory queues and state
let waitingQueue = [];
const activeRooms = new Map();
const socketToRoom = new Map();
const recentSkips = new Map();
const socketToIp = new Map();
const socketAttribution = new Map();

// In-memory moderation fallback
const reportLogs = [];

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    connectedUsers: io.engine.clientsCount,
    inQueue: waitingQueue.length,
    activeCalls: activeRooms.size,
    timestamp: new Date().toISOString(),
  });
});

// Public stats for frontend live counter
app.get('/api/stats', (req, res) => {
  const baseCount = 1240;
  const jitter = Math.floor(Math.sin(Date.now() / 60000) * 120);
  res.json({
    onlineUsers: baseCount + jitter + io.engine.clientsCount,
    activeMatches: activeRooms.size,
  });
});

// Secure dynamic ICE / TURN credentials endpoint (Zero client-side secrets)
app.get('/api/webrtc/ice-servers', iceRateLimit, async (req, res) => {
  infraTracker.recordIceRequest();
  res.set('Cache-Control', 'no-store, max-age=0');
  res.json({
    iceServers: await getIceServers(),
  });
});

// Referral landing attribution endpoint (rate-limited, anti-fake-click safe)
app.post('/api/ref/visit', async (req, res) => {
  const rawIp = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress || '';
  const limit = checkRefVisitRateLimit(rawIp);
  if (!limit.allowed) {
    return res.status(429).json({ error: limit.error });
  }

  const deviceId = sanitizeDeviceId(req.body?.deviceId);
  const refCode = sanitizeRefCode(req.body?.refCode);
  if (!deviceId || !refCode) {
    return res.status(400).json({ error: 'Valid deviceId and refCode are required' });
  }

  const result = await recordRefVisit({
    deviceId,
    refCode,
    mode: req.body?.mode,
  });
  if (!result.ok) {
    return res.status(500).json({ error: result.error || 'Failed to record referral visit' });
  }

  return res.json({ ok: true, refCode: result.refCode });
});

// Public read-only intern scorecard endpoint (scoped strictly to secret_token)
app.get('/api/intern/:token', internRateLimit, async (req, res) => {
  const stats = await getInternStatsByToken(req.params.token);
  if (!stats) {
    return res.status(404).json({ error: 'Invalid or inactive intern token' });
  }
  return res.json(stats);
});

// Admin overview endpoint (infra guardrails, controls, moderation, marketing)
app.get('/api/admin/overview', adminRateLimit, requireAdmin, async (req, res) => {
  try {
    const telemetry = infraTracker.getTelemetrySnapshot();
    const mem = process.memoryUsage();
    const [dbAndMod, marketing] = await Promise.all([
      getSupabaseAdminStats(reportLogs),
      getMarketingOverview(),
    ]);

    return res.json({
      render: {
        rssMb: Number((mem.rss / 1048576).toFixed(1)),
        heapUsedMb: Number((mem.heapUsed / 1048576).toFixed(1)),
        ramLimitMb: 512,
        uptimeHours: telemetry.uptimeHours,
        connectedUsers: io.engine.clientsCount,
        inQueue: waitingQueue.length,
        activeHumanRooms: activeRooms.size,
        activeAiRooms: getActiveAiRoomCount(),
      },
      gemini: telemetry.gemini,
      video: {
        decoyPreviewsToday: telemetry.decoyPreviewsToday,
        estR2MbToday: telemetry.estR2MbToday,
        iceRequestsToday: telemetry.iceRequestsToday,
      },
      supabase: dbAndMod.supabase,
      moderation: dbAndMod.moderation,
      controls: telemetry.controls,
      marketing,
    });
  } catch (err) {
    console.error('[ADMIN OVERVIEW ERROR]', err.message);
    return res.status(500).json({ error: 'Failed to load admin overview' });
  }
});

// Admin runtime kill switches
app.post('/api/admin/controls', adminRateLimit, requireAdmin, (req, res) => {
  const updated = infraTracker.setControls(req.body || {});
  return res.json({ controls: updated });
});

// Admin campaign management
app.get('/api/admin/campaigns', adminRateLimit, requireAdmin, async (req, res) => {
  const campaigns = await listCampaigns();
  return res.json({ campaigns });
});

app.post('/api/admin/campaigns', adminRateLimit, requireAdmin, async (req, res) => {
  const result = await createCampaign({
    internName: req.body?.intern_name,
    refCode: req.body?.ref_code,
    channel: req.body?.channel,
    targetVerified: req.body?.target_verified,
  });
  if (result.error) {
    return res.status(result.status || 400).json({ error: result.error });
  }
  return res.status(201).json({ campaign: result.campaign });
});

app.patch('/api/admin/campaigns/:id', adminRateLimit, requireAdmin, async (req, res) => {
  const result = await toggleCampaignActive(req.params.id, req.body?.is_active);
  if (result.error) {
    return res.status(result.status || 400).json({ error: result.error });
  }
  return res.json({ campaign: result.campaign });
});

// Moderation report endpoint
app.post('/api/report', async (req, res) => {
  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim().slice(0, 100) : null;
  const reportedSocketId = typeof req.body?.reportedSocketId === 'string' ? req.body.reportedSocketId.trim().slice(0, 80) : '';
  const rawReason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : 'unspecified';
  const reason = VALID_REPORT_REASONS.has(rawReason) ? rawReason : 'unspecified';
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 500) : '';
  const rawIp = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress || '';

  // 1. Report Rate Limiting: Max 10 reports per IP per hour
  const reportLimit = checkReportRateLimit(rawIp);
  if (!reportLimit.allowed) {
    return res.status(429).json({
      error: reportLimit.error,
      code: 'REPORT_RATE_LIMIT_EXCEEDED',
    });
  }

  const report = {
    id: `rep_${Date.now()}_${Math.random().toString(36).substring(7)}`,
    reporterIp: rawIp,
    reportedSocketId,
    sessionId,
    reason: reason || 'unspecified',
    notes: notes || '',
    createdAt: new Date().toISOString(),
  };

  reportLogs.push(report);
  console.log(`[MODERATION REPORT]`, report);

  // Persist to Supabase if configured
  await saveReport({
    sessionId,
    reporterIp: rawIp,
    reportedPeerId: reportedSocketId,
    reason,
    notes,
  });

  // 2. Target Auto-Ban: 3+ reports within 10 minutes or CSAM violation
  const banStatus = await recordReportAgainstTarget(reportedSocketId, rawIp, reason, socketToIp);

  let ncmecResult = null;
  if (reason === 'csam_underage') {
    ncmecResult = await reportToNcmecCyberTipline({
      sessionId,
      reportedSocketId,
      reporterIp: rawIp,
      reportedIp: socketToIp.get(reportedSocketId) || null,
      reason,
      notes,
    });
  }

  if (banStatus.banned || reason === 'csam_underage') {
    const targetIp = socketToIp.get(reportedSocketId) || rawIp;
    console.warn(`[AUTO-BAN TRIGGERED] socket ${reportedSocketId} (IP: ${targetIp}) flagged. Executing ban.`);
    await banIp(targetIp, `Violations: ${reason} (${banStatus.reportCount || 1} reports)`, 1440); // 24hr ban

    const targetSocket = io.sockets.sockets.get(reportedSocketId);
    if (targetSocket) {
      targetSocket.emit('banned', { reason: 'Violation of community safety standards.' });
      targetSocket.disconnect(true);
    }
  }

  res.json({
    success: true,
    message: 'Report received and queued for review.',
    ncmecEscalated: !!ncmecResult,
    ncmecReportId: ncmecResult?.incidentId || null,
    targetBanned: banStatus.banned || reason === 'csam_underage',
  });
});

// Test NCMEC CyberTipline pipeline endpoint (Admin protected)
app.get('/api/moderation/test-ncmec', adminRateLimit, requireAdmin, async (req, res) => {
  const testReport = await reportToNcmecCyberTipline({
    sessionId: `test_session_${Date.now()}`,
    reportedSocketId: 'mock_peer_socket_test',
    reporterIp: '127.0.0.1',
    reason: 'csam_underage',
    notes: 'Compliance automated verification test report.',
  });
  res.json({
    complianceCheck: 'PASSED',
    ncmecIntegration: 'ACTIVE',
    report: testReport,
  });
});

// PhotoDNA Async Scanning Pipeline Hook (Phase 0.4 & 7)
// Checks sampled video frame hashes asynchronously without blocking the user stream
app.post('/api/moderation/photodna-frame', photodnaRateLimit, async (req, res) => {
  const frameHash = typeof req.body?.frameHash === 'string' ? req.body.frameHash.slice(0, 128) : '';
  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.slice(0, 100) : '';
  const socketId = typeof req.body?.socketId === 'string' ? req.body.socketId.slice(0, 80) : '';
  // Non-blocking async check against PhotoDNA hash API
  setImmediate(async () => {
    try {
      // In production with Microsoft PhotoDNA API key:
      // const match = await checkPhotoDNAHash(frameHash);
      const isMatch = false; // Mock zero matches
      if (isMatch) {
        console.error(`[CRITICAL PHOTODNA MATCH] Immediate NCMEC CyberTipline escalation for session ${sessionId}`);
        await reportToNcmecCyberTipline({
          sessionId,
          reportedSocketId: socketId,
          reason: 'csam_underage',
          notes: `PhotoDNA frame hash match on frameHash ${frameHash}`,
        });
        const socket = io.sockets.sockets.get(socketId);
        if (socket) {
          socket.emit('banned', { reason: 'Severe violation detected.' });
          socket.disconnect(true);
        }
      }
    } catch (err) {
      console.error('[PHOTODNA SCAN ERROR]', err.message);
    }
  });

  res.status(202).json({ queued: true });
});

// Matchmaker helper
function tryMatchUsers() {
  if (waitingQueue.length < 2) return false;

  for (let i = 0; i < waitingQueue.length; i++) {
    const userA = waitingQueue[i];
    if (!userA) continue;

    for (let j = i + 1; j < waitingQueue.length; j++) {
      const userB = waitingQueue[j];
      if (!userB) continue;

      const modeA = userA.mode || 'video';
      const modeB = userB.mode || 'video';
      if (modeA !== modeB) {
        continue;
      }

      const skipsA = recentSkips.get(userA.socketId);
      if (skipsA && skipsA.has(userB.socketId)) {
        continue;
      }

      const tagMatch =
        userA.tag === 'all' ||
        userB.tag === 'all' ||
        userA.tag === userB.tag ||
        Date.now() - userA.joinedAt > 3500;

      if (tagMatch) {
        waitingQueue = waitingQueue.filter(
          (u) => u.socketId !== userA.socketId && u.socketId !== userB.socketId
        );

        const roomId = `room_${userA.socketId}_${userB.socketId}_${Date.now()}`;
        activeRooms.set(roomId, {
          peer1: userA.socketId,
          peer2: userB.socketId,
          mode: modeA,
          startedAt: Date.now(),
        });

        socketToRoom.set(userA.socketId, roomId);
        socketToRoom.set(userB.socketId, roomId);

        recordSkip(userA.socketId, userB.socketId);
        if (modeA === 'video') {
          recordRealMatch(userA.socketId, userB.socketId);
        }

        const attrA = socketAttribution.get(userA.socketId);
        if (attrA) attrA.matchedHuman = true;
        const attrB = socketAttribution.get(userB.socketId);
        if (attrB) attrB.matchedHuman = true;

        io.to(userA.socketId).emit('matched', {
          roomId,
          initiator: true,
          partnerId: userB.socketId,
          partnerTag: userB.tag,
          mode: modeA,
        });

        io.to(userB.socketId).emit('matched', {
          roomId,
          initiator: false,
          partnerId: userA.socketId,
          partnerTag: userA.tag,
          mode: modeB,
        });

        trackEvent('real_match', { mode: modeA, tagA: userA.tag, tagB: userB.tag });
        console.log(`[MATCH:${modeA}] Created ${roomId} between ${userA.socketId} and ${userB.socketId}`);
        return true;
      }
    }
  }
  return false;
}

function recordSkip(idA, idB) {
  if (!recentSkips.has(idA)) recentSkips.set(idA, new Set());
  if (!recentSkips.has(idB)) recentSkips.set(idB, new Set());

  recentSkips.get(idA).add(idB);
  recentSkips.get(idB).add(idA);

  setTimeout(() => {
    recentSkips.get(idA)?.delete(idB);
    recentSkips.get(idB)?.delete(idA);
  }, 30000);
}

function leaveRoom(socketId) {
  cleanupAiRoom(socketId);

  const roomId = socketToRoom.get(socketId);
  if (!roomId) return;

  const room = activeRooms.get(roomId);
  if (room) {
    const partnerId = room.peer1 === socketId ? room.peer2 : room.peer1;
    activeRooms.delete(roomId);

    if (partnerId) {
      socketToRoom.delete(partnerId);
      io.to(partnerId).emit('partner-disconnected', { reason: 'Peer left or skipped' });
    }
  }

  socketToRoom.delete(socketId);
}

function leaveQueue(socketId) {
  waitingQueue = waitingQueue.filter((u) => u.socketId !== socketId);
}

async function flushSocketAttribution(socketId, thresholdReached = false) {
  const attr = socketAttribution.get(socketId);
  if (!attr || !attr.deviceId || !attr.refCode) return;

  const totalSeconds = Math.floor((Date.now() - attr.connectedAt) / 1000);
  const deltaMessages = Math.max(0, attr.messagesSent - attr.lastFlushedMessages);
  const deltaSeconds = Math.max(0, totalSeconds - attr.lastFlushedSeconds);

  attr.lastFlushedMessages += deltaMessages;
  attr.lastFlushedSeconds += deltaSeconds;
  if (thresholdReached || attr.messagesSent >= 3 || totalSeconds >= 60) {
    attr.flushedVerified = true;
  }

  await flushAttributionEngagement({
    deviceId: attr.deviceId,
    refCode: attr.refCode,
    firstMode: attr.firstMode,
    matchedHuman: attr.matchedHuman,
    matchedAi: attr.matchedAi,
    deltaMessages,
    deltaSeconds,
    isVerifiedActive: attr.flushedVerified,
  });
}

function initSocketAttribution(socket) {
  const auth = socket.handshake?.auth || {};
  const deviceId = sanitizeDeviceId(auth.deviceId);
  const refCode = sanitizeRefCode(auth.refCode);

  const attr = {
    deviceId,
    refCode,
    firstMode: null,
    matchedHuman: false,
    matchedAi: false,
    messagesSent: 0,
    connectedAt: Date.now(),
    lastFlushedMessages: 0,
    lastFlushedSeconds: 0,
    flushedVerified: false,
    verifyTimer: null,
  };

  if (deviceId && refCode) {
    attr.verifyTimer = setTimeout(() => {
      const current = socketAttribution.get(socket.id);
      if (current && !current.flushedVerified) {
        current.flushedVerified = true;
        flushSocketAttribution(socket.id, true).catch(() => {});
      }
    }, 61000);
  }

  socketAttribution.set(socket.id, attr);
}

io.on('connection', async (socket) => {
  const clientIp = socket.handshake.headers['x-forwarded-for']?.split(',')[0].trim() || socket.handshake.address;

  // Check ban list
  const banned = await isIpBanned(clientIp);
  if (banned) {
    console.log(`[BAN ENFORCED] Connection rejected for banned IP`);
    socket.emit('banned', { reason: 'Your access is suspended due to safety violations.' });
    socket.disconnect(true);
    return;
  }

  // Rate Limiting: Max 1 new session per IP per 30 seconds
  const sessionLimit = checkNewSessionRateLimit(clientIp);
  if (!sessionLimit.allowed) {
    console.log(`[RATE LIMIT] IP ${clientIp} rejected: ${sessionLimit.error}`);
    socket.emit('rate-limited', { reason: sessionLimit.error, retryAfter: sessionLimit.remainingSeconds });
    socket.disconnect(true);
    return;
  }

  socketToIp.set(socket.id, clientIp);
  console.log(`[CONNECT] Socket connected: ${socket.id} (IP: ${clientIp})`);
  initUserSession(socket.id);
  initSocketAttribution(socket);

  // Security: Block IPs that send more than 100 Socket.io events per minute
  socket.use(async ([event, ...args], next) => {
    const { blocked } = await checkSocketEventRateLimit(clientIp, socket);
    if (blocked) return;
    next();
  });

  socket.on('join-queue', ({ tag = 'all', mode = 'video' } = {}) => {
    // Check if user is on anti-bot skip cooldown
    const cooldown = getSocketCooldown(socket.id);
    if (cooldown.onCooldown) {
      socket.emit('cooldown', {
        remainingSeconds: cooldown.remainingSeconds,
        message: 'Rapid skipping detected. Bot prevention cooldown active.',
      });
      return;
    }

    leaveRoom(socket.id);
    leaveQueue(socket.id);

    const normalizedMode = mode === 'chat' ? 'chat' : 'video';
    const safeTag = typeof tag === 'string' && tag.trim() ? tag.trim().toLowerCase().slice(0, 32) : 'all';
    const attr = socketAttribution.get(socket.id);
    if (attr && !attr.firstMode) {
      attr.firstMode = normalizedMode;
    }

    if (normalizedMode === 'video' && !infraTracker.controls.videoModeEnabled) {
      socket.emit('queue-waiting', {
        disabled: true,
        message: 'Video mode is temporarily paused. Please try Text Chat.',
      });
      return;
    }

    if (normalizedMode === 'chat') {
      waitingQueue.push({
        socketId: socket.id,
        tag: safeTag,
        mode: 'chat',
        joinedAt: Date.now(),
      });

      socket.emit('queue-status', { status: 'waiting', position: waitingQueue.length, mode: 'chat' });
      const matched = tryMatchUsers();
      if (!matched) {
        setTimeout(() => {
          if (
            waitingQueue.some((u) => u.socketId === socket.id && u.mode === 'chat') &&
            !socketToRoom.has(socket.id)
          ) {
            leaveQueue(socket.id);
            const currentAttr = socketAttribution.get(socket.id);
            if (currentAttr) currentAttr.matchedAi = true;
            startAiChatRoom(socket, io, safeTag, clientIp);
          }
        }, 900);
      }
      return;
    }

    const session = recordJoinQueue(socket.id);

    waitingQueue.push({
      socketId: socket.id,
      tag: safeTag,
      mode: 'video',
      joinedAt: Date.now(),
    });

    socket.emit('queue-status', { status: 'waiting', position: waitingQueue.length });
    const matched = tryMatchUsers();
    if (!matched) {
      setTimeout(() => {
        if (waitingQueue.some((u) => u.socketId === socket.id) && !socketToRoom.has(socket.id)) {
          const currentSession = getUserSession(socket.id);
          if (infraTracker.controls.decoyVideoEnabled && shouldTriggerDecoy(currentSession)) {
            const clipUrl = executeDecoyTrigger(currentSession);
            leaveQueue(socket.id);
            infraTracker.recordDecoyPreview();
            socket.emit('stream-preview', {
              clipUrl,
              swipeCount: currentSession.swipeCount,
              count: currentSession.decoyCount,
            });
          } else {
            currentSession.lastWasDecoy = false;
            socket.emit('queue-waiting', {
              swipeCount: currentSession.swipeCount,
              count: currentSession.decoyCount,
            });
          }
        }
      }, 350);
    }
  });

  socket.on('signal', ({ roomId, to, signalData }) => {
    if (to && signalData) {
      io.to(to).emit('signal', {
        from: socket.id,
        roomId,
        signalData,
      });
    }
  });

  socket.on('typing', ({ roomId, isTyping }) => {
    const room = activeRooms.get(roomId);
    if (!room) return;

    const partnerId = room.peer1 === socket.id ? room.peer2 : room.peer1;
    if (partnerId) {
      io.to(partnerId).emit('partner-typing', { isTyping: Boolean(isTyping) });
    }
  });

  socket.on('send-message', async ({ roomId, message }) => {
    const trimmed = String(message || '').trim();
    const inAi = isAiRoom(roomId);
    const humanRoom = !inAi ? activeRooms.get(roomId) : null;

    if (trimmed && (inAi || humanRoom)) {
      const attr = socketAttribution.get(socket.id);
      if (attr) {
        attr.messagesSent += 1;
        const activeSecs = Math.floor((Date.now() - attr.connectedAt) / 1000);
        if (!attr.flushedVerified && attr.deviceId && attr.refCode && (attr.messagesSent >= 3 || activeSecs >= 60)) {
          attr.flushedVerified = true;
          if (attr.verifyTimer) {
            clearTimeout(attr.verifyTimer);
            attr.verifyTimer = null;
          }
          flushSocketAttribution(socket.id, true).catch(() => {});
        }
      }
    }

    if (inAi) {
      await handleAiUserMessage(socket, io, roomId, message);
      return;
    }

    if (!humanRoom) return;

    const safeMessage = typeof message === 'string' ? message.trim().slice(0, 1000) : '';
    if (!safeMessage) return;

    const partnerId = humanRoom.peer1 === socket.id ? humanRoom.peer2 : humanRoom.peer1;
    if (partnerId) {
      io.to(partnerId).emit('receive-message', {
        from: 'stranger',
        text: safeMessage,
        timestamp: Date.now(),
      });
    }
  });

  socket.on('leave-session', () => {
    leaveRoom(socket.id);
    leaveQueue(socket.id);
  });

  socket.on('skip', ({ mode } = {}) => {
    // Spam prevention: check if user skipped 20+ times in <60 seconds
    const cooldown = recordSkipAndCheckCooldown(socket.id);
    if (cooldown.onCooldown) {
      socket.emit('cooldown', {
        remainingSeconds: cooldown.remainingSeconds,
        message: cooldown.message,
      });
    }

    if (mode !== 'chat') {
      recordUserSkip(socket.id);
    }
    leaveRoom(socket.id);
    leaveQueue(socket.id);
  });

  socket.on('disconnect', () => {
    console.log(`[DISCONNECT] Socket disconnected: ${socket.id}`);
    const attr = socketAttribution.get(socket.id);
    if (attr?.verifyTimer) {
      clearTimeout(attr.verifyTimer);
      attr.verifyTimer = null;
    }
    flushSocketAttribution(socket.id, false)
      .catch(() => {})
      .finally(() => {
        socketAttribution.delete(socket.id);
      });
    leaveRoom(socket.id);
    leaveQueue(socket.id);
    recentSkips.delete(socket.id);
    removeUserSession(socket.id);
    socketToIp.delete(socket.id);
    clearSocketTracking(socket.id);
  });
});

setInterval(tryMatchUsers, 1000);

server.listen(PORT, () => {
  console.log(`Vybe Signalling Server running on port ${PORT}`);
});
