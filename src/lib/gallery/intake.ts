import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import sharp from 'sharp';

import { zurichAt } from '@/lib/calendar/events';
import { dayKey } from '@/lib/calendar/scales';
import { prisma } from '@/lib/db';
import { dropFiles, putFile, storageReady } from '@/lib/media/store';
import { takenFrom } from './exif';
import { smallKey } from './keys';
import { CAPTION_MAX, MAX_SIDE, type PhotoSource } from './types';

/**
 * Приём фото — один на всех: сайт, мопс в телеге и камера (Podshar cam).
 *
 * Что здесь происходит с каждым фото, откуда бы оно ни пришло:
 * 1. Отпечаток присланных байтов. Такое уже есть — отдаём то же фото. Поэтому
 *    камера и телеграм могут слать одно и то же сколько угодно раз: связь
 *    рвётся, повтор дубля не делает.
 * 2. Картинка пересобирается: поворот по метке, не больше `MAX_SIDE`, WebP.
 *    Метаданные при этом отваливаются — и место съёмки вместе с ними.
 * 3. Рядом ложится маленькая для сетки, а в базу — совсем крошечная заглушка.
 *
 * Тип файла решают не имя и не заголовок, а сам разбор: не картинка — ошибка.
 * SVG не принимаем, он мог бы нести скрипт.
 *
 * Функция с `uploaderId` в аргументах — не в `'use server'`-файле: там каждый
 * экспорт — открытый POST.
 */

const SMALL_SIDE = 800;
const FORMATS = new Set(['jpeg', 'png', 'webp', 'gif', 'heif']);
/** Бесплатно у R2 — 10 ГБ. Останавливаемся раньше: платной галерея не станет сама. */
export const STORAGE_LIMIT = 9.5 * 1024 ** 3;

export type Intake = { id: string; duplicate: boolean } | { error: 'off' | 'notImage' | 'full' | 'failed' };

export async function usedBytes(): Promise<number> {
  return (await prisma.mediaAsset.aggregate({ _sum: { bytes: true } }))._sum.bytes ?? 0;
}

export async function takePhoto({
  bytes,
  uploaderId,
  source,
  caption,
  folder,
  takenAt
}: {
  bytes: Buffer;
  uploaderId: string;
  source: PhotoSource;
  caption?: string | null;
  /** id папки. Исчезла, пока фото ехало, — фото ляжет без папки. */
  folder?: string | null;
  /** Когда снято, если в самом файле даты нет: EXIF важнее. */
  takenAt?: Date | null;
}): Promise<Intake> {
  if (!storageReady()) return { error: 'off' };

  const checksum = createHash('sha256').update(bytes).digest('hex');
  const known = await existing(checksum);
  if (known) return { id: known, duplicate: true };
  if ((await usedBytes()) + bytes.length > STORAGE_LIMIT) return { error: 'full' };

  const made = await remake(bytes);
  if (!made) return { error: 'notImage' };

  const now = new Date();
  const key = `gallery/${source}/${dayKey(now).slice(0, 7)}/${randomUUID()}.webp`;
  try {
    await Promise.all([putFile(key, made.large, 'image/webp'), putFile(smallKey(key), made.small, 'image/webp')]);
  } catch (error) {
    console.warn('[podshar] фото не легло в хранилище:', error instanceof Error ? error.message : error);
    await dropFiles([key, smallKey(key)]);
    return { error: 'failed' };
  }

  const tag = folder ? await prisma.tag.findFirst({ where: { id: folder, namespace: 'folder' }, select: { id: true } }) : null;
  try {
    const media = await prisma.mediaAsset.create({
      data: {
        storageKey: key,
        kind: 'IMAGE',
        mimeType: 'image/webp',
        bytes: made.large.length + made.small.length,
        width: made.width,
        height: made.height,
        blurhash: made.tiny,
        checksum,
        uploaderId,
        galleryPhoto: {
          create: {
            uploaderId,
            caption: caption?.trim().slice(0, CAPTION_MAX) || null,
            takenAt: sane(made.takenAt ?? takenAt, now),
            tags: tag ? { create: { tagId: tag.id } } : undefined
          }
        }
      },
      select: { galleryPhoto: { select: { id: true } } }
    });
    return { id: media.galleryPhoto!.id, duplicate: false };
  } catch (error) {
    await dropFiles([key, smallKey(key)]);
    // То же фото пришло дважды одновременно: второй упёрся в уникальный
    // отпечаток. Отдаём то, что записал первый.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const first = await existing(checksum);
      if (first) return { id: first, duplicate: true };
    }
    console.warn('[podshar] фото не записалось:', error instanceof Error ? error.message : error);
    return { error: 'failed' };
  }
}

async function existing(checksum: string): Promise<string | null> {
  const row = await prisma.mediaAsset.findUnique({ where: { checksum }, select: { galleryPhoto: { select: { id: true } } } });
  return row?.galleryPhoto?.id ?? null;
}

async function remake(bytes: Buffer) {
  try {
    const meta = await sharp(bytes).metadata();
    if (!meta.format || !FORMATS.has(meta.format)) return null;
    const upright = sharp(bytes).rotate();
    const fit = (side: number) => upright.clone().resize(side, side, { fit: 'inside', withoutEnlargement: true });
    const [large, small, tiny] = await Promise.all([
      fit(MAX_SIDE).webp({ quality: 84 }).toBuffer({ resolveWithObject: true }),
      fit(SMALL_SIDE).webp({ quality: 74 }).toBuffer(),
      fit(16).webp({ quality: 40 }).toBuffer()
    ]);
    const taken = meta.exif ? takenFrom(meta.exif) : null;
    return {
      large: large.data,
      small,
      tiny: `data:image/webp;base64,${tiny.toString('base64')}`,
      width: large.info.width,
      height: large.info.height,
      takenAt: taken
        ? taken.offset
          ? new Date(`${taken.local}${taken.offset}`)
          : zurichAt(taken.local.slice(0, 10), taken.local.slice(11, 16))
        : null
    };
  } catch {
    return null;
  }
}

/** Дата из 1970-го или из будущего — сбитые часы камеры, а не дата. */
function sane(at: Date | null | undefined, now: Date): Date {
  if (!at || Number.isNaN(at.getTime())) return now;
  return at.getTime() < Date.UTC(1990, 0, 1) || at.getTime() > now.getTime() + 86_400_000 ? now : at;
}
