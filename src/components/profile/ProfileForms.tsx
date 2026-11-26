'use client';

import { useActionState, useMemo, useState, useTransition } from 'react';
import { useFormStatus } from 'react-dom';
import { useLocale, useTranslations } from 'next-intl';

import {
  changePassword,
  createInvite,
  revokeOtherSessions,
  saveBirthday,
  unlockBirthday,
  updateBrawlAccount,
  updateDotaAccount,
  updateIdentity,
  type GameState,
  type ProfileState,
} from '@/lib/auth/profile';
import type { Born } from '@/lib/birthdays';
import { routing, LOCALE_LABELS, type Locale } from '@/i18n/routing';
import { AVATAR_PRESETS, MemberAvatar } from './MemberAvatar';
import { useVoiceSend } from '../voice/VoiceProvider';
import { saveVoiceSend } from '@/lib/voice/actions';

/**
 * The forms on the profile page, plus the owner's invite and birthday boxes.
 *
 * Each is its own `<form>` with its own action and its own state. One big form
 * would mean typing a password to change a display name, and a failure in any
 * field would reject the lot.
 */

/** Shared chrome: a titled block in the site's one surface style. */
function Section({
  title,
  hint,
  children
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="block-card flex flex-col gap-5 p-6 sm:p-8">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-xl font-semibold leading-tight text-ink">{title}</h2>
        {hint ? <p className="text-sm leading-relaxed text-ink-muted">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Field({
  name,
  label,
  type = 'text',
  defaultValue,
  autoComplete,
  prefix,
  required = true
}: {
  name: string;
  label: string;
  type?: string;
  defaultValue?: string;
  autoComplete?: string;
  /** Rendered inside the field, before the input — used for the `@` on handles. */
  prefix?: string;
  required?: boolean;
}) {
  return (
    <label className="flex flex-col gap-2">
      <span className="ps-label">{label}</span>
      {/* 16px on a phone, 15 from `sm` up — under 16, an iPhone zooms the page
          in on tap and leaves it zoomed and draggable sideways. The `@` is
          sized with the field so the two stay on one baseline. */}
      <span className="flex items-center gap-1 rounded border-2 border-rule bg-canvas px-3 transition-colors focus-within:border-ink">
        {prefix ? <span className="text-[1rem] text-ink-faint sm:text-[0.9375rem]">{prefix}</span> : null}
        <input
          name={name}
          type={type}
          defaultValue={defaultValue}
          autoComplete={autoComplete}
          required={required}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-[1rem] text-ink outline-none placeholder:text-ink-faint sm:text-[0.9375rem]"
        />
      </span>
    </label>
  );
}

/** Submit plus the result line, which is the same shape in every form here. */
function Footer({ state, label }: { state: ProfileState; label: string }) {
  const t = useTranslations('profile');
  const { pending } = useFormStatus();

  const message = state.error
    ? t.has(`errors.${state.error}`)
      ? t(`errors.${state.error}`, { suggestion: state.suggestion ?? '' })
      : t('errors.invalid')
    : state.ok
      ? t('saved')
      : null;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="submit"
        disabled={pending}
        className="rounded border-2 border-transparent bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-opacity duration-drape hover:opacity-85 disabled:opacity-40"
      >
        {pending ? t('working') : label}
      </button>
      {message ? (
        <p
          role="status"
          className={`text-sm ${state.error ? 'text-reactor' : 'text-ink-muted'}`}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}

export function IdentityForm({
  member
}: {
  member: {
    displayName: string;
    handle: string;
    email: string;
    locale: string;
    timeZone: string;
    avatarPreset: string | null;
  };
}) {
  const t = useTranslations('profile');
  const [state, action] = useActionState<ProfileState, FormData>(updateIdentity, {});
  // The picked avatar is local state so the preview updates before saving.
  const [avatar, setAvatar] = useState(member.avatarPreset ?? '');
  // A new address costs the current password (see `updateIdentity`). The field
  // for it appears only once the address actually differs — asking for a
  // password to change an avatar would teach everyone to type it without
  // reading why.
  const [emailChanged, setEmailChanged] = useState(false);

  return (
    <form
      action={action}
      onChange={(event) => {
        // `target` is typed as the form, but on a bubbled change it is the field.
        const field = event.target as unknown as HTMLInputElement;
        if (field.name !== 'email') return;
        setEmailChanged(field.value.trim().toLowerCase() !== member.email.toLowerCase());
      }}
    >
      <Section title={t('identityTitle')} hint={t('identityHint')}>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-8">
          <div className="flex items-center gap-4 sm:flex-col sm:gap-3">
            <MemberAvatar
              preset={avatar || null}
              displayName={member.displayName}
              className="h-20 w-20"
            />
            <span className="ps-label sm:text-center">{t('avatarLabel')}</span>
          </div>

          <div className="flex flex-1 flex-col gap-4">
            <Field
              name="displayName"
              label={t('displayName')}
              defaultValue={member.displayName}
              autoComplete="nickname"
            />
            <Field
              name="handle"
              label={t('handle')}
              defaultValue={member.handle}
              prefix="@"
              autoComplete="username"
            />
            <Field
              name="email"
              label={t('email')}
              type="email"
              defaultValue={member.email}
              autoComplete="email"
            />
            {emailChanged ? (
              <Field
                name="emailPassword"
                label={t('emailPassword')}
                type="password"
                autoComplete="current-password"
              />
            ) : null}
          </div>
        </div>

        {/* Avatar picker. A radio group, so it is keyboard-reachable and one
            choice is always the current one. */}
        <fieldset className="flex flex-col gap-3">
          <legend className="ps-label mb-1">{t('avatarPick')}</legend>
          <div className="flex flex-wrap gap-2">
            {['', ...AVATAR_PRESETS].map((preset) => {
              const selected = avatar === preset;
              return (
                <label
                  key={preset || 'none'}
                  className={`cursor-pointer rounded-full p-0.5 transition-shadow ${
                    selected ? 'ring-2 ring-ink' : 'ring-1 ring-transparent hover:ring-rule'
                  }`}
                  title={preset || t('avatarInitials')}
                >
                  <input
                    type="radio"
                    name="avatarPreset"
                    value={preset}
                    checked={selected}
                    onChange={() => setAvatar(preset)}
                    className="sr-only"
                  />
                  <MemberAvatar
                    preset={preset || null}
                    displayName={member.displayName}
                    className="h-11 w-11"
                  />
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-2">
            <span className="ps-label">{t('language')}</span>
            <select
              name="locale"
              defaultValue={member.locale}
              // 16px on a phone for the same reason as the fields: a smaller
              // select zooms an iPhone in on tap and leaves it zoomed.
              className="rounded border-2 border-rule bg-canvas px-3 py-2.5 text-[1rem] text-ink outline-none transition-colors focus:border-ink sm:text-[0.9375rem]"
            >
              {routing.locales.map((l) => (
                <option key={l} value={l}>
                  {LOCALE_LABELS[l as Locale]}
                </option>
              ))}
            </select>
          </label>

          <Field name="timeZone" label={t('timeZone')} defaultValue={member.timeZone} />
        </div>

        <Footer state={state} label={t('save')} />
      </Section>
    </form>
  );
}

/**
 * Дата прописью на языке страницы: «26 октября 2005 г.». Строчными, как все
 * названия сайта: немецкий `Intl` пишет месяц с заглавной.
 */
const dateWords = (born: Born, locale: string) =>
  new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(Date.UTC(born.year, born.month - 1, born.day, 12))
    .toLocaleLowerCase(locale);

/** Выпадающий список с пустым «—» первым: не выбрал — форма не уйдёт. */
function Choice({ name, label, options }: { name: string; label: string; options: { value: number; label: string }[] }) {
  return (
    <label className="flex min-w-0 flex-col gap-2">
      <span className="ps-label">{label}</span>
      <select
        name={name}
        required
        defaultValue=""
        // 16px на телефоне — по той же причине, что у полей: меньше — айфон зумит.
        className="min-w-0 rounded border-2 border-rule bg-canvas px-3 py-2.5 text-[1rem] text-ink outline-none transition-colors focus:border-ink sm:text-[0.9375rem]"
      >
        <option value="" disabled>
          —
        </option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * День рождения (`lib/birthdays.ts`): три списка — день, месяц, год. Списки, а
 * не системное поле даты: оно говорит на языке браузера, а не страницы, и на
 * русской странице писало `TT.mm.jjjj` (та же причина, что у `DayField`). И не
 * сетка месяца: листать её на двадцать лет назад — работа.
 *
 * Вписывается один раз: дальше дата закреплена, и поменять её можно только через
 * владельца — решение владельца.
 */
export function BirthdayForm({ born, owner, thisYear }: { born: Born | null; owner: string; thisYear: number }) {
  const t = useTranslations('profile');
  const locale = useLocale();
  const [state, action] = useActionState<ProfileState, FormData>(saveBirthday, {});
  const months = useMemo(() => {
    const name = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' });
    return Array.from({ length: 12 }, (_, i) => ({
      value: i + 1,
      label: name.format(Date.UTC(2000, i, 15)).toLocaleLowerCase(locale)
    }));
  }, [locale]);

  if (born) {
    return (
      <Section title={t('birthdayTitle')} hint={t('birthdayLocked', { owner })}>
        <p className="text-2xl font-semibold leading-tight text-ink">{dateWords(born, locale)}</p>
      </Section>
    );
  }

  const days = Array.from({ length: 31 }, (_, i) => ({ value: i + 1, label: String(i + 1) }));
  const years = Array.from({ length: thisYear - 1939 }, (_, i) => ({ value: thisYear - i, label: String(thisYear - i) }));
  return (
    <form action={action}>
      <Section title={t('birthdayTitle')} hint={t('birthdayHint', { owner })}>
        <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_6rem] gap-3">
          <Choice name="day" label={t('birthdayDay')} options={days} />
          <Choice name="month" label={t('birthdayMonth')} options={months} />
          <Choice name="year" label={t('birthdayYear')} options={years} />
        </div>
        <Footer state={state} label={t('birthdaySave')} />
      </Section>
    </form>
  );
}

/** Кнопка «разблокировать» — своя на каждого, с ожиданием на время запроса. */
function UnlockButton({ label }: { label: string }) {
  const t = useTranslations('profile');
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="shrink-0 rounded border-2 border-rule px-3 py-1.5 text-sm font-semibold text-ink transition-colors duration-180 hover:border-ink disabled:opacity-40"
    >
      {pending ? t('working') : label}
    </button>
  );
}

/**
 * Дни рождения всех — только владельцу: кто что вписал и кнопка «разблокировать».
 * Разблокировал — дата снята, и человек впишет её заново.
 */
export function BirthdaysAdmin({ members }: { members: { id: string; name: string; born: Born | null }[] }) {
  const t = useTranslations('profile');
  const locale = useLocale();
  const [state, action] = useActionState<ProfileState, FormData>(unlockBirthday, {});

  return (
    <Section title={t('birthdaysTitle')} hint={t('birthdaysHint')}>
      <ul className="flex flex-col divide-y divide-rule">
        {members.map((member) => (
          <li key={member.id} className="flex items-center justify-between gap-3 py-2.5">
            <span className="min-w-0">
              <span className="block truncate font-semibold text-ink">{member.name}</span>
              <span className="block text-sm text-ink-muted">
                {member.born ? dateWords(member.born, locale) : t('birthdaysNone')}
              </span>
            </span>
            {member.born ? (
              <form action={action}>
                <input type="hidden" name="userId" value={member.id} />
                <UnlockButton label={t('birthdaysUnlock')} />
              </form>
            ) : null}
          </li>
        ))}
      </ul>
      {state.error ? (
        <p role="status" className="text-sm text-reactor">
          {t.has(`errors.${state.error}`) ? t(`errors.${state.error}`) : t('errors.invalid')}
        </p>
      ) : null}
    </Section>
  );
}

export function PasswordForm() {
  const t = useTranslations('profile');
  const [state, action] = useActionState<ProfileState, FormData>(changePassword, {});

  return (
    <form action={action}>
      <Section title={t('passwordTitle')} hint={t('passwordHint')}>
        <div className="flex flex-col gap-4">
          <Field
            name="current"
            label={t('currentPassword')}
            type="password"
            autoComplete="current-password"
          />
          <Field
            name="next"
            label={t('newPassword')}
            type="password"
            autoComplete="new-password"
          />
          <Field
            name="confirm"
            label={t('confirmPassword')}
            type="password"
            autoComplete="new-password"
          />
        </div>
        <Footer state={state} label={t('changePassword')} />
      </Section>
    </form>
  );
}

export function SessionsForm() {
  const t = useTranslations('profile');
  const [state, action] = useActionState<ProfileState, FormData>(
    async () => revokeOtherSessions(),
    {}
  );

  return (
    <form action={action}>
      <Section title={t('sessionsTitle')} hint={t('sessionsHint')}>
        <Footer state={state} label={t('revokeOthers')} />
      </Section>
    </form>
  );
}

export function InviteForm() {
  const t = useTranslations('profile');
  const locale = useLocale();
  const [state, action] = useActionState<{ token?: string; error?: string; suggestion?: string }, FormData>(
    createInvite,
    {}
  );

  const link = state.token
    ? `${typeof window === 'undefined' ? '' : window.location.origin}/${locale}/join?token=${state.token}`
    : null;

  return (
    <form action={action}>
      <Section title={t('inviteTitle')} hint={t('inviteHint')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field name="inviteHandle" label={t('inviteHandle')} prefix="@" />
          <Field name="inviteEmail" label={t('inviteEmail')} type="email" />
        </div>

        {link ? (
          // Shown once and never again: only the hash is stored, exactly like
          // the seeded invites.
          <div className="flex flex-col gap-2 rounded border-2 border-rule bg-sunk p-4">
            <p className="ps-label">{t('inviteReady')}</p>
            <code className="break-all text-[0.8125rem] leading-relaxed text-ink">{link}</code>
            <p className="text-sm text-ink-muted">{t('inviteOnce')}</p>
          </div>
        ) : null}

        <Footer state={state.error ? { error: state.error, suggestion: state.suggestion } : {}} label={t('createInvite')} />
      </Section>
    </form>
  );
}

/**
 * Игровой аккаунт — по тому, что под рукой.
 *
 * Одна форма на доту и Brawl Stars: различаются они подписями и тем, какое
 * действие вызвать. Поле принимает ссылку любого вида или тег, потому что люди
 * вставляют то, что у них открыто, а не то, что удобно нам, — просить «номер
 * аккаунта» значит оставить поле пустым.
 *
 * В ответ называется найденный ник — как и станция в форме выше. Ошибиться тут
 * можно ровно одним способом, привязав чужой аккаунт, и заметить это можно
 * только по имени.
 */
export function GameAccountForm({
  game,
  accounts
}: {
  game: 'dota' | 'brawl';
  /**
   * Все привязанные аккаунты, отмеченный первым.
   *
   * В поле идёт **идентификатор**, а не ник: поле ждёт ссылку или тег, и ник
   * обратно в них не разбирается. Поставленный туда, он превращал повторное
   * «сохранить» в «не разобрал ссылку» на совершенно исправной привязке.
   */
  accounts: { externalId: string; tag: string | null; isPrimary: boolean }[];
}) {
  const t = useTranslations('profile');
  const [state, action] = useActionState<GameState, FormData>(
    game === 'dota' ? updateDotaAccount : updateBrawlAccount,
    {}
  );
  const active = accounts.find((a) => a.isPrimary) ?? accounts[0] ?? null;

  return (
    <form action={action}>
      <Section title={t(`${game}Title`)} hint={t(`${game}Hint`)}>
        <Field
          name={game}
          label={t(game)}
          defaultValue={active?.externalId ?? ''}
          autoComplete="off"
          required={false}
        />

        {/* Список того, что уже привязывали. Каждый — кнопка отправки со своим
            идентификатором, так что выбор и есть сохранение: отдельного
            «применить» тут не нужно, а ссылки на свои аккаунты больше не надо
            держать в заметках. Действие предпочитает `pick` тексту в поле. */}
        {accounts.length ? (
          <div className="flex flex-col gap-2">
            <span className="ps-label">{t('gameList')}</span>
            <div className="flex flex-wrap gap-2">
              {accounts.map((a) => (
                <button
                  key={a.externalId}
                  type="submit"
                  name="pick"
                  value={a.externalId}
                  aria-current={a.isPrimary ? 'true' : undefined}
                  // `normal-case`: ник — имя человека, и строчить его нельзя.
                  className={`rounded border-2 px-3 py-2 text-sm normal-case transition-colors duration-drape ${
                    a.isPrimary
                      ? 'border-ink bg-sunk font-semibold text-ink'
                      : 'border-rule text-ink-muted hover:border-ink hover:text-ink'
                  }`}
                >
                  {a.tag ?? a.externalId}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <Footer
          state={{ error: state.error, ok: state.ok && !state.player && !state.pending }}
          label={t('save')}
        />
        {state.player || state.pending ? (
          <p role="status" className="text-sm text-ink-muted">
            {state.player ? t('gameSaved', { player: state.player }) : t('gamePending')}
          </p>
        ) : null}
      </Section>
    </form>
  );
}

/**
 * Голосовой ввод (`voice/MicButton.tsx`): отпустил микрофон — сразу
 * отправить или только вписать текстом. Переключается сразу, без кнопки
 * «сохранить»: это одна галка, а не форма. Не сохранилось — встаёт обратно.
 */
export function VoiceForm() {
  const t = useTranslations('profile');
  const saved = useVoiceSend();
  const [send, setSend] = useState(saved);
  const [failed, setFailed] = useState(false);
  const [, start] = useTransition();
  const flip = () => {
    const next = !send;
    setSend(next);
    setFailed(false);
    start(async () => {
      const result = await saveVoiceSend({ send: next }).catch(() => ({ error: 'failed' }));
      if (result.error) {
        setSend(!next);
        setFailed(true);
      }
    });
  };
  return (
    <Section title={t('voiceTitle')} hint={t('voiceHint')}>
      <button type="button" role="switch" aria-checked={send} onClick={flip} className="group flex items-center justify-between gap-4 text-left">
        <span className="flex flex-col gap-0.5">
          <span className="font-semibold text-ink">{t('voiceSend')}</span>
          <span className="text-sm text-ink-muted">{send ? t('voiceSendOn') : t('voiceSendOff')}</span>
        </span>
        <span className={`relative h-8 w-14 shrink-0 rounded-full border-2 transition-colors ${send ? 'border-accent bg-accent' : 'border-rule bg-sunk group-hover:border-ink-faint'}`}>
          <span
            className={`absolute top-1/2 h-6 w-6 -translate-y-1/2 rounded-full transition-[left,background-color] duration-200 motion-reduce:transition-none ${
              send ? 'left-[calc(100%-1.6rem)] bg-accent-ink' : 'left-0.5 bg-ink-muted'
            }`}
          />
        </span>
      </button>
      {failed ? (
        <p role="status" className="-mt-2 text-sm font-medium text-loss">
          {t('voiceFailed')}
        </p>
      ) : null}
    </Section>
  );
}
