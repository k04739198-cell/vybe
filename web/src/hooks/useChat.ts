'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { ChatMessage, InterestTag, ReportReason } from '@/lib/types';
import { getSharedSocket, SOCKET_SERVER_URL } from '@/lib/socket';

export type ChatSessionStatus = 'idle' | 'searching' | 'connected' | 'partner-left' | 'disconnected';

export function useChat(isActive: boolean) {
  const [chatStatus, setChatStatus] = useState<ChatSessionStatus>('idle');
  const [currentTag, setCurrentTag] = useState<InterestTag>('all');
  const [partnerTag, setPartnerTag] = useState<string | null>(null);
  const [currentRoomId, setCurrentRoomId] = useState<string | null>(null);
  const [partnerSocketId, setPartnerSocketId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isPartnerTyping, setIsPartnerTyping] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [cooldownMessage, setCooldownMessage] = useState('Slow down — cooldown active');

  const isActiveRef = useRef(isActive);
  const pendingTagRef = useRef<InterestTag | null>(null);
  const rateLimitTimerRef = useRef<NodeJS.Timeout | null>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastTypingEmitRef = useRef<number>(0);

  useEffect(() => {
    isActiveRef.current = isActive;
  }, [isActive]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  useEffect(() => {
    const socket = getSharedSocket();

    const handleConnect = () => {
      if (!isActiveRef.current) return;
      if (rateLimitTimerRef.current) {
        clearTimeout(rateLimitTimerRef.current);
        rateLimitTimerRef.current = null;
      }
      setCooldownSeconds(0);
      if (pendingTagRef.current) {
        const queuedTag = pendingTagRef.current;
        pendingTagRef.current = null;
        socket.emit('join-queue', { tag: queuedTag, mode: 'chat' });
      }
    };

    const handleCooldown = ({ remainingSeconds, message }: { remainingSeconds: number; message?: string }) => {
      if (!isActiveRef.current) return;
      setCooldownMessage(message || 'Slow down — cooldown active');
      setCooldownSeconds(remainingSeconds);
    };

    const handleRateLimited = (data: { retryAfter?: number }) => {
      if (!isActiveRef.current) return;
      const waitSecs = Math.max(1, data.retryAfter || 30);
      setCooldownMessage('Reconnecting safely in');
      setCooldownSeconds(waitSecs);
      if (rateLimitTimerRef.current) clearTimeout(rateLimitTimerRef.current);
      rateLimitTimerRef.current = setTimeout(() => {
        rateLimitTimerRef.current = null;
        if (!socket.connected) {
          socket.connect();
        }
      }, (waitSecs + 1) * 1000);
    };

    const handleBanned = (data: { reason: string }) => {
      if (!isActiveRef.current) return;
      alert(`Access Restricted: ${data.reason}`);
      setChatStatus('disconnected');
    };

    const handleMatched = ({
      roomId,
      partnerId,
      partnerTag: pTag,
      mode,
    }: {
      roomId: string;
      partnerId: string;
      partnerTag: string | null;
      mode?: string;
    }) => {
      if (!isActiveRef.current || mode !== 'chat') return;
      setCurrentRoomId(roomId);
      setPartnerSocketId(partnerId);
      setPartnerTag(pTag);
      setMessages([]);
      setIsPartnerTyping(false);
      setChatStatus('connected');
    };

    const handlePartnerTyping = ({ isTyping }: { isTyping: boolean }) => {
      if (!isActiveRef.current) return;
      setIsPartnerTyping(Boolean(isTyping));
    };

    const handleReceiveMessage = ({ text, timestamp }: { text: string; timestamp: number }) => {
      if (!isActiveRef.current) return;
      setIsPartnerTyping(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `cmsg_${Date.now()}_${Math.random()}`,
          sender: 'stranger',
          text,
          timestamp,
        },
      ]);
    };

    const handlePartnerDisconnected = () => {
      if (!isActiveRef.current) return;
      setIsPartnerTyping(false);
      setCurrentRoomId(null);
      setPartnerSocketId(null);
      setChatStatus('partner-left');
    };

    socket.on('connect', handleConnect);
    socket.on('cooldown', handleCooldown);
    socket.on('rate-limited', handleRateLimited);
    socket.on('banned', handleBanned);
    socket.on('matched', handleMatched);
    socket.on('partner-typing', handlePartnerTyping);
    socket.on('receive-message', handleReceiveMessage);
    socket.on('partner-disconnected', handlePartnerDisconnected);

    return () => {
      if (rateLimitTimerRef.current) clearTimeout(rateLimitTimerRef.current);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      socket.off('connect', handleConnect);
      socket.off('cooldown', handleCooldown);
      socket.off('rate-limited', handleRateLimited);
      socket.off('banned', handleBanned);
      socket.off('matched', handleMatched);
      socket.off('partner-typing', handlePartnerTyping);
      socket.off('receive-message', handleReceiveMessage);
      socket.off('partner-disconnected', handlePartnerDisconnected);
    };
  }, []);

  const findNextChat = useCallback(
    (tag?: InterestTag) => {
      const activeTag = tag || currentTag;
      setCurrentTag(activeTag);
      setCurrentRoomId(null);
      setPartnerSocketId(null);
      setPartnerTag(null);
      setMessages([]);
      setIsPartnerTyping(false);
      setChatStatus('searching');

      const socket = getSharedSocket();
      if (socket.connected) {
        pendingTagRef.current = null;
        socket.emit('join-queue', { tag: activeTag, mode: 'chat' });
      } else {
        pendingTagRef.current = activeTag;
        if (!rateLimitTimerRef.current) {
          socket.connect();
        }
      }
    },
    [currentTag]
  );

  const skipChat = useCallback(() => {
    const socket = getSharedSocket();
    if (socket.connected) {
      socket.emit('skip', { mode: 'chat', roomId: currentRoomId });
    }
    findNextChat(currentTag);
  }, [currentRoomId, currentTag, findNextChat]);

  const leaveChatSession = useCallback(() => {
    pendingTagRef.current = null;
    const socket = getSharedSocket();
    if (socket.connected) {
      socket.emit('leave-session');
    }
    setCurrentRoomId(null);
    setPartnerSocketId(null);
    setPartnerTag(null);
    setMessages([]);
    setIsPartnerTyping(false);
    setChatStatus('idle');
  }, []);

  const notifyTyping = useCallback(
    (isTyping: boolean) => {
      if (!currentRoomId || chatStatus !== 'connected') return;
      const socket = getSharedSocket();
      if (!socket.connected) return;

      const now = Date.now();
      if (isTyping && now - lastTypingEmitRef.current < 1200) {
        return;
      }
      lastTypingEmitRef.current = now;
      socket.emit('typing', { roomId: currentRoomId, isTyping });

      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      if (isTyping) {
        typingTimeoutRef.current = setTimeout(() => {
          if (socket.connected && currentRoomId) {
            socket.emit('typing', { roomId: currentRoomId, isTyping: false });
          }
        }, 2500);
      }
    },
    [currentRoomId, chatStatus]
  );

  const sendChatMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || !currentRoomId || chatStatus !== 'connected') return;

      const socket = getSharedSocket();
      if (!socket.connected) return;

      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      socket.emit('typing', { roomId: currentRoomId, isTyping: false });

      setMessages((prev) => [
        ...prev,
        {
          id: `cmsg_${Date.now()}_${Math.random()}`,
          sender: 'me',
          text: trimmed,
          timestamp: Date.now(),
        },
      ]);

      socket.emit('send-message', {
        roomId: currentRoomId,
        message: trimmed,
      });
    },
    [currentRoomId, chatStatus]
  );

  const reportChatUser = useCallback(
    async (reason: ReportReason, notes?: string) => {
      try {
        await fetch(`${SOCKET_SERVER_URL}/api/report`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: currentRoomId,
            reportedSocketId: partnerSocketId,
            reason,
            notes,
          }),
        });
      } catch (err) {
        console.error('Error submitting report:', err);
      }
      skipChat();
    },
    [currentRoomId, partnerSocketId, skipChat]
  );

  return {
    chatStatus,
    currentTag,
    partnerTag,
    messages,
    isPartnerTyping,
    cooldownSeconds,
    cooldownMessage,
    findNextChat,
    skipChat,
    leaveChatSession,
    sendChatMessage,
    notifyTyping,
    reportChatUser,
  };
}
