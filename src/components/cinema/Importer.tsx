'use client';

import { useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/routing';

import { UploadIcon } from '@/components/Icons';
import { importBegin, importChunk, importEnrich, importExpand, importFinish } from '@/lib/cinema/actions';
import {
  IMPORT_BATCH,
  LETTERBOXD_FILES,
  letterboxdFileName,
  looksLikeImdb,
  looksLikeLetterboxd,
  parseImdb,
  parseLetterboxd,
  type Parsed
} from '@/lib/cinema/parse';
import { readZip } from '@/lib/cinema/zip';
import type { ImportHistory } from '@/lib/cinema/types';
import { BUTTON, GHOST, GHOST_LIGHT } from './styles';

/**
 * Импорт: файл разбирается здесь, в браузере, и уходит на сервер пачками по
 * `IMPORT_BATCH` строк — пара тысяч оценок одним запросом упёрлась бы в
 * таймаут функции. Потом, если есть ключ TMDB, — постеры, описания и люди
 * пачками по шестнадцать, и соседи того, что зашло. Закрыл вкладку посреди —
 * недотянутое останется и дотянется кнопкой.
 *
 * IMDb — CSV из «Your Ratings → Export» (или Watchlist). Letterboxd — ZIP из
 * «Settings → Data → Export your data» или один его CSV. С 17 декабря 2026 —
 * ещё Кинопоиск (таблица оценок), Shikimori (JSON или XML), MyAnimeList
 * (`.xml.gz`) и Trakt (ZIP или JSON): разбор — `parse-more.ts`. Что это за
 * файл, решается по содержимому, а не по кнопке: окно одно.
 */

/** Название площадки на экране. Кинопоиск — из каталога: у него есть русское имя. */
const SOURCE_NAMES: Record<string, string> = {
  imdb: 'IMDb',
  letterboxd: 'Letterboxd',
  shikimori: 'Shikimori',
  mal: 'MyAnimeList',
  trakt: 'Trakt'
};

/** `.gz` (выгрузка MyAnimeList) — распаковать тем, что умеет сам браузер. */
async function gunzip(file: File): Promise<ArrayBuffer> {
  const stream = file.stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'reading' }
  | { kind: 'error'; key: 'unknown' | 'broken' | 'signedOut' | 'invalid' | 'generic' }
  | { kind: 'preview'; parsed: Parsed }
  | { kind: 'saving'; done: number; total: number }
  | { kind: 'enriching'; left: number }
  | { kind: 'expanding' }
  | { kind: 'stalled' }
  | { kind: 'done'; saved: number };

/** Сколько раз подряд пачка TMDB может ничего не сдвинуть, прежде чем сдаться. */
const PATIENCE = 2;
const MAX_ROUNDS = 400;

export function Importer({
  history,
  pending,
  catalog,
  tmdb
}: {
  history: ImportHistory;
  pending: number;
  catalog: number;
  tmdb: boolean;
}) {
  const t = useTranslations('cinema.import');
  const locale = useLocale();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  const working = phase.kind === 'saving' || phase.kind === 'enriching' || phase.kind === 'expanding' || phase.kind === 'reading';

  async function read(file: File) {
    setPhase({ kind: 'reading' });
    try {
      let parsed: Parsed | null = null;
      const name = file.name.toLowerCase();
      // Разбор Кинопоиска, Trakt, Shikimori и MAL — только когда выбрали файл:
      // со страницей кино его везти незачем.
      const { decodeText, isTraktFile, looksLikeKinopoisk, looksLikeMalXml, looksLikeShikimori, looksLikeTrakt, parseKinopoisk, parseMalXml, parseShikimori, parseTrakt } = await import('@/lib/cinema/parse-more');
      if (/\.zip$/i.test(name) || file.type === 'application/zip') {
        const data = await file.arrayBuffer();
        const files = await readZip(data, LETTERBOXD_FILES);
        if (Object.keys(files).length) parsed = parseLetterboxd(files);
        else {
          // Не Letterboxd — значит Trakt: все его JSON.
          const json = await readZip(data, isTraktFile);
          if (Object.keys(json).length) parsed = parseTrakt(json);
        }
      } else {
        const text = /\.gz$/i.test(name) ? decodeText(await gunzip(file)) : decodeText(await file.arrayBuffer());
        if (looksLikeImdb(text)) parsed = parseImdb(text);
        else if (looksLikeShikimori(text)) parsed = parseShikimori(text);
        else if (looksLikeTrakt(text)) parsed = parseTrakt({ [name]: text });
        else if (looksLikeMalXml(text)) parsed = parseMalXml(text, /shiki/.test(name) ? 'shikimori' : 'mal');
        else if (looksLikeKinopoisk(text)) parsed = parseKinopoisk(text);
        else if (looksLikeLetterboxd(text)) parsed = parseLetterboxd({ [letterboxdFileName(file.name, text)]: text });
      }
      setPhase(parsed && parsed.rows.length ? { kind: 'preview', parsed } : { kind: 'error', key: 'unknown' });
    } catch {
      setPhase({ kind: 'error', key: 'broken' });
    }
  }

  async function run(parsed: Parsed) {
    const begin = await importBegin({ source: parsed.source, rows: parsed.rows.length }).catch(() => ({ error: 'generic' }));
    if (!('id' in begin) || !begin.id) {
      setPhase({ kind: 'error', key: errorKey(begin.error) });
      return;
    }
    let saved = 0;
    for (let at = 0; at < parsed.rows.length; at += IMPORT_BATCH) {
      setPhase({ kind: 'saving', done: at, total: parsed.rows.length });
      const res = await importChunk({ source: parsed.source, rows: parsed.rows.slice(at, at + IMPORT_BATCH) }).catch(() => ({ error: 'generic' }));
      if ('error' in res && res.error) {
        setPhase({ kind: 'error', key: errorKey(res.error) });
        return;
      }
      saved += ('saved' in res ? res.saved : 0) ?? 0;
    }
    await importFinish({ id: begin.id, saved, skipped: parsed.skipped }).catch(() => undefined);
    if (tmdb) {
      const ok = await pull();
      if (!ok) return;
    }
    setPhase({ kind: 'done', saved });
    router.refresh();
  }

  /** Дотянуть TMDB и соседей. Ложь — TMDB перестал отвечать. */
  async function pull(): Promise<boolean> {
    let stuck = 0;
    let last = Infinity;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const res = await importEnrich().catch(() => ({ error: 'generic' }));
      const left = 'left' in res ? (res.left ?? 0) : last;
      if ('error' in res && res.error === 'signedOut') {
        setPhase({ kind: 'error', key: 'signedOut' });
        return false;
      }
      setPhase({ kind: 'enriching', left });
      if (left === 0) break;
      stuck = left >= last ? stuck + 1 : 0;
      last = left;
      if (stuck >= PATIENCE) {
        setPhase({ kind: 'stalled' });
        return false;
      }
    }
    setPhase({ kind: 'expanding' });
    for (let round = 0; round < 40; round++) {
      const res = await importExpand().catch(() => ({ error: 'generic' }));
      if (!('left' in res) || !res.left) break;
    }
    return true;
  }

  const drop = (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files[0];
    if (file && !working) void read(file);
  };

  const sourceName = (source: string) => (source === 'kinopoisk' ? t('kinopoisk') : (SOURCE_NAMES[source] ?? source));
  const dateOf = (iso: string) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Zurich' }).format(new Date(iso));

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-5 sm:px-6 lg:px-8">
      <p className="text-[0.9375rem] leading-snug text-ink-muted">{t('lead')}</p>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={`block-card flex flex-col items-center gap-3 border-dashed px-4 py-8 text-center transition-colors ${over ? 'bg-sunk' : ''}`}
      >
        <UploadIcon className="h-7 w-7 text-ink-muted" />
        <button type="button" disabled={working} onClick={() => input.current?.click()} className={BUTTON}>
          {t('pick')}
        </button>
        <p className="ps-label">{t('drop')}</p>
        <input
          ref={input}
          type="file"
          accept=".csv,.zip,.json,.xml,.gz,.xls,.html,.htm,.txt,text/csv,application/zip,application/json,application/gzip"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void read(file);
          }}
        />
        <Status phase={phase} />
        {phase.kind === 'preview' ? (
          <div className="flex w-full flex-col items-center gap-3">
            <div className="text-sm">
              <p className="font-semibold">
                {t('preview', { source: sourceName(phase.parsed.source), n: phase.parsed.rows.length })}
              </p>
              <p className="text-ink-muted">
                {t('previewRated', { n: phase.parsed.counts.rated })} · {t('previewWant', { n: phase.parsed.counts.want })}
              </p>
              {phase.parsed.skipped ? <p className="text-ink-muted">{t('skipped', { n: phase.parsed.skipped })}</p> : null}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => void run(phase.parsed)} className={BUTTON}>
                {t('start')}
              </button>
              <button type="button" onClick={() => setPhase({ kind: 'idle' })} className={GHOST}>
                {t('cancel')}
              </button>
            </div>
          </div>
        ) : null}
      </div>
      <p className="ps-label normal-case">{t('privacy')}</p>

      {!tmdb ? <p className="rounded-block bg-sunk px-4 py-3 text-sm leading-snug">{t('noTmdb')}</p> : null}
      {tmdb && pending > 0 && !working ? (
        <div className="flex items-center justify-between gap-3 rounded-block bg-sunk px-4 py-3 text-sm">
          <span>{t('pending', { n: pending })}</span>
          <button
            type="button"
            className={GHOST_LIGHT}
            onClick={async () => {
              setPhase({ kind: 'enriching', left: pending });
              if (await pull()) {
                setPhase({ kind: 'done', saved: 0 });
                router.refresh();
              }
            }}
          >
            {t('pull')}
          </button>
        </div>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Source name="IMDb" how={t('imdbHow')} />
        <Source name="Letterboxd" how={t('letterboxdHow')} />
        <Source name={t('kinopoisk')} how={t('kinopoiskHow')} />
        <Source name="Trakt" how={t('traktHow')} />
        <Source name="Shikimori" how={t('shikimoriHow')} tag={t('anime')} />
        <Source name="MyAnimeList" how={t('malHow')} tag={t('anime')} />
      </section>

      {history.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="ps-label">{t('history')}</h2>
          <ul className="flex flex-col divide-y divide-rule-soft rounded-block border-2 border-rule bg-surface">
            {history.map((h, k) => (
              <li key={k} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span>{t('historyLine', { source: sourceName(h.source), date: dateOf(h.at) })}</span>
                <span className="text-ink-muted">{h.finished ? t('historySaved', { n: h.saved }) : t('unfinished')}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <p className="text-sm text-ink-muted">{t('catalog', { n: catalog })}</p>

    </div>
  );
}

function errorKey(error: unknown): 'signedOut' | 'invalid' | 'generic' {
  return error === 'signedOut' || error === 'invalid' ? error : 'generic';
}

function Source({ name, how, tag }: { name: string; how: string; tag?: string }) {
  return (
    <div className="block-card flex flex-col gap-1.5 p-4">
      <h2 className="flex items-center gap-2 text-base font-bold">
        {name}
        {tag ? <span className="rounded-full bg-sunk px-2 py-0.5 text-xs font-semibold lowercase text-ink-muted">{tag}</span> : null}
      </h2>
      <p className="text-sm leading-snug text-ink-muted">{how}</p>
    </div>
  );
}

function Status({ phase }: { phase: Phase }) {
  const t = useTranslations('cinema.import');
  switch (phase.kind) {
    case 'reading':
      return <p className="ps-label animate-pulse">{t('reading')}</p>;
    case 'error':
      return <p className="text-sm font-semibold text-loss">{phase.key === 'unknown' || phase.key === 'broken' ? t(phase.key) : t(`errors.${phase.key}`)}</p>;
    case 'saving':
      return <Progress label={t('saving', { done: phase.done, total: phase.total })} share={phase.total ? phase.done / phase.total : 0} />;
    case 'enriching':
      return <Progress label={t('enriching', { left: phase.left })} />;
    case 'expanding':
      return <Progress label={t('expanding')} />;
    case 'stalled':
      return <p className="text-sm font-semibold">{t('stalled')}</p>;
    case 'done':
      return <p className="text-sm font-semibold text-win">{t('done', { n: phase.saved })}</p>;
    default:
      return null;
  }
}

function Progress({ label, share }: { label: string; share?: number }) {
  return (
    <div role="status" className="flex w-full max-w-sm flex-col gap-1.5">
      <p className="text-sm font-semibold">{label}</p>
      <div className="h-2 overflow-hidden rounded-full bg-sunk">
        <div
          className={`h-full rounded-full bg-ink transition-[width] duration-300 ${share === undefined ? 'w-1/3 animate-pulse' : ''}`}
          style={share === undefined ? undefined : { width: `${Math.max(4, share * 100)}%` }}
        />
      </div>
    </div>
  );
}
