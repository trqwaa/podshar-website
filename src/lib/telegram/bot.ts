import 'server-only';

import { createHash } from 'node:crypto';
import { getTranslations } from 'next-intl/server';

import type { Locale } from '@/i18n/routing';
import { KNOWN_SLANG } from '@/lib/assistant/brief';
import { prisma } from '@/lib/db';
import { dayKey, shiftDay } from '@/lib/calendar/scales';
import { compareToday } from '@/lib/games-board';
import { brawler, dotaHero } from '@/lib/game-catalog';
import { activeAccount, currentBrawl, currentDota } from '@/lib/games';
import { folderForBatch, folderIn, photoIn, photoToGallery, type PhotoMessage } from './photos';
import { json, slangState, type SlangState } from './slang';
import { addWords, emptyWeek, pickSlang, seenFrom, weekOf, wordsOf, type Slang, type WeekCounts } from './words';

/**
 * Бот в телеге (1.70) — @podshar_mopsik_bot у нас в группе.
 *
 * Что умеет:
 * - **привязка**: в профиле на сайте кнопка выдаёт ссылку `t.me/<бот>?start=<код>`,
 *   бот по коду узнаёт, кто ты на подшаре. Код одноразовый, живёт 15 минут, в
 *   базе — только его SHA-256, как у приглашений;
 * - `/here` в группе от привязанного — «считай слова здесь»;
 * - **слова**: из каждого сообщения той группы к недельным счётчикам слов
 *   прибавляется единица. Текст не хранится. Раз в неделю бот выбирает новые
 *   частые слова, пишет их в группу и отдаёт мопсу на сайте в бриф;
 * - `/games` — кто сегодня во что катал: дота и бравл, из тех же снимков,
 *   что доска игр; кто сегодня не играл — когда играл последний раз;
 * - `/slang` — новые слова последних недель;
 * - **фото** в личку — в галерею сайта, `/photo` ответом на фото — то же из
 *   группы (1.90, `photos.ts`).
 *
 * Всё лежит в `countdowns`, без миграций: `tg-link:<userId>` (номер в телеге),
 * `tg-code:<хеш>`, `tg-chat`, `tg-words:<неделя>`, `tg-seen`, `tg-slang`,
 * `tg-batch:<номер в телеге>` (последние фото). Удаляя человека, убери его
 * `tg-link:` и `tg-batch:`.
 *
 * Отвечает только своим: в привязанной группе или в личке с привязанным.
 * Остальное молча игнорирует — бот публичный, найти его может кто угодно.
 */

const API = process.env.TELEGRAM_API_BASE ?? 'https://api.telegram.org';
const TIMEOUT_MS = 8000;

export const botConfigured = () => Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_WEBHOOK_SECRET);
export const botName = () => process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, '') || null;

export const sha = (value: string) => createHash('sha256').update(value).digest('hex');

async function call(method: string, body: Record<string, unknown>): Promise<unknown> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return null;
  try {
    const response = await fetch(`${API}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store'
    });
    const data = (await response.json().catch(() => null)) as { ok?: boolean; description?: string; result?: unknown } | null;
    // Описание ошибки — без адреса: в адресе токен.
    if (!data?.ok) console.warn(`[podshar] telegram ${method} не прошёл:`, response.status, data?.description ?? '');
    return data?.result ?? null;
  } catch (error) {
    console.warn(`[podshar] telegram ${method} не дошёл:`, error instanceof Error ? error.name : error);
    return null;
  }
}

const say = (chatId: number, text: string, replyTo?: number) =>
  call('sendMessage', {
    chat_id: chatId,
    text,
    link_preview_options: { is_disabled: true },
    ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {})
  });

// ─── Кто есть кто ───────────────────────────────────────────────────────────

type TgUser = { id: number; is_bot?: boolean; username?: string; first_name?: string; language_code?: string };
type TgMessage = PhotoMessage & {
  from?: TgUser;
  chat: { id: number; type: 'private' | 'group' | 'supergroup' | 'channel' };
  text?: string;
  reply_to_message?: TgMessage;
};
export type TgUpdate = { update_id: number; message?: TgMessage };

type Member = { id: string; displayName: string; locale: Locale };

async function memberOf(tgId: number): Promise<Member | null> {
  const row = await prisma.countdown.findFirst({ where: { key: { startsWith: 'tg-link:' }, label: { startsWith: `${tgId}|` } } });
  if (!row) return null;
  return prisma.user.findUnique({ where: { id: row.key.slice('tg-link:'.length) }, select: { id: true, displayName: true, locale: true } });
}

const LOCALES: Locale[] = ['ru', 'uk', 'en', 'de'];
const localeOf = (member: Member | null, from?: TgUser): Locale =>
  member?.locale ?? (LOCALES.find((l) => from?.language_code?.startsWith(l)) as Locale | undefined) ?? 'ru';

async function boundChat(): Promise<number | null> {
  const row = await prisma.countdown.findUnique({ where: { key: 'tg-chat' } });
  return row ? Number(row.label) : null;
}

/** Привязка по коду из профиля. Код гасится сразу, удачно или нет. */
async function link(code: string, from: TgUser): Promise<Member | null | 'expired'> {
  const key = `tg-code:${sha(code)}`;
  const row = await prisma.countdown.findUnique({ where: { key } });
  if (!row) return null;
  await prisma.countdown.delete({ where: { key } }).catch(() => undefined);
  if (row.targetAt.getTime() < Date.now()) return 'expired';
  const userId = row.label;
  const label = `${from.id}|${from.username ?? ''}`;
  await prisma.$transaction([
    // Один телеграм — одному человеку: старая привязка этого номера снимается.
    prisma.countdown.deleteMany({ where: { key: { startsWith: 'tg-link:' }, label: { startsWith: `${from.id}|` } } }),
    prisma.countdown.upsert({
      where: { key: `tg-link:${userId}` },
      update: { label, targetAt: new Date() },
      create: { key: `tg-link:${userId}`, label, targetAt: new Date() }
    })
  ]);
  return prisma.user.findUnique({ where: { id: userId }, select: { id: true, displayName: true, locale: true } });
}

// ─── Слова ──────────────────────────────────────────────────────────────────

/** Прибавить слова сообщения к счётчикам недели. Под замком: сообщения приходят пачками. */
async function count(message: TgMessage, updateId: number) {
  const words = wordsOf(message.text ?? message.caption ?? '');
  if (!words.length || !message.from) return;
  const week = weekOf(new Date(message.date * 1000));
  const key = `tg-words:${week}`;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('tg-words'))`;
    // Телеграм повторяет апдейт, если не дождался ответа: второй раз не считаем.
    const last = await tx.countdown.findUnique({ where: { key: 'tg-update' } });
    if (last && Number(last.label) >= updateId) return;
    const row = await tx.countdown.findUnique({ where: { key } });
    const counts = addWords(json<WeekCounts>(row?.label, emptyWeek()), message.from!.id, words);
    await tx.countdown.upsert({ where: { key }, update: { label: JSON.stringify(counts) }, create: { key, label: JSON.stringify(counts), targetAt: new Date() } });
    await tx.countdown.upsert({
      where: { key: 'tg-update' },
      update: { label: String(updateId) },
      create: { key: 'tg-update', label: String(updateId), targetAt: new Date() }
    });
  });
}

/**
 * Разобрать закончившиеся недели: выбрать новые слова, запомнить всё
 * сказанное как «уже было», стереть счётчики. Зовут вебхук (при каждом
 * сообщении — дёшево, если разбирать нечего) и утренний будильник.
 * Возвращает новые слова, чтобы бот рассказал о них в группе.
 */
export async function digest(known: Set<string>): Promise<{ week: string; words: Slang[]; baseline: boolean }[]> {
  const current = weekOf(new Date());
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('tg-words'))`;
    const rows = (await tx.countdown.findMany({ where: { key: { startsWith: 'tg-words:' } } }))
      .map((row) => ({ key: row.key, week: row.key.slice('tg-words:'.length), counts: json<WeekCounts>(row.label, emptyWeek()) }))
      .filter((row) => row.week < current)
      .sort((a, b) => a.week.localeCompare(b.week));
    if (!rows.length) return [];

    const seenRow = await tx.countdown.findUnique({ where: { key: 'tg-seen' } });
    const seen = new Set(json<string[]>(seenRow?.label, []));
    const state = json<SlangState>((await tx.countdown.findUnique({ where: { key: 'tg-slang' } }))?.label, { done: null, list: [] });
    const out: { week: string; words: Slang[]; baseline: boolean }[] = [];

    for (const row of rows) {
      const baseline = seen.size === 0;
      const already = new Set([...known, ...state.list.map((s) => s.w)]);
      const words = baseline ? [] : pickSlang(row.counts, row.week, seen, already);
      for (const word of seenFrom(row.counts)) seen.add(word);
      state.list = [...words, ...state.list].slice(0, 40);
      state.done = row.week;
      out.push({ week: row.week, words, baseline });
    }

    const save = (key: string, label: string) => tx.countdown.upsert({ where: { key }, update: { label }, create: { key, label, targetAt: new Date() } });
    await save('tg-seen', JSON.stringify([...seen]));
    await save('tg-slang', JSON.stringify(state));
    await tx.countdown.deleteMany({ where: { key: { in: rows.map((r) => r.key) } } });
    return out;
  });
}

/** Разобрать недели и рассказать о новых словах в группе. */
export async function digestAndPost(known: Set<string>) {
  const done = await digest(known);
  if (!done.length) return 0;
  const chat = await boundChat();
  if (!chat) return done.length;
  const t = await texts('ru');
  const last = done[done.length - 1];
  const fresh = done.flatMap((d) => d.words);
  const text = fresh.length ? t('slangPost', { words: fresh.map((s) => s.w).join(', ') }) : last.baseline ? t('slangBaseline') : t('slangNoneWeek');
  await say(chat, text);
  return done.length;
}

// ─── Игры ───────────────────────────────────────────────────────────────────

type T = (key: string, values?: Record<string, string | number>) => string;
const texts = async (locale: Locale) => (await getTranslations({ locale, namespace: 'telegram' })) as unknown as T;

const when = (at: Date, t: T) => {
  const today = dayKey(new Date());
  const day = dayKey(at);
  if (day === today) return t('today');
  if (day === shiftDay(today, -1)) return t('yesterday');
  const days = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
  return t('daysAgo', { days });
};

const names = (list: string[]) => {
  const counts = new Map<string, number>();
  for (const name of list) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, n]) => (n > 1 ? `${name} ×${n}` : name))
    .join(', ');
};

/** Бравлер — по каталогу, как на сайте; Supercell пишет имена капсом. */
const brawlerName = (character: string | null, payload: Record<string, unknown> | null) => {
  const known = brawler(Number(character));
  if (!known.name.startsWith('#')) return known.name;
  return typeof payload?.brawler === 'string' ? payload.brawler.toLowerCase() : known.name;
};

async function games(t: T): Promise<string> {
  const users = await prisma.user.findMany({ select: { id: true, handle: true }, orderBy: { createdAt: 'asc' } });
  // Сначала свежие матчи — тем же путём, что у шторки и доски, с потолком:
  // OpenDota бывает медленной, и бот не должен молчать из-за неё.
  await Promise.race([
    Promise.allSettled(users.flatMap((u) => [currentDota(u.id), currentBrawl(u.id)])),
    new Promise((resolve) => setTimeout(resolve, 9000))
  ]);
  const { members } = await compareToday('');
  const lines: string[] = [];
  let anyone = false;
  for (const m of members) {
    if (!m.dota.linked && !m.brawl.linked) continue;
    const parts: string[] = [];
    if (m.dota.today.length) {
      const tt = m.dota.totals;
      const heroes = names(m.dota.today.map((x) => dotaHero(Number(x.character)).name));
      parts.push(
        t('dota', { wins: tt.wins, losses: tt.losses, heroes }) +
          (tt.delta !== null ? ` ${t('mmr', { sign: tt.delta >= 0 ? '+' : '−', n: Math.abs(tt.delta) })}` : '')
      );
    }
    if (m.brawl.today.length) {
      const tt = m.brawl.totals;
      const who = names(m.brawl.today.map((x) => brawlerName(x.character, x.payload)));
      parts.push(
        t('brawl', { wins: tt.wins, losses: tt.losses, brawlers: who }) +
          (tt.delta !== null ? ` ${t('trophies', { sign: tt.delta >= 0 ? '+' : '−', n: Math.abs(tt.delta) })}` : '')
      );
    }
    if (parts.length) {
      anyone = true;
      lines.push(`${m.displayName} — ${parts.join(' · ')}`);
      continue;
    }
    lines.push(`${m.displayName} — ${await lastPlayed(users.find((u) => u.handle === m.handle)?.id, t)}`);
  }
  if (!lines.length) return t('noAccounts');
  return [anyone ? t('gamesTitle') : t('gamesNobody'), ...lines].join('\n');
}

/** Последний матч хоть когда-нибудь — для тех, кто сегодня не играл. */
async function lastPlayed(userId: string | undefined, t: T): Promise<string> {
  if (!userId) return t('idle');
  const [dota, brawl] = await Promise.all([activeAccount(userId, 'DOTA2'), activeAccount(userId, 'BRAWL_STARS')]);
  const ids = [dota?.id, brawl?.id].filter((id): id is string => Boolean(id));
  const last = ids.length ? await prisma.matchRecord.findFirst({ where: { accountId: { in: ids } }, orderBy: { playedAt: 'desc' } }) : null;
  if (!last) return t('idle');
  const who = last.game === 'DOTA2' ? dotaHero(Number(last.character)).name : brawlerName(last.character, last.payload as Record<string, unknown> | null);
  return t('lastPlayed', {
    when: when(last.playedAt, t),
    game: t(last.game === 'DOTA2' ? 'gameDota' : 'gameBrawl'),
    who,
    result: t(last.result === 'WIN' ? 'win' : last.result === 'LOSS' ? 'loss' : 'draw')
  });
}

// ─── Разбор апдейта ─────────────────────────────────────────────────────────

export async function handleUpdate(update: TgUpdate) {
  const message = update.message;
  if (!message?.from || message.from.is_bot) return;
  const text = (message.text ?? '').trim();
  const isGroup = message.chat.type === 'group' || message.chat.type === 'supergroup';
  const chat = await boundChat();

  // Команда: «/games» или «/games@podshar_mopsik_bot». Чужому боту — не нам.
  // У фото текст лежит в подписи: «/photo» можно написать и там.
  const command = (text || (message.caption ?? '').trim()).match(/^\/([a-z_]+)(?:@(\w+))?(?:\s+(.*))?$/i);
  if (command) {
    const [, name, target, rest] = command;
    if (target && botName() && target.toLowerCase() !== botName()!.toLowerCase()) return;
    const member = await memberOf(message.from.id);
    const t = await texts(localeOf(member, message.from));
    const reply = (line: string) => say(message.chat.id, line, isGroup ? message.message_id : undefined);

    if (name === 'start' && !isGroup) {
      const code = rest?.trim();
      if (!code) return reply(member ? t('helloAgain', { name: member.displayName }) : t('hello'));
      const linked = await link(code, message.from);
      if (linked === 'expired') return reply(t('codeExpired'));
      if (!linked) return reply(t('codeBad'));
      return reply(t('linked', { name: linked.displayName }));
    }
    // Дальше — только своим и только у себя.
    if (!member) return isGroup ? undefined : reply(t('notLinked'));
    if (isGroup && chat !== null && chat !== message.chat.id && name !== 'here') return;

    if (name === 'here') {
      if (!isGroup) return reply(t('hereNotGroup'));
      await prisma.countdown.upsert({
        where: { key: 'tg-chat' },
        update: { label: String(message.chat.id), targetAt: new Date() },
        create: { key: 'tg-chat', label: String(message.chat.id), targetAt: new Date() }
      });
      return reply(t('hereSet'));
    }
    if (name === 'games') return reply(await games(t));
    if (name === 'slang') {
      const { list } = await slangState();
      return reply(list.length ? t('slangList', { words: list.slice(0, 15).map((s) => s.w).join(', ') }) : t('slangEmpty'));
    }
    if (name === 'photo') {
      const own = Boolean(photoIn(message));
      const source = own ? message : message.reply_to_message;
      if (!source || !photoIn(source)) return reply(t('photoHow'));
      // Фото принадлежит тому, кто его прислал; не привязан — тому, кто попросил.
      const owner = (source.from && !source.from.is_bot ? await memberOf(source.from.id) : null) ?? member;
      return photoToGallery({
        message: source,
        tgId: message.from.id,
        owner,
        locale: localeOf(member, message.from),
        // «/photo #лето»: папка из команды, подпись — от самого фото.
        caption: [own ? '' : source.caption, rest].filter(Boolean).join(' '),
        isGroup,
        replyTo: message.message_id,
        t,
        call
      });
    }
    if (name === 'help' || name === 'start') return reply(t('help'));
    return;
  }

  // Личка: фото — в галерею, «#лето» следом — в папку.
  if (message.chat.type === 'private') {
    const hasPhoto = Boolean(photoIn(message));
    const tag = hasPhoto ? null : folderIn(text);
    if (!hasPhoto && !(tag?.folder && !tag.rest)) return;
    const member = await memberOf(message.from.id);
    const locale = localeOf(member, message.from);
    const t = await texts(locale);
    if (!member) return void (await say(message.chat.id, t('notLinked')));
    if (tag?.folder) return folderForBatch(message.from.id, message.chat.id, tag.folder, t, call);
    return photoToGallery({ message, tgId: message.from.id, owner: member, locale, caption: message.caption ?? '', isGroup: false, t, call });
  }

  // Обычное сообщение: считаем слова, только в своей группе.
  if (isGroup && chat === message.chat.id) {
    await count(message, update.update_id);
    await digestAndPost(KNOWN_SLANG);
  }
}
