'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';

import { BUTTON, GHOST } from './styles';

/**
 * «Смотрел» — сколько из десяти. Лист снизу, в портале на `document.body`:
 * карточки ленты под ним с `snap`, а чужой `transform` сделал бы `fixed`
 * относительным карточке. Прокрутка под ним заперта на `<html>` — на body
 * липкая шапка перестала бы липнуть.
 */
export function RateSheet({
  title,
  current,
  onRate,
  onWatched,
  onClose
}: {
  title: string;
  current?: number;
  onRate: (n: number) => void;
  onWatched: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('cinema.rate');

  useEffect(() => {
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = 'hidden';
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      const n = e.key === '0' ? 10 : Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= 10) onRate(n);
    };
    window.addEventListener('keydown', key);
    return () => {
      html.style.overflow = before;
      window.removeEventListener('keydown', key);
    };
  }, [onClose, onRate]);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={t('title')} className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center">
      <button type="button" aria-label={t('cancel')} onClick={onClose} className="absolute inset-0 cursor-default bg-ink/50" />
      <div className="relative w-full max-w-md rounded-t-block border-2 border-rule bg-surface p-4 pb-6 sm:rounded-block">
        <p className="ps-label">{t('title')}</p>
        <p className="mt-1 truncate text-lg font-bold">{title}</p>
        <div className="mt-4 grid grid-cols-5 gap-2">
          {Array.from({ length: 10 }, (_, k) => k + 1).map((n) => (
            <button
              key={n}
              type="button"
              aria-label={t('label', { n })}
              onClick={() => onRate(n)}
              className={`ps-press h-12 rounded-[12px] text-lg font-bold tabular-nums ${current === n ? 'bg-ink text-surface' : 'bg-sunk text-ink hover:bg-rule-soft'}`}
            >
              {n}
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap justify-between gap-2">
          <button type="button" onClick={onWatched} className={GHOST}>
            {t('watchedOnly')}
          </button>
          <button type="button" onClick={onClose} className={BUTTON}>
            {t('cancel')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
