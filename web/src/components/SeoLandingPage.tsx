import React from 'react';
import Link from 'next/link';
import { ArrowRight, ShieldCheck, ChevronDown, Sparkles } from 'lucide-react';
import { APP_BASE_URL, SEO_LANDING_PAGES, type SeoLandingConfig } from '@/lib/seoPages';
import { buildFaqPageSchema, buildWebPageSchema } from '@/lib/structuredData';

export default function SeoLandingPage({ page }: { page: SeoLandingConfig }) {
  const canonicalUrl = `${APP_BASE_URL}/${page.slug}`;
  const webPageSchema = buildWebPageSchema({
    url: canonicalUrl,
    title: page.metaTitle,
    description: page.metaDescription,
  });
  const faqSchema = buildFaqPageSchema(page.faqs);
  const otherPages = SEO_LANDING_PAGES.filter((p) => p.slug !== page.slug);

  return (
    <div className="min-h-screen bg-[#0B0B0F] text-white">
      {/* Structured Data (JSON-LD) */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(webPageSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />

      {/* Ambient glow */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-32 left-1/4 w-96 h-96 rounded-full bg-violet-600/15 blur-[130px]" />
        <div className="absolute top-1/3 right-1/4 w-80 h-80 rounded-full bg-fuchsia-600/10 blur-[130px]" />
      </div>

      {/* Header */}
      <header className="relative z-10 border-b border-white/10 bg-[#0B0B0F]/80 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center space-x-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-violet-600 to-fuchsia-600 shadow-lg shadow-violet-600/30">
              <span className="text-lg font-black text-white">v</span>
            </div>
            <span className="text-lg font-black tracking-tight text-white">vybe</span>
          </Link>

          <Link
            href={page.ctaHref}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:opacity-95 text-xs sm:text-sm font-bold text-white shadow-md shadow-violet-600/30 transition"
          >
            <span>Start Chatting</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </header>

      <main className="relative z-10 max-w-4xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-14">
        {/* Hero */}
        <section className="text-center space-y-5">
          <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-violet-500/15 border border-violet-500/30 text-violet-300 text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{page.badge}</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-black tracking-tight leading-tight text-white">
            {page.h1}
          </h1>

          <p className="max-w-2xl mx-auto text-sm sm:text-base text-gray-300 leading-relaxed">
            {page.lead}
          </p>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href={page.ctaHref}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-4 rounded-2xl bg-gradient-to-r from-violet-600 via-fuchsia-600 to-pink-600 text-white font-extrabold text-base shadow-xl glow-btn transition hover:opacity-95 active:scale-[0.98]"
            >
              <span>{page.ctaLabel}</span>
              <ArrowRight className="w-5 h-5" />
            </Link>
            <Link
              href={page.slug === 'anonymous-chat-no-signup' ? '/privacy' : '/'}
              className="w-full sm:w-auto inline-flex items-center justify-center px-6 py-4 rounded-2xl bg-[#14141E] hover:bg-[#1C1C2A] border border-white/10 text-gray-200 font-semibold text-sm transition"
            >
              {page.secondaryLabel}
            </Link>
          </div>

          <div className="pt-1 flex items-center justify-center gap-2 text-xs text-gray-400">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Free · 18+ Safe Gate · No Account Required</span>
          </div>
        </section>

        {/* Highlights Grid */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {page.highlights.map((item) => (
            <div
              key={item.title}
              className="rounded-2xl bg-[#14141E] border border-white/10 p-5 space-y-2"
            >
              <h2 className="text-base font-bold text-white">{item.title}</h2>
              <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">{item.body}</p>
            </div>
          ))}
        </section>

        {/* Editorial Content Sections */}
        <section className="space-y-8">
          {page.sections.map((section) => (
            <article
              key={section.heading}
              className="rounded-2xl bg-[#12121B] border border-white/10 p-6 sm:p-7 space-y-3"
            >
              <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                {section.heading}
              </h2>
              {section.paragraphs.map((para, idx) => (
                <p key={idx} className="text-sm sm:text-base text-gray-300 leading-relaxed">
                  {para}
                </p>
              ))}
            </article>
          ))}
        </section>

        {/* FAQ Accordion */}
        <section className="space-y-4">
          <h2 className="text-xl sm:text-2xl font-bold text-white text-center">
            Frequently Asked Questions
          </h2>
          <div className="space-y-3">
            {page.faqs.map((faq) => (
              <details
                key={faq.question}
                className="group rounded-2xl bg-[#14141E] border border-white/10 overflow-hidden"
              >
                <summary className="cursor-pointer list-none px-5 py-4 flex items-center justify-between gap-3 text-sm font-semibold text-white">
                  <span>{faq.question}</span>
                  <ChevronDown className="w-4 h-4 text-violet-400 shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <div className="px-5 pb-4 text-xs sm:text-sm text-gray-300 leading-relaxed border-t border-white/5 pt-3">
                  {faq.answer}
                </div>
              </details>
            ))}
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="rounded-3xl bg-gradient-to-tr from-violet-950/60 via-[#14141E] to-fuchsia-950/50 border border-violet-500/25 p-7 sm:p-9 text-center space-y-4">
          <h2 className="text-2xl font-black text-white">Ready to start a conversation?</h2>
          <p className="text-sm text-gray-300 max-w-lg mx-auto">
            Jump straight in with zero sign-up. Choose anonymous text chat or encrypted peer-to-peer
            live video anytime.
          </p>
          <Link
            href={page.ctaHref}
            className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-2xl bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white font-bold text-sm sm:text-base shadow-lg shadow-violet-600/30 hover:opacity-95 transition"
          >
            <span>{page.ctaLabel}</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </section>
      </main>

      {/* Cross-links Footer */}
      <footer className="relative z-10 border-t border-white/10 bg-[#0B0B0F] py-8 px-4 sm:px-6">
        <div className="max-w-4xl mx-auto space-y-4 text-center">
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-gray-400">
            <Link href="/" className="hover:text-white transition">
              Vybe Home
            </Link>
            {otherPages.map((other) => (
              <Link
                key={other.slug}
                href={`/${other.slug}`}
                className="hover:text-violet-300 transition"
              >
                {other.navLabel}
              </Link>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-gray-500">
            <span>© 2026 Vybe. All rights reserved.</span>
            <span aria-hidden="true">•</span>
            <Link href="/terms" className="text-violet-400 hover:underline">
              Terms of Service
            </Link>
            <span aria-hidden="true">•</span>
            <Link href="/privacy" className="text-violet-400 hover:underline">
              Privacy Policy
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
