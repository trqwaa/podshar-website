'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';

import { CheckIcon, FolderIcon } from '@/components/Icons';
import { Modal } from '@/components/Modal';
import { newFolder } from '@/lib/gallery/actions';
import { FOLDER_MAX, type Folder } from '@/lib/gallery/types';
import { FIELD, SOLID } from './styles';

/** В какую папку: готовые, «без папки» и тут же — новая. */
export function FolderPicker({
  folders,
  current,
  onPick,
  onClose
}: {
  folders: Folder[];
  /** Где фото сейчас. У пачки из разных папок — `undefined`. */
  current?: string | null;
  /** Ключ ошибки, если не вышло. Вышло — окно закроет тот, кто его открыл. */
  onPick: (folder: string | null) => Promise<string | undefined>;
  onClose: () => void;
}) {
  const t = useTranslations('gallery');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const pick = (folder: string | null) =>
    start(async () => {
      setError((await onPick(folder).catch(() => 'network')) ?? null);
    });
  const create = () =>
    start(async () => {
      const made = await newFolder(name).catch(() => ({ error: 'network' }) as { error?: string; id?: string });
      setError(made.id ? ((await onPick(made.id).catch(() => 'network')) ?? null) : (made.error ?? 'failed'));
    });

  const row = 'ps-press flex w-full items-center gap-3 rounded-[12px] px-3 py-2.5 text-left text-[0.9375rem] font-semibold text-ink hover:bg-sunk disabled:opacity-40';
  return (
    <Modal title={t('whichFolder')} close={t('close')} onClose={onClose}>
      <div className="py-4">
        <ul className="-mx-3">
          {folders.map((folder) => (
            <li key={folder.id}>
              <button type="button" disabled={busy} onClick={() => pick(folder.id)} className={row}>
                <FolderIcon className="h-5 w-5 text-ink-muted" />
                <span className="min-w-0 flex-1 truncate">{folder.label}</span>
                {current === folder.id ? <CheckIcon /> : <span className="text-sm font-medium text-ink-muted">{folder.count}</span>}
              </button>
            </li>
          ))}
          <li>
            <button type="button" disabled={busy} onClick={() => pick(null)} className={`${row} text-ink-muted`}>
              <span className="h-5 w-5" />
              <span className="flex-1 lowercase">{t('noFolder')}</span>
              {current === null ? <CheckIcon /> : null}
            </button>
          </li>
        </ul>
        <form
          className="mt-4 flex gap-2 border-t border-rule-soft pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) create();
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={FOLDER_MAX}
            placeholder={t('newFolder')}
            aria-label={t('newFolder')}
            className={FIELD}
          />
          <button type="submit" disabled={busy || !name.trim()} className={SOLID}>
            {t('create')}
          </button>
        </form>
        {error ? (
          <p role="alert" className="mt-3 text-sm font-medium text-loss">
            {t(`errors.${error}`)}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
