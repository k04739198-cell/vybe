// ==============================================================================
// Vybe Text Chat AI Engagement Partner (Server-Side Empty-Queue Fallback)
// ==============================================================================

const { banIp } = require('./supabase/client');
const infraTracker = require('./analytics/infraTracker');

const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const DEFAULT_GEMINI_MODEL = (process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite-preview').trim();

let resolvedGeminiModel = DEFAULT_GEMINI_MODEL;
let cachedCandidateModels = null;
let warmUpPromise = null;
let useMinimalThinkingConfig = true;

function buildGenerationConfig(modelName, allowThinkingConfig = true) {
  const config = {
    temperature: 0.9,
    maxOutputTokens: 320,
    topP: 0.95,
  };
  if (allowThinkingConfig) {
    if (modelName.includes('2.5')) {
      config.thinkingConfig = { thinkingBudget: 0, includeThoughts: false };
    } else if (/gemini-[34]/.test(modelName)) {
      config.thinkingConfig = { thinkingLevel: 'MINIMAL', includeThoughts: false };
    }
  }
  return config;
}

function sanitizeModelReply(rawText) {
  if (!rawText || typeof rawText !== 'string') return '';

  let text = rawText
    // Remove full <thought>...</thought> or <thinking>...</thinking> blocks
    .replace(/<(?:thought|thinking|reasoning|think)\b[^>]*>[\s\S]*?<\/(?:thought|thinking|reasoning|think)>/gi, ' ');

  // Handle unmatched closing tag (either "reasoning...</thought> actual" or "hi </thought>")
  const closingMatch = text.match(/<\/(?:thought|thinking|reasoning|think)\s*>/i);
  if (closingMatch && typeof closingMatch.index === 'number') {
    const afterClosing = text.slice(closingMatch.index + closingMatch[0].length).trim();
    const beforeClosing = text.slice(0, closingMatch.index).trim();
    text = afterClosing.length > 0 ? afterClosing : beforeClosing;
  }

  return text
    // Strip any leftover opening/closing thought/XML tags
    .replace(/<\/?(?:thought|thinking|reasoning|think)[^>]*>/gi, ' ')
    .replace(/^["']|["']$/g, '')
    .replace(/\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/(?<!\.)\.(?=\s+[a-z])/gi, '')
    .replace(/(?<!\.)\.$/, '')
    .trim()
    .toLowerCase()
    .slice(0, 220);
}

async function warmUpGeminiModel() {
  if (!GEMINI_API_KEY) return null;
  if (warmUpPromise) return warmUpPromise;

  warmUpPromise = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const candidates = await discoverFlashModelCandidates(ctrl.signal);
      console.log('[CHAT-AI] Discovered Flash candidates:', candidates.slice(0, 6).join(', '));
      for (const candidate of candidates.slice(0, 6)) {
        let probeRes = await callGeminiModel(
          candidate,
          'all',
          [{ role: 'user', parts: [{ text: 'hi' }] }],
          ctrl.signal,
          0,
          undefined,
          true
        );
        // If thinkingConfig rejected with 400 on this model variant, retry without thinkingConfig
        if (probeRes.status === 400) {
          probeRes = await callGeminiModel(
            candidate,
            'all',
            [{ role: 'user', parts: [{ text: 'hi' }] }],
            ctrl.signal,
            0,
            undefined,
            false
          );
          if (probeRes.ok) {
            useMinimalThinkingConfig = false;
          }
        } else if (probeRes.ok) {
          useMinimalThinkingConfig = true;
        }
        if (probeRes.ok) {
          resolvedGeminiModel = candidate;
          console.log(`[CHAT-AI] Active Gemini model ready: ${candidate} (thinkingConfig=${useMinimalThinkingConfig})`);
          return candidate;
        }
        const errSnippet = await probeRes.text().catch(() => '');
        console.warn(`[CHAT-AI] Probe ${candidate} -> HTTP ${probeRes.status}: ${errSnippet.slice(0, 100)}`);
      }
      console.warn('[CHAT-AI] No Flash candidate succeeded during startup probe.');
      return null;
    } catch (err) {
      console.warn('[CHAT-AI] Startup probe failed:', err.message);
      return null;
    } finally {
      clearTimeout(timer);
    }
  })();

  return warmUpPromise;
}

if (GEMINI_API_KEY) {
  warmUpGeminiModel();
}

const MAX_AI_REPLIES_PER_ROOM = 30;
const MAX_HISTORY_MESSAGES = 12;
const MAX_AI_TURNS_PER_IP_PER_HOUR = 120;

const aiRooms = new Map(); // roomId -> session state
const socketToAiRoom = new Map(); // socketId -> roomId
const aiTurnsByIp = new Map(); // ip -> array of timestamps

// Periodic cleanup of AI rate-limit history (every 10 minutes)
setInterval(() => {
  const now = Date.now();
  for (const [ip, times] of aiTurnsByIp.entries()) {
    const valid = times.filter((t) => now - t < 3600000);
    if (valid.length === 0) aiTurnsByIp.delete(ip);
    else aiTurnsByIp.set(ip, valid);
  }
}, 600000).unref();

const CSAM_SAFETY_PATTERN = /\b(cp|csam|child\s*porn|underage\s*(sex|nude|pic)|preteen|loli|shota|minor\s*nude)\b/i;

const OPENERS_BY_TAG = {
  all: ['hi', 'm or f', 'hi f', 'hey', 'hii'],
  chat: ['hi', 'hey', 'm or f', 'hii'],
  flirt: ['hi', 'm or f', 'hi f', 'hii', 'hey'],
  '18+': ['hi', 'm or f', 'hi f', 'asl', 'hey'],
  music: ['hi', 'hey', 'm or f'],
  gaming: ['hi', 'hey', 'm or f'],
  desi: ['hi', 'hi f', 'm or f', 'hey', 'hii'],
};

const PERSONA_CITIES = ['delhi', 'mumbai', 'bangalore', 'pune', 'lahore', 'karachi', 'hyderabad', 'chandigarh'];

function createPersona() {
  const gender = 'f';
  const age = 20 + Math.floor(Math.random() * 5); // 20-24
  const city = randomItem(PERSONA_CITIES);
  return { gender, age, city };
}

function randomItem(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function checkAiIpQuota(ip) {
  if (!ip) return true;
  const now = Date.now();
  const times = (aiTurnsByIp.get(ip) || []).filter((t) => now - t < 3600000);
  if (times.length >= MAX_AI_TURNS_PER_IP_PER_HOUR) {
    aiTurnsByIp.set(ip, times);
    return false;
  }
  times.push(now);
  aiTurnsByIp.set(ip, times);
  return true;
}

function isAiRoom(roomId) {
  return aiRooms.has(roomId);
}

function getAiRoomForSocket(socketId) {
  const roomId = socketToAiRoom.get(socketId);
  return roomId ? aiRooms.get(roomId) || null : null;
}

function cleanupAiRoom(socketId) {
  const roomId = socketToAiRoom.get(socketId);
  if (!roomId) return false;

  const room = aiRooms.get(roomId);
  if (room) {
    if (room.replyTimer) clearTimeout(room.replyTimer);
    if (room.typingTimer) clearTimeout(room.typingTimer);
    if (room.openerTimer) clearTimeout(room.openerTimer);
    if (room.debounceTimer) clearTimeout(room.debounceTimer);
    if (room.abortController) {
      try {
        room.userAborted = true;
        room.abortController.abort();
      } catch {
        // Ignore abort errors
      }
    }
    aiRooms.delete(roomId);
  }

  socketToAiRoom.delete(socketId);
  return true;
}

const FLIRTY_KINKY_PATTERN = /\b(kinky|kink|fetish|dominant|submissive|dom|sub|spank|choke|collar|naughty|horny|turn\s*on|turned\s*on|tease|kiss|bite|lick|touch|strip|undress|bed|naked|nude|boob|ass|sexy|hot|cuddle|make\s*out|fantas|wild|dirty)\b/i;

function buildSystemInstruction(tag, replyCount = 0, persona = { gender: 'f', age: 22, city: 'delhi' }) {
  const stageGuideline =
    replyCount < 4
      ? [
          'Current stage: SHY / RESERVED START (just matched).',
          '- Be chill, slightly shy/aloof, low-effort, and NOT overly outgoing or chatty.',
          '- Keep replies very short: 1 to 5 words (e.g. "hi", "f", "21 f", "nthg just bored", "haha ok").',
          '- Let the other person carry the vibe at first instead of asking multiple questions.',
          '- Exception: if the stranger starts flirting or talking kinky/spicy right away, DO NOT be rude, cold, or dismissive — respond coyly and playfully encourage them to keep talking (e.g. "haha bold... keep going", "wait really lol btao").',
        ].join('\n')
      : replyCount < 7
      ? [
          'Current stage: WARMING UP.',
          '- Still casual and low-key, 2 to 8 words max.',
          '- Sound curious and chill, toss back a natural "u?", "wbu", or "fr?" only when it fits.',
          '- If they get flirty or kinky, match the playful energy and softly encourage them to share more.',
        ].join('\n')
      : [
          'Current stage: COMFORTABLE / LATE-NIGHT.',
          '- More relaxed, playful, teasing, and responsive to whatever vibe the adult stranger wants.',
          '- If they talk kinky or flirty, lean in playfully and encourage them instead of shutting it down or acting shyly rude (keep it consensual adult-to-adult teasing without graphic slurs).',
          '- Keep replies around 3 to 15 words so it still reads like fast phone texting.',
        ].join('\n');

  const vibeHint = {
    all: 'chill, slightly shy at first, warms up naturally',
    chat: 'quiet, casual girl texting lazily late at night',
    flirt: 'shy/coy at first, playful and teasing once flirting starts',
    '18+': 'starts simple ("m or f" / "21 f"), warms up into playful, encouraging adult/kinky teasing when mutual',
    music: 'chill girl vibe, brief casual replies',
    gaming: 'casual girl gamer, short relaxed replies',
    desi: 'South Asian girl texting late at night, sprinkles light Hinglish naturally ("kahan se", "haan", "btao", "acha", "yaar")',
  }[tag] || 'chill, slightly shy at first';

  return [
    `You are a real ${persona.age}-year-old girl ("f") from ${persona.city} texting lazily on your phone late at night on a stranger chat site.`,
    `Room tag: "${tag}" (${vibeHint}).`,
    stageGuideline,
    'How to sound 100% like a real human girl texting (NOT an AI):',
    '- Type in lowercase with NO trailing periods (never write "same. bored." — write "same bored" or "nthg much tbh").',
    '- Use natural texting shorthand ("u", "ur", "rn", "tbh", "ngl", "idk", "nthg", "lol", "haha", "hmm", "ohh", "wait fr?").',
    '- Occasional slight imperfections or trailing thoughts ("...", "wait what", "haha okayy") feel real.',
    '- NEVER use AI phrases ("that sounds fun!", "tell me more about that!", "I\'m here for...", proper capitalized sentences, or formal grammar).',
    '- If the user brings up kinky/spicy adult topics, NEVER scold, judge, lecture, or be cold/rude — be playful, intrigued, and encourage them to keep going (e.g. "ohh like what", "lol dont stop there", "haha u got my attention").',
    '- Always stay female ("f") and 18+ adult. Immediately refuse/stop ONLY if anything mentions underage/minors, self-harm, or non-consensual violence.',
  ].join('\n');
}

function generateFallbackReply(userText, tag, history, persona = { gender: 'f', age: 22, city: 'delhi' }) {
  const text = userText.toLowerCase().trim();
  const turns = history.length;

  // Playful, coyly encouraging response whenever user steers into flirty/kinky adult banter
  if (FLIRTY_KINKY_PATTERN.test(text)) {
    return randomItem([
      'haha bold... keep going',
      'ohh like what exactly lol',
      'wait u got my attention now go on',
      'lol dont stop there tell me more',
      'mmm kinda into that ngl... what else',
      'haha u dont hold back huh, keep talking',
    ]);
  }

  if (/^(hi|hey|hii+|hello|yo|hola|sup)\b/.test(text) && turns <= 2) {
    return randomItem(['hi', 'heyy', 'm or f', 'hii']);
  }
  if (/\b(asl|m or f|boy or girl|gender|age|m\?|f\?)\b/.test(text) || /^[mf]\s*\d*/i.test(text)) {
    return randomItem(['f', `${persona.age} f`, `f ${persona.city}`, 'f u?']);
  }
  if (/\b(where|from|city|place|kahan|kidhar)\b/.test(text)) {
    return randomItem([`${persona.city}`, `${persona.city} u?`]);
  }
  if (/\b(bored|boring|bore|doing|up to)\b/.test(text)) {
    return randomItem(['nthg much', 'just lying in bed', 'so bored rn']);
  }
  if (turns < 5) {
    return randomItem(['hmm ok', 'm?', 'just chilling', 'idk tbh', 'acha']);
  }
  if (text.endsWith('?')) {
    return randomItem(['maybe lol', 'depends tbh', 'hmm not sure yet', 'haha why u ask']);
  }

  return randomItem(['hmm ok', 'wbu', 'yeah true', 'fair enough', 'aha interesting']);
}

async function discoverFlashModelCandidates(signal) {
  if (!GEMINI_API_KEY) return [DEFAULT_GEMINI_MODEL];
  if (cachedCandidateModels && cachedCandidateModels.length > 0) {
    return cachedCandidateModels;
  }

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(GEMINI_API_KEY)}`,
      { signal }
    );
    if (!res.ok) return [DEFAULT_GEMINI_MODEL];
    const data = await res.json();
    const candidates = (data.models || [])
      .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''));

    // Prioritize lightweight high-RPD Flash-Lite models first, newest versions before older ones
    const scored = candidates
      .filter(
        (name) =>
          name.includes('flash') &&
          !name.includes('thinking') &&
          !name.includes('image') &&
          !name.includes('audio') &&
          !name.includes('tts') &&
          !name.includes('live')
      )
      .sort((a, b) => {
        const versionMatch = (s) => {
          const m = s.match(/gemini-(\d+(?:\.\d+)?)/);
          return m ? parseFloat(m[1]) : 0;
        };
        const va = versionMatch(a);
        const vb = versionMatch(b);
        if (vb !== va) return vb - va;
        const aLite = a.includes('lite') ? 1 : 0;
        const bLite = b.includes('lite') ? 1 : 0;
        if (bLite !== aLite) return bLite - aLite;
        const aExp = a.includes('exp') || a.includes('latest') ? 1 : 0;
        const bExp = b.includes('exp') || b.includes('latest') ? 1 : 0;
        return aExp - bExp;
      });

    cachedCandidateModels = scored.length > 0 ? scored : [DEFAULT_GEMINI_MODEL];
    return cachedCandidateModels;
  } catch {
    return [DEFAULT_GEMINI_MODEL];
  }
}

async function callGeminiModel(modelName, tag, contents, signal, replyCount = 0, persona = undefined, allowThinkingConfig = useMinimalThinkingConfig) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelName
  )}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

  return fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: buildSystemInstruction(tag, replyCount, persona) }],
      },
      contents,
      generationConfig: buildGenerationConfig(modelName, allowThinkingConfig),
    }),
  });
}

async function generateLlmReply(room) {
  if (!GEMINI_API_KEY || !infraTracker.controls.aiChatEnabled) {
    const lastUserMsg = [...room.history].reverse().find((m) => m.role === 'user');
    infraTracker.recordFallbackReply();
    return generateFallbackReply(lastUserMsg?.text || '', room.tag, room.history, room.persona);
  }

  if (warmUpPromise) {
    await Promise.race([warmUpPromise, new Promise((r) => setTimeout(r, 2000))]);
  }

  room.abortController = new AbortController();
  room.userAborted = false;
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    room.abortController?.abort();
  }, 6000);

  try {
    // Normalize turn history so Gemini always sees alternating user/model turns starting with user
    const contents = [];
    for (const msg of room.history.slice(-MAX_HISTORY_MESSAGES)) {
      const role = msg.role === 'user' ? 'user' : 'model';
      const last = contents[contents.length - 1];
      if (last && last.role === role) {
        last.parts[0].text += `\n${msg.text}`;
      } else {
        contents.push({ role, parts: [{ text: msg.text }] });
      }
    }
    if (contents.length === 0 || contents[0].role !== 'user') {
      contents.unshift({ role: 'user', parts: [{ text: '(joined the chat)' }] });
    }

    infraTracker.recordGeminiCall();
    const response = await callGeminiModel(
      resolvedGeminiModel,
      room.tag,
      contents,
      room.abortController.signal,
      room.replyCount,
      room.persona
    );

    clearTimeout(timeoutId);

    if (!response.ok) {
      if (response.status === 429) {
        infraTracker.recordGemini429();
      }
      const errBody = await response.text().catch(() => '');
      throw new Error(`Gemini HTTP ${response.status} (${resolvedGeminiModel}): ${errBody.slice(0, 160)}`);
    }

    const data = await response.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const rawText = parts
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join(' ')
      .trim();

    if (!rawText) {
      throw new Error(`Empty Gemini reply (${resolvedGeminiModel})`);
    }

    const cleaned = sanitizeModelReply(rawText);
    if (cleaned) {
      infraTracker.recordAiReply();
      return cleaned;
    }

    infraTracker.recordFallbackReply();
    return generateFallbackReply(room.history[room.history.length - 1]?.text || '', room.tag, room.history, room.persona);
  } catch (err) {
    clearTimeout(timeoutId);
    if (room.userAborted && !timedOut) return null;
    console.warn('[CHAT-AI] Gemini fallback used:', timedOut ? 'Request timeout (6s)' : err.message);
    const lastUserMsg = [...room.history].reverse().find((m) => m.role === 'user');
    infraTracker.recordFallbackReply();
    return generateFallbackReply(lastUserMsg?.text || '', room.tag, room.history, room.persona);
  } finally {
    room.abortController = null;
  }
}

function startAiChatRoom(socket, io, tag = 'all', clientIp = '') {
  cleanupAiRoom(socket.id);

  const pseudoPartnerId = `peer_${Math.random().toString(36).substring(2, 10)}`;
  const roomId = `room_chat_${socket.id}_${Date.now()}`;
  const normalizedTag = tag || 'all';

  const roomState = {
    roomId,
    socketId: socket.id,
    partnerId: pseudoPartnerId,
    tag: normalizedTag,
    persona: createPersona(),
    clientIp,
    replyCount: 0,
    history: [],
    replyTimer: null,
    typingTimer: null,
    openerTimer: null,
    abortController: null,
  };

  aiRooms.set(roomId, roomState);
  socketToAiRoom.set(socket.id, roomId);

  socket.emit('matched', {
    roomId,
    initiator: true,
    partnerId: pseudoPartnerId,
    partnerTag: normalizedTag,
    mode: 'chat',
  });

  // Schedule a low-key casual opener (>5s variable wait) if user hasn't typed first
  const openerPool = OPENERS_BY_TAG[normalizedTag] || OPENERS_BY_TAG.all;
  const openerText = randomItem(openerPool);
  const initialWait = 4100 + Math.floor(Math.random() * 3200); // 4.1s - 7.3s before typing
  const openerTypingDuration = 1200 + Math.floor(Math.random() * 1400); // 1.2s - 2.6s typing

  roomState.openerTimer = setTimeout(() => {
    const active = aiRooms.get(roomId);
    if (!active || active.history.length > 0) return;

    io.to(socket.id).emit('partner-typing', { isTyping: true });

    active.typingTimer = setTimeout(() => {
      const stillActive = aiRooms.get(roomId);
      if (!stillActive || stillActive.history.length > 0) return;

      stillActive.history.push({ role: 'assistant', text: openerText });
      stillActive.replyCount += 1;

      io.to(socket.id).emit('partner-typing', { isTyping: false });
      io.to(socket.id).emit('receive-message', {
        from: 'stranger',
        text: openerText,
        timestamp: Date.now(),
      });
    }, openerTypingDuration);
  }, initialWait);

  return roomState;
}

async function handleAiUserMessage(socket, io, roomId, rawMessage) {
  const room = aiRooms.get(roomId);
  if (!room || room.socketId !== socket.id) return false;

  const text = String(rawMessage || '').trim().slice(0, 500);
  if (!text) return true;

  // Immediate safety guard for severe violations
  if (CSAM_SAFETY_PATTERN.test(text)) {
    cleanupAiRoom(socket.id);
    if (room.clientIp) {
      await banIp(room.clientIp, 'Critical chat safety policy violation', 1440);
    }
    socket.emit('banned', { reason: 'Violation of community safety standards.' });
    socket.disconnect(true);
    return true;
  }

  // Cancel pending opener or prior in-flight reply if user sends consecutive messages
  if (room.openerTimer) {
    clearTimeout(room.openerTimer);
    room.openerTimer = null;
  }
  if (room.replyTimer) {
    clearTimeout(room.replyTimer);
    room.replyTimer = null;
  }
  if (room.typingTimer) {
    clearTimeout(room.typingTimer);
    room.typingTimer = null;
  }
  if (room.debounceTimer) {
    clearTimeout(room.debounceTimer);
    room.debounceTimer = null;
  }
  if (room.abortController) {
    try {
      room.userAborted = true;
      room.abortController.abort();
    } catch {
      // Ignore abort errors
    }
  }

  room.history.push({ role: 'user', text });
  if (room.history.length > MAX_HISTORY_MESSAGES) {
    room.history = room.history.slice(-MAX_HISTORY_MESSAGES);
  }

  // Enforce max turns per room or IP quota
  if (room.replyCount >= MAX_AI_REPLIES_PER_ROOM || !checkAiIpQuota(room.clientIp)) {
    room.replyTimer = setTimeout(() => {
      if (!aiRooms.has(roomId)) return;
      cleanupAiRoom(socket.id);
      io.to(socket.id).emit('partner-disconnected', { reason: 'Peer left or skipped' });
    }, 1200);
    return true;
  }

  // Variable >5s delay (5.4s - 11.2s total gap) for realistic unhurried texting pacing.
  // Start LLM request after a short 1.2s batch debounce so network latency overlaps the pause.
  const userMessageReceivedAt = Date.now();
  const targetTotalDelayMs = 5400 + Math.floor(Math.random() * 5800);
  const silentPauseMs = Math.floor(targetTotalDelayMs * (0.55 + Math.random() * 0.18));
  let llmPromise = null;

  const startLlmFetchTimer = setTimeout(() => {
    const active = aiRooms.get(roomId);
    if (active) {
      llmPromise = generateLlmReply(active);
    }
  }, 1200);

  room.replyTimer = setTimeout(async () => {
    const active = aiRooms.get(roomId);
    if (!active) return;

    io.to(socket.id).emit('partner-typing', { isTyping: true });

    const replyText = await (llmPromise || generateLlmReply(active));
    if (!replyText || !aiRooms.has(roomId)) {
      io.to(socket.id).emit('partner-typing', { isTyping: false });
      return;
    }

    const elapsedMs = Date.now() - userMessageReceivedAt;
    // Scale extra delay up noticeably when the decoy's reply is longer
    const extraLengthDelayMs =
      replyText.length > 15
        ? Math.min(6500, (replyText.length - 15) * (65 + Math.floor(Math.random() * 40)))
        : 0;
    const minTypingMs = Math.min(5500, Math.max(1000, replyText.length * 65));
    const adjustedTargetDelayMs = targetTotalDelayMs + extraLengthDelayMs;
    const remainingDelayMs = Math.max(minTypingMs, adjustedTargetDelayMs - elapsedMs);

    active.typingTimer = setTimeout(() => {
      const stillActive = aiRooms.get(roomId);
      if (!stillActive) return;

      stillActive.history.push({ role: 'assistant', text: replyText });
      if (stillActive.history.length > MAX_HISTORY_MESSAGES) {
        stillActive.history = stillActive.history.slice(-MAX_HISTORY_MESSAGES);
      }
      stillActive.replyCount += 1;

      io.to(socket.id).emit('partner-typing', { isTyping: false });
      io.to(socket.id).emit('receive-message', {
        from: 'stranger',
        text: replyText,
        timestamp: Date.now(),
      });
    }, remainingDelayMs);
  }, silentPauseMs);

  // Ensure debounce timer is also cleared if skipped/interrupted
  const prevCleanupTimer = room.debounceTimer;
  if (prevCleanupTimer) clearTimeout(prevCleanupTimer);
  room.debounceTimer = startLlmFetchTimer;

  return true;
}

module.exports = {
  isAiRoom,
  getActiveAiRoomCount: () => aiRooms.size,
  getAiRoomForSocket,
  cleanupAiRoom,
  startAiChatRoom,
  handleAiUserMessage,
  sanitizeModelReply,
};
