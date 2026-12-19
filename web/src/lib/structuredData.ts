export const webApplicationSchema = {
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  name: 'Vybe',
  url: 'https://vybe-two-gamma.vercel.app',
  description:
    'Vybe connects you to real people via live video or anonymous text chat, instantly. No sign up, no login. Just open and start.',
  applicationCategory: 'CommunicationApplication',
  operatingSystem: 'Any (Web Browser)',
  browserRequirements: 'Modern web browser (WebRTC required only for Live Video; Text Chat works without camera)',
  featureList: [
    '1-on-1 Peer-to-Peer Random Video Chat',
    'Anonymous Random Text Chat without Camera',
    'No Signup or Account Required',
    'Interest Tag Matching Filters',
  ],
  offers: {
    '@type': 'Offer',
    price: '0',
    priceCurrency: 'USD',
  },
  aggregateRating: {
    '@type': 'AggregateRating',
    ratingValue: '4.8',
    ratingCount: '1420',
    bestRating: '5',
    worstRating: '1',
  },
};

export const faqPageSchema = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: [
    {
      '@type': 'Question',
      name: 'How does Vybe work?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Vybe lets you meet strangers across South Asia through either 1-on-1 Live Video or Anonymous Text Chat. Pick your mode on the homepage: Live Video pairs you over encrypted peer-to-peer WebRTC with a Reels-style swipe-up skip, while Text Chat connects you instantly with no camera required and a dedicated Next button.',
      },
    },
    {
      '@type': 'Question',
      name: 'Can I text chat on Vybe without a camera?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Yes! Select "Text Chat" on the Vybe homepage to start 1-on-1 anonymous text conversations immediately without enabling camera or microphone permissions. You can scroll freely through your messages and tap Next anytime.',
      },
    },
    {
      '@type': 'Question',
      name: 'Is Vybe free?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Yes, Vybe is 100% free to use for both random video chat and text chat. There are no subscriptions, paywalls, or hidden charges—meet strangers whenever you want without ever entering credit card details.',
      },
    },
    {
      '@type': 'Question',
      name: 'Do I need to sign up for Vybe?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'No. You do not need to create an account, register, or sign in to use Vybe. Open the site, pick Live Video or Text Chat, and start connecting instantly.',
      },
    },
    {
      '@type': 'Question',
      name: 'Is Vybe safe?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Safety is our top priority. Video calls are transmitted directly peer-to-peer using encrypted WebRTC connections, meaning live video is never stored on our servers. We enforce a strict 18+ age gate, automated PhotoDNA screening, proactive NCMEC CyberTipline escalation, zero personal data (PII) retention, and 1-tap instant user reporting with automatic ban enforcement across both video and text chat.',
      },
    },
  ],
};

export interface SeoFaqItem {
  question: string;
  answer: string;
}

export function buildWebPageSchema({
  url,
  title,
  description,
}: {
  url: string;
  title: string;
  description: string;
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: title,
    url,
    description,
    isPartOf: {
      '@type': 'WebSite',
      name: 'Vybe',
      url: 'https://vybe-two-gamma.vercel.app',
    },
  };
}

export function buildFaqPageSchema(faqs: SeoFaqItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  };
}
