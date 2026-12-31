import { BLINK_MS, DEFAULT_PACE_MS, judge, paceOf } from '@/lib/cinema/points';

/**
 * Часы ленты: сколько человек смотрел на карточку и что на ней тронул. Из
 * этого выходят тихие баллы (`lib/cinema/points.ts`).
 *
 * Идут, только когда на карточку правда смотрят: вкладка браузера открыта,
 * открыта лента, занавес поднят, поверх нет окон. Проверяется раз в четверть
 * секунды одним взглядом на страницу, а не подпиской на каждое окно сайта:
 * пульт, заставка, день рождения и окна кино живут в разных концах дерева и
 * про ленту не знают.
 */
const TICK_MS = 250;
const PACE_KEY = 'podshar-cinema-pace';

export type Touch = 'sound' | 'more' | 'pause' | 'window' | 'back';

const watching = () =>
  document.visibilityState === 'visible' &&
  document.documentElement.hasAttribute('data-cinema-feed') &&
  !document.querySelector('[data-curtain], [role="dialog"][aria-modal="true"]');

export class Watch {
  /** Карточка, на которую смотрят: видна больше чем на шесть десятых. */
  private key: string | null = null;
  private ms = 0;
  private at = 0;
  private touches = new Set<Touch>();
  private times: number[] = [];
  private start = DEFAULT_PACE_MS;
  private timer = 0;

  /** Завести. Возвращает, как остановить. */
  run(): () => void {
    try {
      const saved = Number(window.localStorage.getItem(PACE_KEY));
      if (saved >= 500 && saved <= 60_000) this.start = saved;
    } catch {
      // Хранилище закрыто (частный режим) — начнём с обычного темпа.
    }
    this.at = performance.now();
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
    return () => window.clearInterval(this.timer);
  }

  private tick() {
    const now = performance.now();
    if (this.key && watching()) this.ms += now - this.at;
    this.at = now;
  }

  /** На экране — эта карточка; `null` — ни одной целиком (шапка, конец ленты). */
  look(key: string | null) {
    if (key === this.key) return;
    this.tick();
    this.key = key;
  }

  touch(what: Touch) {
    this.touches.add(what);
  }

  /** Успели ли эту карточку увидеть. */
  noticed(): boolean {
    this.tick();
    return this.ms >= BLINK_MS || this.touches.size > 0;
  }

  /** Карточка уехала: её баллы. Время начинается заново. */
  take(first: boolean): number {
    this.tick();
    const { ms, touches } = this;
    this.ms = 0;
    this.touches = new Set();
    // Вернулся и остался — это интерес; пролетел мимо по дороге — нет.
    const pace = paceOf(this.times, this.start);
    if (!first && ms > pace) touches.add('back');
    const points = judge(ms, touches.size, pace);
    if (first && ms > 0) {
      this.times.push(ms);
      try {
        window.localStorage.setItem(PACE_KEY, String(Math.round(paceOf(this.times, this.start))));
      } catch {
        // Не запомнили — не беда.
      }
    }
    // Второй раз минус не ставится: он уже стоит за первый.
    return first ? points : Math.max(0, points);
  }
}
