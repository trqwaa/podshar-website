'use server';

import { getLocale } from 'next-intl/server';
import { z } from 'zod';

import type { Locale } from '@/i18n/routing';
import { readSession } from '@/lib/auth/session';
import { photosPage } from './data';
import type { GalleryResult, PhotoPage } from './types';
import * as write from './write';

/**
 * Кнопки галереи. Каждый экспорт здесь — открытый POST, поэтому каждый
 * начинается с сессии, и человек берётся только из неё. Сама работа —
 * в `write.ts`, ею же пользуется мопс в телеге.
 *
 * Сами фото сюда не едут: у действий потолок тела — мегабайт. Их принимает
 * `/api/gallery/upload`.
 */

async function me<T>(work: (userId: string) => Promise<T>, signedOut: T): Promise<T> {
  const session = await readSession();
  return session ? work(session.userId) : signedOut;
}

const OUT: GalleryResult = { error: 'signedOut' };

export const newFolder = async (label: string) => me(() => write.makeFolder(label), OUT);
export const editFolder = async (id: string, label: string) => me(() => write.renameFolder(id, label), OUT);
export const removeFolder = async (id: string) => me(() => write.dropFolder(id), OUT);
export const putInFolder = async (ids: string[], folder: string | null) => me(() => write.movePhotos(ids, folder), OUT);
export const editCaption = async (id: string, text: string) => me((userId) => write.captionFor(userId, id, text), OUT);
export const removePhotos = async (ids: string[]) => me((userId) => write.dropPhotosFor(userId, ids), OUT);

const More = z.object({
  folder: z.string().max(40).nullable(),
  at: z.number().int(),
  id: z.string().min(1).max(40)
});

/** Следующая порция, когда долистали. */
export async function morePhotos(input: { folder: string | null; at: number; id: string }): Promise<PhotoPage> {
  const nothing: PhotoPage = { photos: [], more: false };
  const ask = More.safeParse(input);
  if (!ask.success) return nothing;
  const locale = (await getLocale()) as Locale;
  return me(
    (userId) => photosPage({ locale, userId, folder: ask.data.folder, before: { at: ask.data.at, id: ask.data.id } }),
    nothing
  );
}
