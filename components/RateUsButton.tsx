'use client';

import { usePathname } from 'next/navigation';
import { GOOGLE_REVIEW_URL, openGoogleReviewPage } from '@/lib/rate-us/google-review';
import { GOOGLE_REVIEW_URL as SITE_GOOGLE_REVIEW_URL } from '@/lib/site/social-links';

/**
 * Floating "Rate Us" action. Opens Google Reviews in a new tab.
 * Future: swap handleRateUsClick for an AI Review Assistant modal
 * (collect feedback → generate draft → copy → open Google).
 */
export default function RateUsButton() {
  const pathname = usePathname() || '/';

  if (pathname.startsWith('/admin')) return null;
  if (pathname.startsWith('/ops')) return null;
  if (pathname.startsWith('/free-interior-consultation')) return null;
  if (pathname.startsWith('/oberoi-elysian-rental-interiors')) return null;

  function handleRateUsClick() {
    // Future: open ReviewAssistantModal({ onComplete: openGoogleReviewPage })
    openGoogleReviewPage();
  }

  const button = (
    <button
      type="button"
      onClick={handleRateUsClick}
      className="rate-us-fab"
      aria-label="Rate CraftSquare Studio on Google"
      data-review-url={GOOGLE_REVIEW_URL}
    >
      <span className="rate-us-fab__icon" aria-hidden="true">
        ⭐
      </span>
      <span className="rate-us-fab__label">Rate Us</span>
    </button>
  );

  if (!SITE_GOOGLE_REVIEW_URL) return button;

  return (
    <>
      {button}
      <a
        href={SITE_GOOGLE_REVIEW_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="fixed bottom-[168px] right-5 z-[9999] inline-flex items-center rounded-full bg-white px-4 py-2 text-sm font-bold text-orange-600 shadow-lg ring-1 ring-orange-200 hover:text-orange-700"
      >
        Review us on Google
      </a>
    </>
  );
}
