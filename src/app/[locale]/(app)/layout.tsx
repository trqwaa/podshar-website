import { cookies, headers } from 'next/headers';
import { NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';

import { redirect } from '@/i18n/routing';
import { SIGNED_IN, clientMessages } from '@/i18n/client-messages';
import { AppShell } from '@/components/AppShell';
import { Birthday } from '@/components/Birthday';
import { DailySplash } from '@/components/DailySplash';
import { MotionProvider } from '@/components/MotionProvider';
import { Night } from '@/components/Night';
import { PatchList } from '@/components/Patches';
import { CURRENT_VERSION } from '@/lib/patches';
import { PresenceBeat } from '@/components/Presence';
import { Festive } from '@/components/festive/Festive';
import { VoiceProvider } from '@/components/voice/VoiceProvider';
import { readSession } from '@/lib/auth/session';
import { guestModeAllowed } from '@/lib/auth/config';
import { birthdayOf, isBirthday } from '@/lib/birthdays';
import { dayKey } from '@/lib/calendar/scales';
import { sharedDayIndex } from '@/lib/day';
import { dailyLineOf, firstLineOf, pressLineOf } from '@/lib/epic';
import { EPIC_COOKIE, SPLASH_COOKIE } from '@/lib/epic-keys';
import { isFestive } from '@/lib/festive';
import { getCurrentMember } from '@/lib/session';
import { DEFAULT_LOOK, isNight } from '@/lib/shop/catalog';
import { pultLookOf } from '@/lib/shop/data';
import { resolveLocale } from '@/lib/locale';
import { moodAt } from '@/lib/sun';
import { voiceSendOf } from '@/lib/voice/pref';

/**
 * The signed-in half of the site.
 *
 * Everything with a drawer, an assistant and a canvas lives under this layout,
 * and this is where access is actually decided. `proxy.ts` (`middleware.ts`
 * before Next 16) also redirects a visitor with no cookie, but all it checks
 * is that *a* cookie exists — it runs before every request and asks no
 * database. It is a shortcut that saves a render, not a gate.
 *
 * This is the gate: it asks the database whether the cookie names a live
 * session, and a forged or expired one gets no further than here.
 *
 * Guest mode — rendering this without a session — is a development-only
 * convenience for running before the database exists. In production a missing
 * `DATABASE_URL` shuts the door instead of opening it; see auth/config.ts.
 */
export default async function AppLayout({
  children,
  params
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const locale = resolveLocale((await params).locale);

  const session = guestModeAllowed() ? null : await readSession();
  if (!guestModeAllowed() && !session) redirect({ href: '/login', locale });

  // Read only after the gate above has let the visitor through: the strings
  // behind the login are not built at all for someone who is being sent away.
  const [profile, messages, tHome, jar, birthday, voiceSend, look] = await Promise.all([
    getCurrentMember(),
    clientMessages(locale, SIGNED_IN),
    getTranslations({ locale, namespace: 'home' }),
    cookies(),
    // Своя дата рождения и поздравляли ли в этом году. Сбой базы стоит
    // поздравления, а не сайта.
    session ? birthdayOf(session.userId).catch(() => null) : null,
    // Голосовой ввод: отправлять ли сразу (`lib/voice/pref.ts`). Сбой базы — текстом.
    session ? voiceSendOf(session.userId).catch(() => false) : false,
    // Какой у человека пульт (`lib/shop`): приходит с раскладкой, чтобы нужная
    // сцена грелась до нажатия. Сбой базы — обычный лёд.
    session ? pultLookOf(session.userId).catch(() => undefined) : undefined
  ]);

  // The epic lines (`lib/epic.ts`), picked here so that one line travels to the
  // browser rather than a thousand. The line of the day only if this browser
  // has not seen today's yet — decided on the server, so the dark screen is in
  // the very first HTML and the site never flashes before it. The PH button's
  // line is the next one along this person's own order of the pool.
  const now = new Date();
  const today = dayKey(now);
  const seen = jar.get(SPLASH_COOKIE)?.value;
  const splash =
    seen === today
      ? null
      : {
          // The very first time on this browser it is always «прикоснись к
          // величию», the owner's line; the line of the day from then on.
          line: seen ? dailyLineOf(locale, sharedDayIndex(now)) : firstLineOf(locale)
        };
  // День рождения (`lib/birthdays.ts`): в свой день, раз в год.
  const year = Number(today.slice(0, 4));
  const born = birthday?.born && isBirthday(birthday.born, today) && birthday.greeted !== year ? birthday.born : null;
  const tBirthday = born ? await getTranslations({ locale, namespace: 'birthday' }) : null;
  const shown = Number(jar.get(EPIC_COOKIE)?.value);
  const epic = pressLineOf(locale, Number.isInteger(shown) && shown > 0 ? shown : 0, session?.userId ?? profile.handle);

  // Ночь на сайте (`components/Night.tsx`): первый кадр темнит скрипт, до
  // отрисовки. Только в самом документе — при переходах React скриптов не
  // выполняет и ругается на них.
  const light = (look ?? DEFAULT_LOOK).light;
  const document = ((await headers()).get('sec-fetch-dest') ?? 'document') === 'document';

  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      {document && isNight(light, moodAt(now.getTime())) ? <script dangerouslySetInnerHTML={{ __html: "document.documentElement.setAttribute('data-night','')" }} /> : null}
      <Night light={light} />
      {/* framer-motion частями: см. `MotionProvider.tsx`. Здесь, а не в корне —
          страницы входа анимаций не держат и куска с ними не ждут. */}
      <MotionProvider>
        {/* The patch list is rendered here, on the server, and handed to the
            shell as a prop — it needs the database to turn handles into names,
            which a client dialog cannot do. It costs a few kilobytes on every
            page and buys a panel that opens instantly, with no spinner and no
            second request. */}
        <VoiceProvider send={voiceSend}>
          <AppShell
            profile={profile}
            version={CURRENT_VERSION}
            patches={<PatchList locale={locale} />}
            telegram={telegramInvite()}
            epic={epic}
            look={look}
          >
            {children}
          </AppShell>
        </VoiceProvider>
        {/* Новогодняя неделя: снег и гирлянда на каждой странице. */}
        {isFestive(now) ? <Festive /> : null}
        {splash ? (
          <DailySplash
            line={splash.line}
            day={today}
            enter={tHome('splashEnter')}
            label={tHome('splashLabel')}
            dark={moodAt(now.getTime()) !== 'day' || light === 'night'}
          />
        ) : null}
        {born && tBirthday ? (
          <Birthday
            words={{
              dialog: tBirthday('dialog'),
              label: tBirthday('label'),
              title: tBirthday('title', { name: profile.displayName }),
              line: tBirthday('line', { age: year - born.year }),
              thanks: tBirthday('thanks')
            }}
          />
        ) : null}
        {/* Here and not on the homepage: every signed-in page is being on the
            site, and this layout is exactly the set of signed-in pages. */}
        <PresenceBeat />
      </MotionProvider>
    </NextIntlClientProvider>
  );
}

/**
 * The group's Telegram invite, for the icon in the footer — or nothing.
 *
 * From the environment and not from the code, because this repository is
 * public: an invite written here is a way into the group for anyone who reads
 * GitHub. Read on the server and handed down as a prop, so the address only
 * ever travels inside a signed-in page, never inside a script file that anybody
 * could fetch.
 *
 * Only a t.me address counts. A mistyped variable should make the icon quietly
 * disappear, not turn it into a link to wherever the typo happens to point.
 */
function telegramInvite(): string | undefined {
  const url = process.env.TELEGRAM_INVITE_URL?.trim();
  return url && /^https:\/\/t\.me\/\S+$/.test(url) ? url : undefined;
}
