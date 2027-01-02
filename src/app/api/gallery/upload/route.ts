import { NextResponse } from 'next/server';

import { readSession } from '@/lib/auth/session';
import { takePhoto } from '@/lib/gallery/intake';
import { MAX_UPLOAD } from '@/lib/gallery/types';
import { refresh } from '@/lib/gallery/write';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Фото с сайта — по одному на запрос. Браузер уже ужал его: Vercel не
 * пропускает тело больше 4,5 МБ. Вся работа — в `takePhoto`, общей с телегой и
 * будущей камерой.
 */
export async function POST(request: Request) {
  const session = await readSession().catch(() => null);
  if (!session) return NextResponse.json({ error: 'signedOut' }, { status: 401 });
  if (Number(request.headers.get('content-length') ?? 0) > MAX_UPLOAD + 64 * 1024) {
    return NextResponse.json({ error: 'big' }, { status: 413 });
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof Blob)) return NextResponse.json({ error: 'notImage' }, { status: 400 });
  if (file.size > MAX_UPLOAD) return NextResponse.json({ error: 'big' }, { status: 413 });

  const folder = form?.get('folder');
  const taken = Number(form?.get('takenAt'));
  const result = await takePhoto({
    bytes: Buffer.from(await file.arrayBuffer()),
    uploaderId: session.userId,
    source: 'site',
    folder: typeof folder === 'string' && folder ? folder : null,
    takenAt: Number.isFinite(taken) && taken > 0 ? new Date(taken) : null
  });
  if ('error' in result) {
    return NextResponse.json(result, { status: result.error === 'notImage' ? 415 : result.error === 'full' ? 507 : 503 });
  }
  refresh();
  return NextResponse.json(result);
}
