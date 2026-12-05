import { BRAND, absoluteLogoUrl, absoluteOgImageUrl } from '@/lib/brand';
import { absoluteUrl, getMetadataBase } from '@/lib/site';
import { loadPageSeo } from '@/lib/seo/load';
import { truncateDescription, buildAutoBlogSeo, buildAutoServiceSeo, SEO_DEFAULTS } from '@/lib/seo/auto';
import { buildCanonicalPath } from '@/lib/seo/urls';

const LEGACY_OG_IMAGES = new Set([
  'https://customer-assets.emergentagent.com/job_paint-modern/artifacts/7r55o0ho_Logo.jpeg',
  absoluteLogoUrl,
  'https://craftsquare.studio/branding/craftsquare-studio-logo.png',
  'https://craftsquare.studio/branding/craftsquare-studio-logo.jpeg',
  'https://craftsquare.co.in/branding/craftsquare-studio-logo.png',
  'https://craftsquare.co.in/branding/craftsquare-studio-logo.jpeg',
  BRAND.logoUrl,
]);

function resolveOgImage(ogImage) {
  const image = String(ogImage || '').trim();
  if (!image || LEGACY_OG_IMAGES.has(image)) return absoluteOgImageUrl;
  if (image.startsWith('http')) return image;
  return absoluteUrl(image);
}

function resolveCanonical(path, canonicalUrl) {
  if (canonicalUrl) return String(canonicalUrl).trim();
  return absoluteUrl(buildCanonicalPath(path));
}

function buildTitleValue(title) {
  const value = String(title || '').trim();
  if (!value) return undefined;
  return { absolute: value };
}

function ogImageMime(url) {
  const path = String(url || '').split('?')[0].toLowerCase();
  if (path.endsWith('.jpg') || path.endsWith('.jpeg')) return 'image/jpeg';
  if (path.endsWith('.webp')) return 'image/webp';
  if (path.endsWith('.gif')) return 'image/gif';
  return 'image/png';
}

export function buildMetadata({
  seo = {},
  path = '/',
  fallbackTitle,
  fallbackDescription,
  fallbackKeywords = [],
  ogType = 'website',
  article = null,
  robots = { index: true, follow: true },
}) {
  const title = String(seo.metaTitle || fallbackTitle || `${BRAND.name} | Premium Interior Design Mumbai`).trim();
  const description = truncateDescription(
    seo.metaDescription
      || fallbackDescription
      || 'Transform your space with expert interior design, modular kitchens, wardrobes, rental interiors and turnkey execution in Mumbai.',
  );
  const canonical = resolveCanonical(path, seo.canonicalUrl);
  const keywords = Array.isArray(seo.keywords) && seo.keywords.length
    ? seo.keywords
    : fallbackKeywords;
  const ogImage = resolveOgImage(seo.ogImage);
  const ogWidth = Number(seo.ogImageWidth) || 1200;
  const ogHeight = Number(seo.ogImageHeight) || 630;
  const ogAlt = String(seo.ogImageAlt || title).trim() || title;
  const twitterHandle = SEO_DEFAULTS.twitterHandle;

  const openGraph = {
    title,
    description,
    url: canonical,
    siteName: BRAND.name,
    locale: SEO_DEFAULTS.locale,
    type: ogType,
    images: [
      {
        url: ogImage,
        width: ogWidth,
        height: ogHeight,
        alt: ogAlt,
        type: ogImageMime(ogImage),
      },
    ],
  };

  if (ogType === 'article' && article) {
    openGraph.publishedTime = article.publishedTime;
    openGraph.modifiedTime = article.modifiedTime || article.publishedTime;
    openGraph.authors = article.authors?.filter(Boolean);
    openGraph.section = article.section;
    openGraph.tags = article.tags?.filter(Boolean);
  }

  return {
    metadataBase: getMetadataBase(),
    title: buildTitleValue(title),
    description,
    keywords: keywords.length ? keywords : undefined,
    alternates: {
      canonical,
    },
    robots: {
      index: robots.index !== false,
      follow: robots.follow !== false,
      googleBot: {
        index: robots.index !== false,
        follow: robots.follow !== false,
        'max-image-preview': 'large',
        'max-snippet': -1,
        'max-video-preview': -1,
      },
    },
    openGraph,
    twitter: {
      card: 'summary_large_image',
      site: twitterHandle,
      creator: twitterHandle,
      title,
      description,
      images: {
        url: ogImage,
        alt: ogAlt,
      },
    },
  };
}

export function getRootMetadata() {
  const homeSeo = {
    metaTitle: `${BRAND.name} | Premium Interior Design & Solutions Mumbai`,
    metaDescription: 'Transform your space with expert interior design, modular kitchens, wardrobes, rental interiors and turnkey execution in Mumbai. Book free consultation today.',
    keywords: [
      'Interior Design Mumbai',
      'Modular Kitchen Mumbai',
      'Wardrobe Design Mumbai',
      'Rental Interiors Mumbai',
      'Turnkey Interiors Mumbai',
    ],
    ogImage: absoluteOgImageUrl,
    canonicalUrl: absoluteUrl('/'),
  };

  return {
    metadataBase: getMetadataBase(),
    ...buildMetadata({
      seo: homeSeo,
      path: '/',
      fallbackKeywords: homeSeo.keywords,
    }),
    title: {
      default: homeSeo.metaTitle,
      template: `%s | ${BRAND.name}`,
    },
    icons: {
      icon: BRAND.logoUrl,
      apple: BRAND.logoUrl,
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

export async function generatePageMetadata(pageKey, options = {}) {
  const seo = await loadPageSeo(pageKey);
  return buildMetadata({
    seo,
    path: options.path || '/',
    fallbackTitle: options.fallbackTitle,
    fallbackDescription: options.fallbackDescription,
    fallbackKeywords: options.fallbackKeywords || [],
    ogType: options.ogType || 'website',
    robots: options.robots,
  });
}

export function buildBlogPostMetadata(post, slug) {
  const auto = buildAutoBlogSeo(post, slug, BRAND.name);
  const seo = post?.seo?.metaTitle
    ? {
      ...post.seo,
      canonicalUrl: post.seo.canonicalUrl || absoluteUrl(buildCanonicalPath(`/blog/${slug}`)),
      ogImage: post.seo.ogImage || post.featuredImage || absoluteOgImageUrl,
    }
    : {
      metaTitle: auto.metaTitle,
      metaDescription: auto.metaDescription,
      keywords: auto.keywords,
      ogImage: auto.ogImage || absoluteOgImageUrl,
      canonicalUrl: absoluteUrl(buildCanonicalPath(`/blog/${slug}`)),
    };

  return buildMetadata({
    seo,
    path: `/blog/${slug}`,
    ogType: 'article',
    article: auto.article,
  });
}

export function buildServiceMetadata(service, slug) {
  const auto = buildAutoServiceSeo(service, slug, BRAND.name);
  const seo = service?.seo?.metaTitle
    ? {
      ...service.seo,
      canonicalUrl: service.seo.canonicalUrl || absoluteUrl(buildCanonicalPath(`/services/${slug}`)),
      ogImage: service.seo.ogImage || service.heroImage || absoluteOgImageUrl,
    }
    : {
      metaTitle: auto.metaTitle,
      metaDescription: auto.metaDescription,
      keywords: auto.keywords,
      ogImage: auto.ogImage || absoluteOgImageUrl,
      canonicalUrl: absoluteUrl(buildCanonicalPath(`/services/${slug}`)),
    };

  return buildMetadata({
    seo,
    path: `/services/${slug}`,
    ogType: 'website',
  });
}
