// ==============================================================================
// Vybe Live Infrastructure Telemetry & Runtime Kill Switches (In-Memory)
// ==============================================================================

const ESTIMATED_MB_PER_DECOY_CLIP = 0.67; // ~16 MB total across 24 MP4 clips

function getPacificDateKey() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
  }).format(new Date());
}

const state = {
  serverStartedAt: Date.now(),
  currentPacificDay: getPacificDateKey(),
  decoyPreviewsToday: 0,
  iceRequestsToday: 0,
  geminiCallsTimestamps: [], // Sliding 60-second window for live RPM
  geminiCallsToday: 0,       // Resets at midnight America/Los_Angeles
  gemini429CountToday: 0,
  geminiAiRepliesToday: 0,
  geminiFallbackRepliesToday: 0,
  controls: {
    aiChatEnabled: true,
    decoyVideoEnabled: true,
    videoModeEnabled: true,
  },
};

function rolloverIfPacificDayChanged() {
  const today = getPacificDateKey();
  if (today !== state.currentPacificDay) {
    state.currentPacificDay = today;
    state.decoyPreviewsToday = 0;
    state.iceRequestsToday = 0;
    state.geminiCallsToday = 0;
    state.gemini429CountToday = 0;
    state.geminiAiRepliesToday = 0;
    state.geminiFallbackRepliesToday = 0;
  }
}

function pruneGeminiRpmWindow(now = Date.now()) {
  const cutoff = now - 60000;
  while (state.geminiCallsTimestamps.length > 0 && state.geminiCallsTimestamps[0] < cutoff) {
    state.geminiCallsTimestamps.shift();
  }
}

function recordDecoyPreview() {
  rolloverIfPacificDayChanged();
  state.decoyPreviewsToday += 1;
}

function recordIceRequest() {
  rolloverIfPacificDayChanged();
  state.iceRequestsToday += 1;
}

function recordGeminiCall() {
  rolloverIfPacificDayChanged();
  const now = Date.now();
  pruneGeminiRpmWindow(now);
  state.geminiCallsTimestamps.push(now);
  state.geminiCallsToday += 1;
}

function recordGemini429() {
  rolloverIfPacificDayChanged();
  state.gemini429CountToday += 1;
}

function recordAiReply() {
  rolloverIfPacificDayChanged();
  state.geminiAiRepliesToday += 1;
}

function recordFallbackReply() {
  rolloverIfPacificDayChanged();
  state.geminiFallbackRepliesToday += 1;
}

function getControls() {
  return { ...state.controls };
}

function setControls(partial = {}) {
  const allowedKeys = ['aiChatEnabled', 'decoyVideoEnabled', 'videoModeEnabled'];
  for (const key of allowedKeys) {
    if (typeof partial[key] === 'boolean') {
      state.controls[key] = partial[key];
    }
  }
  return getControls();
}

function getTelemetrySnapshot() {
  rolloverIfPacificDayChanged();
  pruneGeminiRpmWindow();

  return {
    serverStartedAt: state.serverStartedAt,
    uptimeHours: Number(((Date.now() - state.serverStartedAt) / 3600000).toFixed(2)),
    decoyPreviewsToday: state.decoyPreviewsToday,
    estR2MbToday: Number((state.decoyPreviewsToday * ESTIMATED_MB_PER_DECOY_CLIP).toFixed(2)),
    iceRequestsToday: state.iceRequestsToday,
    gemini: {
      rpm: state.geminiCallsTimestamps.length,
      rpd: state.geminiCallsToday,
      errors429Today: state.gemini429CountToday,
      aiRepliesToday: state.geminiAiRepliesToday,
      fallbackRepliesToday: state.geminiFallbackRepliesToday,
    },
    controls: getControls(),
  };
}

module.exports = {
  get controls() {
    return state.controls;
  },
  getControls,
  setControls,
  recordDecoyPreview,
  recordIceRequest,
  recordGeminiCall,
  recordGemini429,
  recordAiReply,
  recordFallbackReply,
  getTelemetrySnapshot,
};
