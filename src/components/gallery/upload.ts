'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { takenFrom } from '@/lib/gallery/exif';
import { MAX_SIDE, MAX_UPLOAD } from '@/lib/gallery/types';

/**
 * Загрузка из браузера: ужать, отправить, посчитать.
 *
 * Ужимает сам браузер, до отправки: фото с айфона весит 3–8 МБ, а Vercel не
 * пропускает тело больше 4,5. Заодно на мобильном интернете это в разы
 * быстрее. Дату съёмки читаем до сжатия: вместе с EXIF она теряется.
 *
 * По два фото разом: больше — айфону не хватает памяти на распаковку, меньше —
 * долго ждать пачку.
 */

const LANES = 2;
/** Столько и меньше уходит как есть — пережимать нечего. */
const SMALL_ENOUGH = 1.5 * 1024 * 1024;
const AS_IS = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export type Failed = { file: File; folder: string | null; error: string };
export type Batch = { total: number; finished: number; ids: string[]; same: number; failed: Failed[]; folder: string | null };

const isHeic = (file: File) => /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);

async function bitmap(file: File): Promise<{ source: CanvasImageSource; w: number; h: number; close: () => void }> {
  try {
    const made = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { source: made, w: made.width, h: made.height, close: () => made.close() };
  } catch {
    // Тег <img> иногда открывает то, на чём createImageBitmap споткнулся.
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return { source: img, w: img.naturalWidth, h: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
      throw new Error(isHeic(file) ? 'heic' : 'notImage');
    }
  }
}

async function shrink(file: File): Promise<Blob> {
  const image = await bitmap(file);
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(image.w, image.h));
    if (scale === 1 && file.size <= SMALL_ENOUGH && AS_IS.has(file.type)) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.w * scale));
    canvas.height = Math.max(1, Math.round(image.h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('failed');
    // Прозрачное на белом: JPEG прозрачности не знает и залил бы чёрным.
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image.source, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.9, 0.78, 0.6]) {
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality));
      if (blob && blob.size <= MAX_UPLOAD) return blob;
    }
    throw new Error('big');
  } finally {
    image.close();
  }
}

async function takenAt(file: File): Promise<number> {
  const taken = takenFrom(new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer()));
  // Без пояса в EXIF — часы того, кто загружает.
  const at = taken ? new Date(`${taken.local}${taken.offset ?? ''}`).getTime() : NaN;
  return Number.isNaN(at) ? file.lastModified : at;
}

async function send(file: File, folder: string | null): Promise<{ id: string; duplicate: boolean }> {
  const [blob, at] = await Promise.all([shrink(file), takenAt(file)]);
  const form = new FormData();
  form.set('file', blob, 'photo');
  form.set('takenAt', String(at));
  if (folder) form.set('folder', folder);
  const res = await fetch('/api/gallery/upload', { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) }).catch(() => {
    throw new Error('network');
  });
  const data = (await res.json().catch(() => null)) as { id?: string; duplicate?: boolean; error?: string } | null;
  if (!res.ok || !data?.id) throw new Error(data?.error ?? (res.status === 413 ? 'big' : 'failed'));
  return { id: data.id, duplicate: Boolean(data.duplicate) };
}

/** `onStored` зовётся каждые несколько фото и в конце: сетка подрастает по ходу. */
export function useUploads(onStored: () => void) {
  const [batch, setBatch] = useState<Batch | null>(null);
  const queue = useRef<{ file: File; folder: string | null }[]>([]);
  const running = useRef(0);
  const stored = useRef(0);
  const tell = useRef(onStored);
  useEffect(() => {
    tell.current = onStored;
  }, [onStored]);

  const lane = useCallback(async () => {
    running.current++;
    for (let job = queue.current.shift(); job; job = queue.current.shift()) {
      const { file, folder } = job;
      try {
        const { id, duplicate } = await send(file, folder);
        stored.current++;
        setBatch((b) => b && { ...b, finished: b.finished + 1, ids: [...b.ids, id], same: b.same + Number(duplicate) });
      } catch (error) {
        const why = error instanceof Error ? error.message : 'failed';
        setBatch((b) => b && { ...b, finished: b.finished + 1, failed: [...b.failed, { file, folder, error: why }] });
      }
      if (stored.current >= 6) {
        stored.current = 0;
        tell.current();
      }
    }
    running.current--;
    if (!running.current && stored.current) {
      stored.current = 0;
      tell.current();
    }
  }, []);
  const pump = useCallback(() => {
    for (let free = LANES - running.current; free > 0; free--) void lane();
  }, [lane]);

  const add = useCallback(
    (files: File[], folder: string | null) => {
      if (!files.length) return;
      queue.current.push(...files.map((file) => ({ file, folder })));
      setBatch((b) =>
        b && b.finished < b.total
          ? { ...b, total: b.total + files.length, folder }
          : { total: files.length, finished: 0, ids: [], same: 0, failed: [], folder }
      );
      pump();
    },
    [pump]
  );

  const retry = useCallback(() => {
    const again = batch?.failed ?? [];
    if (!again.length) return;
    queue.current.push(...again.map(({ file, folder }) => ({ file, folder })));
    setBatch((b) => b && { ...b, finished: b.finished - again.length, failed: [] });
    pump();
  }, [batch, pump]);

  const busy = Boolean(batch && batch.finished < batch.total);
  // Закрыть вкладку посреди пачки — потерять остаток: браузер переспросит.
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  return { batch, busy, add, retry, clear: () => setBatch(null) };
}
