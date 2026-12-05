'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { KITCHEN_ALT, KITCHEN_GALLERY, KITCHEN_TEASER } from '@/lib/interiors/kitchen-gallery';

function useKitchenLightbox() {
  const [active, setActive] = useState(null);
  const triggerRef = useRef(null);
  const closeRef = useRef(null);
  const dialogRef = useRef(null);
  const open = active != null;

  const close = useCallback(() => {
    setActive(null);
    const trigger = triggerRef.current;
    triggerRef.current = null;
    requestAnimationFrame(() => trigger?.focus());
  }, []);

  const openAt = useCallback((index, trigger) => {
    triggerRef.current = trigger || null;
    setActive(index);
  }, []);

  const step = useCallback((direction) => {
    setActive((index) => {
      if (index == null) return index;
      return (index + direction + KITCHEN_GALLERY.length) % KITCHEN_GALLERY.length;
    });
  }, []);

  useEffect(() => {
    if (!open) return undefined;

    function onKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        setActive((index) => (index + 1) % KITCHEN_GALLERY.length);
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setActive((index) => (index - 1 + KITCHEN_GALLERY.length) % KITCHEN_GALLERY.length);
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = [...dialogRef.current.querySelectorAll('button')];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, close]);

  return { active, openAt, step, close, closeRef, dialogRef };
}

export function KitchenTeaser() {
  return (
    <div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {KITCHEN_TEASER.map((photo) => (
          <Link
            key={photo.src}
            href="/interiors"
            className="relative block aspect-[4/3] overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-amber-100"
          >
            <Image
              src={photo.src}
              alt={photo.alt}
              fill
              sizes="(min-width: 768px) 22vw, 45vw"
              className="object-cover"
            />
          </Link>
        ))}
      </div>
      <p className="mt-4 text-center text-sm text-slate-600">
        Modular kitchens from completed CraftSquare projects.{' '}
        <Link href="/interiors" className="font-black text-slate-950 hover:text-orange-700">
          View full home interiors
        </Link>
      </p>
    </div>
  );
}

export default function KitchenGallery() {
  const { active, openAt, step, close, closeRef, dialogRef } = useKitchenLightbox();
  const titleId = useId();
  const photo = active == null ? null : KITCHEN_GALLERY[active];

  return (
    <>
      <ul className="list-none columns-1 gap-4 p-0 sm:columns-2 lg:columns-3">
        {KITCHEN_GALLERY.map((item, index) => (
          <li key={item.src} className="mb-4 break-inside-avoid">
            <button
              type="button"
              className="block w-full overflow-hidden rounded-2xl bg-white text-left shadow-sm ring-1 ring-slate-200 transition hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600"
              onClick={(event) => openAt(index, event.currentTarget)}
              aria-label={`Enlarge photo ${index + 1} of ${KITCHEN_GALLERY.length}: ${KITCHEN_ALT}`}
            >
              <Image
                src={item.src}
                alt={item.alt}
                width={item.width}
                height={item.height}
                sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                loading="lazy"
                className="h-auto w-full"
                style={{ width: '100%', height: 'auto' }}
              />
            </button>
          </li>
        ))}
      </ul>

      {photo && createPortal(
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="fixed inset-0 flex items-center justify-center bg-slate-950/95 p-4 sm:p-8"
          style={{ zIndex: 10050 }}
          onClick={close}
        >
          <div
            className="flex w-full max-w-5xl flex-col"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3 text-white">
              <p id={titleId} className="text-sm font-semibold">
                {KITCHEN_ALT}
                <span className="ml-2 font-medium text-slate-300">
                  {active + 1} of {KITCHEN_GALLERY.length}
                </span>
              </p>
              <button
                ref={closeRef}
                type="button"
                onClick={close}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-slate-950"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="relative h-[72vh] w-full">
              <Image
                src={photo.src}
                alt={photo.alt}
                fill
                sizes="100vw"
                className="object-contain"
                priority
              />
            </div>
            <div className="mt-3 flex justify-between">
              <button
                type="button"
                onClick={() => step(-1)}
                className="inline-flex items-center rounded-full bg-white/10 px-4 py-2 text-sm font-bold text-white hover:bg-white/20"
                aria-label="Previous kitchen photo"
              >
                <ChevronLeft className="mr-1 h-4 w-4" /> Previous
              </button>
              <button
                type="button"
                onClick={() => step(1)}
                className="inline-flex items-center rounded-full bg-white/10 px-4 py-2 text-sm font-bold text-white hover:bg-white/20"
                aria-label="Next kitchen photo"
              >
                Next <ChevronRight className="ml-1 h-4 w-4" />
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
