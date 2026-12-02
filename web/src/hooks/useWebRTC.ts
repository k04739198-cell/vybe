'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Socket } from 'socket.io-client';
import { ConnectionStatus, ChatMessage, InterestTag, ReportReason } from '@/lib/types';
import { getSharedSocket, SOCKET_SERVER_URL } from '@/lib/socket';

// Free high-reliability Google STUN servers
const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ],
};

export function useWebRTC(isActive: boolean = true) {
  const [status, setStatus] = useState<ConnectionStatus>('idle');
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const [isVideoMuted, setIsVideoMuted] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [currentTag, setCurrentTag] = useState<InterestTag>('all');
  const [partnerTag, setPartnerTag] = useState<string | null>(null);
  const [currentRoomId, setCurrentRoomId] = useState<string | null>(null);
  const [partnerSocketId, setPartnerSocketId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [skipCount, setSkipCount] = useState(0);
  const [showAdCard, setShowAdCard] = useState(false);
  const [onlineCount, setOnlineCount] = useState<number>(1420);
  const [currentPreviewClip, setCurrentPreviewClip] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [cooldownMessage, setCooldownMessage] = useState('Slow down — cooldown active');

  const socketRef = useRef<Socket | null>(null);
  const peerConnRef = useRef<RTCPeerConnection | null>(null);
  const iceServersRef = useRef<RTCConfiguration>(ICE_SERVERS);
  const localStreamRef = useRef<MediaStream | null>(null);
  const matchTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const rateLimitTimerRef = useRef<NodeJS.Timeout | null>(null);
  const pendingJoinTagRef = useRef<InterestTag | null>(null);
  const findNextMatchRef = useRef<((tag?: InterestTag) => void) | null>(null);
  const isActiveRef = useRef<boolean>(isActive);

  useEffect(() => {
    isActiveRef.current = isActive;
  }, [isActive]);

  // Sync ref with state
  useEffect(() => {
    localStreamRef.current = localStream;
  }, [localStream]);

  // Fetch secure dynamic ICE servers from backend on initialization
  useEffect(() => {
    fetch(`${SOCKET_SERVER_URL}/api/webrtc/ice-servers`)
      .then((res) => res.json())
      .then((data) => {
        if (data.iceServers && Array.isArray(data.iceServers)) {
          iceServersRef.current = { iceServers: data.iceServers };
        }
      })
      .catch((err) => {
        console.warn('Using default STUN configuration:', err.message);
      });
  }, []);

  // Cooldown countdown timer
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  // Clean up WebRTC peer connection
  const closePeerConnection = useCallback(() => {
    if (peerConnRef.current) {
      peerConnRef.current.ontrack = null;
      peerConnRef.current.onicecandidate = null;
      peerConnRef.current.close();
      peerConnRef.current = null;
    }
    setRemoteStream(null);
    setCurrentRoomId(null);
    setPartnerSocketId(null);
    setPartnerTag(null);
    setMessages([]);
  }, []);

  // Request Camera & Mic
  const initLocalStream = useCallback(async () => {
    try {
      setStatus('requesting-permission');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
        },
      });

      setLocalStream(stream);
      localStreamRef.current = stream;
      setStatus('idle');
      return stream;
    } catch (err) {
      console.error('Failed to get user media:', err);
      setStatus('permission-denied');
      return null;
    }
  }, []);

  // Initialize Socket.io connection (autoConnect: false so browsing / doesn't burn session quota)
  useEffect(() => {
    const socket = getSharedSocket();
    socketRef.current = socket;

    const handleConnect = () => {
      if (!isActiveRef.current) return;
      if (rateLimitTimerRef.current) {
        clearTimeout(rateLimitTimerRef.current);
        rateLimitTimerRef.current = null;
      }
      setCooldownSeconds(0);
      if (pendingJoinTagRef.current) {
        const queuedTag = pendingJoinTagRef.current;
        pendingJoinTagRef.current = null;
        socket.emit('join-queue', { tag: queuedTag });
      }
    };

    const handleQueueStatus = () => {
      // Handled via UI state transitions
    };

    // Anti-bot skip cooldown notice
    const handleCooldown = ({ remainingSeconds, message }: { remainingSeconds: number; message?: string }) => {
      if (!isActiveRef.current) return;
      setCooldownMessage(message || 'Slow down — cooldown active');
      setCooldownSeconds(remainingSeconds);
    };

    // Rate limit notice — show countdown and auto-reconnect cleanly
    const handleRateLimited = (data: { reason?: string; retryAfter?: number }) => {
      if (!isActiveRef.current) return;
      const waitSecs = Math.max(1, data.retryAfter || 30);
      setCooldownMessage('Reconnecting safely in');
      setCooldownSeconds(waitSecs);
      if (rateLimitTimerRef.current) {
        clearTimeout(rateLimitTimerRef.current);
      }
      rateLimitTimerRef.current = setTimeout(() => {
        rateLimitTimerRef.current = null;
        if (socketRef.current && !socketRef.current.connected) {
          socketRef.current.connect();
        }
      }, (waitSecs + 1) * 1000);
    };

    // Banned notice
    const handleBanned = (data: { reason: string }) => {
      if (!isActiveRef.current) return;
      alert(`Access Restricted: ${data.reason}`);
      setStatus('disconnected');
    };

    // Server triggers preview placement with specific randomized clip
    const handleStreamPreview = ({ clipUrl }: { clipUrl: string; swipeCount?: number; count?: number }) => {
      if (!isActiveRef.current) return;
      if (matchTimeoutRef.current) {
        clearTimeout(matchTimeoutRef.current);
        matchTimeoutRef.current = null;
      }
      setCurrentPreviewClip(clipUrl);
      setStatus('preview');
    };

    // Server informs client to remain waiting in queue (e.g. Swipes 2-10, Power user 41+)
    const handleQueueWaiting = (data: unknown) => {
      if (!isActiveRef.current) return;
      console.log('Server indicated queue waiting mode:', data);
      if (matchTimeoutRef.current) {
        clearTimeout(matchTimeoutRef.current);
        matchTimeoutRef.current = null;
      }
      setStatus('waiting-in-queue');
    };

    // Fallback: when server indicates queue is empty
    const handleQueueEmpty = () => {
      if (!isActiveRef.current) return;
      if (matchTimeoutRef.current) {
        clearTimeout(matchTimeoutRef.current);
        matchTimeoutRef.current = null;
      }
      setStatus('preview');
    };

    // Partner matched
    const handleMatched = async ({ roomId, initiator, partnerId, partnerTag: pTag, mode }: { roomId: string; initiator: boolean; partnerId: string; partnerTag: string | null; mode?: string }) => {
      if (!isActiveRef.current || mode === 'chat') return;
      console.log(`Matched in room ${roomId}. Initiator: ${initiator}`);
      if (matchTimeoutRef.current) {
        clearTimeout(matchTimeoutRef.current);
        matchTimeoutRef.current = null;
      }

      setCurrentRoomId(roomId);
      setPartnerSocketId(partnerId);
      setPartnerTag(pTag);
      setStatus('connecting');

      // Create RTCPeerConnection with dynamic or STUN ICE servers
      const pc = new RTCPeerConnection(iceServersRef.current || ICE_SERVERS);
      peerConnRef.current = pc;

      // Add local stream tracks to PC
      const activeStream = localStreamRef.current;
      if (activeStream) {
        activeStream.getTracks().forEach((track) => {
          pc.addTrack(track, activeStream);
        });
      }

      // Handle remote incoming track
      pc.ontrack = (event) => {
        console.log('Received remote stream track:', event.streams[0]);
        if (event.streams && event.streams[0]) {
          setRemoteStream(event.streams[0]);
          setStatus('connected');
        }
      };

      // Handle ICE candidates
      pc.onicecandidate = (event) => {
        if (event.candidate && socketRef.current) {
          socketRef.current.emit('signal', {
            roomId,
            to: partnerId,
            signalData: { type: 'candidate', candidate: event.candidate },
          });
        }
      };

      // If initiator, generate WebRTC offer
      if (initiator) {
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.emit('signal', {
            roomId,
            to: partnerId,
            signalData: { type: 'offer', sdp: offer },
          });
        } catch (err) {
          console.error('Error creating offer:', err);
        }
      }
    };

    // Handle signalling payload
    const handleSignal = async ({ from, roomId, signalData }: { from: string; roomId: string; signalData: { type: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit } }) => {
      if (!isActiveRef.current) return;
      const pc = peerConnRef.current;
      if (!pc) return;

      try {
        if (signalData.type === 'offer' && signalData.sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(signalData.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          socket.emit('signal', {
            roomId,
            to: from,
            signalData: { type: 'answer', sdp: answer },
          });
        } else if (signalData.type === 'answer' && signalData.sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(signalData.sdp));
        } else if (signalData.type === 'candidate' && signalData.candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(signalData.candidate));
        }
      } catch (err) {
        console.error('Error handling signalling data:', err);
      }
    };

    // Partner skipped or disconnected
    const handlePartnerDisconnected = () => {
      if (!isActiveRef.current) return;
      console.log('Partner disconnected, finding next...');
      closePeerConnection();
      findNextMatchRef.current?.();
    };

    // Text messages
    const handleReceiveMessage = ({ text, timestamp }: { text: string; timestamp: number }) => {
      if (!isActiveRef.current) return;
      setMessages((prev) => [
        ...prev,
        {
          id: `msg_${Date.now()}_${Math.random()}`,
          sender: 'stranger',
          text,
          timestamp,
        },
      ]);
    };

    socket.on('connect', handleConnect);
    socket.on('queue-status', handleQueueStatus);
    socket.on('cooldown', handleCooldown);
    socket.on('rate-limited', handleRateLimited);
    socket.on('banned', handleBanned);
    socket.on('stream-preview', handleStreamPreview);
    socket.on('queue-waiting', handleQueueWaiting);
    socket.on('queue-empty', handleQueueEmpty);
    socket.on('matched', handleMatched);
    socket.on('signal', handleSignal);
    socket.on('partner-disconnected', handlePartnerDisconnected);
    socket.on('receive-message', handleReceiveMessage);

    // Fetch public stats
    const fetchStats = async () => {
      try {
        const res = await fetch(`${SOCKET_SERVER_URL}/api/stats`);
        if (res.ok) {
          const data = await res.json();
          if (data.onlineUsers) setOnlineCount(data.onlineUsers);
        }
      } catch {
        // Fallback gracefully
      }
    };
    fetchStats();
    const statsInterval = setInterval(fetchStats, 15000);

    return () => {
      clearInterval(statsInterval);
      if (matchTimeoutRef.current) clearTimeout(matchTimeoutRef.current);
      if (rateLimitTimerRef.current) clearTimeout(rateLimitTimerRef.current);
      socket.off('connect', handleConnect);
      socket.off('queue-status', handleQueueStatus);
      socket.off('cooldown', handleCooldown);
      socket.off('rate-limited', handleRateLimited);
      socket.off('banned', handleBanned);
      socket.off('stream-preview', handleStreamPreview);
      socket.off('queue-waiting', handleQueueWaiting);
      socket.off('queue-empty', handleQueueEmpty);
      socket.off('matched', handleMatched);
      socket.off('signal', handleSignal);
      socket.off('partner-disconnected', handlePartnerDisconnected);
      socket.off('receive-message', handleReceiveMessage);
    };
  }, [closePeerConnection]);

  // Find next match
  const findNextMatch = useCallback(
    (tag?: InterestTag, isUserSkip: boolean = false) => {
      closePeerConnection();
      const activeTag = tag || currentTag;
      setCurrentTag(activeTag);

      // Only increment skip counter if user explicitly skipped (not automatic preview transition)
      if (isUserSkip) {
        setSkipCount((prev) => {
          const newCount = prev + 1;
          if (newCount > 0 && newCount % 5 === 0) {
            setShowAdCard(true);
          }
          return newCount;
        });
      }

      setStatus('waiting-in-queue');

      if (socketRef.current) {
        if (socketRef.current.connected) {
          pendingJoinTagRef.current = null;
          socketRef.current.emit('join-queue', { tag: activeTag });
        } else {
          pendingJoinTagRef.current = activeTag;
          if (!rateLimitTimerRef.current) {
            socketRef.current.connect();
          }
        }
      }

      if (matchTimeoutRef.current) {
        clearTimeout(matchTimeoutRef.current);
        matchTimeoutRef.current = null;
      }
    },
    [closePeerConnection, currentTag]
  );

  useEffect(() => {
    findNextMatchRef.current = findNextMatch;
  }, [findNextMatch]);

  // Skip current session
  const skipCurrent = useCallback(() => {
    if (socketRef.current && socketRef.current.connected) {
      socketRef.current.emit('skip', { roomId: currentRoomId });
    }
    closePeerConnection();
    findNextMatch(undefined, true);
  }, [closePeerConnection, currentRoomId, findNextMatch]);

  // Send quick chat text message
  const sendMessage = useCallback(
    (text: string) => {
      if (!text.trim() || !currentRoomId || !socketRef.current) return;

      const newMsg: ChatMessage = {
        id: `msg_${Date.now()}`,
        sender: 'me',
        text: text.trim(),
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, newMsg]);

      socketRef.current.emit('send-message', {
        roomId: currentRoomId,
        message: text.trim(),
      });
    },
    [currentRoomId]
  );

  // Toggle Mute Audio
  const toggleAudio = useCallback(() => {
    if (localStreamRef.current) {
      const audioTracks = localStreamRef.current.getAudioTracks();
      if (audioTracks.length > 0) {
        const newEnabled = !audioTracks[0].enabled;
        audioTracks.forEach((t) => (t.enabled = newEnabled));
        setIsAudioMuted(!newEnabled);
      }
    }
  }, []);

  // Toggle Video
  const toggleVideo = useCallback(() => {
    if (localStreamRef.current) {
      const videoTracks = localStreamRef.current.getVideoTracks();
      if (videoTracks.length > 0) {
        const newEnabled = !videoTracks[0].enabled;
        videoTracks.forEach((t) => (t.enabled = newEnabled));
        setIsVideoMuted(!newEnabled);
      }
    }
  }, []);

  // Flip Camera (Front / Back on mobile)
  const flipCamera = useCallback(async () => {
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextMode },
        audio: true,
      });

      // Replace tracks in existing peer connection
      const newVideoTrack = newStream.getVideoTracks()[0];
      if (peerConnRef.current && newVideoTrack) {
        const sender = peerConnRef.current
          .getSenders()
          .find((s) => s.track && s.track.kind === 'video');
        if (sender) {
          sender.replaceTrack(newVideoTrack);
        }
      }

      // Stop old tracks
      if (localStreamRef.current) {
        localStreamRef.current.getVideoTracks().forEach((t) => t.stop());
      }

      setLocalStream(newStream);
      setFacingMode(nextMode);
    } catch (err) {
      console.warn('Camera flip not supported or available:', err);
    }
  }, [facingMode]);

  // Report user
  const reportUser = useCallback(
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
      skipCurrent();
    },
    [currentRoomId, partnerSocketId, skipCurrent]
  );

  const leaveVideoSession = useCallback(() => {
    pendingJoinTagRef.current = null;
    if (socketRef.current && socketRef.current.connected) {
      socketRef.current.emit('leave-session');
    }
    closePeerConnection();
    setStatus('idle');
  }, [closePeerConnection]);

  const dismissAdCard = useCallback(() => {
    setShowAdCard(false);
  }, []);

  const onPreviewFinished = useCallback(() => {
    findNextMatch(currentTag);
  }, [findNextMatch, currentTag]);

  return {
    status,
    localStream,
    remoteStream,
    isAudioMuted,
    isVideoMuted,
    facingMode,
    currentTag,
    partnerTag,
    messages,
    skipCount,
    showAdCard,
    onlineCount,
    currentPreviewClip,
    cooldownSeconds,
    cooldownMessage,
    initLocalStream,
    findNextMatch,
    skipCurrent,
    leaveVideoSession,
    sendMessage,
    toggleAudio,
    toggleVideo,
    flipCamera,
    reportUser,
    dismissAdCard,
    onPreviewFinished,
  };
}
