'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { useReducedMotion } from 'framer-motion';

import type { ShopTheme } from '@/lib/shop/catalog';
import { quad, type Frame, type GL, type Scene } from '../pult/scenes/gl';
import type { Live } from './live';

/**
 * Холст магазина: шар-билет, штанга, переключатель или предмет на витрине. Тем
 * же кодом, что и пульт, только показывает он не саму тему, а то, чем она
 * светится: заранее её не посмотреть — решение владельца.
 *
 * Не крутится, пока его не видно: за экраном, в фоне и под открытым пультом.
 */

type Kind = ShopTheme | 'ball' | 'bar' | 'lamp';
/** Лежат прямо на странице: холст у них прозрачный. */
const CLEAR: Kind[] = ['ball', 'bar', 'lamp'];

const LOAD: Record<Kind, (gl: GL, vao: WebGLVertexArrayObject, live: Live) => Promise<Scene>> = {
  ball: (gl, vao, live) => import('../pult/scenes/relics').then((m) => m.BallScene(gl, vao, live)),
  bar: (gl, vao, live) => import('./barbell').then((m) => m.BarbellScene(gl, vao, live)),
  lamp: (gl, vao, live) => import('./lamp').then((m) => m.LampScene(gl, vao, live)),
  hill: (gl, vao) => import('../pult/scenes/relics').then((m) => m.HelmetScene(gl, vao)),
  core: (gl, vao) => import('../pult/scenes/core').then((m) => m.CoreScene(gl, vao, { shift: [0, 0.06], F: narrow() ? 1.12 : 1.62 })),
  swarm: (gl, vao) => import('../pult/scenes/swarm').then((m) => m.SwarmScene(gl, vao, [], { shift: [0, 0.06], F: narrow() ? 2 : 2.7 }))
};
/** На телефоне предмет мельче: над ним названия, под ним кнопки. */
const narrow = () => window.innerWidth <= 760;

export function Show({ kind, live, className = '' }: { kind: Kind; live: RefObject<Live>; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const want = useRef<Kind>(kind);
  const still = Boolean(useReducedMotion());

  useEffect(() => {
    want.current = kind;
  }, [kind]);

  useEffect(() => {
    const into = host.current;
    if (!into) return;
    // Холст заводится здесь, а не разметкой: уходя, он отдаёт свой контекст, и
    // второй раз с того же холста пришёл бы тот же самый, уже мёртвый.
    const cv = document.createElement('canvas');
    cv.style.cssText = 'display:block;width:100%;height:100%;opacity:0;transition:opacity .3s';
    const clear = CLEAR.includes(want.current);
    const gl = cv.getContext('webgl2', { antialias: true, alpha: clear, premultipliedAlpha: true });
    if (!gl) return;
    into.appendChild(cv);
    const vao = quad(gl);
    const scenes: Partial<Record<Kind, Scene>> = {};
    const coming = new Set<Kind>();
    const f: Frame = { t: 0, dt: 0, w: 1, h: 1, dpr: 1, soft: 0.8, night: 1, pick: 4, target: 4, n: 12, px: 0, py: 0, mx: 9, my: 9, phone: false, idle: true, still, go: 0, weather: { cloud: 0, rain: 0, snow: 0, fog: 0, blood: 0 } };
    let now: Kind | null = null;
    let seen = false;
    let covered = false;
    let raf = 0;
    let last = 0;
    let n = 0;
    let gone = false;
    let wantX = 0;
    let wantY = 0;
    /** Просили меньше движения: рисуем, пока картинка не осела, и стоим. */
    let awake = 40;

    const resize = () => {
      const box = cv.getBoundingClientRect();
      const scene = now ? scenes[now] : undefined;
      f.dpr = Math.max(scene?.minScale ?? 0, Math.min(window.devicePixelRatio || 1, scene?.maxScale ?? 1.5));
      cv.width = f.w = Math.max(1, Math.round(box.width * f.dpr));
      cv.height = f.h = Math.max(1, Math.round(box.height * f.dpr));
      f.soft = Math.min(1, 1 / f.dpr);
      awake = 40;
    };
    const frame = (at: number) => {
      raf = requestAnimationFrame(frame);
      const gap = at - last;
      last = at;
      if (++n % 20 === 0) covered = Boolean(document.querySelector('[data-pult]'));
      if (!seen || covered || gl.isContextLost()) return;
      const next = want.current;
      if (!scenes[next] && !coming.has(next)) {
        coming.add(next);
        LOAD[next](gl, vao, live.current)
          .then((scene) => void (scenes[next] = scene))
          .catch((error) => console.warn('[podshar] shop scene:', error));
      }
      if (next !== now) {
        cv.style.opacity = '0';
        if (!scenes[next]?.ready()) return;
        // Прежний предмет гаснет, и только потом проступает следующий.
        if (now && Number(getComputedStyle(cv).opacity) > 0.03) return;
        now = next;
        resize();
        cv.style.opacity = '1';
      }
      const scene = scenes[now];
      if (!scene || (still && awake-- <= 0)) return;
      f.dt = Math.min(0.05, gap / 1000 || 0.016);
      if (!still) f.t += f.dt;
      // У ядра загораются орбиты по очереди: переливается само.
      f.pick = 5.5 + Math.sin(f.t * 0.45) * 5;
      f.px += (wantX - f.px) * (still ? 1 : 1 - Math.exp(-f.dt * 3));
      f.py += (wantY - f.py) * (still ? 1 : 1 - Math.exp(-f.dt * 3));
      gl.viewport(0, 0, f.w, f.h);
      if (clear) {
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      scene.draw(f);
    };
    const onMove = (e: PointerEvent) => {
      const box = cv.getBoundingClientRect();
      wantX = Math.max(-1, Math.min(1, ((e.clientX - box.left) / box.width) * 2 - 1));
      wantY = Math.max(-1, Math.min(1, ((e.clientY - box.top) / box.height) * 2 - 1));
    };
    const watch = new IntersectionObserver(([e]) => (seen = e.isIntersecting), { rootMargin: '80px' });
    const size = new ResizeObserver(() => !gone && resize());
    watch.observe(cv);
    size.observe(cv);
    window.addEventListener('pointermove', onMove, { passive: true });
    raf = requestAnimationFrame(frame);
    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      watch.disconnect();
      size.disconnect();
      window.removeEventListener('pointermove', onMove);
      // Контекстов у браузера немного: уходя, отдаём свой сразу.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      cv.remove();
    };
  }, [still, live]);

  return <div ref={host} aria-hidden="true" className={className} />;
}
