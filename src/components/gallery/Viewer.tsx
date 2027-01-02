'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';

import { ChevronIcon, CrossIcon, FolderIcon, PencilIcon, TrashIcon } from '@/components/Icons';
import { MemberAvatar } from '@/components/profile/MemberAvatar';
import { CAPTION_MAX, type Folder, type Photo } from '@/lib/gallery/types';
import { Sure } from './Sure';
import { FIELD, ROUND, SOFT, SOLID } from './styles';

/**
 * Фото во весь экран.
 *
 * Листает сам браузер: лента слайдов со `scroll-snap`, а не перетаскивание
 * скриптом. Поэтому на айфоне это родной свайп, и щипок «поближе» работает —
 * тетрадь с домашкой должна читаться. Картинка грузится у текущего слайда и
 * двух соседних, остальные — пустые места.
 *
 * Портал на `document.body` и замок прокрутки на `<html>` — как у всех окон.
 * Под окном папок (`Modal`, z-60) он остаётся: z-55, выше мопса.
 */
export function Viewer({
  photos,
  folders,
  index,
  blocked,
  onIndex,
  onClose,
  onFolder,
  onCaption,
  onRemove
}: {
  photos: Photo[];
  folders: Folder[];
  index: number;
  /** Поверх открыто окно папок: клавиши — ему. */
  blocked: boolean;
  onIndex: (index: number) => void;
  onClose: () => void;
  onFolder: () => void;
  onCaption: (text: string) => Promise<string | undefined>;
  onRemove: () => void;
}) {
  const t = useTranslations('gallery');
  const rail = useRef<HTMLDivElement | null>(null);
  const dialog = useRef<HTMLDivElement | null>(null);
  const shown = useRef(-1);
  const photo = photos[index];

  // Слайд ставится на место сразу, без пролёта через все предыдущие. Листнул
  // человек сам — `shown` уже равен индексу, и рельсы не трогаем.
  useLayoutEffect(() => {
    const el = rail.current;
    if (!el || shown.current === index) return;
    shown.current = index;
    el.scrollTo({ left: index * el.clientWidth, behavior: 'instant' });
  }, [index, photos.length]);

  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    // Повернул телефон — ширина другая, слайд держим тот же.
    const watch = new ResizeObserver(() => el.scrollTo({ left: shown.current * el.clientWidth, behavior: 'instant' }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const go = (step: number) => {
    const el = rail.current;
    const next = Math.min(photos.length - 1, Math.max(0, index + step));
    if (!el || next === index) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: next * el.clientWidth, behavior: calm ? 'instant' : 'smooth' });
  };

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = (e) => {
      if (blocked) return;
      const typing = e.target instanceof HTMLElement && e.target.closest('input, textarea');
      if (e.key === 'Escape' && !typing) onClose();
      if (typing) return;
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    document.addEventListener('keydown', onKey);
    const root = document.documentElement;
    const gap = window.innerWidth - root.clientWidth;
    const overflow = root.style.overflow;
    const { paddingRight } = document.body.style;
    root.style.overflow = 'hidden';
    if (gap > 0) document.body.style.paddingRight = `${gap}px`;
    const before = document.activeElement;
    dialog.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      root.style.overflow = overflow;
      document.body.style.paddingRight = paddingRight;
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, []);

  if (!photo) return null;
  const folder = folders.find((f) => f.id === photo.folder);
  const day = new Date(photo.at).toISOString().slice(0, 10);

  return createPortal(
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={altOf(photo, t)}
      tabIndex={-1}
      className="fixed inset-0 z-[55] flex flex-col bg-canvas outline-none"
    >
      <div className="flex items-center gap-1 px-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-4">
        <p className="ps-label flex-1 px-2 tabular-nums">{t('place', { at: index + 1, of: photos.length })}</p>
        <button type="button" onClick={onFolder} className={`${SOFT} max-w-[45vw] !bg-transparent hover:!bg-sunk`}>
          <FolderIcon />
          <span className="truncate">{folder?.label ?? t('toFolder')}</span>
        </button>
        <a href={photo.large} download={`podshar-${day}.webp`} aria-label={t('download')} title={t('download')} className={ROUND}>
          <svg viewBox="0 0 16 16" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M8 2.4v7.8M4.8 7.2 8 10.4l3.2-3.2M2.6 10.4v2.4a.8.8 0 0 0 .8.8h9.2a.8.8 0 0 0 .8-.8v-2.4" />
          </svg>
        </a>
        {photo.mine ? (
          <Sure key={photo.id} ask={t('removeSure')} label={t('remove')} onSure={onRemove} className={ROUND}>
            <TrashIcon className="h-5 w-5" />
          </Sure>
        ) : null}
        <button type="button" onClick={onClose} aria-label={t('close')} className={ROUND}>
          <CrossIcon className="h-5 w-5" />
        </button>
      </div>

      <div className="relative min-h-0 flex-1">
        <div
          ref={rail}
          onScroll={(e) => {
            const el = e.currentTarget;
            const at = Math.round(el.scrollLeft / el.clientWidth);
            if (at !== shown.current && at >= 0 && at < photos.length) {
              shown.current = at;
              onIndex(at);
            }
          }}
          className="flex h-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {photos.map((p, i) => (
            <div
              key={p.id}
              aria-hidden={i !== index}
              className="grid h-full w-full shrink-0 snap-center snap-always place-items-center p-2 [container-type:size] sm:px-16"
            >
              {Math.abs(i - index) <= 1 ? <Slide photo={p} alt={altOf(p, t)} /> : null}
            </div>
          ))}
        </div>
        {(['prev', 'next'] as const).map((side) => (
          <button
            key={side}
            type="button"
            aria-label={t(side)}
            disabled={side === 'prev' ? index === 0 : index === photos.length - 1}
            onClick={() => go(side === 'prev' ? -1 : 1)}
            className={`${ROUND} absolute top-1/2 -mt-5 !hidden disabled:invisible sm:!grid ${side === 'prev' ? 'left-3' : 'right-3'}`}
          >
            <ChevronIcon className={`h-5 w-5 ${side === 'prev' ? 'rotate-180' : ''}`} />
          </button>
        ))}
      </div>

      <div className="mx-auto w-full max-w-3xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        <div className="flex items-center gap-3">
          <MemberAvatar preset={photo.who?.avatarPreset} displayName={photo.who?.name ?? '?'} className="h-9 w-9" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[0.9375rem] font-semibold leading-tight text-ink">{photo.who?.name}</p>
            <p className="truncate text-sm text-ink-muted">
              {photo.when}
              {photo.source === 'site' ? '' : ` · ${t(`source.${photo.source}`)}`}
            </p>
          </div>
        </div>
        <Caption key={photo.id} photo={photo} onSave={onCaption} />
        {photo.answer ? (
          <div className="mt-3 max-h-[30dvh] overflow-y-auto rounded-[12px] bg-sunk px-4 py-3">
            <p className="ps-label mb-1.5">{t('answer')}</p>
            <p className="whitespace-pre-wrap text-[0.9375rem] leading-relaxed text-ink">{photo.answer}</p>
          </div>
        ) : null}
      </div>
    </div>,
    document.body
  );
}

/** Сразу — маленькая из сетки, она уже в кеше; поверх проявляется большая. */
function Slide({ photo, alt }: { photo: Photo; alt: string }) {
  const [ready, setReady] = useState(false);
  const ratio = photo.w / photo.h;
  return (
    <div
      className="relative overflow-hidden rounded-[10px] bg-sunk bg-cover bg-center"
      style={{
        width: `min(100cqw, calc(100cqh * ${ratio}), ${photo.w}px)`,
        aspectRatio: `${photo.w} / ${photo.h}`,
        backgroundImage: `url("${photo.small}")`
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={photo.large}
        alt={alt}
        decoding="async"
        onLoad={() => setReady(true)}
        ref={(img) => {
          if (img?.complete && img.naturalWidth) setReady(true);
        }}
        className={`absolute inset-0 h-full w-full transition-opacity duration-300 ${ready ? 'opacity-100' : 'opacity-0'}`}
      />
    </div>
  );
}

/** Подпись под фото. Правит только тот, кто закинул. */
function Caption({ photo, onSave }: { photo: Photo; onSave: (text: string) => Promise<string | undefined> }) {
  const t = useTranslations('gallery');
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (text === null) {
    if (!photo.mine) return photo.caption ? <p className="mt-2 whitespace-pre-wrap break-words text-[0.9375rem] text-ink">{photo.caption}</p> : null;
    return (
      <button
        type="button"
        onClick={() => setText(photo.caption ?? '')}
        className={`ps-press mt-2 flex max-w-full items-start gap-2 text-left text-[0.9375rem] ${photo.caption ? 'text-ink' : 'lowercase text-ink-muted hover:text-ink'}`}
      >
        <span className="min-w-0 whitespace-pre-wrap break-words">{photo.caption ?? t('captionAdd')}</span>
        <PencilIcon className="mt-1 h-3.5 w-3.5 text-ink-muted" />
      </button>
    );
  }
  const save = async () => {
    setBusy(true);
    const failed = await onSave(text).catch(() => 'network');
    setBusy(false);
    setError(failed ?? null);
    if (!failed) setText(null);
  };
  return (
    <form
      className="mt-2"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="flex gap-2">
        <input
          autoFocus
          value={text}
          maxLength={CAPTION_MAX}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setText(null);
          }}
          aria-label={t('caption')}
          placeholder={t('captionAdd')}
          className={FIELD}
        />
        <button type="submit" disabled={busy} className={SOLID}>
          {t('save')}
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-2 text-sm font-medium text-loss">
          {t(`errors.${error}`)}
        </p>
      ) : null}
    </form>
  );
}

/** Подпись — лучшее описание; нет её — кто и когда. */
export const altOf = (photo: Photo, t: (key: string, values?: Record<string, string>) => string) =>
  photo.caption ?? t('alt', { name: photo.who?.name ?? '?', when: photo.when });
