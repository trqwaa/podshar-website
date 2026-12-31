import { NextResponse } from 'next/server';
import { z } from 'zod';

import { readSession } from '@/lib/auth/session';
import { recordViews } from '@/lib/cinema/catalog';
import { Views } from '@/lib/cinema/wire';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ views: Views });

/**
 * Последние карточки ленты, когда страницу закрывают или сворачивают.
 *
 * Обычные баллы едут действием (`feedNext`), но уходящая страница его не
 * дождётся: браузер обрывает запросы. `navigator.sendBeacon` доставляет и
 * после закрытия, а слать он умеет только на адрес. Человек — из сессии, как у
 * действий: чужие баллы отсюда не поставить.
 */
export async function POST(request: Request) {
  const session = await readSession().catch(() => null);
  if (!session) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'invalid' }, { status: 400 });
  await recordViews(session.userId, parsed.data.views);
  return new NextResponse(null, { status: 204 });
}
