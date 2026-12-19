import type { SeoFaqItem } from './structuredData';

export const APP_BASE_URL = (
  process.env.NEXT_PUBLIC_APP_URL || 'https://vybe-two-gamma.vercel.app'
).replace(/\/+$/, '');

export interface SeoHighlight {
  title: string;
  body: string;
}

export interface SeoSection {
  heading: string;
  paragraphs: string[];
}

export interface SeoLandingConfig {
  slug: string;
  navLabel: string;
  badge: string;
  metaTitle: string;
  metaDescription: string;
  h1: string;
  lead: string;
  ctaLabel: string;
  ctaHref: string;
  secondaryLabel: string;
  highlights: SeoHighlight[];
  sections: SeoSection[];
  faqs: SeoFaqItem[];
}

export const SEO_LANDING_PAGES: SeoLandingConfig[] = [
  {
    slug: 'omegle-alternative',
    navLabel: 'Omegle Alternative',
    badge: 'Modern Successor to Omegle',
    metaTitle: 'Best Omegle Alternative (2026) — Free Video & Text Chat | Vybe',
    metaDescription:
      'Looking for an Omegle alternative after the shutdown? Vybe gives you fast 1-on-1 video and text chat with strangers—free, browser-based, and no login required.',
    h1: 'A Faster, Cleaner Omegle Alternative Built for Today',
    lead: 'When Omegle shut down, people lost the simplest way to jump into a spontaneous conversation with someone new. Vybe brings back that exact instant energy—upgraded with mobile-first design, modern safety guardrails, and zero sign-up friction.',
    ctaLabel: 'Start Chatting Now',
    ctaHref: '/?ref=seo_omegle',
    secondaryLabel: 'Explore All Modes',
    highlights: [
      {
        title: 'Instant Skip & Rematch',
        body: 'Move on from awkward matches in a split second using a swipe-up gesture on video or a dedicated Next button in text chat.',
      },
      {
        title: 'Video & Text Under One Roof',
        body: 'Keep the classic choice alive: go face-to-face over live WebRTC video or stay low-key in camera-free text rooms.',
      },
      {
        title: 'Built-In Moderation Layer',
        body: 'Unlike legacy sites overrun with spam, Vybe applies IP rate limiting, rapid-skip cooldowns, 1-tap reporting, and an 18+ safety gate.',
      },
    ],
    sections: [
      {
        heading: 'Why Old Random Chat Sites Felt Broken',
        paragraphs: [
          'Most older Omegle clones were designed for desktop browsers a decade ago. They load heavy ad overlays, break on mobile portrait screens, and force users through endless CAPTCHA loops just to say hello.',
          'Vybe is engineered specifically for modern phones and laptops. Pages stay lightweight, controls sit comfortably within thumb reach, and matching happens directly over WebSockets without forcing you to install an app.',
        ],
      },
      {
        heading: 'Match by Interest Tags Instead of Pure Luck',
        paragraphs: [
          'Want to talk about music, gaming, late-night thoughts, or regional vibes? Pick an optional interest chip before entering the queue so Vybe prioritizes someone who shares your mood before broadening the match pool.',
        ],
      },
    ],
    faqs: [
      {
        question: 'How is Vybe different from Omegle?',
        answer:
          'Vybe runs natively in mobile and desktop browsers with encrypted peer-to-peer WebRTC video, a modern Reels-style swipe experience, dedicated camera-free text chat, interest filtering, and active anti-spam rate limiting.',
      },
      {
        question: 'Do I have to pay to replace Omegle with Vybe?',
        answer:
          'No. Vybe is free to start for both 1-on-1 text chat and live random video calls with no subscription wall or credit card prompt.',
      },
      {
        question: 'Does Vybe store my live video streams?',
        answer:
          'No. Live video travels directly between peers using WebRTC encryption. Vybe does not record or archive your video calls on backend storage.',
      },
      {
        question: 'Can I use Vybe on Android and iPhone browsers?',
        answer:
          'Yes. Vybe works smoothly on Chrome, Safari, and other modern mobile browsers without downloading an APK or visiting an app store.',
      },
      {
        question: 'What happens if someone breaks the rules?',
        answer:
          'Tap the Report button anytime to disconnect immediately and flag the session. Repeat offenders receive automatic IP-level bans based on salted SHA-256 hashes.',
      },
    ],
  },
  {
    slug: 'random-text-chat',
    navLabel: 'Random Text Chat',
    badge: 'No Camera · Instant Typing',
    metaTitle: 'Random Text Chat Online — Talk to Strangers Without Camera | Vybe',
    metaDescription:
      'Start anonymous random text chat in seconds with no camera or microphone required. Meet new people 1-on-1 on mobile or desktop with Vybe.',
    h1: 'Instant Random Text Chat With Strangers—No Camera Needed',
    lead: 'Sometimes you just want to type, vent, joke around, or meet someone new without turning on your webcam or fixing your lighting. Vybe’s dedicated Text Chat mode drops you straight into a clean 1-on-1 message thread.',
    ctaLabel: 'Start Text Chat',
    ctaHref: '/?ref=seo_text&mode=chat',
    secondaryLabel: 'Try Video Mode Instead',
    highlights: [
      {
        title: 'Zero Camera or Mic Prompts',
        body: 'Launch directly into text conversations without granting browser media permissions—ideal for public transit, late nights, or low-bandwidth connections.',
      },
      {
        title: 'Real-Time Typing Indicators',
        body: 'See when your match is actively replying so conversations flow naturally instead of feeling like a slow message board.',
      },
      {
        title: 'Clean Next Button Navigation',
        body: 'Scroll freely through earlier messages without accidentally triggering a swipe-to-skip, then tap Next whenever you are ready for someone new.',
      },
    ],
    sections: [
      {
        heading: 'Designed for Low-Key Late-Night Conversations',
        paragraphs: [
          'Text-only chat strips away the pressure of being on screen. You can think for a second before hitting send, jump into casual icebreakers, and keep things effortless on any device—even older phones or weak 4G networks.',
          'Because text uses a fraction of the data required by live video, sessions feel instantaneous and drain far less battery.',
        ],
      },
      {
        heading: 'Switch to Live Video Whenever You Click',
        paragraphs: [
          'If you ever change your mind mid-session, a single Video button in the top bar moves you over to live camera matching without leaving Vybe or resetting your vibe tag.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Can I use random text chat without allowing camera access?',
        answer:
          'Yes. Selecting Text Chat never requests your camera or microphone. Everything runs purely as a lightweight 1-on-1 text session.',
      },
      {
        question: 'How fast does matching happen in Text Chat?',
        answer:
          'Opening Text Chat places you directly into the live matching queue immediately so you can start exchanging messages within seconds.',
      },
      {
        question: 'Does scrolling up skip my current chat partner?',
        answer:
          'No. Text Chat scrolls normally inside the message thread. To leave and meet someone new, simply press the dedicated Next button (or Escape on desktop).',
      },
      {
        question: 'Is there a character limit or chat history saved?',
        answer:
          'Messages are ephemeral and meant for live conversation. Once a session ends or you hit Next, the thread clears automatically on screen.',
      },
    ],
  },
  {
    slug: 'talk-to-strangers-india',
    navLabel: 'Talk to Strangers India',
    badge: 'Built for South Asia',
    metaTitle: 'Talk to Strangers India — Free Online Video & Text Chat | Vybe',
    metaDescription:
      'Meet and talk to strangers across India and South Asia via instant live video or anonymous text chat. Fast mobile-first experience on Vybe with no login.',
    h1: 'Talk to Strangers Across India—Fast, Anonymous & Mobile-First',
    lead: 'Most global random chat apps pair you with people ten time zones away who do not share your language or humor. Vybe is tuned specifically for South Asian audiences—India, Pakistan, Bangladesh, Sri Lanka, and Nepal.',
    ctaLabel: 'Start Meeting People',
    ctaHref: '/?ref=seo_india',
    secondaryLabel: 'Go Back to Vybe Home',
    highlights: [
      {
        title: 'Tuned for Indian Peak Hours',
        body: 'Low-latency routing keeps connections snappy whether you are on Jio 5G, Airtel 4G, or home broadband in Delhi, Mumbai, Bengaluru, or tier-2 cities.',
      },
      {
        title: 'English, Hindi & Hinglish Friendly',
        body: 'Use the Desi vibe tag alongside general rooms to jump straight into familiar late-night banter, music talk, and college-hour chats.',
      },
      {
        title: 'Lightweight on Mobile Data',
        body: 'Text Chat uses minimal kilobytes per conversation, and Video Chat uses adaptive WebRTC streams so calls stay clear even when signal strength dips.',
      },
    ],
    sections: [
      {
        heading: 'Built Around How South Asia Actually Chats',
        paragraphs: [
          'From hostel late-night boredom to unwinding after work, people want an app that opens instantly in Chrome on an Android phone without asking for a phone number or OTP.',
          'Vybe skips account walls completely. Pick a vibe chip, choose Text or Video, confirm you are 18+, and you are in.',
        ],
      },
      {
        heading: 'Respectful, 18+ Moderated Environment',
        paragraphs: [
          'Safety reporting is built right into the top bar of every screen. Any report of abuse or underage safety triggers instant disconnection and automated moderation checks, including compliance escalation pipelines.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Is Vybe free to use in India?',
        answer:
          'Yes. Vybe is completely free in India and across South Asia for both anonymous text chat and live peer-to-peer video calls.',
      },
      {
        question: 'Does Vybe ask for my Indian phone number or OTP?',
        answer:
          'Never. There is no phone verification, email registration, or social login required to talk to strangers on Vybe.',
      },
      {
        question: 'Does it work well on 4G mobile data?',
        answer:
          'Yes. Text Chat works effortlessly on slow connections, and live video uses WebRTC with dynamic STUN/TURN fallback to maintain stability across mobile carrier NATs.',
      },
      {
        question: 'Can I chat in Hinglish or regional styles?',
        answer:
          'Absolutely. You can select the Desi interest tag or jump straight into open rooms to chat comfortably in English, Hindi, Hinglish, or your preferred mix.',
      },
    ],
  },
  {
    slug: 'video-chat-without-login',
    navLabel: 'Video Chat Without Login',
    badge: 'Live WebRTC · Zero Accounts',
    metaTitle: 'Random Video Chat Without Login — Instant 1-on-1 Cam | Vybe',
    metaDescription:
      'Jump into 1-on-1 random video chat without login or signup. Encrypted peer-to-peer WebRTC cam chat with mute, camera flip, and instant swipe skip on Vybe.',
    h1: 'Live Random Video Chat Without Login or App Downloads',
    lead: 'Tired of apps forcing Google Sign-In, profile photos, and bio forms before you can even start a call? Vybe launches straight into encrypted 1-on-1 WebRTC video directly inside your browser.',
    ctaLabel: 'Start Video Chat',
    ctaHref: '/?ref=seo_video&mode=video',
    secondaryLabel: 'Prefer Text Without Camera?',
    highlights: [
      {
        title: 'Direct Peer-to-Peer WebRTC',
        body: 'Video and audio stream directly between you and your match using encrypted WebRTC channels—never written to disk on our servers.',
      },
      {
        title: 'Essential Live Controls',
        body: 'Toggle mic mute, pause your camera, or flip between front and rear lenses on mobile with single-tap overlay buttons.',
      },
      {
        title: 'Swipe-Up Discovery',
        body: 'Built like a familiar short-video feed: when you are ready for the next conversation, swipe up or press Escape on desktop.',
      },
    ],
    sections: [
      {
        heading: 'No Profiles, No Followers, No Waiting Room',
        paragraphs: [
          'Live video feels best when it is spontaneous. By removing login screens, password resets, and public usernames, Vybe keeps the focus on real-time face-to-face moments instead of curating a social feed.',
          'Just allow camera and microphone access when prompted by your browser, pick an optional topic tag, and start matching.',
        ],
      },
      {
        heading: 'Reliable Connections Across Mobile Networks',
        paragraphs: [
          'Carrier-grade NAT firewalls often break basic peer-to-peer video demos on 4G and 5G networks. Vybe fetches short-lived dynamic ICE/TURN credentials from the backend at call setup so matches connect smoothly across Wi-Fi and cellular data alike.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Do I need to create an account for video chat?',
        answer:
          'No. There is zero signup or login flow. Open Vybe, approve browser camera/mic permissions, and connect directly into a 1-on-1 call.',
      },
      {
        question: 'Are my live video calls recorded or saved?',
        answer:
          'No. Video streams are routed peer-to-peer over WebRTC. Vybe does not record calls or store your video footage.',
      },
      {
        question: 'Can I mute my mic or turn off video mid-call?',
        answer:
          'Yes. Dedicated controls let you mute audio, pause video, or flip between front and rear cameras without disconnecting the session.',
      },
      {
        question: 'What if my camera permission is blocked?',
        answer:
          'You can re-enable camera access in your browser site settings anytime—or switch directly to Text Chat mode, which requires zero camera or mic permissions.',
      },
    ],
  },
  {
    slug: 'anonymous-chat-no-signup',
    navLabel: 'Anonymous Chat No Signup',
    badge: 'Zero PII · Private by Design',
    metaTitle: 'Anonymous Chat With No Signup — Free Private Stranger Chat | Vybe',
    metaDescription:
      'Enjoy anonymous chat with no signup, no email, and no personal data collected. Start private 1-on-1 text or video conversations on Vybe immediately.',
    h1: 'Anonymous Chat With No Signup, No Email, and No Trail',
    lead: 'Meeting someone new online should not cost your personal identity. Vybe is built without accounts, phone numbers, real names, or permanent chat profiles—so you can speak freely and log off cleanly.',
    ctaLabel: 'Start Anonymous Chat',
    ctaHref: '/?ref=seo_anon',
    secondaryLabel: 'Read Our Privacy Policy',
    highlights: [
      {
        title: 'Zero Personal Details Collected',
        body: 'No email addresses, passwords, phone numbers, or social account links are ever requested when starting a chat.',
      },
      {
        title: 'Hashed IP Safety Protection',
        body: 'To block spammers and abusive repeat offenders without storing raw IPs, moderation records use one-way salted SHA-256 hashes.',
      },
      {
        title: 'Ephemeral Session Design',
        body: 'Your conversations are live-only. Once you tap Next or close the tab, your temporary session disconnects and clears automatically.',
      },
    ],
    sections: [
      {
        heading: 'Real Anonymity Without Sacrificing Safety',
        paragraphs: [
          'True privacy means you do not hand over a permanent identity just to have a casual chat. At the same time, anonymous spaces still need guardrails to prevent bots and harassment.',
          'Vybe balances both using rate-limited sockets, anti-bot rapid-skip cooldowns, automated abuse escalation, and instant 1-tap reporting—keeping your identity unlinked while protecting the community.',
        ],
      },
      {
        heading: 'Start in One Tap From Any Browser',
        paragraphs: [
          'There is nothing to verify in your inbox and nothing to uninstall later. Open Vybe on desktop or mobile, pick Text Chat for maximum discretion or Video Chat for live interaction, and connect instantly.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Is Vybe really anonymous with no signup?',
        answer:
          'Yes. You do not register an account, enter an email, or create a persistent username to talk on Vybe.',
      },
      {
        question: 'Does the stranger see my IP address or name?',
        answer:
          'No personal name, phone number, or email is ever shared. Your moderation identifier on the server is hashed via salted SHA-256.',
      },
      {
        question: 'Can I chat without installing anything?',
        answer:
          'Yes. Vybe runs completely inside your web browser on phones, tablets, and desktops.',
      },
      {
        question: 'Where can I read how data and safety are handled?',
        answer:
          'Full details on zero-PII architecture, ephemeral video streaming, and reporting rules are published openly on our Privacy Policy and Terms of Service pages.',
      },
    ],
  },
];

export function getSeoPageBySlug(slug: string): SeoLandingConfig {
  const found = SEO_LANDING_PAGES.find((p) => p.slug === slug);
  if (!found) {
    throw new Error(`Unknown SEO landing slug: ${slug}`);
  }
  return found;
}
