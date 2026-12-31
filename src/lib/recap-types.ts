/**
 * Слайды «итогов года» — то, что едет из `/api/recap` в браузер. Тексты уже
 * готовые, на языке страницы, числа внутри строк расставлены сервером: окно
 * рисует, а не считает. Собирает их `lib/recap.ts`.
 */
export type RecapPerson = { name: string; avatarPreset: string | null };

export type RecapBar = { label: string; text: string; /** Доля от самого длинного, 0…1. */ share: number; person?: RecapPerson };
export type RecapCell = { value: string; label: string };

export type RecapTone = 'night' | 'velvet' | 'fir' | 'sky' | 'dusk' | 'wine';

export type RecapSlide = {
  id: string;
  tone: RecapTone;
  label: string;
  /** Огромное число: докручивается от нуля до `value`, а `text` — оно же, как написано. */
  big?: { value: number; text: string };
  title: string;
  lines?: string[];
  bars?: RecapBar[];
  cells?: RecapCell[];
  /** Что и когда открылось. */
  steps?: { when: string; what: string }[];
  /** Титулы: кому, какой и за что. */
  awards?: { person: RecapPerson; title: string; why: string }[];
  /** Реплика мопса внизу. Мат — только у него: он тут единственный персонаж. */
  pug?: string;
  /** Мопс в полный рост: обложка и конец. */
  stage?: boolean;
};

export type RecapWords = {
  dialog: string;
  close: string;
  next: string;
  prev: string;
  pause: string;
  play: string;
  again: string;
  done: string;
  hint: string;
};

export type RecapPayload = { slides: RecapSlide[]; words: RecapWords };
