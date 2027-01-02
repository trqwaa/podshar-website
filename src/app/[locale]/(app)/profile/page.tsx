import { NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';

import { Imports } from '@/components/gym/Imports';
import { Connections } from '@/components/profile/Connections';
import { LookForm } from '@/components/profile/LookForm';
import { IMPORTS, clientMessages } from '@/i18n/client-messages';
import { CANONICAL_ORIGIN } from '@/lib/auth/origin';

import {
  BirthdayForm,
  BirthdaysAdmin,
  GameAccountForm,
  IdentityForm,
  InviteForm,
  PasswordForm,
  SessionsForm,
  VoiceForm
} from '@/components/profile/ProfileForms';
import { birthdayOf, birthdaysOf } from '@/lib/birthdays';
import { dayKey } from '@/lib/calendar/scales';
import { prisma } from '@/lib/db';
import { readSession } from '@/lib/auth/session';
import { guestModeAllowed } from '@/lib/auth/config';
import { isTheme } from '@/lib/shop/catalog';
import { pultLookOf, themeKey } from '@/lib/shop/data';
import { resolveLocale } from '@/lib/locale';
import { redirect } from '@/i18n/routing';

export async function generateMetadata({
  params
}: {
  params: Promise<{ locale: string }>;
}) {
  const locale = resolveLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: 'profile' });
  return { title: t('title') };
}

const GROUPS = ['look', 'me', 'links', 'games', 'entry', 'owner'] as const;

/** Заголовок группы настроек: слово между карточками, на него ведут ссылки сверху. */
function Group({ id, title }: { id: (typeof GROUPS)[number]; title: string }) {
  return (
    <h2 id={id} className="scroll-mt-20 px-2 pt-6 text-2xl font-semibold tracking-tight text-ink sm:px-3">
      {title}
    </h2>
  );
}

/**
 * The profile page.
 *
 * Everything about *you* that the site can change, in one place: who you are,
 * when your birthday is, how you sign in, and — if you own the place — who else
 * may, and whose birthday to unlock. The home station
 * used to live here too; it moved to `/trains`, where the rest of the train
 * things are.
 *
 * It reads the session directly rather than taking the member from the layout.
 * The layout hands down a display shape (name, handle, avatar); this page needs
 * the record, including the fields nothing else renders, and it needs to be
 * certain whose record it is.
 */
export default async function ProfilePage({
  params
}: {
  params: Promise<{ locale: string }>;
}) {
  const locale = resolveLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: 'profile' });
  const tShop = await getTranslations({ locale, namespace: 'shop' });

  const session = await readSession();
  if (!session) {
    // Only reachable in development without a database; the layout already
    // turns everyone else away.
    if (guestModeAllowed()) redirect({ href: '/', locale });
    return null;
  }

  const { user } = session;

  // Все аккаунты, отмеченный первым. Их может быть несколько — смурфы, старый
  // аккаунт, чужой на посмотреть, — и список под полем избавляет от привычки
  // держать ссылки на них где-то в заметках.
  // День рождения: свой и кто его разблокирует. Владельцу — ещё и у всех, с
  // кнопкой «разблокировать».
  const [games, own, owner, members, sleepKey, tgLink, look, mine] = await Promise.all([
    prisma.gameAccount.findMany({
      where: { userId: user.id },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
      select: { game: true, externalId: true, tag: true, isPrimary: true }
    }),
    birthdayOf(user.id),
    prisma.user.findFirst({ where: { role: 'OWNER' }, orderBy: { createdAt: 'asc' }, select: { displayName: true } }),
    user.role === 'OWNER'
      ? prisma.user.findMany({ orderBy: { createdAt: 'asc' }, select: { id: true, displayName: true } })
      : null,
    prisma.countdown.findUnique({ where: { key: `sleep-token:${user.id}` }, select: { targetAt: true } }),
    prisma.countdown.findUnique({ where: { key: `tg-link:${user.id}` }, select: { label: true } }),
    // Оформление: что надето и что взято за шар.
    pultLookOf(user.id),
    prisma.countdown.findUnique({ where: { key: themeKey(user.id) }, select: { label: true } })
  ]);
  const theme = isTheme(mine?.label) ? mine.label : null;
  // Бот в телеге: карточка есть, только когда бот задан на Vercel.
  const tgBot = process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, '') || null;
  const dates = members ? await birthdaysOf(members.map((member) => member.id)) : null;
  const dota = games.filter((g) => g.game === 'DOTA2');
  const brawl = games.filter((g) => g.game === 'BRAWL_STARS');

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 p-3 sm:gap-4 sm:p-4">
      <header className="block-card animate-rise-in flex flex-col gap-2 px-6 py-8 sm:px-8">
        <p className="ps-label">{t('label')}</p>
        <h1 className="text-greeting font-medium leading-tight text-ink">{t('title')}</h1>
        <p className="max-w-xl text-base leading-relaxed text-ink-muted">{t('intro')}</p>
        {/* Группы — временно: настройки переедут в свою вкладку. */}
        <nav aria-label={t('groups.label')} className="mt-2 flex flex-wrap gap-x-5">
          {GROUPS.filter((id) => id !== 'owner' || user.role === 'OWNER').map((id) => (
            <a key={id} href={`#${id}`} className="inline-flex min-h-11 items-center text-[0.9375rem] font-semibold text-ink-muted transition-colors hover:text-ink">
              {t(`groups.${id}`)}
            </a>
          ))}
        </nav>
      </header>

      <Group id="look" title={t('groups.look')} />
      <div className="animate-rise-in [animation-delay:40ms]">
        <LookForm look={look} owned={theme ? { id: theme, name: tShop(`theme.${theme}.name`) } : null} />
      </div>

      <Group id="me" title={t('groups.me')} />

      <div className="animate-rise-in [animation-delay:60ms]">
        <IdentityForm
          member={{
            displayName: user.displayName,
            handle: user.handle,
            email: user.email,
            locale: user.locale,
            timeZone: user.timeZone,
            avatarPreset: user.avatarPreset
          }}
        />
      </div>

      {/* Якорь: напоминание над новостями ведёт сюда, а не на верх страницы. */}
      <div id="birthday" className="animate-rise-in scroll-mt-20 [animation-delay:90ms]">
        <BirthdayForm
          born={own.born}
          owner={owner?.displayName ?? ''}
          thisYear={Number(dayKey(new Date()).slice(0, 4))}
        />
      </div>

      <Group id="links" title={t('groups.links')} />
      {/* Подключения: сон из «Здоровья», уведомления мопса и бот в телеге. Ключ уведомлений —
          с сервера, при запросе: добавили его на Vercel — и без пересборки. */}
      <div id="connections" className="animate-rise-in scroll-mt-20 [animation-delay:105ms]">
        <Connections
          sleepSince={sleepKey?.targetAt.getTime() ?? null}
          pushKey={process.env.VAPID_PUBLIC_KEY ?? null}
          sleepUrl={`${CANONICAL_ORIGIN}/api/gym/sleep`}
          telegram={tgBot ? { bot: tgBot, linked: tgLink ? (tgLink.label.split('|')[1] ?? '') : null } : null}
        />
      </div>

      {/* Голосовой ввод: отправлять ли сразу, как замолчал. */}
      <div id="voice" className="animate-rise-in scroll-mt-20 [animation-delay:108ms]">
        <VoiceForm />
      </div>

      {/* Загрузки из чужих приложений — переехали сюда из зала (1.55). */}
      <div id="imports" className="animate-rise-in scroll-mt-20 [animation-delay:110ms]">
        <NextIntlClientProvider locale={locale} messages={await clientMessages(locale, IMPORTS)} timeZone="Europe/Zurich">
          <Imports />
        </NextIntlClientProvider>
      </div>

      <Group id="games" title={t('groups.games')} />
      {/* Якорь: плитка в шторке ведёт сюда, а не на верх страницы. Человек,
          нажавший «привязать аккаунт», пришёл за одним полем, и искать его
          самому среди пяти блоков — работа, которую он не просил. */}
      <div id="dota" className="animate-rise-in scroll-mt-20 [animation-delay:120ms]">
        <GameAccountForm game="dota" accounts={dota} />
      </div>

      <div id="brawl" className="animate-rise-in scroll-mt-20 [animation-delay:135ms]">
        <GameAccountForm game="brawl" accounts={brawl} />
      </div>

      <Group id="entry" title={t('groups.entry')} />
      <div className="animate-rise-in [animation-delay:150ms]">
        <PasswordForm />
      </div>

      <div className="animate-rise-in [animation-delay:180ms]">
        <SessionsForm />
      </div>

      {/* The allowlist is the whole membership model, so only the owner may add
          to it. Hidden rather than disabled: a button you may never press is
          noise, and the action checks the role again on the server anyway. */}
      {user.role === 'OWNER' ? <Group id="owner" title={t('groups.owner')} /> : null}
      {user.role === 'OWNER' ? (
        <div className="animate-rise-in [animation-delay:240ms]">
          <InviteForm />
        </div>
      ) : null}

      {members && dates ? (
        <div className="animate-rise-in [animation-delay:270ms]">
          <BirthdaysAdmin
            members={members.map((member) => ({ id: member.id, name: member.displayName, born: dates.get(member.id) ?? null }))}
          />
        </div>
      ) : null}
    </div>
  );
}
