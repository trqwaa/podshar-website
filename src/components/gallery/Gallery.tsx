'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';

import { CheckIcon, CrossIcon, FolderIcon, PencilIcon, PlusIcon, UploadIcon } from '@/components/Icons';
import { Link, useRouter } from '@/i18n/routing';
import { editCaption, editFolder, morePhotos, newFolder, putInFolder, removeFolder, removePhotos } from '@/lib/gallery/actions';
import { BATCH_MAX, FOLDER_MAX, type Folder, type Photo, type PhotoPage } from '@/lib/gallery/types';
import { FolderPicker } from './FolderPicker';
import { Sure } from './Sure';
import { altOf, Viewer } from './Viewer';
import { DANGER, FIELD, ROUND, SOFT, SOLID } from './styles';
import { useUploads } from './upload';

/**
 * Галерея: шапка с загрузкой, папки обложками и сетка по месяцам.
 *
 * Загрузка живёт здесь, а сетка — в `Grid` с ключом по папке: перешёл в другую
 * папку — сетка новая, а пачка, которая ещё едет, едет дальше.
 *
 * Открытое фото — в адресе, после решётки (`#photo=`): ссылку можно бросить в
 * чат, «назад» на телефоне закрывает фото, а не уводит со страницы.
 *
 * Именно решётка, а не `?photo=`: поменяй параметр через `history.pushState`, и
 * следующий же `router.refresh()` в Next 16.5 видит чужое дерево и
 * перезагружает страницу целиком — открытое фото моргало после каждой подписи и
 * каждого удаления. `?photo=` — только вход снаружи (мопс в телеге, новости):
 * сервер грузит сетку до этого фото, а адрес тут же переписывается на решётку.
 */
export function Gallery({
  page,
  folders,
  folder,
  total,
  cover,
  used,
  openId,
  canAdd
}: {
  page: PhotoPage;
  folders: Folder[];
  folder: string | null;
  total: number;
  /** Обложка «всех» — самое свежее фото. */
  cover: string | null;
  /** «занято 120 МБ из 10 ГБ», готовой строкой. */
  used: string;
  openId: string | null;
  canAdd: boolean;
}) {
  const t = useTranslations('gallery');
  const router = useRouter();
  const uploads = useUploads(useCallback(() => router.refresh(), [router]));
  const [picking, setPicking] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  const active = folders.find((f) => f.id === folder) ?? null;

  const { add } = uploads;
  // Бросить файлы в любое место страницы или вставить из буфера.
  useEffect(() => {
    if (!canAdd) return;
    let depth = 0;
    const files = (data: DataTransfer | null) => [...(data?.files ?? [])].filter((f) => f.type.startsWith('image/') || /\.hei[cf]$/i.test(f.name));
    const dragged = (e: DragEvent) => Boolean(e.dataTransfer?.types.includes('Files'));
    const enter = (e: DragEvent) => {
      if (!dragged(e)) return;
      depth++;
      setOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!dragged(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(false);
    };
    const hover = (e: DragEvent) => {
      if (dragged(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!dragged(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      add(files(e.dataTransfer), folder);
    };
    const paste = (e: ClipboardEvent) => {
      const got = files(e.clipboardData);
      if (got.length) add(got, folder);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', hover);
    window.addEventListener('drop', drop);
    window.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', hover);
      window.removeEventListener('drop', drop);
      window.removeEventListener('paste', paste);
    };
  }, [canAdd, add, folder]);

  const { batch, busy } = uploads;
  return (
    <div className="grid grid-cols-1 content-start gap-3 p-3 sm:gap-4 sm:p-4">
      <section className="block-card animate-rise-in flex flex-wrap items-end justify-between gap-4 px-6 py-6 sm:px-8">
        <div>
          <h1 className="text-2xl font-semibold leading-tight text-ink sm:text-3xl">{t('title')}</h1>
          <p className="ps-label mt-1">
            {t('count', { n: total })}
            {total ? ` · ${used}` : ''}
          </p>
        </div>
        {canAdd ? (
          <div className="flex gap-2">
            {page.photos.length ? (
              <button type="button" onClick={() => setPicking(!picking)} aria-pressed={picking} className={SOFT}>
                {picking ? t('cancel') : t('pick')}
              </button>
            ) : null}
            <button type="button" onClick={() => input.current?.click()} className={SOLID}>
              <UploadIcon />
              {t('add')}
            </button>
            <input
              ref={input}
              type="file"
              accept="image/*"
              multiple
              tabIndex={-1}
              aria-hidden="true"
              className="hidden"
              onChange={(e) => {
                add([...(e.target.files ?? [])], folder);
                // Иначе тот же файл второй раз не выбрать: событие не придёт.
                e.target.value = '';
              }}
            />
          </div>
        ) : null}
      </section>

      {batch ? (
        <section className="block-card px-5 py-4 sm:px-8" aria-live="polite">
          <div className="flex items-center gap-3">
            <p className="min-w-0 flex-1 text-[0.9375rem] font-semibold text-ink">
              {busy
                ? t('sending', { at: Math.min(batch.total, batch.finished + 1), of: batch.total })
                : batch.ids.length
                  ? t('sent', { n: batch.ids.length - batch.same })
                  : t('sentNone')}
              {!busy && batch.same ? <span className="font-medium text-ink-muted"> {t('same', { n: batch.same })}</span> : null}
            </p>
            {!busy && batch.ids.length && !batch.folder ? (
              <button type="button" onClick={() => setSorting(true)} className={SOFT}>
                <FolderIcon />
                {t('toFolder')}
              </button>
            ) : null}
            {!busy ? (
              <button type="button" onClick={uploads.clear} aria-label={t('close')} className={ROUND}>
                <CrossIcon />
              </button>
            ) : null}
          </div>
          {busy ? (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-sunk">
              <div
                className="h-full origin-left rounded-full bg-accent transition-transform duration-300"
                style={{ transform: `scaleX(${Math.max(0.03, batch.finished / batch.total)})` }}
              />
            </div>
          ) : null}
          {batch.failed.length ? (
            <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
              <ul className="min-w-0 space-y-1 text-sm text-ink-muted">
                {[...new Set(batch.failed.map((f) => f.error))].map((error) => (
                  <li key={error}>
                    <span className="font-semibold text-loss">{t('failed', { n: batch.failed.filter((f) => f.error === error).length })}</span>{' '}
                    {t(`errors.${error}`)}
                  </li>
                ))}
              </ul>
              {!busy && batch.failed.some((f) => f.error === 'network' || f.error === 'failed') ? (
                <button type="button" onClick={uploads.retry} className={SOFT}>
                  {t('again')}
                </button>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      <Folders folders={folders} active={active} total={total} cover={cover} canEdit={canAdd} />

      <Grid
        key={folder ?? 'all'}
        page={page}
        folders={folders}
        folder={folder}
        openId={openId}
        canAdd={canAdd}
        picking={picking}
        onPicked={() => setPicking(false)}
      />

      {sorting && batch ? (
        <FolderPicker
          folders={folders}
          onClose={() => setSorting(false)}
          onPick={async (to) => {
            for (let i = 0; i < batch.ids.length; i += BATCH_MAX) {
              const { error } = await putInFolder(batch.ids.slice(i, i + BATCH_MAX), to);
              if (error) return error;
            }
            setSorting(false);
            uploads.clear();
            router.refresh();
          }}
        />
      ) : null}

      {over
        ? createPortal(
            <div className="pointer-events-none fixed inset-3 z-[70] grid place-items-center rounded-[20px] border-2 border-dashed border-accent bg-canvas/90">
              <p className="text-2xl font-semibold lowercase text-ink">{active ? t('dropInto', { folder: active.label }) : t('drop')}</p>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

// ─── Папки ──────────────────────────────────────────────────────────────────

const CARD = 'ps-press block w-[6.5rem] shrink-0 text-left sm:w-[8rem]';

function Cover({ src, active, children }: { src: string | null; active: boolean; children?: React.ReactNode }) {
  return (
    <span
      className={`relative grid aspect-square w-full place-items-center overflow-hidden rounded-[14px] bg-sunk text-ink-faint ${
        active ? 'ring-2 ring-ink ring-offset-2 ring-offset-canvas' : ''
      }`}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        (children ?? <FolderIcon className="h-7 w-7" />)
      )}
    </span>
  );
}

function Folders({
  folders,
  active,
  total,
  cover,
  canEdit
}: {
  folders: Folder[];
  active: Folder | null;
  total: number;
  cover: string | null;
  canEdit: boolean;
}) {
  const t = useTranslations('gallery');
  const router = useRouter();
  const [form, setForm] = useState<'new' | 'rename' | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  if (!total && !folders.length && !canEdit) return null;

  const open = (kind: 'new' | 'rename') => {
    setForm(kind);
    setName(kind === 'rename' ? (active?.label ?? '') : '');
    setError(null);
  };
  const save = () =>
    start(async () => {
      const done = await (form === 'rename' && active ? editFolder(active.id, name) : newFolder(name)).catch(() => ({ error: 'network' }) as { error?: string; id?: string });
      if (done.error) return setError(done.error);
      setForm(null);
      if (done.id) router.push({ pathname: '/gallery', query: { folder: done.id } }, { scroll: false });
      else router.refresh();
    });
  const drop = () =>
    start(async () => {
      if (!active) return;
      const done = await removeFolder(active.id).catch(() => ({ error: 'network' }));
      if (done.error) return setError(done.error);
      router.push('/gallery', { scroll: false });
    });

  const label = (text: string, n?: number) => (
    <span className="mt-2 block px-0.5">
      <span className="block truncate text-sm font-semibold leading-tight text-ink">{text}</span>
      {n === undefined ? null : <span className="block text-xs font-medium tabular-nums text-ink-muted">{n}</span>}
    </span>
  );

  return (
    <nav aria-label={t('folders')}>
      <ul className="-mx-3 flex gap-3 overflow-x-auto px-3 py-1 [scrollbar-width:none] sm:-mx-4 sm:px-4 [&::-webkit-scrollbar]:hidden">
        <li>
          <Link href="/gallery" scroll={false} aria-current={active ? undefined : 'page'} className={CARD}>
            <Cover src={cover} active={!active} />
            {label(t('all'), total)}
          </Link>
        </li>
        {folders.map((f) => (
          <li key={f.id}>
            <Link
              href={{ pathname: '/gallery', query: { folder: f.id } }}
              scroll={false}
              aria-current={f.id === active?.id ? 'page' : undefined}
              className={CARD}
            >
              <Cover src={f.cover} active={f.id === active?.id} />
              {label(f.label, f.count)}
            </Link>
          </li>
        ))}
        {canEdit ? (
          <li>
            <button type="button" onClick={() => open('new')} className={`${CARD} group`}>
              <Cover src={null} active={false}>
                <PlusIcon className="h-7 w-7 transition-colors group-hover:text-ink" />
              </Cover>
              {label(t('newFolder'))}
            </button>
          </li>
        ) : null}
      </ul>

      {form ? (
        <form
          className="mt-3 flex max-w-lg gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) save();
          }}
        >
          <input
            autoFocus
            value={name}
            maxLength={FOLDER_MAX}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setForm(null);
            }}
            aria-label={t('folderName')}
            placeholder={t('folderName')}
            className={FIELD}
          />
          <button type="submit" disabled={busy || !name.trim()} className={SOLID}>
            {form === 'rename' ? t('save') : t('create')}
          </button>
          <button type="button" onClick={() => setForm(null)} aria-label={t('cancel')} className={ROUND}>
            <CrossIcon />
          </button>
        </form>
      ) : active && canEdit ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => open('rename')} className={SOFT}>
            <PencilIcon />
            {t('rename')}
          </button>
          <Sure key={active.id} ask={t('dropFolderSure')} onSure={drop} disabled={busy} className={SOFT}>
            {t('dropFolder')}
          </Sure>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-sm font-medium text-loss">
          {t(`errors.${error}`)}
        </p>
      ) : null}
    </nav>
  );
}

// ─── Сетка ──────────────────────────────────────────────────────────────────

const idInHash = () => window.location.hash.match(/^#photo=([\w-]{1,40})$/)?.[1] ?? null;

const noop = () => () => {};
/** Мы уже в браузере? Портал рисуется только там: на сервере `document` нет. */
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

const olderThan = (edge: Photo, p: Photo) => p.at < edge.at || (p.at === edge.at && p.id < edge.id);

/** Страница обновилась: сверху — свежее с сервера, снизу — то, что уже долистали. */
function merged(fresh: PhotoPage, old: PhotoPage): PhotoPage {
  const edge = fresh.photos.at(-1);
  if (!edge || !fresh.more) return fresh;
  const tail = old.photos.filter((p) => olderThan(edge, p));
  return { photos: [...fresh.photos, ...tail], more: tail.length ? old.more : fresh.more };
}

function Grid({
  page,
  folders,
  folder,
  openId,
  canAdd,
  picking,
  onPicked
}: {
  page: PhotoPage;
  folders: Folder[];
  folder: string | null;
  openId: string | null;
  canAdd: boolean;
  picking: boolean;
  onPicked: () => void;
}) {
  const t = useTranslations('gallery');
  const router = useRouter();
  const [from, setFrom] = useState(page);
  const [list, setList] = useState(page);
  const [open, setOpen] = useState<string | null>(openId);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [moving, setMoving] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const pushed = useRef(false);
  const mounted = useMounted();

  if (from !== page) {
    setFrom(page);
    setList(merged(page, list));
  }
  if (!picking && picked.size) setPicked(new Set());

  const { photos } = list;
  const index = photos.findIndex((p) => p.id === open);

  // ── Дальше ──
  const loading = useRef(false);
  const more = useCallback(async () => {
    const last = photos.at(-1);
    if (loading.current || !list.more || !last) return;
    loading.current = true;
    const next = await morePhotos({ folder, at: last.at, id: last.id }).catch(() => null);
    loading.current = false;
    if (!next) return setError('network');
    setList((now) => {
      const edge = now.photos.at(-1);
      return { photos: [...now.photos, ...next.photos.filter((p) => !edge || olderThan(edge, p))], more: next.more };
    });
  }, [photos, list.more, folder]);

  const foot = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!foot.current) return;
    const watch = new IntersectionObserver(([e]) => e.isIntersecting && void more(), { rootMargin: '800px' });
    watch.observe(foot.current);
    return () => watch.disconnect();
  }, [more]);
  useEffect(() => {
    if (index >= 0 && index >= photos.length - 4) void more();
  }, [index, photos.length, more]);

  // ── Открытое фото и адрес ──
  const address = (id: string | null) => window.location.pathname + window.location.search + (id ? `#photo=${id}` : '');
  const asked = useRef<string | null>(null);
  useEffect(() => {
    const base = `/gallery${folder ? `?folder=${folder}` : ''}`;
    if (openId) {
      // Пришли по ссылке снаружи. Нет такого фото (удалили) — просто галерея.
      asked.current = openId;
      const found = photos.some((p) => p.id === openId);
      setOpen(found ? openId : null);
      router.replace(found ? `${base}#photo=${openId}` : base, { scroll: false });
      return;
    }
    const id = idInHash();
    if (!id || asked.current === id) return;
    // Ссылка с решёткой, открытая заново: фото на экране есть — показываем, нет —
    // просим у сервера сетку до него. Один раз: удалённого фото не дождаться.
    asked.current = id;
    if (photos.some((p) => p.id === id)) setOpen(id);
    else router.replace(`${base}${folder ? '&' : '?'}photo=${id}`, { scroll: false });
    // Список фото тут — тот, с которым страница пришла; следить за ним не надо.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);
  const show = (id: string) => {
    pushed.current = true;
    window.history.pushState(null, '', address(id));
    setOpen(id);
  };
  const turn = (id: string) => {
    window.history.replaceState(null, '', address(id));
    setOpen(id);
  };
  const close = () => {
    setOpen(null);
    if (pushed.current) window.history.back();
    else window.history.replaceState(null, '', address(null));
    pushed.current = false;
  };
  useEffect(() => {
    const onPop = () => {
      pushed.current = false;
      setOpen(idInHash());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // ── Правки: сразу на экране, страница подтягивается следом ──
  const move = async (ids: string[], to: string | null) => {
    const done = await putInFolder(ids, to);
    if (done.error) return done.error;
    setMoving(null);
    const set = new Set(ids);
    if (folder && to !== folder) {
      // Фото ушло из открытой папки: смотрим следующее, а не пустоту.
      if (open && set.has(open)) stepFrom(set);
      setList((now) => ({ ...now, photos: now.photos.filter((p) => !set.has(p.id)) }));
    } else setList((now) => ({ ...now, photos: now.photos.map((p) => (set.has(p.id) ? { ...p, folder: to } : p)) }));
    onPicked();
    router.refresh();
  };
  const stepFrom = (gone: Set<string>) => {
    const next = photos.slice(index + 1).find((p) => !gone.has(p.id)) ?? photos.slice(0, Math.max(0, index)).reverse().find((p) => !gone.has(p.id));
    if (next) turn(next.id);
    else close();
  };
  const remove = (ids: string[]) =>
    start(async () => {
      setError(null);
      const done = await removePhotos(ids).catch(() => ({ error: 'network' }));
      if (done.error) return setError(done.error);
      const set = new Set(ids);
      if (open && set.has(open)) stepFrom(set);
      setList((now) => ({ ...now, photos: now.photos.filter((p) => !set.has(p.id)) }));
      onPicked();
      router.refresh();
    });

  const months: { name: string; photos: Photo[] }[] = [];
  for (const p of photos) {
    if (months.at(-1)?.name === p.month) months.at(-1)!.photos.push(p);
    else months.push({ name: p.month, photos: [p] });
  }
  const mine = photos.filter((p) => picked.has(p.id) && p.mine).map((p) => p.id);
  const folderOf = moving?.length === 1 ? photos.find((p) => p.id === moving[0])?.folder : undefined;

  return (
    <div className={picking ? 'pb-20' : undefined}>
      {photos.length === 0 ? (
        <section className="block-card animate-rise-in px-6 py-14 text-center">
          <p className="text-lg font-semibold text-ink">{folder ? t('emptyFolder') : t('empty')}</p>
          {canAdd ? <p className="mx-auto mt-2 max-w-md text-[0.9375rem] text-ink-muted">{folder ? t('emptyFolderHint') : t('emptyHint')}</p> : null}
        </section>
      ) : null}
      {error ? (
        <p role="alert" className="mb-3 text-sm font-medium text-loss">
          {t(`errors.${error}`)}
        </p>
      ) : null}

      {months.map((month) => (
        <section key={month.name} className="mb-6 last:mb-0">
          <h2 className="ps-label mb-2.5 px-0.5">{month.name}</h2>
          {/* Ряды ровные по высоте, а фото — своих пропорций: ширина растёт
              вместе с соотношением сторон. Считает браузер, без скрипта. */}
          <ul className="flex flex-wrap gap-1.5 [--row:7.25rem] sm:gap-2 sm:[--row:13rem]">
            {month.photos.map((p) => {
              const ratio = Math.min(2.2, Math.max(0.56, p.w / p.h));
              const on = picked.has(p.id);
              return (
                <li key={p.id} style={{ flexGrow: ratio, flexBasis: `calc(var(--row) * ${ratio})` }} className="min-w-0">
                  <button
                    type="button"
                    aria-label={altOf(p, t)}
                    aria-pressed={picking ? on : undefined}
                    onClick={() => {
                      if (!picking) return show(p.id);
                      const next = new Set(picked);
                      if (!next.delete(p.id)) next.add(p.id);
                      setPicked(next);
                    }}
                    style={{ aspectRatio: ratio, backgroundImage: p.tiny ? `url("${p.tiny}")` : undefined }}
                    className="group relative block w-full overflow-hidden rounded-[10px] bg-sunk bg-cover bg-center"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={p.small}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className={`h-full w-full object-cover transition-opacity duration-180 ${picking && !on ? 'opacity-70' : 'group-hover:opacity-90'}`}
                    />
                    {picking ? (
                      <span
                        className={`absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full border-2 border-surface ${
                          on ? 'bg-accent text-accent-ink' : 'bg-ink/25 text-transparent'
                        }`}
                      >
                        <CheckIcon className="h-3.5 w-3.5" />
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
            <li aria-hidden="true" className="basis-0 grow-[999]" />
          </ul>
        </section>
      ))}
      {list.more ? (
        <div ref={foot} className="py-6 text-center">
          <button type="button" onClick={() => void more()} className={SOFT}>
            {t('more')}
          </button>
        </div>
      ) : null}

      {picking
        ? createPortal(
            <div
              role="toolbar"
              aria-label={t('pick')}
              className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[52] mx-auto flex max-w-xl items-center gap-2 rounded-[20px] border-2 border-rule bg-surface p-2.5 pl-4"
            >
              <p className="min-w-0 flex-1 truncate text-sm font-semibold tabular-nums text-ink">{t('picked', { n: picked.size })}</p>
              <button type="button" disabled={!picked.size || picked.size > BATCH_MAX || busy} onClick={() => setMoving([...picked])} className={SOFT}>
                <FolderIcon />
                {t('toFolder')}
              </button>
              {mine.length ? (
                <Sure key={mine.length} ask={t('removeSure')} onSure={() => remove(mine.slice(0, BATCH_MAX))} disabled={busy} className={DANGER}>
                  {mine.length === picked.size ? t('remove') : t('removeMine', { n: mine.length })}
                </Sure>
              ) : null}
              <button type="button" onClick={onPicked} aria-label={t('cancel')} className={ROUND}>
                <CrossIcon />
              </button>
            </div>,
            document.body
          )
        : null}

      {/* По ссылке `?photo=` фото открыто с первого кадра, а портала на сервере
          нет: без этой проверки страница по ссылке из телеги отвечала 500. */}
      {mounted && index >= 0 ? (
        <Viewer
          photos={photos}
          folders={folders}
          index={index}
          blocked={Boolean(moving)}
          onIndex={(i) => turn(photos[i].id)}
          onClose={close}
          onFolder={() => setMoving([photos[index].id])}
          onRemove={() => remove([photos[index].id])}
          onCaption={async (text) => {
            const { id } = photos[index];
            const done = await editCaption(id, text);
            if (done.error) return done.error;
            setList((now) => ({ ...now, photos: now.photos.map((p) => (p.id === id ? { ...p, caption: text.trim() || null } : p)) }));
            router.refresh();
          }}
        />
      ) : null}
      {moving ? <FolderPicker folders={folders} current={folderOf} onPick={(to) => move(moving, to)} onClose={() => setMoving(null)} /> : null}
    </div>
  );
}
