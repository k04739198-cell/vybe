import { MetadataRoute } from 'next';

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://vybe-two-gamma.vercel.app';

export default function robots(): MetadataRoute.Robots {
  const aiAndSearchAgents = [
    'Googlebot',
    'Google-Extended',
    'Bingbot',
    'OAI-SearchBot',
    'ChatGPT-User',
    'GPTBot',
    'PerplexityBot',
    'ClaudeBot',
    'Anthropic-AI',
    'Applebot',
    'Applebot-Extended',
    'DuckDuckBot',
    '*',
  ];

  return {
    rules: aiAndSearchAgents.map((userAgent) => ({
      userAgent,
      allow: '/',
      disallow: ['/api/', '/v/', '/admin', '/stats/'],
    })),
    sitemap: `${BASE_URL}/sitemap.xml`,
  };
}
