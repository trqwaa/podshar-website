'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';

import { TitleDialog } from './dialogs';
import type { RatePreview } from './RateDialog';

/**
 * Кнопка, открывающая окно фильма: оборачивает постер с названием в строке
 * профиля, поиска, у критика. Внутри — только картинка и текст, без своих
 * кнопок: кнопка в кнопке недопустима.
 */
export function TitleOpener({
  id,
  tmdb,
  preview,
  className = '',
  children
}: {
  id?: string | null;
  tmdb?: string | null;
  preview: RatePreview;
  className?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations('cinema.titleInfo');
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={t('open', { name: preview.name })} className={`min-w-0 text-left ${className}`}>
        {children}
      </button>
      {open ? <TitleDialog id={id} tmdb={tmdb} preview={preview} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
