import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Vybe Intern Scorecard',
  robots: {
    index: false,
    follow: false,
  },
};

export default function InternStatsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
