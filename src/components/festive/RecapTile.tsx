'use client';

import dynamic from 'next/dynamic';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import type { RecapPayload } from '@/lib/recap-types';

/**
 * Плитка «итоги года» на главной. Сами итоги считаются по нажатию
 * (`/api/recap`) и догружаются отдельным куском: на главной от них только эта
 * строка. Окно — порталом: у плиток на главной есть `transform`, и `fixed`
 * внутри них встаёт по плитке, а не по экрану.
 */
const Recap = dynamic(() => import('./Recap').then((m) => m.Recap), { ssr: false });

export type RecapTileWords = { label: string; title: string; go: string; wait: string; failed: string };

export function RecapTile({ year, locale, words, className = '' }: { year: number; locale: string; words: RecapTileWords; className?: string }) {
  const [state, setState] = useState<'idle' | 'wait' | 'failed'>('idle');
  const [open, setOpen] = useState<RecapPayload | null>(null);
  const kept = useRef<RecapPayload | null>(null);
  const button = useRef<HTMLButtonElement>(null);

  const start = async () => {
    if (state === 'wait') return;
    // Второй раз за заход — без запроса: за минуту год не изменился.
    if (kept.current) {
      setOpen(kept.current);
      return;
    }
    setState('wait');
    try {
      const answer = await fetch(`/api/recap?locale=${locale}`);
      if (!answer.ok) throw new Error(String(answer.status));
      kept.current = (await answer.json()) as RecapPayload;
      setOpen(kept.current);
      setState('idle');
    } catch {
      setState('failed');
    }
  };

  const close = () => {
    setOpen(null);
    button.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={start}
        aria-busy={state === 'wait'}
        className={`group relative flex items-center justify-between gap-4 overflow-hidden rounded-block border-2 border-curtain-deep bg-curtain px-6 py-5 text-left text-surface transition-colors duration-drape ease-drape hover:bg-curtain-deep sm:px-10 sm:py-6 ${className}`}
      >
        {/* Год цифрами во всю плитку — фоном, одной линией. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-[0.34em] right-[12rem] hidden select-none text-[9rem] font-bold leading-none tracking-tight text-surface/10 transition-transform duration-drape ease-drape group-hover:-translate-y-2 md:block"
        >
          {year}
        </span>
        <span className="relative min-w-0">
          <span className="block text-xs font-medium tracking-[0.12em] text-curtain-gold">{words.label}</span>
          <span className="mt-1.5 block text-xl font-semibold leading-snug sm:text-2xl">{words.title}</span>
          <span role="status" className={state === 'failed' ? 'mt-1.5 block text-sm text-surface/80' : 'sr-only'}>
            {state === 'failed' ? words.failed : ''}
          </span>
        </span>
        <span className="relative shrink-0 rounded border-2 border-surface/70 px-4 py-2 text-sm font-semibold transition-colors duration-drape ease-drape group-hover:border-surface group-hover:bg-surface group-hover:text-curtain sm:text-base">
          {state === 'wait' ? words.wait : words.go}
        </span>
      </button>
      {open ? createPortal(<Recap payload={open} locale={locale} onClose={close} />, document.body) : null}
    </>
  );
}
