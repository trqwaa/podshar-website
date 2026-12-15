import { NextResponse, type NextRequest } from 'next/server';

import { guestModeAllowed } from '@/lib/auth/config';
import { readSession } from '@/lib/auth/session';
import { POSTER_FILE, POSTER_SIZES } from '@/lib/cinema/poster';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Постер кино через наш адрес: браузер в CDN TMDB не ходит (правило сайта
 * про чужие картинки). В базе — только путь постера, сама картинка нигде не
 * хранится: сервер берёт её у TMDB и отдаёт дальше.
 *
 * Не прокси куда угодно: путь проверяется по шаблону TMDB (`/<буквы>.jpg`),
 * ширина — только из фиксированного набора, хост — только image.tmdb.org.
 * Ключ TMDB картинкам не нужен. Только JPEG и PNG: SVG с нашего адреса мог
 * бы нести скрипт.
 *
 * Путь у TMDB не меняется: новый постер — новый файл. Поэтому браузер держит
 * ответ год. Закрыт сессией, как остальные маршруты сайта.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ size: string; file: string }> }) {
  const { size, file } = await params;
  if (!(POSTER_SIZES as readonly string[]).includes(size) || !POSTER_FILE.test(file)) {
    return new NextResponse(null, { status: 404 });
  }
  if (!guestModeAllowed()) {
    const session = await readSession().catch(() => null);
    if (!session) return new NextResponse(null, { status: 401 });
  }
  try {
    const res = await fetch(`https://image.tmdb.org/t/p/${size}/${file}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000)
    });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !res.body || !/^image\/(jpeg|png)\b/.test(type)) return new NextResponse(null, { status: 404 });
    return new NextResponse(res.body, {
      headers: { 'content-type': type, 'cache-control': 'private, max-age=31536000, immutable' }
    });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
