'use client';

import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/routing';

import { editMark, setFavourite, setTitleLang } from '@/lib/cinema/actions';
import type { TitleLine } from '@/lib/cinema/types';
import { BUTTON, GHOST, INPUT } from './styles';

/**
 * Кнопки профиля, которые видит только хозяин: выбрать любимый фильм и
 * сериал, убрать из «хочу глянуть». Действия ещё раз берут человека из сессии.
 */

export function FavouritePicker({ slot, current, choices }: { slot: 'movie' | 'series'; current: TitleLine | null; choices: TitleLine[] }) {
  const t = useTranslations('cinema.profile');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (q ? choices.filter((c) => c.name.toLowerCase().includes(q)) : choices).slice(0, 40);
  }, [query, choices]);

  const pick = async (id: string | null) => {
    setBusy(true);
    const res = await setFavourite({ slot, id }).catch(() => ({ error: 'generic' }));
    setBusy(false);
    if (!('error' in res) || !res.error) {
      setOpen(false);
      router.refresh();
    }
  };

  return (
    <div className="flex gap-2">
      <button type="button" onClick={() => setOpen(true)} className={`${GHOST} !px-3 !py-1 text-xs`}>
        {current ? t('favChange') : t('favPick')}
      </button>
      {current ? (
        <button type="button" disabled={busy} onClick={() => void pick(null)} className={`${GHOST} !px-3 !py-1 text-xs`}>
          {t('favClear')}
        </button>
      ) : null}
      {open
        ? createPortal(
            <div role="dialog" aria-modal="true" aria-label={t(slot === 'movie' ? 'favMovie' : 'favSeries')} className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center">
              <button type="button" aria-label={t('favClose')} onClick={() => setOpen(false)} className="absolute inset-0 cursor-default bg-veil/50" />
              <div className="relative flex max-h-[80dvh] w-full max-w-md flex-col gap-3 rounded-t-block border-2 border-rule bg-surface p-4 sm:rounded-block">
                <p className="ps-label">{t(slot === 'movie' ? 'favMovie' : 'favSeries')}</p>
                {choices.length ? (
                  <>
                    <input
                      autoFocus
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={t('favSearch')}
                      aria-label={t('favSearch')}
                      className={INPUT}
                    />
                    <ul className="-mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto px-1">
                      {found.map((c) => (
                        <li key={c.id}>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void pick(c.id)}
                            className="flex w-full items-baseline justify-between gap-3 rounded-[10px] px-2 py-2 text-left hover:bg-sunk"
                          >
                            <span className="truncate font-semibold">{c.name}</span>
                            <span className="shrink-0 text-sm tabular-nums text-ink-muted">
                              {c.year ?? ''} {c.rating !== null ? `· ${c.rating}` : ''}
                            </span>
                          </button>
                        </li>
                      ))}
                      {found.length === 0 ? <li className="px-2 py-3 text-sm text-ink-muted">{t('favNothing')}</li> : null}
                    </ul>
                  </>
                ) : (
                  <p className="text-sm text-ink-muted">{t('favNone')}</p>
                )}
                <button type="button" onClick={() => setOpen(false)} className={`${BUTTON} self-end`}>
                  {t('favClose')}
                </button>
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

export function Unwant({ id }: { id: string }) {
  const t = useTranslations('cinema.profile');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      aria-label={t('unwantLabel')}
      onClick={async () => {
        setBusy(true);
        await editMark({ id, action: 'unwant' }).catch(() => undefined);
        router.refresh();
      }}
      className={`${GHOST} !px-3 !py-1 text-xs`}
    >
      {t('unwant')}
    </button>
  );
}

/**
 * «Названия фильмов: на языке сайта / по-английски» — некоторые фильмы
 * помнишь только по-английски (NellleT, 18 декабря 2026). Только названия:
 * описания и подписи остаются на языке страницы.
 */
export function TitleLangToggle({ current }: { current: 'site' | 'en' }) {
  const t = useTranslations('cinema.profile');
  const router = useRouter();
  const [value, setValue] = useState(current);
  const [busy, setBusy] = useState(false);
  const pick = async (lang: 'site' | 'en') => {
    if (busy || lang === value) return;
    setBusy(true);
    setValue(lang);
    const res = await setTitleLang({ lang }).catch(() => ({ error: 'generic' }));
    setBusy(false);
    if ('error' in res && res.error) setValue(value);
    else router.refresh();
  };
  return (
    <div className="flex flex-col gap-1.5 rounded-block bg-surface p-3">
      <p className="text-sm font-semibold">{t('titleLang')}</p>
      <div role="radiogroup" aria-label={t('titleLang')} className="flex flex-wrap gap-1.5">
        {(['site', 'en'] as const).map((lang) => (
          <button
            key={lang}
            type="button"
            role="radio"
            aria-checked={value === lang}
            disabled={busy}
            onClick={() => void pick(lang)}
            className={`ps-press rounded-full px-3 py-1.5 text-sm font-semibold lowercase ${value === lang ? 'bg-ink text-surface' : 'bg-sunk text-ink hover:bg-rule-soft'}`}
          >
            {t(lang === 'site' ? 'titleLangSite' : 'titleLangEn')}
          </button>
        ))}
      </div>
      <p className="text-xs text-ink-muted">{t('titleLangHint')}</p>
    </div>
  );
}
