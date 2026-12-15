import { cookies } from 'next/headers';
import { NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';

import { CINEMA, clientMessages } from '@/i18n/client-messages';
import { Curtain } from '@/components/cinema/Curtain';
import { CURTAIN_COOKIE } from '@/lib/cinema/keys';
import { resolveLocale } from '@/lib/locale';

/**
 * Кино: свой провайдер переводов поверх общего, как у зала, — строки раздела
 * едут в браузер только с его страницей (`CINEMA` в `client-messages.ts`).
 *
 * И занавес на входе: рисовать ли его, решает сервер по сессионной куке, —
 * тогда закрытый занавес приходит в первом же HTML, а не всплывает поверх уже
 * показанного раздела.
 */
export default async function CinemaLayout({
  children,
  params
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const locale = resolveLocale((await params).locale);
  const [messages, jar, t] = await Promise.all([
    clientMessages(locale, CINEMA),
    cookies(),
    getTranslations({ locale, namespace: 'cinema' })
  ]);
  return (
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Zurich">
      {jar.get(CURTAIN_COOKIE) ? null : <Curtain title={t('curtain')} />}
      {children}
    </NextIntlClientProvider>
  );
}
