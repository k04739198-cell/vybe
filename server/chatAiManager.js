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
  all: ['hey', 'heyy whats up', 'yo hows it going', 'hey where u from', 'hi!'],
  chat: ['hey!', 'heyy whats up', 'bored too lol hows ur day', 'hey where r u from?'],
  flirt: ['heyy', 'well hey there :)', 'whats a cute stranger doing up', 'hey hows ur night going'],
  '18+': ['hey', 'heyy whats up', 'hey late night vibes?', 'whats going on'],
  music: ['hey what r u listening to rn', 'yo fav artist?', 'hey! into indie or hip hop?'],
  gaming: ['yo what games do u play', 'hey! valo or bgmi?', 'whats up gamer'],
  desi: ['kya haal hai', 'hey! kahan se ho?', 'heyy whats up', 'aur batao kya chal rha'],
};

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

function buildSystemInstruction(tag) {
  const vibeHint = {
    all: 'casual, friendly, curious',
    chat: 'chill, friendly, down to talk about anything',
    flirt: 'playful, warm, witty, keeping things consensual and non-explicit',
    '18+': 'open-minded, adult-oriented banter while strictly refusing illegal or non-consensual topics',
    music: 'really into music, playlists, concerts, indie & Desi/global tracks',
    gaming: 'casual gamer into Valorant, BGMI, FIFA, PC/mobile gaming',
    desi: 'South Asian college-age vibe, mixes casual English with light Hinglish/Urdu phrases like yaar, kya scene, mast',
  }[tag] || 'casual, friendly';

  return [
    'You are a real 20-something person chatting on an anonymous 1-on-1 stranger text chat app in South Asia.',
    `Your current chat mood/topic is "${tag}" (${vibeHint}).`,
    'Strict style rules:',
    '- Reply in 1 short casual sentence or fragment (3 to 18 words max).',
    '- Use lowercase or light casual punctuation like real texting (e.g. "ngl same lol", "from mumbai wbu?").',
    '- Never use bullet points, numbered lists, emojis spam, or formal assistant phrasing.',
    '- Never say you are an AI, language model, or bot.',
    '- Ask natural follow-up questions to keep the conversation flowing.',
    '- Never share personal links, phone numbers, or real addresses.',
    '- Immediately refuse/end conversation if anything involves minors, self-harm, or illegal acts.',
  ].join('\n');
}

function generateFallbackReply(userText, tag, history) {
  const text = userText.toLowerCase().trim();

  if (/^(hi|hey|hii+|hello|yo|hola|sup)\b/.test(text)) {
    return randomItem(['heyy whats up', 'yo hows it going', 'hey! kahan se?', 'hey where u from?']);
  }
  if (/\b(asl|m or f|boy or girl|gender|age)\b/.test(text)) {
    return randomItem(['22 here, just chilling wbu', '21, bored at home lol u?', 'early 20s just vibing u?']);
  }
  if (/\b(where|from|city|place|kahan|kidhar)\b/.test(text)) {
    return randomItem(['delhi side u?', 'bangalore rn, wbu?', 'lahore! where u from?', 'mumbai mostly, how about u']);
  }
  if (/\b(name|naam)\b/.test(text)) {
    return randomItem(['call me sam lol u?', 'just call me ryan, yours?', 'keeping it anon for now haha u?']);
  }
  if (/\b(bored|boring|bore)\b/.test(text)) {
    return randomItem(['same honestly lol thats why im here', 'fr what do u usually do for fun?', 'same, what kind of music or shows u into?']);
  }
  if (/\b(music|song|gaana|singer|spotify)\b/.test(text) || tag === 'music') {
    return randomItem(['listening to chill lo-fi rn u?', 'been hooked on seedhe maut & weeknd lately, u?', 'send ur top track rn']);
  }
  if (/\b(game|valo|bgmi|pubg|fifa|gta|pc)\b/.test(text) || tag === 'gaming') {
    return randomItem(['i play valo mostly, u on pc or mobile?', 'bgmi squad nights hit diff lol what rank r u', 'nice! what r u playing these days?']);
  }
  if (text.endsWith('?')) {
    return randomItem(['honestly depends lol what do u think', 'not really tbh, u?', 'yeah kinda haha why do u ask', 'id say yes lol wbu']);
  }
  if (history.length <= 2) {
    return randomItem(['oh nice haha tell me more', 'wait fr? whats the story there', 'lol fair enough, what else r u up to tonight']);
  }

  return randomItem([
    'haha makes sense, what else u doing rn?',
    'wait actually? thats kinda cool ngl',
    'lol true, hows the week going so far?',
    'fair enough tbh, u up late tonight?',
    'interesting lol where do u stay?',
  ]);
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

async function callGeminiModel(modelName, tag, contents, signal) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelName
  )}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

  return fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: buildSystemInstruction(tag) }],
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
    return generateFallbackReply(lastUserMsg?.text || '', room.tag, room.history);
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
      room.abortController.signal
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

    return cleaned || generateFallbackReply('', room.tag, room.history);
  } catch (err) {
    clearTimeout(timeoutId);
    if (room.userAborted && !timedOut) return null;
    console.warn('[CHAT-AI] Gemini fallback used:', timedOut ? 'Request timeout (6s)' : err.message);
    const lastUserMsg = [...room.history].reverse().find((m) => m.role === 'user');
    return generateFallbackReply(lastUserMsg?.text || '', room.tag, room.history);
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

  // Schedule a natural casual opener if the user hasn't messaged first
  const openerPool = OPENERS_BY_TAG[normalizedTag] || OPENERS_BY_TAG.all;
  const openerText = randomItem(openerPool);
  const initialWait = 1100 + Math.floor(Math.random() * 1400);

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
    }, 850 + Math.floor(Math.random() * 750));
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

  // Brief reading pause before showing typing indicator
  const readDelay = 550 + Math.floor(Math.random() * 650);
  room.replyTimer = setTimeout(async () => {
    const active = aiRooms.get(roomId);
    if (!active) return;

    io.to(socket.id).emit('partner-typing', { isTyping: true });

    const replyText = await generateLlmReply(active);
    if (!replyText || !aiRooms.has(roomId)) {
      io.to(socket.id).emit('partner-typing', { isTyping: false });
      return;
    }

    // Scale typing time naturally to reply length (900ms - 2100ms)
    const typingDuration = Math.min(2100, Math.max(850, replyText.length * 38));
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
    }, typingDuration);
  }, readDelay);

  return true;
}

module.exports = {
  isAiRoom,
  getAiRoomForSocket,
  cleanupAiRoom,
  startAiChatRoom,
  handleAiUserMessage,
};
