import { NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';

import { Shop } from '@/components/shop/Shop';
import { SHOP, clientMessages } from '@/i18n/client-messages';
import { guestModeAllowed } from '@/lib/auth/config';
import { readSession } from '@/lib/auth/session';
import { resolveLocale } from '@/lib/locale';
import { DEFAULT_LOOK, GOAL_KG } from '@/lib/shop/catalog';
import { daysLeft, shopPhase, shopState, type ShopState } from '@/lib/shop/data';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const locale = resolveLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: 'shop' });
  return { title: t('title') };
}

/**
 * Магазин (бета): темы пульта за шар и переключатель дня и ночи бесплатно.
 * Открыт со 2 по 9 января 2027, потом стоит закрытый — правила в `docs/SHOP.md`.
 */
export default async function ShopPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = resolveLocale((await params).locale);
  const userId = guestModeAllowed() ? null : ((await readSession())?.userId ?? null);
  const empty: ShopState = { phase: shopPhase(), days: daysLeft(), goal: GOAL_KG, total: 0, people: [], reached: false, owned: null, look: DEFAULT_LOOK, me: '' };
  const [state, messages] = await Promise.all([userId ? shopState(userId) : empty, clientMessages(locale, SHOP)]);
  return (
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Zurich">
      <Shop state={state} />
    </NextIntlClientProvider>
  );
}
