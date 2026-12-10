import { timingSafeEqual } from 'node:crypto';
import { after, NextResponse } from 'next/server';

import { authConfigured } from '@/lib/auth/config';
import { botConfigured, handleUpdate, type TgUpdate } from '@/lib/telegram/bot';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Вебхук бота в телеге (1.70). Телеграм шлёт сюда каждое сообщение группы и
 * лички с ботом; адрес и секрет ставит `scripts/telegram-setup.mjs`.
 *
 * Звать может только телеграм: он кладёт `TELEGRAM_WEBHOOK_SECRET` в заголовок
 * `X-Telegram-Bot-Api-Secret-Token`. Нет секрета или токена — маршрута как бы
 * нет (404): закрыто, а не открыто, как всё на сайте.
 *
 * Отвечаем сразу, а работаем после ответа (`after`): телеграм ждёт ответа
 * считанные секунды и шлёт апдейт заново, а `/games` может ждать OpenDota.
 */
export async function POST(request: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !botConfigured() || !authConfigured()) return new NextResponse(null, { status: 404 });
  const got = Buffer.from(request.headers.get('x-telegram-bot-api-secret-token') ?? '');
  const want = Buffer.from(secret);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return new NextResponse(null, { status: 401 });

  const update = (await request.json().catch(() => null)) as TgUpdate | null;
  if (update && Number.isFinite(update.update_id)) {
    after(() =>
      handleUpdate(update).catch((error) => {
        console.warn('[podshar] telegram: апдейт не разобрался:', error instanceof Error ? error.message : error);
      })
    );
  }
  return NextResponse.json({ ok: true });
}
