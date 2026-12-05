'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { MessageCircle, Phone } from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import Footer from '@/components/Footer';
import LeadForm from '@/components/LeadForm';
import KitchenGallery from '@/components/interiors/KitchenGallery';
import {
  INTERIORS_CONTACT_NAME,
  INTERIORS_PHONE_DISPLAY,
  INTERIORS_PHONE_E164,
  INTERIORS_WHATSAPP_URL,
  KITCHEN_GALLERY,
  KITCHEN_OG_IMAGE,
} from '@/lib/interiors/kitchen-gallery';

const HEADING_FONT = { fontFamily: "'Cormorant Garamond', serif" };

const OFFERS = [
  {
    title: 'Free 3D layout & design plans',
    text: 'A 3D layout and design plans for your home.',
  },
  {
    title: 'Free site visit at possession',
    text: 'A site visit once you have possession of the flat.',
  },
  {
    title: 'Start designing now',
    text: 'Begin with our designers whenever you are ready.',
  },
];

function ContactActions({ tone = 'dark' }) {
  const enquiryClass = tone === 'dark'
    ? 'bg-orange-600 text-white hover:bg-orange-700'
    : 'bg-orange-600 text-white hover:bg-orange-700';
  const callClass = tone === 'dark'
    ? 'border border-white/30 text-white hover:bg-white/10'
    : 'border border-slate-300 text-slate-900 hover:bg-slate-50';

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      <a
        href={INTERIORS_WHATSAPP_URL}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center justify-center rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-700"
      >
        <MessageCircle className="mr-2 h-4 w-4" />
        WhatsApp {INTERIORS_CONTACT_NAME}
      </a>
      <a
        href={`tel:${INTERIORS_PHONE_E164}`}
        className={`inline-flex items-center justify-center rounded-full px-5 py-3 text-sm font-bold ${callClass}`}
      >
        <Phone className="mr-2 h-4 w-4" />
        Call {INTERIORS_PHONE_DISPLAY}
      </a>
      <a
        href="#enquire"
        className={`inline-flex items-center justify-center rounded-full px-5 py-3 text-sm font-black ${enquiryClass}`}
      >
        Send an enquiry
      </a>
    </div>
  );
}

function SiteNav() {
  const [open, setOpen] = useState(false);

  const links = [
    { href: '/interiors', label: 'Interiors', current: true },
    { href: '/properties', label: 'Properties' },
    { href: '/about', label: 'About' },
    { href: '#enquire', label: 'Enquire' },
  ];

  return (
    <nav className="sticky top-0 z-40 border-b border-white/10 bg-slate-950/95 backdrop-blur-xl">
      <div className="container flex h-16 items-center justify-between gap-3">
        <Link href="/" className="flex items-center">
          <BrandLogo variant="nav" />
        </Link>
        <div className="hidden items-center gap-5 text-sm font-semibold text-slate-300 md:flex">
          {links.map((link) => (
            link.href.startsWith('#') ? (
              <a key={link.label} href={link.href} className="transition-colors hover:text-white">{link.label}</a>
            ) : (
              <Link
                key={link.label}
                href={link.href}
                className={link.current ? 'text-white' : 'transition-colors hover:text-white'}
              >
                {link.label}
              </Link>
            )
          ))}
        </div>
        <div className="flex items-center gap-2">
          <a
            href={INTERIORS_WHATSAPP_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center rounded-full bg-emerald-600 px-3 py-2 text-sm font-bold text-white hover:bg-emerald-700 sm:px-4"
          >
            <MessageCircle className="h-4 w-4 sm:mr-2" />
            <span className="hidden sm:inline">WhatsApp</span>
          </a>
          <button
            type="button"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/20 text-white md:hidden"
            aria-expanded={open}
            aria-label={open ? 'Close menu' : 'Open menu'}
            onClick={() => setOpen((value) => !value)}
          >
            <span className="text-lg">{open ? '×' : '☰'}</span>
          </button>
        </div>
      </div>
      {open && (
        <div className="border-t border-white/10 bg-slate-950 px-4 pb-4 md:hidden">
          {links.map((link) => (
            link.href.startsWith('#') ? (
              <a
                key={link.label}
                href={link.href}
                className="block py-3 text-sm font-semibold text-slate-300 hover:text-white"
                onClick={() => setOpen(false)}
              >
                {link.label}
              </a>
            ) : (
              <Link
                key={link.label}
                href={link.href}
                className="block py-3 text-sm font-semibold text-slate-300 hover:text-white"
                onClick={() => setOpen(false)}
              >
                {link.label}
              </Link>
            )
          ))}
        </div>
      )}
    </nav>
  );
}

export default function InteriorsPageClient() {
  const hero = KITCHEN_GALLERY[0];

  return (
    <main className="min-h-screen bg-white text-slate-800" style={{ fontFamily: "'DM Sans', sans-serif" }}>
      <SiteNav />

      <section className="bg-slate-950 text-white">
        <div className="container grid items-center gap-10 py-14 md:py-20 lg:grid-cols-[1.05fr_0.95fr]">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-orange-400">
              Mumbai · Goregaon to Borivali
            </p>
            <h1 className="mt-4 text-4xl font-black tracking-tight md:text-6xl" style={HEADING_FONT}>
              Full home interiors
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-8 text-slate-300">
              Design and execution for your home, from the kitchen outward. The photographs are completed CraftSquare projects.
            </p>
            <div className="mt-8">
              <ContactActions />
            </div>
            <p className="mt-4 text-sm text-slate-400">
              {INTERIORS_CONTACT_NAME} · {INTERIORS_PHONE_DISPLAY}
            </p>
          </div>
          <div className="relative aspect-[4/3] overflow-hidden rounded-3xl bg-slate-900">
            <Image
              src={hero?.src || KITCHEN_OG_IMAGE}
              alt={hero?.alt || 'Modular kitchen by CraftSquare'}
              fill
              priority
              sizes="(min-width: 1024px) 46vw, 100vw"
              className="object-cover"
            />
          </div>
        </div>
      </section>

      <section className="border-b border-slate-100 bg-white py-14 md:py-16">
        <div className="container max-w-5xl">
          <h2 className="text-3xl font-black text-slate-950 md:text-4xl" style={HEADING_FONT}>
            How you can begin
          </h2>
          <p className="mt-3 max-w-2xl text-slate-600">
            Free 3D layout and design plans, a free site visit at possession, or start designing now with our designers.
          </p>
          <ul className="mt-8 grid gap-4 md:grid-cols-3">
            {OFFERS.map((offer) => (
              <li key={offer.title} className="rounded-2xl border border-slate-200 bg-slate-50 p-6">
                <h3 className="text-balance text-lg font-black text-slate-950">{offer.title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{offer.text}</p>
              </li>
            ))}
          </ul>
          <div className="mt-8">
            <ContactActions tone="light" />
          </div>
        </div>
      </section>

      <section id="kitchen" className="scroll-mt-20 bg-slate-50 py-14 md:py-20">
        <div className="container">
          <div className="mx-auto mb-10 max-w-2xl text-center">
            <h2 className="text-3xl font-black text-slate-950 md:text-5xl" style={HEADING_FONT}>
              Modular kitchens
            </h2>
            <p className="mt-4 text-base leading-7 text-slate-600">
              Completed kitchens by CraftSquare. Select a photograph to view it larger.
            </p>
          </div>
          <KitchenGallery />
        </div>
      </section>

      <section id="enquire" className="scroll-mt-20 bg-white py-14 md:py-20">
        <div className="container grid max-w-5xl items-start gap-10 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <h2 className="text-3xl font-black text-slate-950 md:text-4xl" style={HEADING_FONT}>
              Tell us about your home
            </h2>
            <p className="mt-3 text-slate-600">
              Share a few details and we will get back to you. Prefer to talk now? WhatsApp or call {INTERIORS_CONTACT_NAME} on {INTERIORS_PHONE_DISPLAY}.
            </p>
          </div>
          <LeadForm source="interiors" showEstimate={false} locationPlaceholder="e.g. Goregaon, Malad, Borivali" />
        </div>
      </section>

      <Footer />
    </main>
  );
}
