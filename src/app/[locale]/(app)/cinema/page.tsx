import { getTranslations } from 'next-intl/server';

import { CinemaApp } from '@/components/cinema/CinemaApp';
import { Afisha } from '@/components/cinema/Afisha';
import { Feed } from '@/components/cinema/Feed';
import { Importer } from '@/components/cinema/Importer';
import { ProfilePane } from '@/components/cinema/ProfilePane';
import { guestModeAllowed } from '@/lib/auth/config';
import { readSession } from '@/lib/auth/session';
import { cinemaMembers, pickMember } from '@/lib/cinema/catalog';
import { CINEMA_TABS, type CinemaTab } from '@/lib/cinema/keys';
import { tmdbConfigured } from '@/lib/cinema/tmdb';
import { feedFor, importHistory, pendingFor, profileFor, titlePrefOf } from '@/lib/cinema/views';
import { resolveLocale } from '@/lib/locale';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const locale = resolveLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: 'cinema' });
  return { title: t('title') };
}

/**
 * podshar cinema — свой imdb и letterboxd на троих (1.80).
 *
 * Три вкладки: слева профиль вкуса (`?who=` — чужой, на чтение), посередине
 * лента рекомендаций, справа импорт. Открывается на ленте; чужой профиль по
 * ссылке — сразу на профиле.
 *
 * Рендер в чужой API не ходит: лента — вычисление над каталогом в базе
 * (`cinema/engine.ts`), TMDB зовётся только при импорте и по действию.
 */
export default async function CinemaPage({
  params,
  searchParams
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ who?: string; tab?: string }>;
}) {
  const locale = resolveLocale((await params).locale);
  const query = await searchParams;
  const session = guestModeAllowed() ? null : await readSession();
  const userId = session?.userId ?? null;
  const members = await cinemaMembers();
  const { member, mine } = pickMember(members, query.who, userId);

  const [t, cards, profile, history, pending, titles] = await Promise.all([
    getTranslations({ locale, namespace: 'cinema' }),
    userId ? feedFor(userId, locale) : [],
    member ? profileFor(member.id, userId, locale) : null,
    userId ? importHistory(userId) : [],
    userId ? pendingFor(userId) : { enrich: 0, catalog: 0 },
    titlePrefOf(userId)
  ]);
  const lastImport = history.find((h) => h.finished)?.at ?? 'none';

  const asked = CINEMA_TABS.includes(query.tab as CinemaTab) ? (query.tab as CinemaTab) : null;
  const tab: CinemaTab = asked ?? (query.who && !mine ? 'profile' : 'feed');

  return (
    <CinemaApp
      initialTab={tab}
      attribution={t('attribution')}
      profile={<ProfilePane view={profile} members={members} locale={locale} />}
      // Новый импорт или «названия по-английски» — новая лента: ключ по ним.
      // Действия в самой ленте страницу не перерисовывают, и место в ней не теряется.
      feed={<Feed key={`${lastImport}:${titles}`} initial={cards} attribution={t('attribution')} />}
      // Афиша грузится сама, когда вкладку открыли: рендер в кинотеатры не ходит.
      afisha={<Afisha />}
      importer={<Importer history={history} pending={pending.enrich} catalog={pending.catalog} tmdb={tmdbConfigured()} />}
    />
  );
}
