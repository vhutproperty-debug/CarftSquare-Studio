import {
  PROPERTIES_CONTACT_NAME,
  PROPERTIES_PHONE_DISPLAY,
  PROPERTIES_PHONE_E164,
  PROPERTIES_WHATSAPP_NUMBER,
} from '@/lib/properties/constants';

export const INTERIORS_PATH = '/interiors';
export const KITCHEN_ALT = 'Modular kitchen by CraftSquare';

export const INTERIORS_TITLE = 'Full Home Interiors in Mumbai | CraftSquare';
export const INTERIORS_DESCRIPTION =
  'Full home interiors in Mumbai, from Goregaon to Borivali. See modular kitchens by CraftSquare. Free 3D layout plans and a free site visit at possession.';

export const INTERIORS_CONTACT_NAME = PROPERTIES_CONTACT_NAME;
export const INTERIORS_PHONE_DISPLAY = PROPERTIES_PHONE_DISPLAY;
export const INTERIORS_PHONE_E164 = PROPERTIES_PHONE_E164;

export const INTERIORS_WHATSAPP_URL = `https://wa.me/${PROPERTIES_WHATSAPP_NUMBER}?text=${encodeURIComponent(
  'Hi Arun, I would like to talk about full home interiors for my home in Mumbai.',
)}`;

/** Completed CraftSquare kitchen photographs. Files already carry the watermark. */
export const KITCHEN_GALLERY = [
  { src: '/images/interiors/kitchen/kitchen-01.jpg', width: 1600, height: 1200 },
  { src: '/images/interiors/kitchen/kitchen-02.jpg', width: 1600, height: 1200 },
  { src: '/images/interiors/kitchen/kitchen-03.jpg', width: 1200, height: 1600 },
  { src: '/images/interiors/kitchen/kitchen-04.jpg', width: 1600, height: 1200 },
  { src: '/images/interiors/kitchen/kitchen-05.jpg', width: 1600, height: 739 },
  { src: '/images/interiors/kitchen/kitchen-06.jpg', width: 1600, height: 739 },
  { src: '/images/interiors/kitchen/kitchen-07.jpg', width: 1600, height: 739 },
  { src: '/images/interiors/kitchen/kitchen-08.jpg', width: 739, height: 1600 },
  { src: '/images/interiors/kitchen/kitchen-09.jpg', width: 1600, height: 739 },
  { src: '/images/interiors/kitchen/kitchen-10.jpg', width: 1600, height: 739 },
  { src: '/images/interiors/kitchen/kitchen-11.jpg', width: 1600, height: 1200 },
  { src: '/images/interiors/kitchen/kitchen-12.jpg', width: 1600, height: 1200 },
  { src: '/images/interiors/kitchen/kitchen-13.jpg', width: 901, height: 1600 },
  { src: '/images/interiors/kitchen/kitchen-14.jpg', width: 1600, height: 1200 },
  { src: '/images/interiors/kitchen/kitchen-15.jpg', width: 1600, height: 1200 },
  { src: '/images/interiors/kitchen/kitchen-16.jpg', width: 1600, height: 1200 },
  { src: '/images/interiors/kitchen/kitchen-17.jpg', width: 1600, height: 1200 },
  { src: '/images/interiors/kitchen/kitchen-18.jpg', width: 1280, height: 960 },
  { src: '/images/interiors/kitchen/kitchen-19.jpg', width: 1600, height: 1067 },
  { src: '/images/interiors/kitchen/kitchen-20.jpg', width: 1600, height: 739 },
].map((photo) => ({ ...photo, alt: KITCHEN_ALT }));

export const KITCHEN_OG_IMAGE = KITCHEN_GALLERY[0].src;

/** Landscape frames for the homepage strip. */
export const KITCHEN_TEASER = [0, 10, 13, 14].map((index) => KITCHEN_GALLERY[index]);
