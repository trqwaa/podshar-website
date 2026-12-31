/**
 * Карточки «итогов года» — то, что едет из `/api/recap` в браузер. Тексты уже
 * готовые, на языке страницы, числа внутри строк расставлены сервером: окно
 * рисует, а не считает. Собирает их `lib/recap.ts`.
 */
export type RecapPerson = { name: string; avatarPreset: string | null };

export type RecapBar = { label: string; text: string; /** Доля от самого длинного, 0…1. */ share: number; person?: RecapPerson };
export type RecapCell = { value: string; label: string };

export type RecapTone = 'night' | 'velvet' | 'fir' | 'sky' | 'dusk' | 'wine';

/** Последняя карточка — сводка: все числа, титул каждому и пожелание. Её и скринят. */
export type RecapPoster = {
  cells: RecapCell[];
  awards: { person: RecapPerson; title: string }[];
  wish: string;
};

export type RecapSlide = {
  id: string;
  tone: RecapTone;
  label: string;
  /** Огромное число: докручивается от нуля до `value`, а `text` — оно же, как написано. */
  big?: { value: number; text: string };
  title: string;
  lines?: string[];
  bars?: RecapBar[];
  /** Что и когда открылось. */
  steps?: { when: string; what: string }[];
  /** Реплика мопса. Мат — только у него: он тут единственный персонаж. */
  pug?: string;
  /** Обложка: мопс в полный рост на снегу. */
  cover?: boolean;
  poster?: RecapPoster;
};

export type RecapWords = {
  dialog: string;
  close: string;
  next: string;
  prev: string;
  pause: string;
  play: string;
  again: string;
  hint: string;
};

export type RecapPayload = { slides: RecapSlide[]; words: RecapWords };
