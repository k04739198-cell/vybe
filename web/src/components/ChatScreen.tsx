'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  Flag,
  X,
  Send,
  SkipForward,
  MessageSquare,
  Video,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';
import { ChatMessage, InterestTag } from '@/lib/types';
import { ChatSessionStatus } from '@/hooks/useChat';

interface ChatScreenProps {
  chatStatus: ChatSessionStatus;
  currentTag: InterestTag;
  partnerTag: string | null;
  messages: ChatMessage[];
  isPartnerTyping: boolean;
  cooldownSeconds?: number;
  cooldownMessage?: string;
  onNext: () => void;
  onSendMessage: (text: string) => void;
  onTyping: (isTyping: boolean) => void;
  onOpenReport: () => void;
  onLeave: () => void;
  onSwitchToVideo: () => void;
}

export default function ChatScreen({
  chatStatus,
  currentTag,
  partnerTag,
  messages,
  isPartnerTyping,
  cooldownSeconds = 0,
  cooldownMessage = 'Slow down — cooldown active',
  onNext,
  onSendMessage,
  onTyping,
  onOpenReport,
  onLeave,
  onSwitchToVideo,
}: ChatScreenProps) {
  const [inputText, setInputText] = useState('');
  const threadRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Auto-scroll only the inner message thread so the outer viewport never shifts
  useEffect(() => {
    const el = threadRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
  }, [messages, isPartnerTyping, chatStatus]);

  // Esc key shortcut on desktop for quick Next stranger
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onNext]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || chatStatus !== 'connected') return;
    onSendMessage(inputText);
    setInputText('');
    inputRef.current?.focus();
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInputText(val);
    onTyping(val.trim().length > 0);
  };

  const statusBadge = (() => {
    if (chatStatus === 'connected') {
      return { dot: 'bg-emerald-400 animate-pulse', label: isPartnerTyping ? 'Typing...' : 'Live Chat' };
    }
    if (chatStatus === 'partner-left') {
      return { dot: 'bg-gray-400', label: 'Ended' };
    }
    return { dot: 'bg-amber-400 animate-pulse', label: 'Matching' };
  })();

  return (
    <div className="relative w-full h-[100dvh] bg-[#0B0B0F] text-white overflow-hidden flex items-center justify-center md:p-4">
      {/* Ambient studio glow on desktop */}
      <div className="hidden md:block absolute -top-24 left-1/4 w-96 h-96 rounded-full bg-violet-600/15 blur-[130px] pointer-events-none" />
      <div className="hidden md:block absolute -bottom-24 right-1/4 w-96 h-96 rounded-full bg-fuchsia-600/10 blur-[130px] pointer-events-none" />

      {/* Centered Chat Frame on Desktop, Fullscreen on Mobile */}
      <div className="relative w-full h-full md:max-w-[540px] md:h-[min(92dvh,820px)] bg-[#101018] md:rounded-3xl md:border md:border-white/10 md:shadow-2xl md:shadow-black/90 flex flex-col overflow-hidden">
        {/* Top Bar */}
        <header className="shrink-0 flex items-center justify-between px-4 py-3.5 border-b border-white/10 bg-[#12121B]/95 backdrop-blur-md">
          <div className="flex items-center space-x-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-violet-600 to-fuchsia-600 shadow-md">
              <span className="text-lg font-black text-white">v</span>
            </div>
            <div className="flex flex-col">
              <div className="flex items-center space-x-2">
                <span className="text-sm font-black tracking-tight text-white">vybe</span>
                <span className="flex items-center space-x-1 px-2 py-0.5 rounded-full bg-black/50 border border-white/10 text-[10px]">
                  <span className={`h-1.5 w-1.5 rounded-full ${statusBadge.dot}`} />
                  <span className="text-gray-300 font-medium">{statusBadge.label}</span>
                </span>
              </div>
              <span className="text-[10px] text-violet-300 font-semibold">
                #{(partnerTag || currentTag) === 'all' ? 'text-chat' : partnerTag || currentTag}
              </span>
            </div>
          </div>

          <div className="flex items-center space-x-1.5">
            <button
              type="button"
              onClick={onSwitchToVideo}
              title="Switch to Live Video"
              className="flex items-center space-x-1 px-2.5 py-1.5 rounded-full bg-violet-600/20 hover:bg-violet-600/35 border border-violet-500/30 text-violet-200 text-xs font-semibold transition-all active:scale-95"
            >
              <Video className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Video</span>
            </button>
            <button
              type="button"
              onClick={onOpenReport}
              className="flex items-center space-x-1 px-2.5 py-1.5 rounded-full bg-red-950/40 hover:bg-red-900/60 border border-red-500/30 text-red-300 text-xs font-semibold transition-all active:scale-95"
            >
              <Flag className="h-3.5 w-3.5 fill-red-400/30" />
              <span>Report</span>
            </button>
            <button
              type="button"
              onClick={onLeave}
              aria-label="Leave Chat"
              className="p-2 rounded-full bg-white/5 hover:bg-white/15 text-gray-300 hover:text-white border border-white/10 transition-all active:scale-95"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Rate-limit / Cooldown Banner */}
        {cooldownSeconds > 0 && (
          <div className="mx-4 mt-3 px-4 py-2 rounded-xl bg-amber-500/95 text-black font-bold text-xs shadow-lg text-center">
            ⚠️ {cooldownMessage}: {cooldownSeconds}s
          </div>
        )}

        {/* Scrollable Chat Thread (Normal vertical scroll — no swipe-to-skip conflicts) */}
        <div ref={threadRef} className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 space-y-3">
          {chatStatus === 'searching' ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6">
              <div className="relative mb-5">
                <div className="absolute -inset-4 rounded-full bg-violet-600/20 blur-2xl animate-pulse" />
                <div className="relative h-20 w-20 rounded-full bg-gradient-to-tr from-violet-600 to-fuchsia-600 flex items-center justify-center shadow-xl shadow-violet-600/30 border border-white/10">
                  <MessageSquare className="h-9 w-9 text-white animate-pulse" />
                </div>
              </div>
              <h2 className="text-xl font-black text-white tracking-tight">
                Finding someone to chat with...
              </h2>
              <p className="mt-1.5 text-xs text-gray-400 max-w-xs">
                {currentTag !== 'all'
                  ? `Matching #${currentTag} text chat in South Asia`
                  : 'Anonymous 1-on-1 text chat • No camera required'}
              </p>
            </div>
          ) : (
            <>
              {/* Connection Banner */}
              <div className="flex justify-center my-1">
                <div className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-full bg-white/5 border border-white/10 text-[11px] text-gray-300">
                  <Sparkles className="h-3 w-3 text-violet-400" />
                  <span>You&apos;re chatting with a stranger — say hey!</span>
                </div>
              </div>

              {/* Safety Reminder on empty thread */}
              {messages.length === 0 && chatStatus === 'connected' && (
                <div className="flex justify-center">
                  <span className="inline-flex items-center space-x-1 text-[10px] text-gray-500">
                    <ShieldCheck className="h-3 w-3 text-emerald-500/80" />
                    <span>18+ Safe Chat · Use Next anytime to meet someone new</span>
                  </span>
                </div>
              )}

              {/* Chat Bubbles */}
              {messages.map((msg) => {
                const isMe = msg.sender === 'me';
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isMe ? 'justify-end' : 'justify-start'} animate-in fade-in slide-in-from-bottom-1 duration-200`}
                  >
                    <div
                      className={`max-w-[82%] px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed break-words shadow-sm ${
                        isMe
                          ? 'bg-gradient-to-tr from-violet-600 to-fuchsia-600 text-white rounded-br-sm'
                          : 'bg-[#1A1A28] text-gray-100 border border-white/10 rounded-bl-sm'
                      }`}
                    >
                      <span
                        className={`block text-[10px] font-bold mb-0.5 ${
                          isMe ? 'text-white/70' : 'text-violet-300/80'
                        }`}
                      >
                        {isMe ? 'You' : 'Stranger'}
                      </span>
                      <p>{msg.text}</p>
                    </div>
                  </div>
                );
              })}

              {/* Typing Indicator */}
              {isPartnerTyping && chatStatus === 'connected' && (
                <div className="flex justify-start animate-in fade-in duration-150">
                  <div className="px-4 py-2.5 rounded-2xl rounded-bl-sm bg-[#1A1A28] border border-white/10 flex items-center space-x-1.5">
                    <span className="text-[11px] text-gray-400 mr-1">Stranger is typing</span>
                    <span className="h-1.5 w-1.5 rounded-full bg-violet-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="h-1.5 w-1.5 rounded-full bg-violet-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                    <span className="h-1.5 w-1.5 rounded-full bg-violet-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                  </div>
                </div>
              )}

              {/* Disconnected Notice */}
              {chatStatus === 'partner-left' && (
                <div className="pt-3 flex flex-col items-center space-y-2.5 text-center">
                  <span className="px-3 py-1 rounded-full bg-white/5 border border-white/10 text-xs text-gray-400">
                    Stranger left the chat
                  </span>
                  <button
                    type="button"
                    onClick={onNext}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:opacity-95 text-white text-xs font-bold shadow-lg shadow-violet-600/30 flex items-center space-x-1.5 transition-all active:scale-95"
                  >
                    <SkipForward className="h-4 w-4" />
                    <span>Find Next Stranger</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Bottom Input + Dedicated Next Button (No swipe gesture conflicts) */}
        <div className="shrink-0 p-3 md:p-4 border-t border-white/10 bg-[#12121B]/95 backdrop-blur-md">
          <form onSubmit={handleSubmit} className="flex items-center space-x-2">
            <button
              type="button"
              onClick={onNext}
              className="shrink-0 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold flex items-center space-x-1.5 transition-all active:scale-95"
              title="Next stranger (Esc)"
            >
              <SkipForward className="h-4 w-4 text-violet-300" />
              <span>Next</span>
            </button>

            <input
              ref={inputRef}
              type="text"
              value={inputText}
              onChange={handleInputChange}
              disabled={chatStatus !== 'connected'}
              placeholder={
                chatStatus === 'connected'
                  ? 'Type a message...'
                  : chatStatus === 'searching'
                  ? 'Connecting...'
                  : 'Tap Next to chat again'
              }
              maxLength={500}
              className="flex-1 min-w-0 px-4 py-2.5 rounded-xl bg-black/50 border border-white/15 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-violet-500/70 disabled:opacity-50"
            />

            <button
              type="submit"
              disabled={!inputText.trim() || chatStatus !== 'connected'}
              aria-label="Send message"
              className="shrink-0 p-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-30 text-white transition-all shadow-md shadow-violet-600/30 active:scale-95"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
          <p className="hidden md:block mt-1.5 text-center text-[10px] text-gray-500">
            Press <kbd className="px-1 py-0.5 rounded bg-white/10 text-gray-300 font-mono">Esc</kbd> for Next · Scroll freely to read messages
          </p>
        </div>
      </div>
    </div>
  );
}
