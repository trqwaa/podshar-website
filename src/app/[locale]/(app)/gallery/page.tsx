import { getTranslations } from 'next-intl/server';

import { Gallery } from '@/components/gallery/Gallery';
import { guestModeAllowed } from '@/lib/auth/config';
import { readSession } from '@/lib/auth/session';
import { folders as allFolders, photoCount, photosPage } from '@/lib/gallery/data';
import { STORAGE_LIMIT, usedBytes } from '@/lib/gallery/intake';
import { resolveLocale } from '@/lib/locale';
import { storageReady } from '@/lib/media/store';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const locale = resolveLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: 'gallery' });
  return { title: t('title') };
}

/**
 * Галерея (1.90): общие фото троих, по месяцам и по папкам.
 *
 * Папка — в адресе (`?folder=`). `?photo=` — вход по ссылке от мопса в телеге и
 * из новостей: сетка грузится до этого фото. Дальше открытое фото живёт после
 * решётки — почему, сказано в `Gallery.tsx`.
 */
export default async function GalleryPage({
  params,
  searchParams
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ folder?: string; photo?: string }>;
}) {
  const locale = resolveLocale((await params).locale);
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'gallery' });
  const guest = guestModeAllowed();
  const userId = guest ? null : ((await readSession())?.userId ?? null);

  const folders = guest ? [] : await allFolders(locale);
  const folder = folders.find((f) => f.id === query.folder)?.id ?? null;
  const openId = typeof query.photo === 'string' ? query.photo.slice(0, 40) : null;
  const [page, total, used] = guest
    ? [{ photos: [], more: false }, 0, 0]
    : await Promise.all([photosPage({ locale, userId, folder, upTo: openId ?? undefined }), photoCount(), usedBytes()]);
  const cover = folder ? (guest ? null : ((await photosPage({ locale, userId, folder: null, take: 1 })).photos[0]?.small ?? null)) : (page.photos[0]?.small ?? null);

  const size = (bytes: number) => {
    const big = bytes >= 1024 ** 3;
    return new Intl.NumberFormat(locale, { style: 'unit', unit: big ? 'gigabyte' : 'megabyte', maximumFractionDigits: big ? 1 : 0 }).format(
      big ? bytes / 1024 ** 3 : Math.ceil(bytes / 1024 ** 2)
    );
  };

  return (
    <>
      {storageReady() ? null : (
        <p className="mx-3 mt-3 rounded-block bg-sunk px-6 py-4 text-[0.9375rem] font-medium text-ink sm:mx-4 sm:mt-4 sm:px-8">{t('off')}</p>
      )}
      <Gallery
        page={page}
        folders={folders}
        folder={folder}
        total={total}
        cover={cover}
        used={t('used', { size: size(used), limit: size(STORAGE_LIMIT) })}
        openId={openId}
        canAdd={Boolean(userId) && storageReady()}
      />
    </>
  );
}
