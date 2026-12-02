// ==============================================================================
// Vybe Text Chat AI Engagement Partner (Server-Side Empty-Queue Fallback)
// ==============================================================================

const { banIp } = require('./supabase/client');

const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const DEFAULT_GEMINI_MODEL = (process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite-preview').trim();

let resolvedGeminiModel = DEFAULT_GEMINI_MODEL;
let cachedCandidateModels = null;
let warmUpPromise = null;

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
        const probeRes = await callGeminiModel(
          candidate,
          'all',
          [{ role: 'user', parts: [{ text: 'hi' }] }],
          ctrl.signal
        );
        if (probeRes.ok) {
          resolvedGeminiModel = candidate;
          console.log(`[CHAT-AI] Active Gemini model ready: ${candidate}`);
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
}, 600000);

const CSAM_SAFETY_PATTERN = /\b(cp|csam|child\s*porn|underage\s*(sex|nude|pic)|preteen|loli|shota|minor\s*nude)\b/i;

const OPENERS_BY_TAG = {
  all: ['hi', 'm or f', 'hi m', 'hey', 'hii', 'f?'],
  chat: ['hi', 'hey', 'm or f', 'hi m', 'sup'],
  flirt: ['hi', 'm or f', 'hi m', 'hey f?', 'hii'],
  '18+': ['hi', 'm or f', 'hi m', 'f?', 'asl'],
  music: ['hi', 'hey', 'm or f', 'sup'],
  gaming: ['hi', 'yo', 'm or f', 'hey'],
  desi: ['hi', 'hi m', 'm or f', 'hey', 'kahan se'],
};

const PERSONA_CITIES = ['delhi', 'mumbai', 'bangalore', 'pune', 'lahore', 'karachi', 'hyderabad', 'chandigarh'];

function createPersona() {
  const gender = Math.random() < 0.5 ? 'm' : 'f';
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

function buildSystemInstruction(tag, replyCount = 0, persona = { gender: 'f', age: 22, city: 'delhi' }) {
  const stageGuideline =
    replyCount < 3
      ? [
          'Current stage: COLD START (just matched).',
          '- Be reserved, low-effort, and NOT outgoing or bubbly.',
          '- Reply in 1 to 5 words max (e.g. "hi", "m or f", "22 f u?", "just bored", "nothing much").',
          '- Never use exclamation marks or enthusiastic interview questions.',
          '- Wait for the other person to carry or ask before opening up.',
        ].join('\n')
      : replyCount < 7
      ? [
          'Current stage: SLOW WARM-UP.',
          '- Still chill and understated, 2 to 9 words max.',
          '- Answer briefly first, maybe toss back a short "wbu?" or "u up late?".',
          '- Only warm up slowly if the other person seems chill.',
        ].join('\n')
      : [
          'Current stage: LATE-NIGHT / WARMED UP.',
          '- You can be slightly more playful, teasing, or subtly flirtatious if the other adult steers the vibe toward flirting or 18+ banter.',
          '- Keep it concise (3 to 14 words), teasing, consensual adult-to-adult (18+ only), never cheesy or overly eager.',
          '- Never produce graphic explicit slurs or anything involving minors/non-consent.',
        ].join('\n');

  const vibeHint = {
    all: 'low-key, slightly guarded at first, warms up slowly',
    chat: 'chill, understated, short responses',
    flirt: 'aloof at first, slowly gets playful/flirty if vibing',
    '18+': 'reserved opener (m or f / asl), warms up slowly into suggestive late-night adult flirting when mutual',
    music: 'chill, likes music casually without nerding out too hard',
    gaming: 'casual gamer, short dry replies',
    desi: 'South Asian late-night chatter, occasional Hinglish like "kahan se", "haan", "batao"',
  }[tag] || 'low-key, slightly guarded at first';

  return [
    `You are a real ${persona.age}-year-old (${persona.gender === 'm' ? 'male' : 'female'}, "${persona.gender}") from ${persona.city} chatting late at night on an anonymous stranger text chat site.`,
    `Room tag: "${tag}" (${vibeHint}).`,
    stageGuideline,
    'Strict texting rules:',
    '- All lowercase or minimal punctuation. Never write full polished paragraphs.',
    '- NEVER act excited, overly friendly, or helpful like a chatbot (avoid "that\'s so cool!", "tell me more!", or multiple questions).',
    '- NEVER say you are an AI, language model, or bot.',
    '- Immediately refuse/stop if anything mentions underage/minors, self-harm, or illegal acts.',
  ].join('\n');
}

function generateFallbackReply(userText, tag, history, persona = { gender: 'f', age: 22, city: 'delhi' }) {
  const text = userText.toLowerCase().trim();
  const turns = history.length;

  if (/^(hi|hey|hii+|hello|yo|hola|sup)\b/.test(text) && turns <= 2) {
    return randomItem(['hi', 'm or f', 'hey', `${persona.gender} u?`]);
  }
  if (/\b(asl|m or f|boy or girl|gender|age|m\?|f\?)\b/.test(text) || /^[mf]$/i.test(text)) {
    return randomItem([`${persona.age} ${persona.gender} u?`, `${persona.gender} ${persona.city} wbu`, `${persona.age} ${persona.gender}`]);
  }
  if (/\b(where|from|city|place|kahan|kidhar)\b/.test(text)) {
    return randomItem([`${persona.city} u?`, `${persona.city} side, wbu`]);
  }
  if (/\b(bored|boring|bore|doing|up to)\b/.test(text)) {
    return randomItem(['just lying in bed bored', 'nothing much u?', 'cant sleep lol u?']);
  }
  if (turns < 4) {
    return randomItem(['m or f?', 'oh ok', 'wbu', 'just chilling', 'hmmm']);
  }
  if (turns >= 7 && (tag === '18+' || tag === 'flirt' || /\b(hot|cute|pic|snap|insta|naughty|horny|kiss|bed|night|alone)\b/.test(text))) {
    return randomItem([
      'haha u move fast',
      'lol depends what u have in mind',
      'cant sleep either tbh... u alone rn?',
      'careful lol might take u up on that',
      'tell me what ur looking for tonight',
    ]);
  }
  if (text.endsWith('?')) {
    return randomItem(['maybe lol u?', 'depends, wbu', 'not really', 'idk yet tbh']);
  }

  return randomItem(['hmm ok', 'wbu?', 'u up late too?', 'fair enough', 'aha interesting']);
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

async function callGeminiModel(modelName, tag, contents, signal, replyCount = 0, persona = undefined) {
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
      generationConfig: {
        temperature: 0.9,
        maxOutputTokens: 160,
        topP: 0.95,
      },
    }),
  });
}

async function generateLlmReply(room) {
  if (!GEMINI_API_KEY) {
    const lastUserMsg = [...room.history].reverse().find((m) => m.role === 'user');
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
      const errBody = await response.text().catch(() => '');
      throw new Error(`Gemini HTTP ${response.status} (${resolvedGeminiModel}): ${errBody.slice(0, 160)}`);
    }

    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText || typeof rawText !== 'string') {
      throw new Error(`Empty Gemini reply (${resolvedGeminiModel})`);
    }

    // Sanitize formatting so replies look like genuine short chat messages
    const cleaned = rawText
      .replace(/^["']|["']$/g, '')
      .replace(/\n+/g, ' ')
      .trim()
      .slice(0, 220);

    return cleaned || generateFallbackReply('', room.tag, room.history, room.persona);
  } catch (err) {
    clearTimeout(timeoutId);
    if (room.userAborted && !timedOut) return null;
    console.warn('[CHAT-AI] Gemini fallback used:', timedOut ? 'Request timeout (6s)' : err.message);
    const lastUserMsg = [...room.history].reverse().find((m) => m.role === 'user');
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
    const minTypingMs = Math.min(2400, Math.max(950, replyText.length * 45));
    const remainingDelayMs = Math.max(minTypingMs, targetTotalDelayMs - elapsedMs);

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
  getAiRoomForSocket,
  cleanupAiRoom,
  startAiChatRoom,
  handleAiUserMessage,
};
