import type { PultTheme } from '@/lib/shop/catalog';
import { quad, type Frame, type GL, type Scene, type Weather } from './scenes/gl';

/**
 * Холст пульта: один на страницу, живёт между открытиями.
 *
 * Собрать шейдеры и вылепить льдину — полсекунды работы, и платить их на каждое
 * открытие незачем: пульт закрылся — холст снимается со страницы и ждёт, открылся
 * — встаёт обратно. Сцены грузятся кусками по одной: у кого лёд, тому «сайлент
 * хилл» не едет.
 *
 * React сюда не заходит: выбранный раздел, свет и погода приходят через `set`,
 * всё покадровое — здесь.
 */

type Make = (gl: GL, vao: WebGLVertexArrayObject, ids: string[]) => Scene;
const LOAD: Record<PultTheme, () => Promise<Make>> = {
  ice: () => import('./scenes/ice').then((m) => m.IceScene),
  core: () => import('./scenes/core').then((m) => (gl, vao) => m.CoreScene(gl, vao)),
  swarm: () => import('./scenes/swarm').then((m) => (gl, vao, ids) => m.SwarmScene(gl, vao, ids)),
  hill: () => import('./scenes/hill').then((m) => m.HillScene)
};

export type Wish = {
  theme: PultTheme;
  /** Разделы по порядку: рой складывается в фигуру по имени. */
  ids: string[];
  target: number;
  idle: boolean;
  night: number;
  weather: Weather;
  still: boolean;
};

const CLEAR: Weather = { cloud: 0, rain: 0, snow: 0, fog: 0, blood: 0 };
/** Кадров после последней перемены, когда просили меньше движения: дальше картинка стоит. */
const SETTLE = 24;

function create() {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  let vao: WebGLVertexArrayObject | null = gl && quad(gl);
  let scenes: Partial<Record<PultTheme, Scene>> = {};
  const coming = new Set<PultTheme>();
  const wish: Wish = { theme: 'ice', ids: [], target: 0, idle: true, night: 0, weather: CLEAR, still: false };
  const f: Frame = { t: 0, dt: 0, w: 1, h: 1, dpr: 1, soft: 0.6, night: 0, pick: 0, target: 0, n: 1, px: 0, py: 0, mx: 9, my: 9, phone: false, idle: true, still: false, go: 0, weather: CLEAR };
  let host: HTMLElement | null = null;
  let onPale: ((pale: Scene['pale']) => void) | null = null;
  let told = '';
  let raf = 0;
  let last = 0;
  let lag = 0;
  let slow = 0;
  let quality = 1;
  let shown = false;
  let diving = false;
  let wantX = 0;
  let wantY = 0;
  let awake = SETTLE;

  const load = (theme: PultTheme) => {
    if (!gl || !vao || scenes[theme] || coming.has(theme)) return;
    coming.add(theme);
    LOAD[theme]()
      .then((make) => {
        if (vao && !gl.isContextLost()) scenes[theme] ??= make(gl, vao, wish.ids);
      })
      .catch((error) => console.warn('[podshar] pult scene:', error))
      .finally(() => coming.delete(theme));
  };

  const resize = () => {
    if (!gl || !host) return;
    const box = host.getBoundingClientRect();
    f.phone = window.innerWidth <= 640;
    f.dpr = Math.min(window.devicePixelRatio || 1, scenes[wish.theme]?.maxScale ?? 1.5) * quality;
    canvas.width = f.w = Math.max(1, Math.round(box.width * f.dpr));
    canvas.height = f.h = Math.max(1, Math.round(box.height * f.dpr));
    f.soft = Math.min(1, Math.max(0.35, (f.phone ? 0.95 : 0.9) / f.dpr));
    awake = SETTLE;
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const gap = now - last;
    last = now;
    const scene = scenes[wish.theme];
    if (!gl || !scene || gl.isContextLost() || !scene.ready()) return;
    if (!shown) {
      shown = true;
      // Плотность у каждой сцены своя.
      resize();
      canvas.style.opacity = '1';
    }
    if (wish.still && awake-- <= 0) return;
    const dt = Math.min(0.05, gap / 1000 || 0.016);
    const near = (speed: number) => (wish.still ? 1 : 1 - Math.exp(-dt * speed));
    f.dt = dt;
    if (!wish.still) f.t += dt;
    f.night += (wish.night - f.night) * near(3.2);
    f.pick += (wish.target - f.pick) * near(2.1);
    f.px += (wantX - f.px) * near(2);
    f.py += (wantY - f.py) * near(2);
    f.go = diving ? Math.min(1, f.go + dt / 0.38) : 0;
    const w = { ...f.weather };
    for (const key in w) w[key as keyof Weather] += (wish.weather[key as keyof Weather] - w[key as keyof Weather]) * near(1.6);
    f.weather = w;
    f.target = wish.target;
    f.n = Math.max(1, wish.ids.length);
    f.idle = wish.idle;
    f.still = wish.still;
    // Не успевает — рисуем мельче, а не реже: рывки заметнее мягкости.
    lag = lag * 0.95 + gap * 0.05;
    if (lag > 24 && gap < 200 && ++slow > 40 && quality > 0.5) {
      quality = Math.max(0.5, quality * 0.82);
      slow = 0;
      resize();
    } else if (lag < 20) slow = 0;
    gl.viewport(0, 0, f.w, f.h);
    scene.draw(f);
    const key = `${scene.pale.head}${scene.pale.list}`;
    if (key !== told) {
      told = key;
      onPale?.(scene.pale);
    }
  };

  const onMove = (e: PointerEvent) => {
    wantX = (e.clientX / window.innerWidth) * 2 - 1;
    wantY = (e.clientY / window.innerHeight) * 2 - 1;
    // Точно за пальцем не ходим: фонарик и рой слушают только мышь.
    if (e.pointerType === 'mouse') {
      f.mx = wantX;
      f.my = -wantY;
    }
    awake = SETTLE;
  };
  // Видеокарта отобрала контекст (сон, обновление драйвера): собираем заново.
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    scenes = {};
    vao = null;
    shown = false;
    canvas.style.opacity = '0';
  });
  canvas.addEventListener('webglcontextrestored', () => {
    vao = gl && quad(gl);
    load(wish.theme);
  });

  return {
    /** Сцена этой темы готова заранее: курсор подбирается к кнопке. */
    warm(theme: PultTheme, ids: string[]) {
      if (!wish.ids.length) wish.ids = ids;
      load(theme);
    },
    set(next: Partial<Wish>) {
      const was = wish.theme;
      Object.assign(wish, next);
      if (wish.theme !== was) {
        shown = false;
        told = '';
        canvas.style.opacity = '0';
      }
      load(wish.theme);
      awake = SETTLE;
    },
    /** Ныряем в выбранное. */
    go() {
      diving = true;
    },
    mount(into: HTMLElement, pale: (p: Scene['pale']) => void) {
      host = into;
      onPale = pale;
      told = '';
      diving = false;
      Object.assign(f, { go: 0, pick: wish.target, night: wish.night, weather: { ...wish.weather }, mx: 9, my: 9 });
      wantX = wantY = f.px = f.py = lag = slow = 0;
      shown = false;
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;opacity:0;transition:opacity .45s ease';
      into.appendChild(canvas);
      resize();
      window.addEventListener('resize', resize);
      window.addEventListener('pointermove', onMove, { passive: true });
      cancelAnimationFrame(raf);
      last = performance.now();
      raf = requestAnimationFrame(frame);
    },
    unmount() {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      canvas.remove();
      host = onPale = null;
    }
  };
}

let one: ReturnType<typeof create> | null = null;
export const stage = () => (one ??= create());
