import 'server-only';

import type { Prisma } from '@prisma/client';

import type { Locale } from '@/i18n/routing';
import { ZONE } from '@/lib/calendar/scales';
import { prisma } from '@/lib/db';
import { smallKey, sourceOf, urlOf } from './keys';
import type { Folder, Photo, PhotoPage } from './types';

/** Чтение галереи. Видят все трое всё: личных фото здесь нет. */

/** Сколько фото за раз: пара экранов на мониторе, три-четыре на телефоне. */
export const PAGE = 60;
/** По ссылке на старое фото грузим всё до него, но не больше этого. */
const DEEP_MAX = 600;

const SELECT = {
  id: true,
  caption: true,
  takenAt: true,
  createdAt: true,
  uploaderId: true,
  media: { select: { storageKey: true, width: true, height: true, blurhash: true } },
  uploader: { select: { displayName: true, handle: true, avatarPreset: true } },
  tags: { where: { tag: { namespace: 'folder' } }, select: { tagId: true }, take: 1 },
  aiNotes: { orderBy: { createdAt: 'desc' }, select: { text: true }, take: 1 }
} satisfies Prisma.GalleryPhotoSelect;

type Row = Prisma.GalleryPhotoGetPayload<{ select: typeof SELECT }>;

const ORDER: Prisma.GalleryPhotoOrderByWithRelationInput[] = [{ takenAt: 'desc' }, { id: 'desc' }];

const inFolder = (folder: string | null): Prisma.GalleryPhotoWhereInput =>
  folder ? { tags: { some: { tagId: folder } } } : {};

const older = (at: Date, id: string): Prisma.GalleryPhotoWhereInput => ({
  OR: [{ takenAt: { lt: at } }, { takenAt: at, id: { lt: id } }]
});

function writer(locale: Locale, userId: string | null) {
  const month = new Intl.DateTimeFormat(locale, { timeZone: ZONE, month: 'long', year: 'numeric' });
  const day = new Intl.DateTimeFormat(locale, { timeZone: ZONE, day: 'numeric', month: 'long' });
  const dayYear = new Intl.DateTimeFormat(locale, { timeZone: ZONE, day: 'numeric', month: 'long', year: 'numeric' });
  const clock = new Intl.DateTimeFormat(locale, { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const year = new Intl.DateTimeFormat('en', { timeZone: ZONE, year: 'numeric' });
  // Названия на сайте строчные, а «г.» и «р.» после года `Intl` дописывает сам.
  const quiet = (text: string) => text.replace(/\s*[гр]\.$/, '').toLocaleLowerCase(locale);

  return (row: Row): Photo => {
    const at = row.takenAt ?? row.createdAt;
    const thisYear = year.format(at) === year.format(new Date());
    return {
      id: row.id,
      small: urlOf(smallKey(row.media.storageKey)),
      large: urlOf(row.media.storageKey),
      w: row.media.width ?? 1,
      h: row.media.height ?? 1,
      tiny: row.media.blurhash,
      caption: row.caption,
      at: at.getTime(),
      month: quiet(month.format(at)),
      when: `${quiet((thisYear ? day : dayYear).format(at))}, ${clock.format(at)}`,
      who: row.uploader
        ? { name: row.uploader.displayName.split(' ')[0], handle: row.uploader.handle, avatarPreset: row.uploader.avatarPreset }
        : null,
      mine: row.uploaderId === userId,
      source: sourceOf(row.media.storageKey),
      folder: row.tags[0]?.tagId ?? null,
      answer: row.aiNotes[0]?.text ?? null
    };
  };
}

export async function photosPage({
  locale,
  userId,
  folder,
  before,
  upTo,
  take = PAGE
}: {
  locale: Locale;
  userId: string | null;
  folder: string | null;
  /** Последнее фото, которое уже на экране. */
  before?: { at: number; id: string };
  /** Открыть сразу на этом фото: грузим всё до него и немного дальше. */
  upTo?: string;
  take?: number;
}): Promise<PhotoPage> {
  if (upTo) {
    const target = await prisma.galleryPhoto.findUnique({ where: { id: upTo }, select: { takenAt: true, createdAt: true } });
    if (target) {
      const at = target.takenAt ?? target.createdAt;
      const newer = await prisma.galleryPhoto.count({
        where: { AND: [inFolder(folder), { OR: [{ takenAt: { gt: at } }, { takenAt: at, id: { gt: upTo } }] }] }
      });
      take = Math.min(DEEP_MAX, Math.max(PAGE, newer + 20));
    }
  }
  const rows = await prisma.galleryPhoto.findMany({
    where: { AND: [inFolder(folder), before ? older(new Date(before.at), before.id) : {}] },
    orderBy: ORDER,
    take: take + 1,
    select: SELECT
  });
  return { photos: rows.slice(0, take).map(writer(locale, userId)), more: rows.length > take };
}

/** Папки по алфавиту, у каждой — сколько в ней и свежее фото на обложку. */
export async function folders(locale: Locale): Promise<Folder[]> {
  const rows = await prisma.tag.findMany({
    where: { namespace: 'folder' },
    select: {
      id: true,
      label: true,
      _count: { select: { galleryPhotos: true } },
      galleryPhotos: {
        orderBy: [{ photo: { takenAt: 'desc' } }, { photoId: 'desc' }],
        take: 1,
        select: { photo: { select: { media: { select: { storageKey: true } } } } }
      }
    }
  });
  return rows
    .map((row) => ({
      id: row.id,
      label: row.label,
      count: row._count.galleryPhotos,
      cover: row.galleryPhotos[0] ? urlOf(smallKey(row.galleryPhotos[0].photo.media.storageKey)) : null
    }))
    .sort((a, b) => a.label.localeCompare(b.label, locale));
}

export const photoCount = () => prisma.galleryPhoto.count();

/** Строка галереи в пульте: сколько всего и кто закинул последнее. */
export async function galleryPulse(): Promise<{ n: number; name: string | null }> {
  const [n, last] = await Promise.all([
    photoCount(),
    prisma.galleryPhoto.findFirst({ orderBy: { createdAt: 'desc' }, select: { uploader: { select: { displayName: true } } } })
  ]);
  return { n, name: last?.uploader.displayName.split(' ')[0] ?? null };
}
