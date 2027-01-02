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

export function RecapTile({ locale, words, className = '' }: { locale: string; words: RecapTileWords; className?: string }) {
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
        data-day=""
        type="button"
        onClick={start}
        aria-busy={state === 'wait'}
        className={`group flex items-center justify-between gap-4 rounded-block border-2 border-curtain-deep bg-curtain px-5 py-2.5 text-left text-surface transition-colors duration-drape ease-drape hover:bg-curtain-deep sm:px-10 sm:py-3 ${className}`}
      >
        {/* Одной строкой на любом экране: плитка повыше сталкивала с первого
            экрана кнопку ПХ на телефоне и мопса во дворе — на ноутбуке. */}
        <span className="min-w-0 sm:flex sm:flex-wrap sm:items-baseline sm:gap-x-4">
          <span className="block font-semibold text-curtain-gold sm:text-2xl sm:font-bold sm:tracking-tight">{words.label}</span>
          <span className="hidden text-lg font-medium leading-snug sm:block">{words.title}</span>
          <span role="status" className={state === 'failed' ? 'mt-1.5 block text-sm text-surface/80 sm:mt-0' : 'sr-only'}>
            {state === 'failed' ? words.failed : ''}
          </span>
        </span>
        <span className="shrink-0 rounded border-2 border-surface/70 px-3.5 py-1.5 text-sm font-semibold transition-colors duration-drape ease-drape group-hover:border-surface group-hover:bg-surface group-hover:text-curtain sm:px-4 sm:py-2 sm:text-base">
          {state === 'wait' ? words.wait : words.go}
        </span>
      </button>
      {open ? createPortal(<Recap payload={open} locale={locale} onClose={close} />, document.body) : null}
    </>
  );
}
