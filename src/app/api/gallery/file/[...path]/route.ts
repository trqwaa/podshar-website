import { NextResponse } from 'next/server';

import { readSession } from '@/lib/auth/session';
import { isPhotoFile, keyOfFile } from '@/lib/gallery/keys';
import { getFile } from '@/lib/media/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Файл из хранилища — только своим и только фото галереи: имя проверяется по
 * шаблону (`isPhotoFile`), бакет закрытый, браузер в него не ходит.
 *
 * Имя файла не переиспользуется никогда, поэтому браузер держит его год и
 * второй раз не спрашивает.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const path = (await params).path.join('/');
  if (!isPhotoFile(path)) return new NextResponse(null, { status: 404 });
  const session = await readSession().catch(() => null);
  if (!session) return new NextResponse(null, { status: 401 });
  try {
    const body = await getFile(keyOfFile(path));
    if (!body) return new NextResponse(null, { status: 404 });
    return new NextResponse(body, {
      headers: { 'content-type': 'image/webp', 'cache-control': 'private, max-age=31536000, immutable' }
    });
  } catch (error) {
    console.warn('[podshar] фото не отдалось:', error instanceof Error ? error.message : error);
    return new NextResponse(null, { status: 502 });
  }
}
