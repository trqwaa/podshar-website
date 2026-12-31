/**
 * Один постоянный плеер YouTube ленты. Ролики в нём меняются командой
 * (`loadVideoById`), сам он не пересоздаётся: новый кадр на каждую карточку —
 * это секунда загрузки и ещё раз разобранный скрипт YouTube на телефоне.
 *
 * **Кнопок YouTube не видно никогда** (NellleT, 17 декабря 2026: «убери некст,
 * паузу и предыдущий»). `controls=0` их не снимает: после каждого старта,
 * перемотки, паузы и подгрузки YouTube четыре секунды держит свою накладку —
 * название, ⏸, «ещё видео», логотип, — и ни параметра, ни команды против неё
 * нет (31 декабря перепробованы все из его же списка). Остаётся не показывать
 * плеер, пока она на экране: `clear` говорит, что её уже нет.
 *
 * Отсюда два правила:
 * — **ждать — на четверти скорости, а не на паузе.** Смена скорости накладку
 *   не будит, а пауза будит. Так ждут следующие карточки (за двадцать секунд
 *   ролик уходит на пять, и трейлер встречает почти с начала), так же
 *   устроена и наша пауза: сняли — видео на экране сразу;
 * — **ни `seekTo`, ни повтора силами YouTube**: и то и другое — новые четыре
 *   секунды кнопок. Кончился ролик — прячем и запускаем заново.
 *
 * Субтитры Safari включает беззвучному ролику сам, прямо под нашим текстом, —
 * снимаем (`unloadModule`): накладку это не будит.
 */

const ORIGIN = 'https://www.youtube-nocookie.com';
/** Накладка уходит через 4,0–4,4 с после старта: замерено, позже — у невидимых. */
const VEIL_MS = 4700;
const WAIT_RATE = 0.25;
/** На экране и не пошло — сначала плеер заново, потом следующий ролик. */
const STUCK_MS = 5000;
/** За столько до конца — начать сначала: в конце YouTube рисует свою витрину. */
const TAIL_S = 1.3;
/** Ролика нет или его нельзя играть на чужих сайтах: вычеркнуть для всех. */
const GONE = new Set([2, 100, 101, 150]);

/** Чья карточка и какие у неё ролики, по порядку. */
export type Place = { key: string; index: number; id: string; videos: string[]; title: string };
type Mode = { live: boolean; sound: boolean; held: boolean };
type Tell = {
  /** Накладки нет — можно показывать; `null` — спрятать. */
  clear: (key: string | null) => void;
  playing: (key: string) => void;
  /** Браузер не дал включить звук без нажатия и остановил видео. */
  refused: () => void;
  gone: (id: string, video: string) => void;
};

export class Player {
  private frame: HTMLIFrameElement | null = null;
  private ready = false;
  /** Ролик, с которым создан кадр: пока он грузился, карточка могла смениться. */
  private born = '';
  private place: Place | null = null;
  private nth = 0;
  private mode: Mode = { live: false, sound: false, held: false };
  private state = -1;
  private second = 0;
  private length = 0;
  private tries = 0;
  private revived = 0;
  private loudAt = 0;
  private veil = 0;
  private stuck = 0;
  private hello = 0;

  constructor(
    private readonly box: HTMLElement,
    private readonly tell: Tell
  ) {
    window.addEventListener('message', this.listen);
    document.addEventListener('visibilitychange', this.wake);
  }

  destroy() {
    window.removeEventListener('message', this.listen);
    document.removeEventListener('visibilitychange', this.wake);
    for (const id of [this.veil, this.stuck, this.hello]) window.clearTimeout(id);
    this.frame?.remove();
  }

  /** Дать плееру карточку. */
  show(place: Place) {
    if (place.key === this.place?.key) return;
    this.place = place;
    this.nth = 0;
    this.tries = 0;
    this.revived = 0;
    this.play();
  }

  set(mode: Mode) {
    const landed = mode.live && !this.mode.live;
    this.mode = mode;
    this.voice();
    if (!landed || !this.place) return;
    if (this.state === 1) this.tell.playing(this.place.key);
    else this.guard();
  }

  private play(afresh = false) {
    window.clearTimeout(this.veil);
    this.tell.clear(null);
    this.state = -1;
    this.second = 0;
    this.length = 0;
    const video = this.place?.videos[this.nth];
    // Роликов не осталось — на карточке кадр или постер.
    if (!video) return void this.command('stopVideo');
    if (!this.frame || afresh) this.mount(video);
    else if (this.ready) this.command('loadVideoById', [video]);
    // Кадр ещё грузится — «готов» сам увидит, что ролик нужен другой.
    this.guard();
  }

  private mount(video: string) {
    this.frame?.remove();
    this.ready = false;
    this.born = video;
    const params = new URLSearchParams({
      autoplay: '1',
      mute: '1',
      controls: '0',
      playsinline: '1',
      rel: '0',
      iv_load_policy: '3',
      disablekb: '1',
      enablejsapi: '1',
      origin: window.location.origin
    });
    const frame = document.createElement('iframe');
    frame.src = `${ORIGIN}/embed/${video}?${params}`;
    frame.title = this.place?.title ?? '';
    frame.allow = 'autoplay; encrypted-media; picture-in-picture';
    // Свой: страница отдаёт `same-origin`, а YouTube без адреса сайта
    // отказывается играть (ошибка 153). Уходит только домен.
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.tabIndex = -1;
    frame.className = 'h-full w-full border-0';
    // Без «listening» плеер молчит. Повторяем, пока не ответит.
    frame.onload = () => this.greet(12);
    this.frame = frame;
    this.box.append(frame);
  }

  private greet(left: number) {
    window.clearTimeout(this.hello);
    if (this.ready || left === 0) return;
    this.post({ event: 'listening', id: this.born, channel: 'widget' });
    this.hello = window.setTimeout(() => this.greet(left - 1), 250);
  }

  private post(message: object) {
    this.frame?.contentWindow?.postMessage(JSON.stringify(message), ORIGIN);
  }

  private command(func: string, args: unknown[] = []) {
    this.post({ event: 'command', func, args });
  }

  /** Звук, скорость и субтитры: новый ролик начинает со своих, поэтому — на каждом старте. */
  private voice() {
    if (this.state !== 1) return;
    const { live, sound, held } = this.mode;
    const loud = live && sound && !held;
    if (loud) this.loudAt = performance.now();
    this.command(loud ? 'unMute' : 'mute');
    this.plain();
    this.command('setPlaybackRate', [live && !held ? 1 : WAIT_RATE]);
  }

  private plain() {
    this.command('unloadModule', ['captions']);
  }

  /** Не пошло — разбираться. Только на экране: невидимку браузер вправе придержать, и ролики кончились бы, не сыграв. */
  private guard() {
    window.clearTimeout(this.stuck);
    if (!this.mode.live) return;
    this.stuck = window.setTimeout(() => {
      if (this.state === 1 || !this.mode.live) return;
      if (document.visibilityState === 'hidden') return this.guard();
      this.tries += 1;
      const video = this.place?.videos[this.nth];
      if (this.tries % 2 === 1 && video) {
        this.mount(video);
        return this.guard();
      }
      this.nth += 1;
      this.play();
    }, STUCK_MS);
  }

  private readonly listen = (e: MessageEvent) => {
    if (e.origin !== ORIGIN || !this.frame || e.source !== this.frame.contentWindow) return;
    let data: { event?: string; info?: unknown } | null = null;
    try {
      data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
    } catch {
      return;
    }
    if (!data?.event) return;
    if (data.event === 'onError') return this.failed(Number(data.info));
    if (!this.ready) {
      this.ready = true;
      window.clearTimeout(this.hello);
      const video = this.place?.videos[this.nth];
      if (video && video !== this.born) return this.command('loadVideoById', [video]);
    }
    const info = data.event === 'infoDelivery' || data.event === 'initialDelivery' ? (data.info as { playerState?: number; currentTime?: number; duration?: number } | null) : null;
    if (typeof info?.duration === 'number') this.length = info.duration;
    if (typeof info?.currentTime === 'number') this.second = info.currentTime;
    const state = data.event === 'onStateChange' ? data.info : info?.playerState;
    if (typeof state === 'number' && state !== this.state) this.moved(state);
    else if (this.state === 1 && this.length > 0 && this.second > this.length - TAIL_S) {
      // Сначала спрятать, перезапускать — кадром позже: накладка поднимается сразу.
      this.length = 0;
      window.clearTimeout(this.veil);
      this.tell.clear(null);
      this.veil = window.setTimeout(() => this.play(), 150);
    }
  };

  private moved(state: number) {
    this.state = state;
    window.clearTimeout(this.veil);
    const key = this.place?.key;
    if (!key) return;
    if (state === 1) {
      window.clearTimeout(this.stuck);
      this.voice();
      if (this.mode.live) this.tell.playing(key);
      this.veil = window.setTimeout(() => {
        // Субтитры могли подгрузиться уже после старта.
        this.plain();
        this.tell.clear(key);
      }, VEIL_MS);
      return;
    }
    // Любой уход из «играет» — под кадр: накладка уже поднимается.
    this.tell.clear(null);
    if (state === 0) this.play();
    // Сами мы не останавливаем никогда. На смене ролика «пауза» мелькает на
    // миг, а держится — значит, остановил браузер.
    else if (state === 2) this.veil = window.setTimeout(this.wake, 700);
  }

  private readonly wake = () => {
    if (this.state !== 2 || document.visibilityState === 'hidden' || this.revived >= 3) return;
    this.revived += 1;
    if (performance.now() - this.loudAt < 2500) {
      this.command('mute');
      this.tell.refused();
    }
    this.command('playVideo');
  };

  private failed(code: number) {
    const video = this.place?.videos[this.nth];
    if (this.place && video && GONE.has(code)) this.tell.gone(this.place.id, video);
    this.nth += 1;
    this.tries = 0;
    // Заново, а не командой: про вторую ошибку подряд тот же плеер молчит.
    this.play(true);
  }
}
