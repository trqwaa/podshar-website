import { NextIntlClientProvider } from 'next-intl';

import { GALLERY, clientMessages } from '@/i18n/client-messages';
import { resolveLocale } from '@/lib/locale';

/** Галерея: свой провайдер переводов поверх общего, как у зала и кино. */
export default async function GalleryLayout({
  children,
  params
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const locale = resolveLocale((await params).locale);
  const messages = await clientMessages(locale, GALLERY);
  return (
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Zurich">
      {children}
    </NextIntlClientProvider>
  );
}
