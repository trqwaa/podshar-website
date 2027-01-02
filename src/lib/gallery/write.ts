import 'server-only';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { cleanName } from '@/lib/auth/names';
import { prisma } from '@/lib/db';
import { dropFiles } from '@/lib/media/store';
import { smallKey } from './keys';
import { BATCH_MAX, CAPTION_MAX, FOLDER_MAX, type GalleryResult } from './types';

/**
 * Всё, что галерея может менять. Зовут действия сайта (`actions.ts`, человек —
 * из сессии) и мопс в телеге (человек — из привязки).
 *
 * **Папки общие**: завести, переименовать, переложить фото и убрать папку может
 * любой из троих. Убрать папку — не удалить фото, они остаются в галерее.
 * **Подпись и удаление — только у своих фото.**
 *
 * Папка — строка `tags` с `namespace: 'folder'`. Фото лежит в одной: кладя в
 * новую, из старой вынимаем.
 */

const FOLDERS_MAX = 60;

const Label = z.string().transform(cleanName).pipe(z.string().min(1).max(FOLDER_MAX));
const Id = z.string().min(1).max(40);
const Ids = z.array(Id).min(1).max(BATCH_MAX);

export const refresh = () => revalidatePath('/[locale]/(app)/gallery', 'layout');

/** Завести папку. Такая уже есть, пусть и другими буквами, — отдаём её. */
export async function makeFolder(input: unknown): Promise<GalleryResult> {
  const label = Label.safeParse(input);
  if (!label.success) return { error: 'folderName' };
  const all = await prisma.tag.findMany({ where: { namespace: 'folder' }, select: { id: true, label: true } });
  const same = all.find((f) => f.label.toLowerCase() === label.data.toLowerCase());
  if (same) return { ok: true, id: same.id };
  if (all.length >= FOLDERS_MAX) return { error: 'folderMany' };
  const made = await prisma.tag.create({
    data: { namespace: 'folder', label: label.data, slug: `folder-${randomUUID()}` },
    select: { id: true }
  });
  refresh();
  return { ok: true, id: made.id };
}

export async function renameFolder(id: unknown, input: unknown): Promise<GalleryResult> {
  const parsed = z.object({ id: Id, label: Label }).safeParse({ id, label: input });
  if (!parsed.success) return { error: 'folderName' };
  const all = await prisma.tag.findMany({ where: { namespace: 'folder', NOT: { id: parsed.data.id } }, select: { label: true } });
  if (all.some((f) => f.label.toLowerCase() === parsed.data.label.toLowerCase())) return { error: 'folderTaken' };
  const done = await prisma.tag.updateMany({ where: { id: parsed.data.id, namespace: 'folder' }, data: { label: parsed.data.label } });
  refresh();
  return done.count ? { ok: true } : { error: 'gone' };
}

/** Убрать папку. Фото остаются: исчезает только связь. */
export async function dropFolder(id: unknown): Promise<GalleryResult> {
  const parsed = Id.safeParse(id);
  if (!parsed.success) return { error: 'gone' };
  await prisma.tag.deleteMany({ where: { id: parsed.data, namespace: 'folder' } });
  refresh();
  return { ok: true };
}

/** Переложить фото в папку, `null` — вынуть из папок. */
export async function movePhotos(ids: unknown, folder: unknown): Promise<GalleryResult> {
  const parsed = z.object({ ids: Ids, folder: Id.nullable() }).safeParse({ ids, folder });
  if (!parsed.success) return { error: 'gone' };
  const target = parsed.data.folder;
  if (target && !(await prisma.tag.findFirst({ where: { id: target, namespace: 'folder' }, select: { id: true } }))) return { error: 'gone' };
  const photos = await prisma.galleryPhoto.findMany({ where: { id: { in: parsed.data.ids } }, select: { id: true } });
  await prisma.$transaction([
    prisma.galleryPhotoTag.deleteMany({ where: { photoId: { in: photos.map((p) => p.id) }, tag: { namespace: 'folder' } } }),
    ...(target ? [prisma.galleryPhotoTag.createMany({ data: photos.map((p) => ({ photoId: p.id, tagId: target })) })] : [])
  ]);
  refresh();
  return { ok: true };
}

export async function captionFor(userId: string, id: unknown, input: unknown): Promise<GalleryResult> {
  const parsed = z.object({ id: Id, text: z.string().trim().max(CAPTION_MAX) }).safeParse({ id, text: input });
  if (!parsed.success) return { error: 'caption' };
  const done = await prisma.galleryPhoto.updateMany({
    where: { id: parsed.data.id, uploaderId: userId },
    data: { caption: parsed.data.text || null }
  });
  refresh();
  return done.count ? { ok: true } : { error: 'notMine' };
}

/**
 * Удалить свои фото. Сначала строки в базе, потом файлы: упади второе — в
 * хранилище останется мусор, а наоборот в галерее осталась бы дыра.
 */
export async function dropPhotosFor(userId: string, ids: unknown): Promise<GalleryResult> {
  const parsed = Ids.safeParse(ids);
  if (!parsed.success) return { error: 'gone' };
  const mine = await prisma.galleryPhoto.findMany({
    where: { id: { in: parsed.data }, uploaderId: userId },
    select: { mediaId: true, media: { select: { storageKey: true } } }
  });
  if (!mine.length) return { error: 'notMine' };
  await prisma.mediaAsset.deleteMany({ where: { id: { in: mine.map((p) => p.mediaId) } } });
  await dropFiles(mine.flatMap((p) => [p.media.storageKey, smallKey(p.media.storageKey)]));
  refresh();
  return { ok: true };
}
