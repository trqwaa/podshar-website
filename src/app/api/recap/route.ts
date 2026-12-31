import { NextResponse } from 'next/server';

import { routing, type Locale } from '@/i18n/routing';
import { guestModeAllowed } from '@/lib/auth/config';
import { readSession } from '@/lib/auth/session';
import { isFestive } from '@/lib/festive';
import { buildRecap } from '@/lib/recap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * «Итоги года» — считаются по нажатию, а не при показе главной: десяток
 * запросов по всей базе ради плитки, на которую нажмут раз-другой за неделю.
 *
 * Закрыт сессией: внутри зал, матчи и оценки всех своих. Вне новогодней недели
 * маршрута нет, как и плитки.
 */
export async function GET(request: Request) {
  const asked = new URL(request.url).searchParams.get('locale');
  const locale: Locale = routing.locales.includes(asked as Locale) ? (asked as Locale) : routing.defaultLocale;

  if (guestModeAllowed()) return NextResponse.json({ error: 'noData' }, { status: 404 });
  const session = await readSession().catch(() => null);
  if (!session) return NextResponse.json({ error: 'signedOut' }, { status: 401 });
  if (!isFestive(new Date())) return NextResponse.json({ error: 'over' }, { status: 404 });

  const payload = await buildRecap(locale, session.userId);
  return NextResponse.json(payload, { headers: { 'cache-control': 'private, no-store' } });
}
