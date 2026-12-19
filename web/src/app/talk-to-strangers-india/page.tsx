import type { Metadata } from 'next';
import SeoLandingPage from '@/components/SeoLandingPage';
import { APP_BASE_URL, getSeoPageBySlug } from '@/lib/seoPages';

const pageData = getSeoPageBySlug('talk-to-strangers-india');

export const metadata: Metadata = {
  title: pageData.metaTitle,
  description: pageData.metaDescription,
  alternates: {
    canonical: `/${pageData.slug}`,
  },
  openGraph: {
    title: pageData.metaTitle,
    description: pageData.metaDescription,
    url: `${APP_BASE_URL}/${pageData.slug}`,
    siteName: 'Vybe',
    type: 'website',
  },
};

export default function TalkToStrangersIndiaPage() {
  return <SeoLandingPage page={pageData} />;
}
