import { dayKey } from './calendar/scales';

/**
 * Новогодняя неделя (1.82): снег и гирлянда на всём сайте, двор с мопсом
 * Дедом Морозом на главной и «итоги года».
 *
 * Окно — днями, по Цюриху, оба конца включительно. Считает его сервер, а не
 * браузер: вне окна на странице не остаётся ничего праздничного, и выключается
 * он сам, без выкатки. Через год — поправить две даты и `RECAP_YEAR`.
 */
export const FESTIVE = { from: '2026-12-31', to: '2027-01-07' } as const;

/** За какой год итоги. */
export const RECAP_YEAR = 2026;

export function isFestive(now: Date): boolean {
  const day = dayKey(now);
  return day >= FESTIVE.from && day <= FESTIVE.to;
}

/** Новый год уже наступил: до полуночи поздравляют «с наступающим». */
export const yearTurned = (now: Date) => Number(dayKey(now).slice(0, 4)) > RECAP_YEAR;
