import { Facebook, Instagram, Linkedin, Youtube } from 'lucide-react';
import { GOOGLE_BUSINESS_URL, SITE_SOCIAL_LINKS } from '@/lib/site/social-links';

const ICONS = {
  facebook: Facebook,
  instagram: Instagram,
  linkedin: Linkedin,
  youtube: Youtube,
};

const iconClass = 'inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-400 transition-colors hover:text-orange-600 sm:h-10 sm:w-10';

export default function SocialLinks({ className = '' }) {
  return (
    <div className={`flex items-center gap-3 ${className}`} aria-label="Social media links">
      {SITE_SOCIAL_LINKS.map((item) => {
        if (!item.href) return null;
        const Icon = ICONS[item.id];
        if (!Icon) return null;
        return (
          <a
            key={item.id}
            href={item.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Follow CraftSquare Studio on ${item.label}`}
            className={iconClass}
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
          </a>
        );
      })}
      {GOOGLE_BUSINESS_URL ? (
        <a
          href={GOOGLE_BUSINESS_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="CraftSquare Properties on Google"
          className={iconClass}
        >
          <span className="text-sm font-semibold leading-none" aria-hidden="true">G</span>
        </a>
      ) : null}
    </div>
  );
}
