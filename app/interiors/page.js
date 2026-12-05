import { buildMetadata } from '@/lib/seo/metadata';
import { buildWebPageJsonLd } from '@/lib/seo/jsonld';
import { pageBreadcrumb } from '@/lib/seo/breadcrumbs';
import { absoluteUrl } from '@/lib/site';
import JsonLd from '@/components/JsonLd';
import InteriorsPageClient from '@/components/interiors/InteriorsPageClient';
import {
  INTERIORS_DESCRIPTION,
  INTERIORS_PATH,
  INTERIORS_TITLE,
  KITCHEN_GALLERY,
  KITCHEN_OG_IMAGE,
} from '@/lib/interiors/kitchen-gallery';

const hero = KITCHEN_GALLERY[0];

export const metadata = buildMetadata({
  seo: {
    metaTitle: INTERIORS_TITLE,
    metaDescription: INTERIORS_DESCRIPTION,
    keywords: [
      'full home interiors Mumbai',
      'modular kitchen Mumbai',
      'modular kitchen Goregaon',
      'modular kitchen Malad',
      'modular kitchen Kandivali',
      'modular kitchen Borivali',
      'CraftSquare interiors',
    ],
    ogImage: KITCHEN_OG_IMAGE,
    ogImageWidth: hero.width,
    ogImageHeight: hero.height,
    ogImageAlt: hero.alt,
  },
  path: INTERIORS_PATH,
  fallbackTitle: INTERIORS_TITLE,
  fallbackDescription: INTERIORS_DESCRIPTION,
});

function interiorsJsonLd() {
  const areas = ['Goregaon', 'Malad', 'Kandivali', 'Borivali'];
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Service',
        name: 'Full Home Interiors',
        serviceType: 'Home interior design',
        description: INTERIORS_DESCRIPTION,
        url: absoluteUrl(INTERIORS_PATH),
        image: absoluteUrl(KITCHEN_OG_IMAGE),
        provider: {
          '@type': 'Organization',
          name: 'CraftSquare Studio',
          url: absoluteUrl('/'),
        },
        areaServed: [
          { '@type': 'City', name: 'Mumbai' },
          ...areas.map((name) => ({ '@type': 'Place', name: `${name}, Mumbai` })),
        ],
      },
      {
        '@type': 'ImageGallery',
        name: 'Modular kitchens by CraftSquare',
        url: absoluteUrl(`${INTERIORS_PATH}#kitchen`),
        image: KITCHEN_GALLERY.map((photo) => ({
          '@type': 'ImageObject',
          contentUrl: absoluteUrl(photo.src),
          width: photo.width,
          height: photo.height,
          caption: photo.alt,
        })),
      },
    ],
  };
}

export default function InteriorsPage() {
  return (
    <>
      <JsonLd
        data={buildWebPageJsonLd({
          name: INTERIORS_TITLE,
          description: INTERIORS_DESCRIPTION,
          path: INTERIORS_PATH,
        })}
      />
      <JsonLd data={pageBreadcrumb('Interiors', INTERIORS_PATH)} />
      <JsonLd data={interiorsJsonLd()} />
      <InteriorsPageClient />
    </>
  );
}
