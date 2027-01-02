import 'server-only';

import type { Locale } from '@/i18n/routing';
import { CANONICAL_ORIGIN } from '@/lib/auth/origin';
import { prisma } from '@/lib/db';
import { takePhoto } from '@/lib/gallery/intake';
import { makeFolder, movePhotos, refresh } from '@/lib/gallery/write';
import { storageReady } from '@/lib/media/store';
import { json } from './slang';

/**
 * Фото через мопса в телеге — в галерею сайта (1.90).
 *
 * - **В личку** от привязанного: скинул — лежит на сайте. Альбом приходит
 *   отдельными сообщениями, поэтому ответ один на альбом, а на каждое фото —
 *   реакция.
 * - **Папка** — `#название` в подписи или следующим сообщением; после фото бот
 *   показывает готовые папки кнопками. Кнопки — обычная клавиатура, она шлёт
 *   простое сообщение: кнопкам под сообщением нужен `callback_query`, а вебхук
 *   подписан только на `message`.
 * - **В группе** — только по просьбе: `/photo` ответом на фото. Сам бот из чата
 *   ничего не забирает. Хозяин фото — тот, кто его прислал, если он привязан:
 *   удалить своё должен мочь он.
 *
 * Последняя пачка человека — в `countdowns`, `tg-batch:<номер в телеге>`, одна
 * строка на человека. Нужна, чтобы «#лето» после альбома подхватило весь
 * альбом, даже если часть фото ещё едет.
 */

const API = process.env.TELEGRAM_API_BASE ?? 'https://api.telegram.org';
/** Больше боту телеграм не отдаёт. */
const TG_MAX = 20 * 1024 * 1024;
/** Столько живёт пачка: «#лето» через полчаса — уже не про неё. */
const BATCH_MS = 30 * 60_000;
const FOLDER_KEYS = 8;

type TgFile = { file_id: string; file_size?: number; width?: number; mime_type?: string };
export type PhotoMessage = {
  message_id: number;
  date: number;
  chat: { id: number };
  caption?: string;
  photo?: TgFile[];
  document?: TgFile;
  media_group_id?: string;
};
type Member = { id: string; locale: Locale };
type T = (key: string, values?: Record<string, string | number>) => string;
type Call = (method: string, body: Record<string, unknown>) => Promise<unknown>;
type Batch = { group: string | null; ids: string[]; folder: string | null };

/** Фото в сообщении: самое большое из сжатых или «файлом» — там и дата, и качество. */
export function photoIn(message: PhotoMessage): TgFile | null {
  if (message.document?.mime_type?.startsWith('image/')) return message.document;
  return message.photo?.reduce((best, next) => ((next.width ?? 0) > (best.width ?? 0) ? next : best)) ?? null;
}

/** `#лето_2026` → «лето 2026»: в хештеге пробелов не бывает. */
export function folderIn(text: string): { folder: string | null; rest: string } {
  const tag = text.match(/(?:^|\s)#([\p{L}\p{N}_-]{1,40})/u);
  if (!tag) return { folder: null, rest: text.trim() };
  return { folder: tag[1].replace(/_+/g, ' ').trim() || null, rest: text.replace(tag[0], ' ').replace(/\s+/g, ' ').trim() };
}

async function download(file: TgFile, call: Call): Promise<Buffer | 'big' | null> {
  if ((file.file_size ?? 0) > TG_MAX) return 'big';
  const info = (await call('getFile', { file_id: file.file_id })) as { file_path?: string } | null;
  if (!info?.file_path) return null;
  try {
    const response = await fetch(`${API}/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${info.file_path}`, {
      signal: AbortSignal.timeout(15_000),
      cache: 'no-store'
    });
    return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
  } catch (error) {
    // Без адреса: в нём токен.
    console.warn('[podshar] telegram: файл не скачался:', error instanceof Error ? error.name : error);
    return null;
  }
}

const batchKey = (tgId: number) => `tg-batch:${tgId}`;

/** Поменять пачку под замком: фото альбома приходят одновременно, каждое своим запросом. */
async function withBatch<R>(tgId: number, work: (batch: Batch | null) => { next: Batch; result: R }): Promise<R> {
  const key = batchKey(tgId);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
    const row = await tx.countdown.findUnique({ where: { key } });
    const live = row && Date.now() - row.targetAt.getTime() < BATCH_MS;
    const { next, result } = work(live ? json<Batch>(row.label, { group: null, ids: [], folder: null }) : null);
    const label = JSON.stringify(next);
    await tx.countdown.upsert({ where: { key }, update: { label, targetAt: new Date() }, create: { key, label, targetAt: new Date() } });
    return result;
  });
}

const link = (locale: Locale, query: string) => `${CANONICAL_ORIGIN}/${locale}/gallery${query}`;

/** Забрать фото из сообщения в галерею и ответить. */
export async function photoToGallery({
  message,
  tgId,
  owner,
  locale,
  caption,
  isGroup,
  replyTo,
  t,
  call
}: {
  message: PhotoMessage;
  /** Кто прислал или попросил: его пачка. */
  tgId: number;
  owner: Member;
  locale: Locale;
  caption: string;
  isGroup: boolean;
  replyTo?: number;
  t: T;
  call: Call;
}): Promise<void> {
  const chat = message.chat.id;
  const say = (text: string, extra: Record<string, unknown> = {}) =>
    call('sendMessage', {
      chat_id: chat,
      text,
      link_preview_options: { is_disabled: true },
      ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
      ...extra
    });
  const file = photoIn(message);
  if (!file) return void (await say(t('photoHow')));
  if (!storageReady()) return void (await say(t('photoOff')));

  const group = message.media_group_id ?? null;
  const named = folderIn(caption);
  const made = named.folder ? await makeFolder(named.folder) : null;
  const ownFolder = made?.id ?? null;
  // Пачка заводится до скачивания: «#лето», присланное следом, её уже застанет.
  // Первое фото альбома отвечает за весь альбом.
  const opened = await withBatch(tgId, (batch) => {
    const same = batch && group && batch.group === group;
    const next = same ? { ...batch, folder: ownFolder ?? batch.folder } : { group, ids: [], folder: ownFolder };
    return { next, result: !same };
  });
  if (group && opened && !isGroup) await say(t('photoAlbum', { url: link(locale, '') }));

  const bytes = await download(file, call);
  if (bytes === 'big') return void (await say(t('photoBig')));
  const taken = bytes
    ? await takePhoto({ bytes, uploaderId: owner.id, source: 'telegram', caption: named.rest, takenAt: new Date(message.date * 1000) })
    : ({ error: 'failed' } as const);
  if ('error' in taken) {
    return void (await say(t({ off: 'photoOff', notImage: 'photoBad', full: 'photoFull', failed: 'photoFailed' }[taken.error])));
  }

  const now = await withBatch(tgId, (batch) => {
    const current = batch && batch.group === group ? batch : { group, ids: [], folder: ownFolder };
    const next = { ...current, ids: [...new Set([...current.ids, taken.id])].slice(-200) };
    return { next, result: next };
  });
  // Папка могла прийти с другим фото альбома или отдельным сообщением.
  if (now.folder) await movePhotos(now.ids, now.folder);
  refresh();

  await call('setMessageReaction', { chat_id: chat, message_id: message.message_id, reaction: [{ type: 'emoji', emoji: '👌' }] });
  const url = link(locale, `?photo=${taken.id}`);
  if (group && !isGroup) {
    if (opened && !now.folder) await askFolder(say, t);
    return;
  }
  if (taken.duplicate) return void (await say(t('photoSame', { url })));
  if (now.folder) {
    const folder = await prisma.tag.findUnique({ where: { id: now.folder }, select: { label: true } });
    return void (await say(t('photoSavedIn', { folder: folder?.label ?? named.folder ?? '', url })));
  }
  await say(t('photoSaved', { url }));
  if (!isGroup) await askFolder(say, t);
}

/** Готовые папки кнопками. Папок нет — не спрашиваем: про «#» написано в /help. */
async function askFolder(say: (text: string, extra?: Record<string, unknown>) => Promise<unknown>, t: T) {
  const rows = await prisma.tag.findMany({
    where: { namespace: 'folder' },
    select: { label: true, _count: { select: { galleryPhotos: true } } }
  });
  const keys = rows
    .sort((a, b) => b._count.galleryPhotos - a._count.galleryPhotos)
    .map((row) => `#${row.label.replace(/\s+/g, '_')}`)
    // Папка с «!» или «&» в названии хештегом не набирается — кнопки у неё нет.
    .filter((key) => folderIn(key).rest === '')
    .slice(0, FOLDER_KEYS);
  if (!keys.length) return;
  const keyboard = Array.from({ length: Math.ceil(keys.length / 2) }, (_, i) => keys.slice(i * 2, i * 2 + 2).map((text) => ({ text })));
  await say(t('photoAsk'), { reply_markup: { keyboard, one_time_keyboard: true, resize_keyboard: true } });
}

/** «#лето» отдельным сообщением в личке: последнюю пачку — в эту папку. */
export async function folderForBatch(tgId: number, chat: number, name: string, t: T, call: Call): Promise<void> {
  const say = (text: string) => call('sendMessage', { chat_id: chat, text, reply_markup: { remove_keyboard: true } });
  const row = await prisma.countdown.findUnique({ where: { key: batchKey(tgId) } });
  if (!row || Date.now() - row.targetAt.getTime() >= BATCH_MS) return void (await say(t('photoNoBatch')));
  const folder = await makeFolder(name);
  if (!folder.id) return void (await say(t('photoFailed')));
  const { ids, group } = await withBatch(tgId, (batch) => {
    const next = { group: batch?.group ?? null, ids: batch?.ids ?? [], folder: folder.id! };
    return { next, result: next };
  });
  if (ids.length) await movePhotos(ids, folder.id);
  const label = (await prisma.tag.findUnique({ where: { id: folder.id }, select: { label: true } }))?.label ?? name;
  // Альбом мог доехать не весь: сколько в нём фото, ещё неизвестно.
  await say(group || !ids.length ? t('photoMoving', { folder: label }) : t('photoMoved', { n: ids.length, folder: label }));
}
