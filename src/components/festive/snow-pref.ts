'use client';

import { useSyncExternalStore } from 'react';

/**
 * Идёт ли снег: выключатель — снеговик на главной. Помнит браузер, а не база:
 * это «мне тут мешает», а не настройка человека. Недоступно хранилище —
 * работает до перезагрузки.
 */
const KEY = 'podshar-snow';
const EVENT = 'podshar:snow';
let here: boolean | null = null;

function read(): boolean {
  if (here !== null) return here;
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSnow(on: boolean) {
  here = on;
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, 'off');
  } catch {
    // Хранилище закрыто — останется в памяти вкладки.
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(changed: () => void) {
  window.addEventListener(EVENT, changed);
  return () => window.removeEventListener(EVENT, changed);
}

/** На сервере — `null`, «ещё не знаем»: выключивший не должен видеть вспышку снега. */
export const useSnow = (): boolean | null => useSyncExternalStore<boolean | null>(subscribe, read, () => null);
