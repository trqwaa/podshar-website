'use client';

import { useEffect, useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';

import { createSleepToken, createTelegramLink, dropPush, revokeSleepToken, savePush, unlinkTelegram } from '@/lib/connections';
import { Flow, Icon, Steps, type Glyph } from './HowTo';

/**
 * Подключения (1.53): сон с часов и утренние уведомления мопса.
 *
 * Часы пишут сон в «Здоровье» айфона сами (Apple Watch, Zepp) или через
 * приложение Google Health (Fitbit) — с 1.55 это выбор на карточке: у Google
 * Health на один шаг больше, дальше путь общий. Напрямую из Google сайт не
 * читает: нужен свой проект в Google Cloud, и владелец решил без него.
 *
 * Сон — быстрой командой, которую человек собирает сам: сайт не может
 * залезть в «Здоровье», а команда — может. Отсюда — личный ключ (показывается
 * один раз, в базе только его отпечаток), адрес и шаги.
 *
 * Уведомления на айфоне бывают только у сайта, добавленного на экран
 * «Домой»; в обычной вкладке Safari подписаться нечем — тогда здесь об этом и
 * сказано. Состояние — этого телефона: подписка у каждого устройства своя.
 */

type PushState = 'checking' | 'notReady' | 'install' | 'unsupported' | 'denied' | 'off' | 'on';

/** Значки к шагам из каталога — по порядку строк. */
const SLEEP_STEPS: Glyph[] = ['shortcut', 'health', 'list', 'list', 'list', 'send'];
const PUSH_STEPS: Glyph[] = ['share', 'home', 'bell'];

const CARD = 'flex flex-col gap-3 rounded-[14px] bg-sunk p-4';
const BTN = 'ps-press rounded-full bg-ink px-4 py-2 text-sm font-semibold lowercase text-surface transition-opacity hover:opacity-90 disabled:opacity-40';
const SOFT = 'ps-press rounded-full bg-canvas px-4 py-2 text-sm font-semibold lowercase text-ink transition-colors hover:bg-rule-soft disabled:opacity-40';

function keyBytes(base64: string) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function Connections({
  sleepSince,
  pushKey,
  sleepUrl,
  telegram
}: {
  sleepSince: number | null;
  pushKey: string | null;
  sleepUrl: string;
  /** Бот задан на сервере — есть карточка; `linked` — ник в телеге или пустая строка, если без ника. */
  telegram: { bot: string; linked: string | null } | null;
}) {
  const t = useTranslations('connections');
  const locale = useLocale();
  const [busy, start] = useTransition();
  const [since, setSince] = useState(sleepSince);
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [push, setPush] = useState<PushState>('checking');
  const [from, setFrom] = useState<'apple' | 'google'>('apple');
  const [tgLinked, setTgLinked] = useState(telegram?.linked ?? null);
  const [tgUrl, setTgUrl] = useState<string | null>(null);
  const [tgFailed, setTgFailed] = useState(false);

  useEffect(() => {
    void (async () => {
      if (!pushKey) return setPush('notReady');
      const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) return setPush(/iPhone|iPad/.test(navigator.userAgent) && !standalone ? 'install' : 'unsupported');
      if (Notification.permission === 'denied') return setPush('denied');
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      setPush((await reg?.pushManager.getSubscription()) ? 'on' : 'off');
    })().catch(() => setPush('unsupported'));
  }, [pushKey]);

  const enable = () =>
    start(async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js');
        await navigator.serviceWorker.ready;
        if ((await Notification.requestPermission()) !== 'granted') return setPush('denied');
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(pushKey ?? '') });
        setPush((await savePush(sub.toJSON())).ok ? 'on' : 'off');
      } catch {
        setPush('unsupported');
      }
    });

  const disable = () =>
    start(async () => {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await dropPush({ endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setPush('off');
    });

  const sinceText = since ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(since) : null;

  return (
    <section className="block-card flex flex-col gap-4 p-4 sm:p-6">
      <h2 className="text-xl font-semibold lowercase text-ink">{t('title')}</h2>

      <div className={CARD}>
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="font-semibold text-ink">{t('sleepTitle')}</h3>
          <span className={`text-xs font-semibold ${since ? 'text-win' : 'text-ink-muted'}`}>{since ? t('sleepOn', { date: sinceText ?? '' }) : t('sleepOff')}</span>
        </div>
        <p className="text-sm text-ink-muted">{t('sleepWhat')}</p>
        <div role="radiogroup" aria-label={t('sleepFrom')} className="flex flex-wrap gap-1.5">
          {(['apple', 'google'] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={from === f}
              onClick={() => setFrom(f)}
              className={`ps-press rounded-full px-3.5 py-1.5 text-sm font-semibold lowercase transition-colors ${from === f ? 'bg-ink text-surface' : 'bg-canvas text-ink hover:bg-rule-soft'}`}
            >
              {t(f === 'apple' ? 'sleepApple' : 'sleepGoogle')}
            </button>
          ))}
        </div>
        <Flow
          label={[t('flowWatch'), from === 'google' ? t('flowGoogle') : null, t('flowHealth'), t('flowShortcut'), t('flowSite')].filter(Boolean).join(' → ')}
          steps={[
            { icon: 'watch', label: t('flowWatch') },
            ...(from === 'google' ? [{ icon: 'google' as const, label: t('flowGoogle') }] : []),
            { icon: 'health', label: t('flowHealth') },
            { icon: 'shortcut', label: t('flowShortcut') },
            { icon: 'pug', label: t('flowSite') }
          ]}
        />
        {from === 'google' ? (
          <p className="flex items-start gap-3 text-sm leading-relaxed text-ink">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface">
              <Icon name="google" />
            </span>
            <span className="pt-1">{t('sleepGoogleFirst')}</span>
          </p>
        ) : null}
        {token ? (
          <div className="flex flex-col gap-2 rounded-[10px] bg-canvas p-3">
            <p className="ps-label">{t('sleepKey')}</p>
            <code className="break-all text-sm text-ink">{token}</code>
            <button
              type="button"
              className={`${BTN} self-start`}
              onClick={() => {
                void navigator.clipboard?.writeText(token).then(() => setCopied(true));
              }}
            >
              {copied ? t('copied') : t('copy')}
            </button>
            <p className="ps-label mt-1">{t('sleepUrl')}</p>
            <code className="break-all text-sm text-ink">{sleepUrl}</code>
            <p className="ps-label mt-1">{t('sleepHow')}</p>
            <Steps text={t('sleepSteps')} icons={SLEEP_STEPS} />
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            className={BTN}
            onClick={() =>
              start(async () => {
                const result = await createSleepToken();
                if (result.token) {
                  setToken(result.token);
                  setCopied(false);
                  setSince(Date.now());
                }
              })
            }
          >
            {since ? t('sleepNew') : t('sleepGet')}
          </button>
          {since ? (
            <button
              type="button"
              disabled={busy}
              className={SOFT}
              onClick={() =>
                start(async () => {
                  if ((await revokeSleepToken()).ok) {
                    setSince(null);
                    setToken(null);
                  }
                })
              }
            >
              {t('sleepRevoke')}
            </button>
          ) : null}
        </div>
      </div>

      <div className={CARD}>
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="font-semibold text-ink">{t('pushTitle')}</h3>
          <span className={`text-xs font-semibold ${push === 'on' ? 'text-win' : 'text-ink-muted'}`}>{push === 'on' ? t('pushOn') : t('pushOffLabel')}</span>
        </div>
        <p className="text-sm text-ink-muted">{t('pushWhat')}</p>
        {push === 'install' ? (
          <>
            <Flow
              label={[t('flowSafari'), t('flowShare'), t('flowHome'), t('flowBell')].join(' → ')}
              steps={[
                { icon: 'safari', label: t('flowSafari') },
                { icon: 'share', label: t('flowShare') },
                { icon: 'home', label: t('flowHome') },
                { icon: 'pug', label: t('flowBell') }
              ]}
            />
            <Steps text={t('pushSteps')} icons={PUSH_STEPS} />
          </>
        ) : push === 'off' ? (
          <button type="button" disabled={busy} onClick={enable} className={`${BTN} self-start`}>
            {t('pushEnable')}
          </button>
        ) : push === 'on' ? (
          <button type="button" disabled={busy} onClick={disable} className={`${SOFT} self-start`}>
            {t('pushDisable')}
          </button>
        ) : push === 'checking' ? null : (
          <p className="text-sm font-medium text-ink">{t(push === 'notReady' ? 'pushNotReady' : push === 'denied' ? 'pushDenied' : 'pushUnsupported')}</p>
        )}
      </div>
      {telegram ? (
        <div className={CARD}>
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-semibold text-ink">{t('tgTitle')}</h3>
            <span className={`text-xs font-semibold ${tgLinked !== null ? 'text-win' : 'text-ink-muted'}`}>
              {tgLinked !== null ? (tgLinked ? t('tgOnAs', { name: `@${tgLinked}` }) : t('tgOn')) : t('tgOff')}
            </span>
          </div>
          <p className="text-sm text-ink-muted">{t('tgWhat')}</p>
          {tgUrl && tgLinked === null ? (
            <div className="flex flex-col gap-2 rounded-[10px] bg-canvas p-3">
              <p className="text-sm text-ink">{t('tgNext')}</p>
              <a href={tgUrl} target="_blank" rel="noopener noreferrer" className={`${BTN} self-start`}>
                {t('tgOpen')}
              </a>
            </div>
          ) : null}
          {tgFailed ? <p className="text-sm text-loss">{t('tgFailed')}</p> : null}
          <div className="flex flex-wrap gap-2">
            {tgLinked === null ? (
              <button
                type="button"
                disabled={busy}
                className={tgUrl ? SOFT : BTN}
                onClick={() =>
                  start(async () => {
                    const result = await createTelegramLink().catch(() => ({ url: undefined }));
                    setTgFailed(!result.url);
                    setTgUrl(result.url ?? null);
                  })
                }
              >
                {tgUrl ? t('tgAgain') : t('tgLink')}
              </button>
            ) : (
              <>
                <a href={`https://t.me/${telegram.bot}`} target="_blank" rel="noopener noreferrer" className={BTN}>
                  {t('tgChat')}
                </a>
                <button
                  type="button"
                  disabled={busy}
                  className={SOFT}
                  onClick={() =>
                    start(async () => {
                      if ((await unlinkTelegram()).ok) {
                        setTgLinked(null);
                        setTgUrl(null);
                      }
                    })
                  }
                >
                  {t('tgUnlink')}
                </button>
              </>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
