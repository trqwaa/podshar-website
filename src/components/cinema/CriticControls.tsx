'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/routing';

import { askCinemaCritic, editMark, wantByTitle } from '@/lib/cinema/actions';
import { BUTTON, GHOST_LIGHT } from './styles';

/**
 * Кнопки мопса-критика: «разобрать мой вкус» и «хочу глянуть» у его советов.
 * Модель — только по этой кнопке; ждать её секунд десять, поэтому кнопка
 * говорит, что мопс думает.
 */
export function CriticAsk({ again }: { again: boolean }) {
  const t = useTranslations('cinema.critic');
  const locale = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-start gap-1.5">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const res = await askCinemaCritic({ locale }).catch(() => ({ error: 'failed' }));
          setBusy(false);
          if ('error' in res && res.error) setError(res.error);
          else router.refresh();
        }}
        className={BUTTON}
      >
        {busy ? t('busy') : again ? t('again') : t('ask')}
      </button>
      {error ? <p className="text-sm text-ink-muted">{t.has(`errors.${error}`) ? t(`errors.${error}`) : t('errors.failed')}</p> : null}
    </div>
  );
}

export function CriticWant({ id, title, year }: { id?: string; title?: string; year?: number | null }) {
  const t = useTranslations('cinema.critic');
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'missing'>('idle');
  if (state === 'done') return <span className="text-xs font-semibold lowercase text-ink-muted">{t('wanted')}</span>;
  if (state === 'missing') return <span className="text-xs text-ink-muted">{t('errors.notFound')}</span>;
  return (
    <button
      type="button"
      disabled={state === 'busy'}
      onClick={async () => {
        setState('busy');
        const res = id
          ? await editMark({ id, action: 'want' }).catch(() => ({ error: 'failed' }))
          : await wantByTitle({ title, year: year ?? null }).catch(() => ({ error: 'failed' }));
        if ('error' in res && res.error) setState(res.error === 'notFound' ? 'missing' : 'idle');
        else {
          setState('done');
          router.refresh();
        }
      }}
      className={`${GHOST_LIGHT} shrink-0 !px-3 !py-1 text-xs`}
    >
      {t('want')}
    </button>
  );
}
