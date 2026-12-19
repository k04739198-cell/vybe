'use client';

import React, { useState, useEffect } from 'react';
import AgeGateModal from '@/components/AgeGateModal';
import TermsModal from '@/components/TermsModal';
import ReportModal from '@/components/ReportModal';
import EntryScreen from '@/components/EntryScreen';
import VideoScreen from '@/components/VideoScreen';
import ChatScreen from '@/components/ChatScreen';
import { useWebRTC } from '@/hooks/useWebRTC';
import { useChat } from '@/hooks/useChat';
import { InterestTag, ReportReason, VybeMode } from '@/lib/types';
import { webApplicationSchema, faqPageSchema } from '@/lib/structuredData';
import { initReferralTracking } from '@/lib/referral';

export default function Home() {
  const [isAgeVerified, setIsAgeVerified] = useState(false);
  const [isTermsOpen, setIsTermsOpen] = useState(false);
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [view, setView] = useState<'entry' | 'session'>('entry');
  const [selectedMode, setSelectedMode] = useState<VybeMode>('chat');
  const [selectedTag, setSelectedTag] = useState<InterestTag>('all');

  useEffect(() => {
    initReferralTracking();
    const params = new URLSearchParams(window.location.search);
    const modeParam = params.get('mode')?.toLowerCase();
    if (modeParam === 'chat' || modeParam === 'video') {
      setSelectedMode(modeParam);
    }
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  const {
    status,
    localStream,
    remoteStream,
    isAudioMuted,
    isVideoMuted,
    currentTag,
    partnerTag,
    messages,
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
  } = useWebRTC(selectedMode === 'video');

  const {
    chatStatus,
    currentTag: chatCurrentTag,
    partnerTag: chatPartnerTag,
    messages: chatMessages,
    isPartnerTyping,
    cooldownSeconds: chatCooldownSeconds,
    cooldownMessage: chatCooldownMessage,
    findNextChat,
    skipChat,
    leaveChatSession,
    sendChatMessage,
    notifyTyping,
    reportChatUser,
  } = useChat(selectedMode === 'chat');

  const handleStartVybing = async (tag: InterestTag, mode: VybeMode) => {
    setSelectedMode(mode);
    if (mode === 'chat') {
      setView('session');
      findNextChat(tag);
      return;
    }

    let stream = localStream;
    if (!stream) {
      stream = await initLocalStream();
    }
    setView('session');
    findNextMatch(tag);
  };

  const handleLeaveSession = () => {
    if (selectedMode === 'chat') {
      leaveChatSession();
    } else {
      leaveVideoSession();
    }
    setView('entry');
  };

  const handleSwitchFromChatToVideo = async () => {
    leaveChatSession();
    await handleStartVybing(chatCurrentTag, 'video');
  };

  const handleReportAndSkip = (reason: ReportReason, notes?: string) => {
    if (selectedMode === 'chat') {
      reportChatUser(reason, notes);
    } else {
      reportUser(reason, notes);
    }
    setIsReportOpen(false);
  };

  return (
    <main
      className={`relative w-full bg-[#0B0B0F] text-white ${
        view === 'entry'
          ? 'min-h-[100dvh] overflow-x-hidden'
          : 'h-[100dvh] overflow-hidden'
      }`}
    >
      {/* Schema.org Structured Data (JSON-LD) for SEO */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(webApplicationSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqPageSchema) }}
      />

      {/* 18+ Age Gate Splash Modal */}
      {!isAgeVerified && (
        <AgeGateModal
          onVerified={() => setIsAgeVerified(true)}
          onOpenTerms={() => setIsTermsOpen(true)}
        />
      )}

      {/* Terms & Legal Compliance Modal */}
      <TermsModal isOpen={isTermsOpen} onClose={() => setIsTermsOpen(false)} />

      {/* Safety Report Modal */}
      <ReportModal
        isOpen={isReportOpen}
        onClose={() => setIsReportOpen(false)}
        onReportAndSkip={handleReportAndSkip}
      />

      {/* View Switcher: Entry Screen vs Video Session vs Text Chat Session */}
      {view === 'entry' ? (
        <EntryScreen
          onStart={handleStartVybing}
          selectedTag={selectedTag}
          onSelectTag={setSelectedTag}
          selectedMode={selectedMode}
          onSelectMode={setSelectedMode}
          localStream={localStream}
          onOpenTerms={() => setIsTermsOpen(true)}
          onlineCount={onlineCount}
          onRequestPermissions={initLocalStream}
          permissionDenied={status === 'permission-denied'}
        />
      ) : selectedMode === 'chat' ? (
        <ChatScreen
          chatStatus={chatStatus}
          currentTag={chatCurrentTag}
          partnerTag={chatPartnerTag}
          messages={chatMessages}
          isPartnerTyping={isPartnerTyping}
          cooldownSeconds={chatCooldownSeconds}
          cooldownMessage={chatCooldownMessage}
          onNext={skipChat}
          onSendMessage={sendChatMessage}
          onTyping={notifyTyping}
          onOpenReport={() => setIsReportOpen(true)}
          onLeave={handleLeaveSession}
          onSwitchToVideo={handleSwitchFromChatToVideo}
        />
      ) : (
        <VideoScreen
          status={status}
          localStream={localStream}
          remoteStream={remoteStream}
          isAudioMuted={isAudioMuted}
          isVideoMuted={isVideoMuted}
          currentTag={currentTag}
          partnerTag={partnerTag}
          messages={messages}
          showAdCard={showAdCard}
          currentPreviewClip={currentPreviewClip}
          cooldownSeconds={cooldownSeconds}
          cooldownMessage={cooldownMessage}
          onSkip={skipCurrent}
          onToggleAudio={toggleAudio}
          onToggleVideo={toggleVideo}
          onFlipCamera={flipCamera}
          onOpenReport={() => setIsReportOpen(true)}
          onLeave={handleLeaveSession}
          onSendMessage={sendMessage}
          onDismissAd={dismissAdCard}
          onPreviewFinished={onPreviewFinished}
        />
      )}
    </main>
  );
}
