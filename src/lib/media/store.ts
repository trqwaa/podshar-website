import 'server-only';

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AwsClient } from 'aws4fetch';

/**
 * Хранилище файлов: куда ложатся фото галереи (1.90).
 *
 * На проде — любое S3-совместимое, у нас Cloudflare R2: 10 ГБ бесплатно,
 * скачивание не считается, и оно отдельно от базы — переполнится оно, сайт
 * жив. У хранилища Neon лимит скачивания общий с базой, и превысив его, Neon
 * останавливает базу, то есть весь сайт (`docs/GALLERY.md`, «Почему R2»).
 *
 * В разработке без ключей файлы ложатся в папку `.media/` рядом с проектом. На
 * проде без ключей хранилища нет: галерея открывается, закидывать некуда.
 *
 * Бакет закрытый. Браузер сюда не ходит: отдаёт `/api/gallery/file` после
 * проверки сессии.
 */

const ENV = () => {
  const bucket = process.env.S3_BUCKET?.trim();
  // Cloudflare показывает адрес с именем бакета в конце. Вставили как есть — отрезаем.
  const address = process.env.S3_ENDPOINT?.trim().replace(/\/+$/, '');
  return {
    endpoint: bucket && address?.endsWith(`/${bucket}`) ? address.slice(0, -bucket.length - 1) : address,
    bucket,
    id: process.env.S3_ACCESS_KEY_ID?.trim(),
    secret: process.env.S3_SECRET_ACCESS_KEY?.trim()
  };
};

const DISK = path.join(process.cwd(), '.media');
const TIMEOUT_MS = 15_000;

type Mode = 's3' | 'disk' | 'none';

function mode(): Mode {
  const { endpoint, bucket, id, secret } = ENV();
  if (endpoint && bucket && id && secret) return 's3';
  return process.env.NODE_ENV === 'production' ? 'none' : 'disk';
}

/** Есть ли куда класть. Нет — галерея показывает, что хранилище не подключено. */
export const storageReady = () => mode() !== 'none';

function s3(key: string) {
  const { endpoint, bucket, id, secret } = ENV();
  const client = new AwsClient({ accessKeyId: id!, secretAccessKey: secret!, service: 's3', region: 'auto', retries: 2 });
  return { client, url: `${endpoint}/${bucket}/${key}` };
}

export async function putFile(key: string, body: Buffer, type: string): Promise<void> {
  if (mode() === 'disk') {
    const file = path.join(/* turbopackIgnore: true */ DISK, key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body);
    return;
  }
  const { client, url } = s3(key);
  const res = await client.fetch(url, {
    method: 'PUT',
    headers: { 'content-type': type },
    body: new Uint8Array(body),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  // Тело ответа хранилища в ошибку не кладём: в нём бывает имя бакета и ключа.
  if (!res.ok) throw new Error(`storage put ${res.status}`);
}

export async function getFile(key: string): Promise<ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer> | null> {
  if (mode() === 'none') return null;
  if (mode() === 'disk') {
    const file = await readFile(path.join(/* turbopackIgnore: true */ DISK, key)).catch(() => null);
    return file ? new Uint8Array(file) : null;
  }
  const { client, url } = s3(key);
  const res = await client.fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`storage get ${res.status}`);
  return res.body;
}

/** Стереть файлы. Не вышло — в лог: строки в базе уже нет, останется лишь мусор. */
export async function dropFiles(keys: string[]): Promise<void> {
  if (mode() === 'none') return;
  await Promise.all(
    keys.map(async (key) => {
      try {
        if (mode() === 'disk') return await rm(path.join(/* turbopackIgnore: true */ DISK, key), { force: true });
        const { client, url } = s3(key);
        const res = await client.fetch(url, { method: 'DELETE', signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!res.ok && res.status !== 404) throw new Error(`storage delete ${res.status}`);
      } catch (error) {
        console.warn('[podshar] файл не стёрся:', error instanceof Error ? error.message : error);
      }
    })
  );
}
