import { NextResponse } from 'next/server';

import { authConfigured } from '@/lib/auth/config';
import { readSession } from '@/lib/auth/session';
import { catchBy, leaveNow } from '@/lib/travel/plan';
import { homeStation } from '@/lib/travel/saved';
import { tripEvent } from '@/lib/travel/trip';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * «Когда выезжать» для строки события в календаре.
 *
 * Своим маршрутом после отрисовки, а не на сервере страницы: календарь
 * отдаёт события на весь видимый отрезок, вплоть до года, и спрашивать SBB
 * про каждое значило бы держать сетку, пока не ответят все. Строку
 * спрашивает браузер — только для событий открытого дня и только когда она
 * уже на экране.
 *
 * Закрыт сессией, как `/api/sbb`: у SBB потолок около тысячи запросов в
 * сутки на адрес. Откуда ехать — станция человека из сессии; куда и к
 * скольки — из базы по номеру события. Из браузера приходит только номер.
 */
export async function GET(request: Request) {
  if (!authConfigured()) return answer({ state: 'none' });

  let session = null;
  try {
    session = await readSession();
  } catch {
    session = null;
  }
  if (!session) return NextResponse.json({ state: 'signedOut' }, { status: 401 });

  const id = new URL(request.url).searchParams.get('event') ?? '';
  const [event, home] = await Promise.all([tripEvent(id), homeStation(session.userId)]);

  if (!event || event.allDay || !event.station) return answer({ state: 'none' });
  if (!home) return answer({ state: 'noHome' });
  if (home.id === event.station.id) return answer({ state: 'there' });

  const started = event.startsAt.getTime() <= Date.now();
  try {
    const journey = started
      ? await leaveNow(home.id, event.station.id)
      : await catchBy(home.id, event.station.id, event.startsAt);
    if (!journey) return answer({ state: 'none' });
    return answer({
      state: 'ok',
      started,
      departs: journey.departs,
      arrives: journey.arrives,
      delay: journey.delay,
      platform: journey.platform,
      line: journey.legs[0]?.line ?? null
    });
  } catch (error) {
    console.warn('[podshar] SBB не ответили на «когда выезжать»:', error instanceof Error ? error.message : error);
    return answer({ state: 'failed' });
  }
}

function answer(body: Record<string, unknown>) {
  return NextResponse.json(body, { headers: { 'cache-control': 'private, no-store' } });
}
