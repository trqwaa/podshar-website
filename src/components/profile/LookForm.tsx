'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';

import { Link, useRouter } from '@/i18n/routing';
import { turnLight, useLight } from '@/lib/light';
import { setLight, wearTheme } from '@/lib/shop/actions';
import { LIGHTS, isNight, type Light, type PultLook, type PultTheme } from '@/lib/shop/catalog';
import { moodAt } from '@/lib/sun';
import { FACE } from '../pult/fonts';
import { Show } from '../shop/Show';
import { STILL, type Live } from '../shop/live';

/**
 * Оформление: свет на всём сайте и тема пульта. Лёд есть у всех, вторая — та,
 * что взята за шар в магазине; чужие здесь не показываем, за ними — туда.
 */
export function LookForm({ look, owned }: { look: PultLook; owned: { id: PultTheme; name: string } | null }) {
  const t = useTranslations('profile.look');
  const router = useRouter();
  const [busy, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const light = useLight(look.light);
  const [theme, setTheme] = useState(look.theme);
  const [night, setNight] = useState(light === 'night');
  const lamp = useRef<Live>({ ...STILL, night });

  useEffect(() => {
    const dark = isNight(light, moodAt(Date.now()));
    setNight(dark);
    lamp.current.night = dark;
  }, [light]);

  const save = (work: () => Promise<{ ok: true } | { error: string }>, back: () => void) =>
    start(async () => {
      setFailed(false);
      const done = await work().catch(() => ({ error: 'bad' }));
      if ('error' in done) {
        back();
        setFailed(true);
      }
    });

  const shine = (next: Light, e: React.MouseEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    // Клавишей координат нет — круг из самой кнопки.
    turnLight({ light: next, x: e.clientX || box.x + box.width / 2, y: e.clientY || box.y + box.height / 2 });
    save(() => setLight(next), () => turnLight({ light }));
  };
  const wear = (next: PultTheme) => {
    setTheme(next);
    save(
      async () => {
        const done = await wearTheme(next);
        // Раскладка перечитывает, что надето: пульт узнаёт о теме сразу.
        router.refresh();
        return done;
      },
      () => setTheme(theme)
    );
  };

  const word = 'ps-press relative min-h-11 text-left text-xl font-semibold tracking-tight text-ink sm:text-2xl';
  const on = (yes: boolean) => (yes ? 'opacity-100' : 'opacity-40 hover:opacity-70');

  return (
    <section className="block-card flex flex-col gap-7 p-6 sm:p-8">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-xl font-semibold leading-tight text-ink">{t('title')}</h2>
        <p className="text-sm leading-relaxed text-ink-muted">{t('hint')}</p>
      </div>

      <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
        <button
          type="button"
          disabled={!look.toggle}
          aria-pressed={night}
          aria-label={t('flip')}
          onClick={(e) => shine(night ? 'day' : 'night', e)}
          className="-ml-2 aspect-[1.72] w-44 shrink-0 rounded-full disabled:cursor-default sm:w-52"
        >
          <Show kind="lamp" live={lamp} className="h-full w-full" />
        </button>
        <div className="min-w-0">
          <p className="ps-label mb-1">{t('light')}</p>
          {look.toggle ? (
            <div role="group" aria-label={t('light')} className="flex flex-wrap gap-x-6">
              {LIGHTS.map((id) => {
                // Не трогали — сайт светлый, его и показываем выбранным.
                const yes = light === id || (light === 'auto' && id === 'day');
                return (
                  <button key={id} type="button" aria-pressed={yes} onClick={(e) => shine(id, e)} className={`${word} ${on(yes)}`}>
                    {t(id)}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-[0.9375rem] font-medium leading-relaxed text-ink-muted">
              {t('locked')}{' '}
              <Link href="/shop" className="font-semibold text-accent underline-offset-4 hover:underline">
                {t('take')}
              </Link>
            </p>
          )}
        </div>
      </div>

      <div>
        <p className="ps-label mb-1">{t('pult')}</p>
        <div role="group" aria-label={t('pult')} className="flex flex-wrap items-baseline gap-x-7">
          <button type="button" disabled={busy} aria-pressed={theme === 'ice'} onClick={() => wear('ice')} className={`${word} ${on(theme === 'ice')}`}>
            {t('ice')}
          </button>
          {owned ? (
            <button type="button" disabled={busy} aria-pressed={theme === owned.id} onClick={() => wear(owned.id)} className={`${word} ${on(theme === owned.id)} ${FACE[owned.id]}`}>
              <span style={{ fontFamily: 'var(--face), var(--font-sans)', fontVariationSettings: owned.id === 'swarm' ? "'ELGR' 1, 'ELSH' 8" : undefined, fontSize: owned.id === 'swarm' ? '1.25em' : undefined }}>
                {owned.name}
              </span>
            </button>
          ) : null}
        </div>
        {owned ? null : (
          <p className="mt-1 text-[0.9375rem] font-medium leading-relaxed text-ink-muted">
            {t('more')}{' '}
            <Link href="/shop" className="font-semibold text-accent underline-offset-4 hover:underline">
              {t('shop')}
            </Link>
          </p>
        )}
      </div>

      <p role="status" className={failed ? 'text-sm font-medium text-loss' : 'sr-only'}>
        {failed ? t('failed') : ''}
      </p>
    </section>
  );
}
