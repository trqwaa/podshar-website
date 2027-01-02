import { NOISE, QUAD_VS, attr, program, random, type GL, type Scene } from './gl';

/**
 * Рой: десятки тысяч пылинок, которые складываются в то, на что смотришь.
 *
 * Каждая фигура — облако точек в кубе [−1, 1]. Красная горстка в каждой одна и
 * та же — это кнопка ПХ, она переезжает из фигуры в фигуру. Новый раздел — новая
 * фигура в `S` под его `id`; нет её — рой соберётся в шар.
 */

type P = [number, number, number];
type C = CanvasRenderingContext2D;
type Shape = { spot: [number, number, number, number]; turn?: number; base?: number; pts: (n: number, night: boolean) => P[] };

function swarmShapes(count: number) {
  const rand = random(3);
  const R = 420;
  const cv = document.createElement('canvas');
  cv.width = cv.height = R;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  /** Рисунок в облако: чем белее точка, тем чаще в неё попадают пылинки. */
  const ink = (n: number, thick: number, draw: (c: C) => void, z = 0, edge = 0.5): P[] => {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.fillStyle = '#000';
    g.fillRect(0, 0, R, R);
    g.setTransform(R / 2, 0, 0, R / 2, R / 2, R / 2);
    g.fillStyle = g.strokeStyle = '#fff';
    g.lineCap = g.lineJoin = 'round';
    draw(g);
    const d = g.getImageData(0, 0, R, R).data;
    const out: P[] = [];
    let guard = 0;
    while (out.length < n && guard++ < n * 400) {
      const x = (rand() * R) | 0;
      const y = (rand() * R) | 0;
      if (rand() * 255 > d[(y * R + x) * 4]) continue;
      // Больше пылинок на лицевой и задней грани: фигура читается плотной.
      const s = rand() < edge ? (rand() < 0.5 ? -1 : 1) : rand() * 2 - 1;
      out.push([((x + rand()) / R) * 2 - 1, 1 - ((y + rand()) / R) * 2, z + s * thick]);
    }
    return out;
  };
  const many = (n: number, f: (a: number, b: number, c: number) => P) => Array.from({ length: Math.floor(n) }, () => f(rand(), rand(), rand()));
  const box = (c: C, x: number, y: number, w: number, h: number, r: number) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
  const tone = (c: C, v: number) => { c.fillStyle = c.strokeStyle = `rgb(${v},${v},${v})`; };
  const disc = (n: number, x: number, r: number, t: number) => many(n, (a, b, c) => { const an = a * 6.2832; const side = c < 0.45; const q = side ? r : r * Math.sqrt(b); return [x + (side ? (b * 2 - 1) * t : (c < 0.72 ? -t : t)), Math.sin(an) * q, Math.cos(an) * q]; });
  const S: Record<string, Shape> = {};
  S.orb = { spot: [0, 0, 0.0, 0.30], pts: (n) => many(n, (a, b, c) => { const y = a * 2 - 1, t = b * 6.2832, r = 0.86 * (c < 0.78 ? 1 : 0.97 + c * 0.1), q = Math.sqrt(1 - y * y); return [Math.cos(t) * q * r, y * r, Math.sin(t) * q * r]; }) };
  const loop = (x0: number, y0: number, x1: number, y1: number, r: number): [number, number] => { const w = x1 - x0 - 2 * r, h = y1 - y0 - 2 * r, q = r * 1.5708, L = 2 * (w + h) + 4 * q; let d = rand() * L; const c = [[x1 - r, y1 - r, 0], [x0 + r, y1 - r, 1], [x0 + r, y0 + r, 2], [x1 - r, y0 + r, 3]]; for (let i = 0; i < 4; i++) { if (d < q) { const a = c[i][2] * 1.5708 + d / r; return [c[i][0] + Math.cos(a) * r, c[i][1] + Math.sin(a) * r]; } d -= q; const s2 = i % 2 ? h : w; if (d < s2) { const t = d / s2; return i === 0 ? [x1 - r - t * w, y1] : i === 1 ? [x0, y1 - r - t * h] : i === 2 ? [x0 + r + t * w, y0] : [x1, y0 + r + t * h]; } d -= s2; } return [0, y0]; };
  // Поезд с вагоном: морда плоская, борта уходят назад, в борту — окна.
  S.trains = { spot: [0, -0.1, 0.72, 0.075], turn: 0.34, base: -0.62, pts: (n) => [
    ...ink(n * 0.46, 0.03, (c) => { tone(c, 120); box(c, -0.5, -0.8, 1, 1.36, 0.22); c.fill(); tone(c, 255); c.lineWidth = 0.05; c.stroke(); tone(c, 0); box(c, -0.38, -0.62, 0.76, 0.46, 0.1); c.fill(); tone(c, 255); c.lineWidth = 0.035; c.stroke(); tone(c, 60); c.beginPath(); c.moveTo(-0.32, -0.22); c.lineTo(-0.1, -0.56); c.lineTo(0.04, -0.56); c.lineTo(-0.18, -0.22); c.fill(); for (const x of [-0.32, 0.32]) { tone(c, 0); c.beginPath(); c.arc(x, 0.3, 0.125, 0, 7); c.fill(); tone(c, 255); c.beginPath(); c.arc(x, 0.3, 0.08, 0, 7); c.fill(); } c.lineWidth = 0.05; c.beginPath(); c.moveTo(-0.34, 0.56); c.lineTo(0.34, 0.56); c.stroke(); }, 0.66),
    ...many(n * 0.36, (a) => { for (let g = 0; g < 9; g++) { const [x, y] = loop(-0.5, -0.56, 0.5, 0.8, 0.22), z = 0.64 - Math.pow(rand(), 0.85) * 2.5, side = Math.abs(x) > 0.47, k = ((z + 3) * 1.7) % 1; if (side && y > 0.1 && y < 0.5 && k > 0.16 && k < 0.86) continue; if (side && Math.abs(y - 0.02) < 0.05 && rand() < 0.6) continue; return [x, y, z]; } return [0.5, -0.2, 0]; }),
    ...many(n * 0.11, (a, b, c) => [(b < 0.5 ? -1 : 1) * 0.34 + (c - 0.5) * 0.025, -0.7 + (rand() - 0.5) * 0.025, 1.5 - a * 3.4]),
    ...many(n * 0.07, (a, b, c) => [(a - 0.5) * 1.05, -0.74 + (b - 0.5) * 0.02, 1.5 - (Math.floor(c * 14) / 14) * 3.4 + (rand() - 0.5) * 0.06])] };
  S.calendar = { spot: [0.27, -0.28, 0.1, 0.1], pts: (n) => ink(n, 0.075, (c) => { tone(c, 62); box(c, -0.76, -0.66, 1.52, 1.44, 0.16); c.fill(); tone(c, 255); c.lineWidth = 0.05; c.stroke(); tone(c, 200); box(c, -0.76, -0.66, 1.52, 0.36, 0.14); c.fill(); tone(c, 255); c.lineWidth = 0.085; for (const x of [-0.38, 0.38]) { c.beginPath(); c.moveTo(x, -0.86); c.lineTo(x, -0.52); c.stroke(); } for (let r = 0; r < 4; r++) for (let q = 0; q < 5; q++) { if (r === 2 && q === 3) continue; box(c, -0.62 + q * 0.265, -0.17 + r * 0.225, 0.17, 0.14, 0.035); c.fill(); } }, 0) };
  S.todos = { spot: [0, 0.7, 0.12, 0.1], pts: (n) => ink(n, 0.05, (c) => { c.rotate(-0.06); tone(c, 105); c.beginPath(); c.moveTo(-0.72, -0.72); c.lineTo(0.72, -0.72); c.lineTo(0.72, 0.36); c.lineTo(0.36, 0.74); c.lineTo(-0.72, 0.74); c.closePath(); c.fill(); tone(c, 255); c.lineWidth = 0.045; c.stroke(); tone(c, 230); c.beginPath(); c.moveTo(0.72, 0.36); c.lineTo(0.36, 0.36); c.lineTo(0.36, 0.74); c.closePath(); c.fill(); tone(c, 255); c.lineWidth = 0.075; for (const [y, w] of [[-0.28, 0.42], [0, 0.3], [0.28, 0.02]]) { c.beginPath(); c.moveTo(-0.5, y); c.lineTo(-0.42, y + 0.08); c.lineTo(-0.28, y - 0.09); c.stroke(); c.beginPath(); c.moveTo(-0.1, y); c.lineTo(w, y); c.stroke(); } }) };
  S.gym = { spot: [0, 0, 0, 0.085], turn: 0.55, pts: (n) => [...many(n * 0.13, (a, b) => { const t = b * 6.2832; return [(a * 2 - 1) * 1.0, Math.sin(t) * 0.05, Math.cos(t) * 0.05]; }), ...disc(n * 0.27, -0.52, 0.6, 0.075), ...disc(n * 0.27, 0.52, 0.6, 0.075), ...disc(n * 0.12, -0.73, 0.42, 0.06), ...disc(n * 0.12, 0.73, 0.42, 0.06), ...disc(n * 0.045, -0.9, 0.2, 0.05), ...disc(n * 0.045, 0.9, 0.2, 0.05)] };
  S.cinema = { spot: [-0.12, 0.1, 0.12, 0.1], pts: (n) => [...ink(n * 0.84, 0.1, (c) => { const x0 = -0.12, y0 = -0.1, r0 = 0.74; tone(c, 120); c.beginPath(); c.arc(x0, y0, r0, 0, 7); c.fill(); tone(c, 255); c.lineWidth = 0.06; c.stroke(); for (let i = 0; i < 5; i++) { const a = i * 1.2566 - 1.57; tone(c, 0); c.beginPath(); c.arc(x0 + Math.cos(a) * 0.42, y0 + Math.sin(a) * 0.42, 0.185, 0, 7); c.fill(); tone(c, 255); c.lineWidth = 0.03; c.stroke(); } }, 0), ...many(n * 0.16, (a, b) => { const x = -0.12 + a * 1.1; return [x, -0.64 + Math.sin(a * 3.1) * 0.13 - a * 0.1 + (rand() < 0.5 ? 0.06 : -0.06) * (rand() < 0.6 ? 1 : rand()), (b - 0.5) * 0.3]; })] };
  S.gallery = { spot: [0.34, 0.26, 0.1, 0.11], pts: (n) => [...ink(n * 0.52, 0.06, (c) => { tone(c, 255); c.lineWidth = 0.09; box(c, -0.9, -0.66, 1.8, 1.32, 0.12); c.stroke(); }, 0), ...ink(n * 0.3, 0.05, (c) => { tone(c, 235); c.beginPath(); c.moveTo(-0.82, 0.56); c.lineTo(-0.3, -0.14); c.lineTo(0.06, 0.32); c.lineTo(0.28, 0.1); c.lineTo(0.8, 0.56); c.closePath(); c.fill(); }, 0), ...ink(n * 0.18, 0.02, (c) => { tone(c, 110); c.fillRect(-0.82, -0.58, 1.64, 1.14); }, -0.05)] };
  S.games = { spot: [0.53, 0.33, 0.12, 0.066], turn: 0.34, pts: (n) => ink(n, 0.085, (c) => { tone(c, 125); c.beginPath(); c.moveTo(-0.5, -0.5); c.bezierCurveTo(-0.2, -0.62, 0.2, -0.62, 0.5, -0.5); c.bezierCurveTo(0.86, -0.44, 1.04, 0.52, 0.78, 0.58); c.bezierCurveTo(0.56, 0.62, 0.46, 0.2, 0.26, 0.2); c.lineTo(-0.26, 0.2); c.bezierCurveTo(-0.46, 0.2, -0.56, 0.62, -0.78, 0.58); c.bezierCurveTo(-1.04, 0.52, -0.86, -0.44, -0.5, -0.5); c.fill(); tone(c, 255); c.lineWidth = 0.05; c.stroke(); tone(c, 0); for (const x of [-0.48, 0.53]) { c.beginPath(); c.arc(x, -0.2, 0.25, 0, 7); c.fill(); } tone(c, 255); c.lineWidth = 0.11; c.beginPath(); c.moveTo(-0.62, -0.2); c.lineTo(-0.34, -0.2); c.moveTo(-0.48, -0.34); c.lineTo(-0.48, -0.06); c.stroke(); for (const [x, y] of [[0.4, -0.2], [0.66, -0.2], [0.53, -0.07]]) { c.beginPath(); c.arc(x, y, 0.062, 0, 7); c.fill(); } }, 0) };
  S.home = { spot: [0, -0.3, 0.2, 0.1], pts: (n) => ink(n, 0.3, (c) => { tone(c, 96); c.beginPath(); c.moveTo(-0.6, -0.16); c.lineTo(-0.6, 0.74); c.lineTo(0.6, 0.74); c.lineTo(0.6, -0.16); c.lineTo(0, -0.7); c.closePath(); c.fill(); tone(c, 255); c.lineWidth = 0.05; c.stroke(); c.lineWidth = 0.12; c.beginPath(); c.moveTo(-0.82, -0.02); c.lineTo(0, -0.78); c.lineTo(0.82, -0.02); c.stroke(); tone(c, 0); box(c, -0.17, 0.14, 0.34, 0.6, 0.06); c.fill(); tone(c, 255); c.lineWidth = 0.035; c.stroke(); }, 0) };
  S.patches = { spot: [-0.48, 0.42, 0.08, 0.1], pts: (n) => ink(n, 0.07, (c) => { tone(c, 125); c.beginPath(); c.moveTo(-0.8, -0.72); c.lineTo(0.02, -0.72); c.lineTo(0.82, 0.1); c.quadraticCurveTo(0.9, 0.2, 0.82, 0.3); c.lineTo(0.3, 0.82); c.quadraticCurveTo(0.2, 0.9, 0.1, 0.82); c.lineTo(-0.72, 0); c.closePath(); c.fill(); tone(c, 255); c.lineWidth = 0.055; c.stroke(); c.lineWidth = 0.05; for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(-0.12 + i * 0.14, 0.24 - i * 0.14 + 0.1); c.lineTo(0.14 + i * 0.14, 0.5 - i * 0.14 + 0.1); c.stroke(); } tone(c, 0); c.beginPath(); c.arc(-0.48, -0.42, 0.12, 0, 7); c.fill(); }) };
  S.profile = { spot: [0, 0.34, 0.1, 0.09], pts: (n) => [...many(n * 0.42, (a, b) => { const y = a * 2 - 1, t = b * 6.2832, q = Math.sqrt(1 - y * y); return [Math.cos(t) * q * 0.37, 0.4 + y * 0.43, Math.sin(t) * q * 0.37]; }), ...many(n * 0.58, (a, b) => { const y = a, t = b * 6.2832, q = Math.sqrt(1 - y * y); return [Math.cos(t) * q * 0.8, -0.86 + y * 0.74, Math.sin(t) * q * 0.42]; })] };
  // Мопс: днём чернила лежат там, где он тёмный, ночью свет — там, где он светлый.
  S.dog = { spot: [0, -0.84, 0.34, 0.075], turn: 0.4, pts: (n, night) => {
    const V = night ? { fur: 120, edge: 255, ear: 34, mask: 16, line: 0, gap: 255, eye: 30, nose: 0, lip: 150 } : { fur: 34, edge: 200, ear: 245, mask: 205, line: 215, gap: 0, eye: 255, nose: 255, lip: 0 };
    const oval = (c: C, x: number, y: number, rx: number, ry: number, r = 0) => { c.beginPath(); c.ellipse(x, y, rx, ry, r, 0, 7); };
    const list = ink(n, 0, (c) => {
      tone(c, V.fur); oval(c, 0, -0.04, 0.78, 0.68); c.fill(); oval(c, 0, 0.26, 0.64, 0.5); c.fill();
      tone(c, V.edge); c.lineWidth = 0.035; c.beginPath(); c.arc(0, -0.02, 0.765, 2.75, 6.68); c.stroke(); c.beginPath(); c.moveTo(-0.705, 0.27); c.bezierCurveTo(-0.66, 0.9, 0.66, 0.9, 0.705, 0.27); c.stroke();
      tone(c, V.mask); oval(c, 0, 0.3, 0.45, 0.35); c.fill(); for (const k of [-1, 1]) { oval(c, k * 0.37, -0.02, 0.27, 0.24, k * 0.3); c.fill(); }
      tone(c, V.line); c.lineWidth = 0.045; for (const [y, w, d] of [[-0.3, 0.3, 0.12], [-0.43, 0.24, 0.1], [-0.55, 0.15, 0.06]]) { c.beginPath(); c.moveTo(-w, y + d); c.quadraticCurveTo(0, y - d, w, y + d); c.stroke(); }
      for (const k of [-1, 1]) {
        tone(c, V.ear); c.beginPath(); c.moveTo(k * 0.4, -0.64); c.quadraticCurveTo(k * 0.78, -0.82, k * 0.93, -0.42); c.quadraticCurveTo(k * 1.0, -0.1, k * 0.84, 0.0); c.quadraticCurveTo(k * 0.66, -0.3, k * 0.4, -0.64); c.fill(); tone(c, night ? 210 : 255); c.lineWidth = 0.03; c.stroke();
        tone(c, V.gap); oval(c, k * 0.37, -0.03, 0.185, 0.18); c.fill(); tone(c, V.eye); oval(c, k * 0.37, -0.03, 0.148, 0.145); c.fill(); tone(c, night ? 255 : 0); oval(c, k * 0.37 + 0.045, -0.08, 0.042, 0.042); c.fill();
      }
      tone(c, V.lip); c.lineWidth = 0.032; c.beginPath(); c.moveTo(0, 0.2); c.lineTo(0, 0.33); c.stroke(); c.beginPath(); c.moveTo(-0.3, 0.46); c.quadraticCurveTo(-0.14, 0.28, 0, 0.33); c.quadraticCurveTo(0.14, 0.28, 0.3, 0.46); c.stroke();
      tone(c, night ? 235 : 0); oval(c, 0, 0.12, 0.165, 0.115); c.fill(); tone(c, V.nose); oval(c, 0, 0.12, 0.135, 0.088); c.fill();
      tone(c, 255); c.lineWidth = 0.05; c.beginPath(); c.moveTo(-0.5, 0.72); c.quadraticCurveTo(0, 0.92, 0.5, 0.72); c.stroke();
    });
    return list.map(([x, y]) => { const r = Math.min(1, Math.hypot(x / 0.95, (y - 0.02) / 0.85)), m = Math.exp(-(x * x + (y + 0.2) ** 2) * 6); return [x, y, Math.sqrt(1 - r * r) * 0.5 + m * 0.2 - 0.3 + (rand() - 0.5) * 0.02]; });
  } };
  // Магазин: бумажный пакет с ручками, а в пакете — шар.
  S.shop = { spot: [0, -0.16, 0.14, 0.13], turn: 0.5, pts: (n) => [
    ...ink(n * 0.8, 0.3, (c) => { tone(c, 100); c.beginPath(); c.moveTo(-0.6, -0.3); c.lineTo(0.6, -0.3); c.lineTo(0.7, 0.84); c.lineTo(-0.7, 0.84); c.closePath(); c.fill(); tone(c, 255); c.lineWidth = 0.055; c.stroke(); tone(c, 0); c.beginPath(); c.arc(0, 0.16, 0.24, 0, 7); c.fill(); tone(c, 255); c.lineWidth = 0.03; c.stroke(); }, 0, 0.72),
    ...many(n * 0.2, (a, b, c) => { const t = a * 3.14159, k = c < 0.5 ? -0.3 : 0.3, r = 0.3 + (b - 0.5) * 0.035; return [Math.cos(t) * r, 0.3 + Math.sin(t) * r * 1.5, k + (rand() - 0.5) * 0.03]; })] };
  // Витрина: рой сам по себе, без подсказок, во что он умеет складываться.
  S.knot = { spot: [0, 0, 0, 0.16], turn: 3, pts: (n) => many(n, (a, b, c) => { const t = a * 6.2832, r = 0.56 + 0.2 * Math.cos(3 * t), q = 0.105 * Math.sqrt(0.35 + 0.65 * c), u = b * 6.2832; const x = Math.cos(2 * t) * r, y = Math.sin(2 * t) * r, z = Math.sin(3 * t) * 0.34; return [x + Math.cos(2 * t) * Math.cos(u) * q, y + Math.sin(2 * t) * Math.cos(u) * q, z + Math.sin(u) * q]; }) };
  S.wave = { spot: [0, 0.02, 0, 0.16], turn: 3, pts: (n) => many(n, (a, b, c) => { const r = Math.sqrt(a) * 0.98, t = b * 6.2832; return [Math.cos(t) * r, Math.sin(r * 7.5 + t * 2) * 0.24 * (1.1 - r) + (c - 0.5) * 0.05, Math.sin(t) * r]; }) };
  const fill = (shape: Shape, night: boolean) => {
    const dust = Math.floor(count * 0.1), red = Math.floor(count * 0.018), body = count - dust - red, out = new Float32Array(count * 3);
    const list = shape.pts(Math.ceil(body * 1.02), night); for (let i = list.length - 1; i > 0; i--) { const j = (rand() * (i + 1)) | 0; [list[i], list[j]] = [list[j], list[i]]; }
    for (let i = 0; i < count; i++) {
      let p: P; if (i < red) { const y = rand() * 2 - 1, t = rand() * 6.2832, q = Math.sqrt(1 - y * y), r = shape.spot[3] * Math.cbrt(rand()); p = [shape.spot[0] + Math.cos(t) * q * r, shape.spot[1] + y * r, shape.spot[2] + Math.sin(t) * q * r]; }
      else if (i < red + dust) { const t = rand() * 6.2832, r = 1.15 + Math.pow(rand(), 1.6) * 1.5; p = [Math.cos(t) * r, (rand() - 0.5) * 0.34 * r, Math.sin(t) * r]; }
      else p = list[(i - red - dust) % list.length];
      out.set(p, i * 3);
    } return out;
  };
  return { S, fill, red: Math.floor(count * 0.018), dust: Math.floor(count * 0.1) };
}

const SWARM_VS = `in vec3 a,b; in vec4 r; uniform float m,t,yaw,pitch,F,aspect,night,px,grow; uniform vec2 shift,ptr; out float K; out float Rd;
mat2 rot(float x){ float c=cos(x),s=sin(x); return mat2(c,-s,s,c); }
vec3 flow(vec3 p){ return vec3(sin(p.y*2.3+t*.21)+cos(p.z*1.9-t*.17),sin(p.z*2.1+t*.19)+cos(p.x*2.4+t*.13),sin(p.x*2.2-t*.16)+cos(p.y*1.8+t*.2))*.5; }
void main(){
  float k=clamp(m*1.75-r.x*.75,0.,1.); k=k*k*k*(k*(k*6.-15.)+10.); float mid=sin(k*3.14159265);
  vec3 p=mix(a,b,k); bool dust=r.w>1.5; Rd=r.w>.5&&!dust?1.:0.;
  p+=flow(p*1.25+r.yzx*1.3)*mid*(.42+.5*r.y); p.xz=rot(mid*(.9+.8*r.z))*p.xz;
  p+=flow(p*2.+r.xyz*6.)*(dust?.05:.010); if(dust){ p.xz=rot(t*(.05+.05*r.y))*p.xz; p.yz=rot(.28)*p.yz; }
  p*=mix(1.6+r.y*2.,1.,grow);
  p.xz=rot(yaw)*p.xz; p.yz=rot(pitch)*p.yz; float D=4.4-p.z; vec2 s=p.xy*F/D; s.x/=aspect; s+=shift;
  vec2 dl=(s-ptr)*vec2(aspect,1.); float pd=dot(dl,dl); s+=normalize(dl+1e-4)/vec2(aspect,1.)*.05*exp(-pd*60.);
  float near=clamp((p.z+1.)/2.,0.,1.);
  gl_Position=vec4(s,0.,1.); gl_PointSize=px*(dust?.8:mix(.85,1.55,near))*(.7+.7*r.y)*(Rd>.5?1.35:1.)*F/2.1;
  K=(dust?mix(.34,.42,night):mix(.30,.95,near*near*.6+.4*near))*mix(1.,.55,mid)*grow;
}`;
const SWARM_FS = `in float K,Rd; out vec4 o; uniform float night; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=smoothstep(1.,.45,d); vec3 c=mix(vec3(.115),vec3(.90,.905,.915),night); float k=K*mix(.82,.78,night); if(Rd>.5){ c=vec3(.875,.20,.18); k=max(k,.72); } o=vec4(c,a*k); }`;
const SWARM_BG = `uniform vec2 res,shift; uniform float night,aspect,t; out vec4 o; ${NOISE} void main(){ vec2 q=gl_FragCoord.xy/res*2.-1.-shift; q.x*=aspect; float g=exp(-dot(q,q)*1.05); vec3 c=mix(mix(vec3(.949),vec3(1.),g*.9),mix(vec3(.050,.052,.058),vec3(.118,.122,.132),g),night); o=vec4(c+(h1(gl_FragCoord.xy+fract(t))-.5)/170.,1.); }`;

/** Кубическая сглаженная доля пути одной пылинки — та же, что в шейдере. */
const along = (m: number, delay: number) => {
  const k = Math.min(1, Math.max(0, m * 1.75 - delay * 0.75));
  return k * k * k * (k * (k * 6 - 15) + 10);
};

/** `show` — витрина магазина: фигуры сменяют друг друга сами, разделов там нет. */
export function SwarmScene(gl: GL, quad: WebGLVertexArrayObject, ids: string[], show?: { shift: [number, number]; F: number }): Scene {
  const phone = matchMedia('(max-width: 640px)').matches;
  const count = show ? 24000 : phone ? 26000 : 46000;
  const lib = swarmShapes(count);
  const pr = program(gl, SWARM_VS, SWARM_FS);
  const bg = program(gl, QUAD_VS, SWARM_BG);
  const rand = random(9);
  const r = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) r.set([rand(), rand(), rand(), i < lib.red ? 1 : i < lib.red + lib.dust ? 2 : 0], i * 4);
  const cache = new Map<string, Float32Array<ArrayBuffer>>();
  const nameOf = (id: string) => (lib.S[id] ? id : 'orb');
  // У мопса две заливки: днём чернила там, где он тёмный, ночью свет — где светлый.
  const keyOf = (id: string, night: boolean) => (id === 'dog' && night ? 'dog-night' : id);
  const get = (id: string, night: boolean) => {
    const key = keyOf(id, night);
    let cloud = cache.get(key);
    if (!cloud) cache.set(key, (cloud = lib.fill(lib.S[id], night)));
    return cloud;
  };
  let from = get('orb', false);
  let to = from;
  let key = 'orb';
  let m = 1;
  let turn = 1;
  let turnTo = 1;
  let grow = 0;
  let vao: WebGLVertexArrayObject | null = null;
  let a: WebGLBuffer | null = null;
  let b: WebGLBuffer | null = null;
  const put = (buffer: WebGLBuffer | null, data: Float32Array<ArrayBuffer>) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
  };
  const tour = ['orb', 'knot', 'wave'];
  const scene: Scene = {
    maxScale: 2,
    pale: { head: false, list: false },
    ready: () => pr.ok() && bg.ok(),
    draw(s) {
      if (!vao) {
        vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        a = attr(gl, pr.a('a'), from, 3, gl.DYNAMIC_DRAW);
        b = attr(gl, pr.a('b'), from, 3, gl.DYNAMIC_DRAW);
        attr(gl, pr.a('r'), r, 4);
        gl.bindVertexArray(null);
      }
      const night = s.night > 0.5;
      scene.pale = { head: night, list: night };
      const want = nameOf(show ? tour[Math.floor(s.t / 5.5) % tour.length] : s.idle ? 'orb' : (ids[s.target] ?? 'orb'));
      const full = keyOf(want, night);
      grow = s.still ? 1 : Math.min(1, grow + s.dt / 1.6);
      // Новая фигура начинается оттуда, где пылинки сейчас: перебил на полпути — без рывка.
      if (full !== key && m > 0.55) {
        if (m < 1) {
          const now = new Float32Array(from.length);
          for (let i = 0; i < count; i++) {
            const k = along(m, r[i * 4]);
            for (let c = i * 3; c < i * 3 + 3; c++) now[c] = from[c] + (to[c] - from[c]) * k;
          }
          from = now;
        } else from = to;
        to = get(want, night);
        key = full;
        m = s.still ? 1 : 0;
        turnTo = lib.S[want].turn ?? 0.42;
        gl.bindVertexArray(vao);
        put(a, from);
        put(b, to);
      }
      m = Math.min(1, m + s.dt / (show ? 2.2 : 1.35));
      turn += (turnTo - turn) * Math.min(1, s.dt * 2);
      const shift = show?.shift ?? (s.phone ? [0.3, 0.55] : [0.34, 0.02]);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(quad);
      gl.useProgram(bg.p);
      gl.uniform2f(bg.u.res, s.w, s.h);
      gl.uniform2f(bg.u.shift, shift[0], shift[1]);
      gl.uniform1f(bg.u.night, s.night);
      gl.uniform1f(bg.u.aspect, s.w / s.h);
      gl.uniform1f(bg.u.t, s.t);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(vao);
      gl.useProgram(pr.p);
      const { u } = pr;
      const F = show?.F ?? (s.phone ? 1.26 : 2.5);
      gl.uniform1f(u.m, m);
      gl.uniform1f(u.t, s.t);
      gl.uniform1f(u.yaw, show ? s.t * 0.3 + s.px * 0.5 : Math.sin(s.t * 0.32) * turn + s.px * 0.28);
      gl.uniform1f(u.pitch, (show ? 0.42 : 0.1) - s.py * 0.16);
      gl.uniform1f(u.aspect, s.w / s.h);
      gl.uniform1f(u.night, s.night);
      gl.uniform1f(u.px, Math.max(1.3, s.dpr * 1.45));
      // Выбрал раздел — рой рассыпается навстречу.
      gl.uniform1f(u.F, F * (1 + s.go * s.go * 1.4));
      gl.uniform1f(u.grow, (1 - Math.pow(1 - grow, 3)) * (1 - s.go * s.go * 0.55));
      gl.uniform2f(u.shift, shift[0], shift[1]);
      gl.uniform2f(u.ptr, s.mx, s.my);
      gl.drawArrays(gl.POINTS, 0, count);
      gl.disable(gl.BLEND);
    }
  };
  return scene;
}
