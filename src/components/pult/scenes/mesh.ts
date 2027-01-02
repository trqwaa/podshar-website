import { random } from './gl';

/**
 * Лепка: поле расстояний один раз обходится решёткой и становится сеткой, а
 * дальше видеокарта рисует обычные треугольники. Так сделаны и айсберг, и
 * чудовища сайлент хилла: луч, идущий по такому полю в шейдере, выглядел так
 * же, но одна его сборка занимала на Windows полминуты.
 *
 * Считается в фоновом потоке (`mesh.worker.ts`): полсекунды счёта на главном
 * потоке — это замёрзшая анимация раскрытия пульта.
 */

export type Mesh = {
  pos: Float32Array;
  nor: Float32Array;
  /** По два числа на вершину: затенение в складках и железо ли это. */
  ao: Float32Array;
  idx: Uint32Array;
  tip: [number, number, number];
};
export type MeshKind = 'ice' | 'figure' | 'wrapped' | 'mannequin' | 'sleeves' | 'bridge' | 'nurse' | 'reach' | 'slump' | 'pyramid' | 'grasp' | 'gate' | 'helmet' | 'car';

type V3 = [number, number, number];
type Field = (x: number, y: number, z: number) => number;

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/** Surface nets: вершина в каждой клетке, через которую проходит поверхность. */
function nets(sdf: Field, o: V3, size: V3, C: number, smooth: number, ao: V3, stuff?: Field): Mesh {
  const [nx, ny, nz] = size.map((v) => Math.ceil(v / C / 4) * 4 + 1);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const val = new Float32Array(nx * ny * nz);
  // Сначала редкая решётка: там, где поверхность далеко, считать каждую точку незачем.
  for (let k = 0; k < nz - 1; k += 4)
    for (let j = 0; j < ny - 1; j += 4)
      for (let i = 0; i < nx - 1; i += 4) {
        const c = sdf(o[0] + (i + 2) * C, o[1] + (j + 2) * C, o[2] + (k + 2) * C);
        const near = Math.abs(c) < C * 9;
        for (let c2 = k; c2 <= k + 4; c2++)
          for (let b = j; b <= j + 4; b++)
            for (let a = i; a <= i + 4; a++) {
              const q = at(a, b, c2);
              if (near) {
                if (val[q] === 0 || Math.abs(val[q]) === 5) val[q] = sdf(o[0] + a * C, o[1] + b * C, o[2] + c2 * C) || 1e-6;
              } else if (val[q] === 0) val[q] = c > 0 ? 5 : -5;
            }
      }
  const pos: number[] = [];
  const idx: number[] = [];
  const cell = new Int32Array(nx * ny * nz).fill(-1);
  const edges: [number, number][] = [];
  for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) if ([1, 2, 4].includes(a ^ b)) edges.push([a, b]);
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          v[c] = val[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))];
          if (v[c] < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let x = 0;
        let y = 0;
        let z = 0;
        let n = 0;
        for (const [a, b] of edges) {
          if (v[a] < 0 === v[b] < 0) continue;
          const t = v[a] / (v[a] - v[b]);
          x += (a & 1) + t * ((b & 1) - (a & 1));
          y += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1));
          z += (a >> 2) + t * ((b >> 2) - (a >> 2));
          n++;
        }
        cell[at(i, j, k)] = pos.length / 3;
        pos.push(o[0] + (i + x / n) * C, o[1] + (j + y / n) * C, o[2] + (k + z / n) * C);
      }
  const face = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c);
    else idx.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const s = val[at(i, j, k)] < 0;
        if (s !== val[at(i + 1, j, k)] < 0) face(cell[at(i, j, k)], cell[at(i, j - 1, k)], cell[at(i, j - 1, k - 1)], cell[at(i, j, k - 1)], s);
        if (s !== val[at(i, j + 1, k)] < 0) face(cell[at(i, j, k)], cell[at(i, j, k - 1)], cell[at(i - 1, j, k - 1)], cell[at(i - 1, j, k)], s);
        if (s !== val[at(i, j, k + 1)] < 0) face(cell[at(i, j, k)], cell[at(i - 1, j, k)], cell[at(i - 1, j - 1, k)], cell[at(i, j - 1, k)], s);
      }
  // Один проход сглаживания: убирает одиночные зазубрины сетки, грани остаются.
  const sum = new Float64Array(pos.length);
  const count = new Uint16Array(pos.length / 3);
  for (let i = 0; i < idx.length; i += 3)
    for (let a = 0; a < 3; a++)
      for (let b = 0; b < 3; b++) {
        if (a === b) continue;
        const p = idx[i + a];
        const q = idx[i + b];
        for (let c = 0; c < 3; c++) sum[p * 3 + c] += pos[q * 3 + c];
        count[p]++;
      }
  for (let i = 0; i < pos.length; i++) {
    const n = count[(i / 3) | 0];
    if (n) pos[i] = pos[i] * (1 - smooth) + (sum[i] / n) * smooth;
  }
  const nor = new Float32Array(pos.length);
  const shade = new Float32Array((pos.length / 3) * 2);
  const e = C * 0.65;
  let tip: V3 = [0, -9, 0];
  for (let i = 0; i < pos.length; i += 3) {
    const [x, y, z] = [pos[i], pos[i + 1], pos[i + 2]];
    if (y > tip[1]) tip = [x, y, z];
    let a = sdf(x + e, y, z) - sdf(x - e, y, z);
    let b = sdf(x, y + e, z) - sdf(x, y - e, z);
    let c = sdf(x, y, z + e) - sdf(x, y, z - e);
    const m = Math.hypot(a, b, c) || 1;
    a /= m;
    b /= m;
    c /= m;
    nor.set([a, b, c], i);
    const free = (r: number) => clamp(sdf(x + a * r, y + b * r, z + c * r) / r);
    shade[(i / 3) * 2] = 0.2 + 0.8 * (free(ao[0]) * 0.45 + free(ao[1]) * 0.35 + free(ao[2]) * 0.2);
    shade[(i / 3) * 2 + 1] = stuff ? stuff(x, y, z) : 0;
  }
  return { pos: new Float32Array(pos), nor, ao: shade, idx: new Uint32Array(idx), tip };
}

function ice(): Mesh {
  const rand = random(11);
  const perm = new Float32Array(4096).map(() => rand());
  const hash = (x: number, y: number, z: number) => perm[(Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & 4095];
  const vn: Field = (x, y, z) => {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
    let u = x - i, v = y - j, w = z - k;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
    const l = (a: number, b: number, t: number) => a + (b - a) * t;
    return l(l(l(hash(i, j, k), hash(i + 1, j, k), u), l(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v),
             l(l(hash(i, j, k + 1), hash(i + 1, j, k + 1), u), l(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u), v), w);
  };
  // Глыба: эллипсоид, обтёсанный плоскостями.
  const hull = (c: V3, r: V3, n: number, rough: number) => {
    const planes: number[][] = [];
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n, a = i * 2.39996 + rand() * 0.9, s = Math.sqrt(1 - y * y);
      let d = [Math.cos(a) * s + (rand() - 0.5) * 0.35, y + (rand() - 0.5) * 0.35, Math.sin(a) * s + (rand() - 0.5) * 0.35];
      const m = Math.hypot(...d); d = d.map((v) => v / m);
      planes.push([...d, Math.hypot(d[0] * r[0], d[1] * r[1], d[2] * r[2]) * (1 - rand() * rough) + d[0] * c[0] + d[1] * c[1] + d[2] * c[2]]);
    }
    return planes;
  };
  // Пик: крутые грани, сходящиеся в вершине.
  const peak = (tip: V3, slopes: number[][]) => slopes.map(([a, s, off]) => {
    const n = [Math.cos(a) * Math.cos(s), Math.sin(s), Math.sin(a) * Math.cos(s)];
    return [...n, n[0] * tip[0] + n[1] * tip[1] + n[2] * tip[2] + (off ?? 0)];
  });
  const bodies = [
    hull([0.05, -0.95, 0], [1.3, 1.12, 1.05], 40, 0.2),
    hull([0.22, -1.85, 0.05], [0.86, 1.05, 0.74], 30, 0.24),
    hull([-0.95, -0.34, 0.25], [0.5, 0.42, 0.55], 18, 0.2),
    [...peak([-0.26, 1.24, -0.05], [[0.1, 0.5], [0.95, 0.36, 0.03], [1.9, 0.42], [2.75, 0.3, 0.02], [3.5, 0.5, 0.04], [4.5, 0.38], [5.5, 0.3, 0.05]]), [0, -1, 0, 0.6]],
    [...peak([0.52, 0.66, 0.1], [[0.3, 0.34], [1.3, 0.46], [2.3, 0.62, 0.02], [3.3, 0.5], [4.4, 0.36, 0.03], [5.4, 0.42]]), [0, -1, 0, 0.6]],
    [...peak([-0.82, 0.3, 0.3], [[0.2, 0.7], [1.5, 0.45], [2.9, 0.38], [4.3, 0.5], [5.3, 0.6]]), [0, -1, 0, 0.6]]
  ];
  const sdf: Field = (x, y, z) => {
    let d = 9;
    for (const planes of bodies) {
      let m = -9;
      for (const q of planes) { const v = q[0] * x + q[1] * y + q[2] * z - q[3]; if (v > m) m = v; }
      const k = 0.1, h = Math.max(k - Math.abs(d - m), 0) / k;
      d = Math.min(d, m) - h * h * k * 0.25;
    }
    if (d > 0.5 || d < -0.5) return d;
    const big = vn(x * 1.5 + 3, y * 1.2, z * 1.5) - 0.5;
    const r = 1 - Math.abs(2 * vn(x * 3.1, y * 1.5 + 9, z * 3.1) - 1);
    const air = Math.min(1, Math.max(0, y * 4 + 0.5));
    // Над водой — вертикальные желоба от талой воды, под водой — гладкие выемки.
    const runs = vn(x * 11, y * 1.3, z * 11) - 0.5;
    const bowls = vn(x * 4.4, y * 6.2, z * 4.4) - 0.5;
    return d + big * 0.2 + r * 0.085 + (runs * air * 0.055 + bowls * (1 - air) * 0.07) + (vn(x * 9, y * 9, z * 9) - 0.5) * 0.03;
  };
  return nets(sdf, [-1.75, -3.2, -1.5], [3.5, 4.66, 3.03], 0.034, 0.55, [0.09, 0.22, 0.42]);
}

// ─── Чудовища ───────────────────────────────────────────────────────────────

const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

/** Кость: от точки к точке, толщиной от `r1` до `r2`. */
function bone(x: number, y: number, z: number, a: V3, b: V3, r1: number, r2: number): number {
  const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
  const [bx, by, bz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
  return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - (r1 + (r2 - r1) * h);
}

function egg(x: number, y: number, z: number, r: V3): number {
  const k0 = Math.hypot(x / r[0], y / r[1], z / r[2]);
  const k1 = Math.hypot(x / (r[0] * r[0]), y / (r[1] * r[1]), z / (r[2] * r[2]));
  return (k0 * (k0 - 1)) / Math.max(k1, 1e-3);
}

const turn = (x: number, y: number, a: number): [number, number] => [x * Math.cos(a) + y * Math.sin(a), y * Math.cos(a) - x * Math.sin(a)];

/** Кто-то стоит у перил: куртка, руки в карманах. Виден только силуэтом. */
const figure: Field = (x, y, z) => {
  const s = Math.abs(x);
  let d = bone(x, y, z, [0, 1.0, 0], [0, 1.38, -0.01], 0.145, 0.165);
  d = smin(d, bone(s, y, z, [0.04, 1.5, -0.01], [0.185, 1.42, -0.01], 0.062, 0.062), 0.06);
  // Подол куртки и воротник.
  d = smin(d, Math.max(Math.hypot(x / 1.12, z) - 0.168 - 0.02 * clamp((1.05 - y) * 4), y - 1.1, 0.86 - y), 0.03);
  d = smin(d, bone(s, y, z, [0.03, 1.545, -0.03], [0.075, 1.5, 0.05], 0.04, 0.035), 0.03);
  let head = smin(egg(x, y - 1.69, z - 0.012, [0.078, 0.112, 0.094]), egg(x, y - 1.715, z + 0.018, [0.088, 0.1, 0.1]), 0.03);
  head = smin(head, bone(x, y, z, [0, 1.5, 0], [0, 1.62, 0], 0.052, 0.05), 0.03);
  d = Math.min(d, head);
  d = smin(d, bone(s, y, z, [0.215, 1.41, 0], [0.295, 1.13, -0.07], 0.06, 0.05), 0.03);
  d = smin(d, bone(s, y, z, [0.295, 1.13, -0.07], [0.185, 0.93, 0.07], 0.05, 0.045), 0.03);
  d = smin(d, bone(s, y, z, [0.085, 0.9, 0], [0.115, 0.48, 0.02], 0.092, 0.066), 0.04);
  d = smin(d, bone(s, y, z, [0.115, 0.48, 0.02], [0.125, 0.07, -0.02], 0.066, 0.05), 0.02);
  return smin(d, egg(s - 0.14, y - 0.045, z - 0.05, [0.052, 0.046, 0.125]), 0.03);
};

/** Спелёнутый: руки срослись под кожей, вместо лица — складка, по груди шов. */
const wrapped: Field = (x, y, z) => {
  const s = Math.abs(x);
  const [qx, qz] = turn(x, z, (y - 1) * 0.35);
  const qs = Math.abs(qx);
  let d = egg(qx, y - 1.24, qz, [0.25, 0.42, 0.19]);
  // Руки, прижатые крест-накрест: видно локти и кулаки сквозь кожу.
  d = smin(d, bone(qs, y, qz, [0.21, 1.5, 0.02], [0.24, 1.14, 0.1], 0.085, 0.06), 0.09);
  d = smin(d, bone(qx, y, qz, [0.24, 1.14, 0.1], [-0.13, 1.36, 0.2], 0.055, 0.042), 0.06);
  d = smin(d, bone(qx, y, qz, [-0.24, 1.14, 0.1], [0.13, 1.24, 0.21], 0.055, 0.042), 0.06);
  const [hx, hy] = turn(qx - 0.05, y - 1.73, -0.42);
  let head = egg(hx, hy, qz - 0.05, [0.115, 0.17, 0.125]);
  head = smax(head, -egg(hx, hy + 0.05, qz - 0.19, [0.075, 0.018, 0.05]), 0.03);
  d = smin(d, head, 0.09);
  d = smin(d, bone(s, y, z, [0.1, 0.92, 0], [0.17, 0.48, 0.07], 0.115, 0.075), 0.12);
  d = smin(d, bone(s, y, z, [0.17, 0.48, 0.07], [0.06, 0.03, -0.03], 0.075, 0.045), 0.05);
  d = smin(d, bone(s, y, z, [0.06, 0.03, -0.03], [0.09, 0.02, 0.11], 0.04, 0.03), 0.04);
  const folds = Math.sin(y * 52 + qx * 16 + Math.sin(qz * 20) * 1.5) * 0.006 * clamp((y - 0.1) * 3) + Math.sin(y * 21 - qx * 24) * 0.005;
  return d + folds;
};

/** Перевёрнутый: мостом на четырёх, голова висит вниз теменем. */
const bridge: Field = (x0, y, z0) => {
  const [x, z] = turn(x0, z0, 0.5);
  const s = Math.abs(x);
  const arch = 0.86 + 0.15 * Math.cos(z * 2.2);
  let d = bone(x, y - arch, z, [0, 0, -0.44], [0, 0, 0.44], 0.14, 0.165);
  d += 0.016 * Math.abs(Math.sin(z * 22)) * clamp((y - arch + 0.02) * 9) * clamp((0.15 - s) * 12);
  d = smin(d, bone(s, y, z, [0.14, 0.88, 0.44], [0.5, 1.02, 0.66], 0.064, 0.042), 0.08);
  d = smin(d, bone(s, y, z, [0.5, 1.02, 0.66], [0.46, 0.05, 0.8], 0.043, 0.027), 0.03);
  for (let i = -1; i <= 1; i++) d = smin(d, bone(s, y, z, [0.46, 0.06, 0.8], [0.46 + i * 0.07, 0.015, 0.93], 0.02, 0.009), 0.02);
  d = smin(d, bone(s, y, z, [0.12, 0.88, -0.44], [0.47, 1.16, -0.6], 0.078, 0.05), 0.08);
  d = smin(d, bone(s, y, z, [0.47, 1.16, -0.6], [0.52, 0.04, -0.78], 0.05, 0.03), 0.03);
  d = smin(d, bone(s, y, z, [0.52, 0.04, -0.78], [0.54, 0.02, -0.95], 0.032, 0.018), 0.03);
  d = smin(d, bone(x, y, z, [0, 0.86, 0.5], [0.03, 0.72, 0.68], 0.06, 0.046), 0.06);
  const [hx, hy] = turn(x - 0.04, y - 0.58, 0.3);
  let head = egg(hx, hy, z - 0.71, [0.105, 0.155, 0.12]);
  head = smax(head, -egg(hx, hy - 0.05, z - 0.83, [0.062, 0.04, 0.07]), 0.02);
  head = smax(head, -egg(Math.abs(hx) - 0.045, hy + 0.055, z - 0.82, [0.02, 0.026, 0.04]), 0.015);
  return smin(d, head, 0.04);
};

/**
 * Шлем собран из пластин руками, а не лепкой: решётка режет острое ребро
 * зубцами, а весь его вид — это прямые рёбра. Координаты — в росте чудовища;
 * витрина магазина опускает его к себе.
 */
function helmet(): Mesh {
  const top: V3 = [0.02, 1.16, -0.2];
  const rim: V3[] = [[0, -0.44, 0.5], [0.355, -0.1, 0.03], [0, 0, -0.35], [-0.355, -0.1, 0.03]];
  const pos: number[] = [];
  const nor: number[] = [];
  const ao: number[] = [];
  const idx: number[] = [];
  const add = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const to = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const unit = (v: V3): V3 => { const m = Math.hypot(...v) || 1; return [v[0] / m, v[1] / m, v[2] / m]; };
  const normal = (a: V3, b: V3, c: V3): V3 => {
    const [u, v] = [add(b, a, -1), add(c, a, -1)];
    return unit([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
  };
  // Голова наклонена вперёд и чуть набок.
  const place = (v: V3, far: number): V3 => {
    const [a, c] = turn(v[1], v[2], -0.1);
    const [b, e] = turn(v[0], a, 0.09);
    return [b, e + 1.74 * far, c + 0.02 * far];
  };
  /** Пластина: нормаль — от `out`, затенение — по углам. */
  const plate = (pts: V3[], out: V3, shade: number[], kind = 1) => {
    let n = normal(pts[0], pts[1], pts[2]);
    const mid = pts.reduce<V3>((m, p) => add(m, p, 1 / pts.length), [0, 0, 0]);
    if (n[0] * (mid[0] - out[0]) + n[1] * (mid[1] - out[1]) + n[2] * (mid[2] - out[2]) < 0) n = [-n[0], -n[1], -n[2]];
    const first = pos.length / 3;
    pts.forEach((p, i) => { pos.push(...place(p, 1)); nor.push(...place(n, 0)); ao.push(shade[i % shade.length], kind); });
    for (let i = 1; i < pts.length - 1; i++) idx.push(first, first + i, first + i + 1);
  };
  const heart: V3 = [0, 0.1, 0];
  const face = rim.map((p, i) => {
    const n = normal(top, p, rim[(i + 1) % 4]);
    return n[0] * p[0] + n[1] * (p[1] - 0.1) + n[2] * p[2] < 0 ? ([-n[0], -n[1], -n[2]] as V3) : n;
  });
  // Куда торчит угол: между нормалями двух пластин, сходящихся в нём.
  const corner = rim.map((_, i) => {
    const a = face[(i + 3) % 4];
    const n = unit(add(a, face[i], 1));
    const k = 1 / Math.max(0.45, n[0] * a[0] + n[1] * a[1] + n[2] * a[2]);
    return [n[0] * k, n[1] * k, n[2] * k] as V3;
  });
  rim.forEach((p, i) => {
    const j = (i + 1) % 4;
    const q = rim[j];
    plate([top, p, q], heart, [1, 0.72, 0.72]);
    // Пояс понизу: внахлёст, с фаской сверху, внутри — темно.
    const [p1, q1] = [to(p, top, 0.1), to(q, top, 0.1)];
    const [p0, q0] = [to(p, top, -0.035), to(q, top, -0.035)];
    const lift = 0.026;
    const [P1, Q1, P0, Q0] = [add(p1, corner[i], lift), add(q1, corner[j], lift), add(p0, corner[i], lift), add(q0, corner[j], lift)];
    plate([P0, Q0, Q1, P1], heart, [0.85, 0.85, 1, 1]);
    plate([P1, Q1, to(q, top, 0.118), to(p, top, 0.118)], [0, -2, 0], [1, 1, 0.55, 0.55]);
    const [pi, qi] = [add(p0, corner[i], -0.03), add(q0, corner[j], -0.03)];
    plate([P0, Q0, qi, pi], [0, 3, 0], [0.5, 0.5, 0.2, 0.2]);
    plate([pi, qi, [0, 0.42, -0.04]], [p[0] + q[0], p[1] + q[1], (p[2] + q[2]) * 2], [0.16, 0.16, 0.02]);
    // Заклёпки по поясу.
    const count = i === 0 || i === 3 ? 6 : 4;
    for (let r = 0; r < count; r++) {
      const at = (r + 0.5) / count;
      const c = to(to(P0, Q0, at), to(P1, Q1, at), 0.5);
      const u = unit(add(Q0, P0, -1));
      const w: V3 = [face[i][1] * u[2] - face[i][2] * u[1], face[i][2] * u[0] - face[i][0] * u[2], face[i][0] * u[1] - face[i][1] * u[0]];
      const ring = Array.from({ length: 8 }, (_, k) => add(add(c, u, Math.cos((k * Math.PI) / 4) * 0.0115), w, Math.sin((k * Math.PI) / 4) * 0.0115));
      const cap = add(c, face[i], 0.009);
      ring.forEach((a, k) => plate([a, ring[(k + 1) % 8], cap], add(c, face[i], -0.2), [0.6, 0.6, 1]));
    }
  });
  // Рёбра — накладные уголки: на них и садится свет.
  rim.forEach((c, i) => {
    const wide = i % 2 ? 0.026 : 0.036;
    const tip = add(top, unit(add(top, c, -1)), 0.02);
    const end = to(c, top, 0.1);
    const ridge = corner[i];
    for (const side of [rim[(i + 1) % 4], rim[(i + 3) % 4]]) {
      const u = unit(add(side, c, -1));
      const n = side === rim[(i + 1) % 4] ? face[i] : face[(i + 3) % 4];
      const edge = (at: V3, w: number) => add(add(at, u, w), n, 0.004);
      plate([add(tip, ridge, 0.006), add(end, ridge, 0.017), edge(end, wide), edge(top, 0.006)], heart, [1, 1, 0.8, 0.9]);
    }
  });
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), ao: new Float32Array(ao), idx: new Uint32Array(idx), tip: place(top, 1) };
}

/** Тесак: держит за рукоять, остриём чертит по земле. */
const HAND: V3 = [-0.65, 0.84, 0.24];
const blade: Field = (x0, y0, z0) => {
  const [a, b] = turn(x0 - HAND[0], y0 - HAND[1], -2.63);
  const along = a + (z0 - HAND[2]) * 0.1;
  const thin = z0 - HAND[2] - a * 0.1;
  let d = Math.max(Math.abs(thin) - 0.021, Math.abs(along - 0.84) - 0.68, Math.abs(b + 0.03) - 0.125);
  // Скос к острию и выщербины по кромке.
  d = Math.max(d, (along - 1.3) * 0.62 + (b + 0.03) * 0.78 - 0.07);
  d += 0.012 * Math.max(0, Math.sin(along * 31) * Math.sin(along * 13 + 1)) * clamp(Math.abs(b + 0.03) * 9 - 0.3);
  d = Math.min(d, Math.max(Math.abs(along - 0.15) - 0.03, Math.abs(b) - 0.17, Math.abs(thin) - 0.035));
  return Math.min(d, bone(along, b, thin, [-0.2, 0, 0], [0.14, 0, 0], 0.03, 0.03));
};

/** Кожаный фартук мясника до самой земли, по подолу рваный. */
const apron: Field = (x, y, z) => {
  const angle = Math.atan2(z, x);
  const drop = clamp((1.12 - y) / 1.08);
  const fold = (Math.sin(angle * 7 + y * 1.2) * 0.022 + Math.sin(angle * 13 - y * 2 + 1) * 0.009) * drop;
  const flare = drop * (0.55 + 0.45 * drop);
  const skirt = Math.max((Math.hypot(x / (0.262 + 0.24 * flare + fold), z / (0.222 + 0.2 * flare + fold)) - 1) * 0.26, y - 1.16, 0.035 + 0.028 * Math.sin(angle * 5) + 0.02 * Math.sin(angle * 17) - y);
  const bib = Math.max(egg(x, y - 1.4, z, [0.35, 0.44, 0.262]), Math.abs(x) - 0.25 + Math.max(0, y - 1.3) * 0.3, -z - 0.02, y - 1.64, 1.05 - y);
  const belt = Math.max(Math.abs(y - 1.12) - 0.03, (Math.hypot(x / 0.292, z / 0.25) - 1) * 0.26);
  return Math.min(skirt, bib, belt);
};

/**
 * Пирамидоголовый — поклон второй части, последний перед мопсом. Просьба
 * владельца от 2 января 2027 с картинкой; слеплен здесь с нуля, а не взят из игры.
 */
const butcher = (x: number, y: number, z: number, grasp: boolean) => {
  const s = Math.abs(x);
  let d = egg(x, y - 1.47, z, [0.335, 0.3, 0.215]);
  d = smin(d, bone(x, y, z, [0, 1, 0], [0, 1.4, 0], 0.215, 0.24), 0.1);
  d = smin(d, bone(s, y, z, [0.06, 1.74, -0.03], [0.33, 1.62, -0.02], 0.1, 0.1), 0.08);
  d = smin(d, egg(s - 0.395, y - 1.585, z, [0.118, 0.13, 0.115]), 0.06);
  if (grasp) {
    // За решёткой: правой держится за прут, левую тянет сквозь прутья к тебе.
    d = smin(d, bone(x, y, z, [-0.42, 1.54, 0], [-0.63, 1.3, 0.16], 0.098, 0.072), 0.05);
    d = smin(d, bone(x, y, z, [-0.63, 1.3, 0.16], [-0.46, 1.5, 0.48], 0.07, 0.042), 0.04);
    d = smin(d, egg(x + 0.43, y - 1.535, z - 0.545, [0.05, 0.072, 0.058]), 0.03);
    d = smin(d, bone(x, y, z, [0.42, 1.57, 0], [0.58, 1.32, 0.35], 0.095, 0.068), 0.05);
    d = smin(d, bone(x, y, z, [0.58, 1.32, 0.35], [0.86, 1.18, 0.92], 0.066, 0.035), 0.04);
    d = smin(d, egg(x - 0.9, y - 1.185, z - 0.99, [0.05, 0.052, 0.034]), 0.03);
    for (let i = 0; i < 5; i++) {
      // Пальцы веером: против света видно раскрытую кисть.
      const a = 2.5 - i * 0.62 + (i === 0 ? 0.25 : 0);
      const long = [0.1, 0.16, 0.175, 0.16, 0.13][i];
      const k: V3 = [0.9 + Math.cos(a) * long * 0.62, 1.195 + Math.sin(a) * long * 0.62, 1.03];
      d = smin(d, bone(x, y, z, [0.9 + Math.cos(a) * 0.03, 1.195 + Math.sin(a) * 0.03, 1], k, 0.019, 0.0135), 0.014);
      d = smin(d, bone(x, y, z, k, [0.9 + Math.cos(a - 0.12) * long, 1.195 + Math.sin(a - 0.12) * long, 1.09], 0.0135, 0.006), 0.01);
    }
    return Math.min(d, apron(x, y, z));
  }
  // Правая тянет тесак, левая отведена в сторону, пальцы растопырены.
  d = smin(d, bone(x, y, z, [-0.42, 1.54, 0], [-0.56, 1.2, 0.04], 0.098, 0.074), 0.05);
  d = smin(d, bone(x, y, z, [-0.56, 1.2, 0.04], [-0.64, 0.9, 0.2], 0.08, 0.05), 0.04);
  d = smin(d, egg(x - HAND[0], y - HAND[1], z - HAND[2], [0.06, 0.068, 0.062]), 0.03);
  d = smin(d, bone(x, y, z, [0.42, 1.57, 0], [0.74, 1.42, 0.02], 0.095, 0.07), 0.05);
  d = smin(d, bone(x, y, z, [0.74, 1.42, 0.02], [1.02, 1.46, 0.2], 0.076, 0.042), 0.04);
  d = smin(d, egg(x - 1.08, y - 1.47, z - 0.235, [0.06, 0.036, 0.05]), 0.03);
  for (let i = -1; i <= 2; i++) {
    const k: V3 = [1.19, 1.5 + i * 0.022, 0.25 + i * 0.035];
    d = smin(d, bone(x, y, z, [1.11, 1.47 + i * 0.012, 0.24 + i * 0.022], k, 0.019, 0.015), 0.015);
    d = smin(d, bone(x, y, z, k, [1.245, 1.425 + i * 0.018, 0.29 + i * 0.04], 0.015, 0.008), 0.01);
  }
  return Math.min(d, apron(x, y, z), blade(x, y, z));
};

/** Решётка поперёк коридора. Два прута напротив его руки уже погнуты. */
function gate(): Mesh {
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const tube = (at: (k: number) => V3, r: number, along: 0 | 1, steps: number, sides: number, flat = 1) => {
    const first = pos.length / 3;
    for (let i = 0; i <= steps; i++) {
      const c = at(i / steps);
      for (let a = 0; a < sides; a++) {
        const [u, v] = [Math.cos((a / sides) * 6.28319), Math.sin((a / sides) * 6.28319)];
        pos.push(c[0] + (along ? u * r : 0), c[1] + (along ? 0 : u * r), c[2] + v * r * flat);
        nor.push(along ? u : 0, along ? 0 : u, v);
      }
    }
    for (let i = 0; i < steps; i++)
      for (let a = 0; a < sides; a++) {
        const b = (a + 1) % sides;
        const [p, q] = [first + i * sides, first + (i + 1) * sides];
        idx.push(p + a, q + a, q + b, p + a, q + b, p + b);
      }
  };
  for (let i = -9; i < 9; i++) {
    const x = (i + 0.5) * 0.17;
    const bend = i === 1 ? -0.036 : i === 2 ? 0.042 : 0;
    tube((k) => [x + bend * Math.exp(-(((k * 3.1 - 1.25) / 0.28) ** 2)), k * 3.1, 0], 0.0145, 1, bend ? 28 : 1, 8);
  }
  for (const y of [0.14, 1.02, 2.3]) tube((k) => [(k - 0.5) * 3.1, y, 0], 0.027, 0, 1, 8, 0.55);
  const n = pos.length / 3;
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), ao: new Float32Array(n * 2).fill(1), idx: new Uint32Array(idx), tip: [0, 3.1, 0] };
}

/** Брошенная машина: угловатое купе семидесятых. Длина по z, нос в минус. */
const wheel: Field = (x, y, z) => {
  const r = Math.hypot(y - 0.33, Math.abs(z) - 1.36);
  return Math.max(r - 0.325, Math.abs(Math.abs(x) - 0.74) - 0.105) + 0.03 * clamp(1 - r * 5);
};
const cabin: Field = (x, y, z) => {
  const up = y - 0.84;
  return Math.max(Math.abs(x) * 0.96 + up * 0.27 - 0.725, (z + up * 1.02 - 0.98) * 0.7, (-z + up * 1.15 - 0.72) * 0.66, y - 1.335 + 0.05 * z * z, 0.7 - y);
};
const bumper: Field = (x, y, z) => Math.max(Math.abs(Math.abs(z) - 2.3 + 0.06 * x * x) - 0.045, Math.abs(y - 0.5) - 0.07, Math.abs(x) - 0.86);
const car: Field = (x, y, z) => {
  const s = Math.abs(x);
  const nose = clamp((Math.abs(z) - 1.9) * 2.4);
  let d = Math.max(s - 0.885 + 0.05 * nose + 0.1 * Math.max(0, y - 0.62), Math.abs(z) - 2.26, y - 0.835 + 0.035 * nose + 0.016 * z, 0.27 + 0.07 * nose - y);
  // Выштамповка по борту и колёсные арки.
  d += 0.018 * clamp(1 - Math.abs(y - 0.66) * 34) * clamp((s - 0.8) * 30);
  d = Math.max(d, -Math.max(Math.hypot(y - 0.34, Math.abs(z) - 1.36) - 0.395, 0.55 - s));
  d = smin(d, cabin(x, y, z), 0.035);
  return Math.min(d, wheel(x, y, z), bumper(x, y, z));
};
/** Стекло — грани кабины между стойками. */
const pane: Field = (x, y, z) => {
  if (y < 0.875 || y > 1.262 || cabin(x, y, z) > 0.03) return 0;
  const up = y - 0.84;
  const side = Math.abs(x) * 0.96 + up * 0.27 - 0.725 > -0.02;
  if (side) return z > -0.66 + up * 1.15 && z < 0.86 - up * 1.02 && Math.abs(z - 0.16) > 0.03 ? 0.5 : 0;
  return Math.abs(x) < 0.64 - up * 0.27 ? 0.5 : 0;
};

/** Манекен: ноги вместо рук, вместо головы — ничего. Бинты кольцами. */
const WRAPS = [0.3, 0.66, 0.9, 1.32, 1.66, 2.06];
const wrap = (y: number) => WRAPS.some((w) => Math.abs(y - w) < 0.062);
const mannequin: Field = (x, y, z) => {
  const s = Math.abs(x - 0.02 * Math.sin(y * 2));
  let d = bone(s, y, z, [0.125, 0.03, 0.02], [0.12, 0.5, 0.03], 0.04, 0.062);
  d = smin(d, bone(s, y, z, [0.12, 0.5, 0.03], [0.1, 0.9, 0], 0.064, 0.096), 0.03);
  d = smin(d, egg(x, y - 0.95, z, [0.185, 0.125, 0.125]), 0.06);
  d = smin(d, bone(x, y, z, [0, 1, 0], [0, 1.24, 0], 0.112, 0.1), 0.08);
  d = smin(d, egg(x, y - 1.32, z, [0.18, 0.12, 0.122]), 0.06);
  d = smin(d, bone(s, y, z, [0.1, 1.36, 0], [0.15, 1.8, -0.03], 0.092, 0.06), 0.05);
  d = smin(d, bone(s, y, z, [0.15, 1.8, -0.03], [0.13, 2.26, 0.03], 0.06, 0.042), 0.03);
  return wrap(y) ? d - 0.007 - 0.004 * Math.sin(y * 190 + x * 20) : d;
};

/** Рукава до земли и рот вместо лица. */
const sleeve: Field = (x, y, z) => {
  const s = Math.abs(x);
  const sag = 0.013 * Math.sin(y * 30 + s * 9) * clamp((1.3 - y) * 2);
  let d = bone(s, y, z, [0.22, 1.5, 0], [0.4, 1.04, 0.04], 0.074, 0.1);
  d = smin(d, bone(s, y, z, [0.4, 1.04, 0.04], [0.47, 0.34, 0.08], 0.1, 0.165), 0.05) + sag;
  const cuff = Math.hypot(s - 0.475, z - 0.085);
  return Math.min(d, Math.max(Math.abs(y - 0.17) - 0.045, cuff - 0.182));
};
const gown: Field = (x, y, z) => {
  const angle = Math.atan2(z, x);
  const drop = clamp((1.18 - y) / 0.46);
  let d = bone(x, y, z, [0, 1.12, 0], [0, 1.48, -0.01], 0.15, 0.17);
  d = smin(d, Math.max(Math.hypot(x, z * 1.15) - 0.165 - 0.085 * drop - 0.01 * Math.sin(angle * 8), y - 1.2, 0.72 - y), 0.05);
  return Math.min(d, sleeve(x, y, z));
};
const sleeves: Field = (x, y, z) => {
  const s = Math.abs(x);
  let head = bone(x, y, z, [0, 1.66, 0.02], [0.01, 1.7, 0.26], 0.1, 0.115);
  // Лицо — круг с бахромой, в нём губы.
  const r = Math.hypot(x - 0.01, y - 1.69);
  const a = Math.atan2(y - 1.69, x);
  head = smin(head, Math.max(Math.abs(z - 0.37) - 0.028, r - 0.122 - 0.004 * Math.sin(a * 17)), 0.02);
  head = smin(head, egg(x - 0.01, y - 1.712, z - 0.4, [0.082, 0.024, 0.03]), 0.012);
  head = smin(head, egg(x - 0.01, y - 1.664, z - 0.4, [0.076, 0.026, 0.032]), 0.012);
  head = smax(head, -egg(x - 0.01, y - 1.688, z - 0.42, [0.07, 0.009, 0.07]), 0.006);
  let d = smin(bone(x, y, z, [0, 1.5, 0], [0, 1.64, 0.03], 0.07, 0.07), head, 0.04);
  d = Math.min(d, bone(s, y, z, [0.1, 0.8, 0], [0.11, 0.42, 0.03], 0.07, 0.05), bone(s, y, z, [0.11, 0.42, 0.03], [0.105, 0.06, -0.02], 0.05, 0.032), egg(s - 0.105, y - 0.035, z - 0.04, [0.04, 0.036, 0.1]));
  return Math.min(d, gown(x, y, z));
};

/**
 * Медсёстры: одна форма на всех, позы разные. Закрытый халат до колена, чепец,
 * голова замотана бинтом. Поза — это куда уведён таз, как завален корпус и где
 * руки и колени; корпус гнётся весь, вместе с халатом.
 */
type Limb = [V3, V3, V3];
type Pose = { hip: number; lean: number; bow: number; tilt: number; turn: number; legs: [Limb, Limb]; arms: [Limb, Limb]; palm: [V3, V3]; pipe?: [V3, V3] };
const POSES = {
  // Вес на одной ноге, колени внутрь, в опущенной руке труба.
  nurse: { hip: 0.05, lean: -0.17, bow: 0.1, tilt: 0.42, turn: 0.2, legs: [[[0.11, 0.86, 0], [0.075, 0.475, 0.1], [0.19, 0.085, -0.02]], [[-0.075, 0.86, 0], [-0.03, 0.47, 0.07], [-0.15, 0.085, 0.03]]], arms: [[[0.195, 1.44, 0], [0.345, 1.2, -0.05], [0.37, 0.96, 0.1]], [[-0.195, 1.44, 0], [-0.345, 1.21, -0.03], [-0.42, 0.98, 0.14]]], palm: [[0.02, -1, 0.15], [-0.1, -1, 0.2]], pipe: [[-0.4, 1.06, 0.19], [-0.66, 0.36, 0.3]] },
  // Корпус завален назад и вбок, рука вытянута, кисть висит.
  reach: { hip: -0.06, lean: 0.2, bow: 0.05, tilt: -0.5, turn: -0.25, legs: [[[0.08, 0.86, 0], [0.13, 0.48, 0.09], [0.22, 0.085, -0.05]], [[-0.1, 0.86, 0], [-0.045, 0.47, 0.1], [-0.085, 0.085, 0.02]]], arms: [[[0.195, 1.45, 0], [0.45, 1.4, 0.08], [0.68, 1.5, 0.17]], [[-0.195, 1.44, 0], [-0.36, 1.23, 0.02], [-0.2, 1.1, 0.19]]], palm: [[0.45, -0.85, 0.2], [0.8, -0.25, 0.3]] },
  // Сложилась вперёд, руки болтаются, голова упала на плечо.
  slump: { hip: 0.03, lean: 0.12, bow: 0.52, tilt: 0.75, turn: 0.5, legs: [[[0.1, 0.86, 0], [0.16, 0.48, 0.12], [0.14, 0.085, -0.06]], [[-0.08, 0.86, 0], [-0.045, 0.47, 0.13], [-0.19, 0.085, 0.04]]], arms: [[[0.195, 1.43, 0], [0.3, 1.18, 0.1], [0.27, 0.92, 0.2]], [[-0.195, 1.43, 0], [-0.33, 1.19, 0.04], [-0.37, 0.94, 0.08]]], palm: [[-0.1, -1, 0.1], [0.1, -1, -0.1]] }
} satisfies Record<string, Pose>;
const ease = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t); };
/** Из мира — в прямой корпус: разгибаем всё, что выше пояса. */
const straight = (x: number, y: number, z: number, p: Pose): V3 => {
  const k = ease((y - 0.86) / 0.5);
  const [a, b] = turn(x - p.hip * ease((y - 0.1) / 0.8), y - 1, -p.lean * k);
  const [c, d] = turn(b, z, p.bow * k);
  return [a, c + 1, d];
};
const skull = (x: number, y: number, z: number, p: Pose): V3 => {
  const [a, b] = turn(x, y - 1.63, p.tilt);
  const [c, e] = turn(a, z - 0.02, p.turn);
  return [c, b - 0.135, e - 0.02];
};
const cap = (x: number, y: number, z: number, p: Pose) => {
  const [a, b, c] = skull(x, y, z, p);
  // Чепец: гнутая полоса, расходится кверху, спереди выше, крылья назад.
  const up = b - 0.07 - c * 0.5;
  const r = Math.hypot(a, c * 0.94 + 0.01);
  const band = Math.max(Math.abs(r - 0.112 - up * 0.34) - 0.011, Math.abs(up - 0.035) - 0.05 + a * a * 1.5, -c - 0.05);
  return Math.min(band, Math.max(egg(a, b - 0.075, c + 0.015, [0.115, 0.085, 0.115]), 0.045 - up));
};
const bodice = (x: number, y: number, z: number, arms: Limb[]) => {
  const s = Math.abs(x);
  let d = bone(x, y, z, [0, 1.06, 0], [0, 1.2, 0], 0.116, 0.114);
  d = smin(d, egg(x, y - 1.35, z - 0.006, [0.162, 0.17, 0.122]), 0.07);
  d = smin(d, bone(s, y, z, [0.05, 1.5, -0.012], [0.165, 1.465, -0.012], 0.05, 0.05), 0.05);
  // Короткий рукав с отворотом — по руке, куда бы она ни тянулась; пояс и воротник с уголками.
  let cuff = 9;
  for (const [a, e] of arms) {
    const on = (k: number): V3 => [a[0] + (e[0] - a[0]) * k, a[1] + (e[1] - a[1]) * k, a[2] + (e[2] - a[2]) * k];
    d = smin(d, bone(x, y, z, a, on(0.42), 0.062, 0.056), 0.03);
    cuff = Math.min(cuff, bone(x, y, z, on(0.38), on(0.46), 0.062, 0.062));
  }
  const belt = Math.max(Math.abs(y - 1.115) - 0.023, Math.hypot(x, z * 1.04) - 0.131);
  const collar = Math.max(Math.hypot(x, z * 1.02) - 0.064 - (1.57 - y) * 0.95, Math.abs(y - 1.53) - 0.034, -Math.hypot(x, z) + 0.05);
  const front = z > 0 ? Math.max(Math.abs(s - 0.052 - (1.5 - y) * 0.25) - 0.03, Math.abs(y - 1.475) - 0.05, egg(x, y - 1.35, z - 0.006, [0.176, 0.184, 0.136]), -z + 0.03) : 1;
  return Math.min(d, cuff, belt, collar, front);
};
const skirt = (x: number, y: number, z: number, p: Pose) => {
  const at = x - p.hip * ease((y - 0.1) / 0.8) - 0.01;
  const angle = Math.atan2(z, at);
  const drop = clamp((1.13 - y) / 0.56);
  const fold = (Math.sin(angle * 6 + y * 3 + p.hip * 40) * 0.011 + Math.sin(angle * 11 - y * 5) * 0.005) * drop;
  const wide = 0.128 + 0.1 * Math.sqrt(drop) + 0.012 * drop;
  return Math.max((Math.hypot(at / wide, z / (wide * 0.84)) - 1) * wide * 0.84 + fold, y - 1.14, 0.56 + 0.018 * Math.sin(angle * 5 + 1) + 0.01 * Math.sin(angle * 14) - y);
};
const cloth = (x: number, y: number, z: number, p: Pose) => {
  const [a, b, c] = straight(x, y, z, p);
  return Math.min(smin(bodice(a, b, c, p.arms), skirt(x, y, z, p), 0.02), cap(a, b, c, p));
};
const leg = (x: number, y: number, z: number, [h, k, [ax, , az]]: Limb) => {
  const a: V3 = [ax, 0.112, az];
  // Далеко — хватит грубой оценки: мелочь считаем только рядом.
  const far = Math.min(bone(x, y, z, h, k, 0.1, 0.1), bone(x, y, z, k, a, 0.17, 0.17));
  if (far > 0.09) return far;
  let d = smin(bone(x, y, z, h, k, 0.084, 0.046), egg(x - k[0], y - k[1], z - k[2] - 0.016, [0.04, 0.05, 0.042]), 0.022);
  // Икра — сзади и повыше, щиколотка тонкая.
  d = smin(d, bone(x, y, z, k, a, 0.041, 0.0235), 0.026);
  d = smin(d, egg(x - k[0] - (a[0] - k[0]) * 0.34, y - k[1] - (a[1] - k[1]) * 0.34, z - k[2] - (a[2] - k[2]) * 0.34 + 0.022, [0.043, 0.112, 0.046]), 0.045);
  // Туфля: задник, носок на плоской подошве, невысокий каблук, ремешок.
  const [fx, fy, fz] = [x - a[0], y, z - a[2]];
  let shoe = smin(bone(fx, fy, fz, [0, 0.066, -0.022], [0, 0.03, 0.078], 0.035, 0.036), bone(fx, fy, fz, [0, 0.03, 0.078], [0, 0.024, 0.128], 0.036, 0.021), 0.02);
  shoe = Math.max(shoe, 0.03 - 0.022 * ease((fz + 0.03) / 0.09) - fy);
  const heel = Math.max(Math.abs(fx) - 0.017 - fy * 0.14, Math.abs(fz + 0.04 - fy * 0.1) - 0.016 - fy * 0.16, Math.abs(fy - 0.028) - 0.028);
  const strap = Math.max(Math.abs(fy - 0.098 + fz * 0.25) - 0.0085, Math.hypot(fx, fz) - 0.034);
  return Math.min(smin(d, shoe, 0.008), heel, strap);
};
const limb = (x: number, y: number, z: number, [s0, e, w]: Limb, palm: V3, grip: boolean) => {
  const far = Math.min(bone(x, y, z, s0, e, 0.06, 0.06), bone(x, y, z, e, w, 0.05, 0.22));
  if (far > 0.09) return far;
  let d = smin(bone(x, y, z, s0, e, 0.042, 0.033), egg(x - e[0], y - e[1], z - e[2], [0.034, 0.036, 0.034]), 0.015);
  d = smin(d, bone(x, y, z, e, w, 0.035, 0.02), 0.02);
  const m = Math.hypot(...palm);
  const [px, py, pz] = palm.map((v) => v / m);
  const hand: V3 = [w[0] + px * 0.045, w[1] + py * 0.045, w[2] + pz * 0.045];
  d = smin(d, egg(x - hand[0], y - hand[1], z - hand[2], grip ? [0.034, 0.038, 0.036] : [0.03, 0.036, 0.024]), 0.02);
  if (grip || Math.hypot(x - hand[0], y - hand[1], z - hand[2]) > 0.24) return d;
  // Поперёк ладони: по этой оси расходятся пальцы.
  const c = Math.hypot(py, px) || 1;
  const [ox, oy] = [py / c, -px / c];
  for (let i = 0; i < 4; i++) {
    const o = (i - 1.5) * 0.0165;
    const long = [0.085, 0.1, 0.095, 0.075][i];
    const a: V3 = [hand[0] + px * 0.025 + ox * o, hand[1] + py * 0.025 + oy * o, hand[2] + pz * 0.025];
    const b: V3 = [a[0] + px * long * 0.55 + ox * o * 0.7, a[1] + py * long * 0.55 + oy * o * 0.7, a[2] + pz * long * 0.55 + 0.014];
    d = smin(d, smin(bone(x, y, z, a, b, 0.0115, 0.0098), bone(x, y, z, b, [b[0] + px * long * 0.45, b[1] + py * long * 0.45, b[2] + pz * long * 0.45 - 0.012 * i], 0.0098, 0.006), 0.006), 0.008);
  }
  return smin(d, bone(x, y, z, hand, [hand[0] - ox * 0.055 + px * 0.03, hand[1] - oy * 0.055 + py * 0.03, hand[2] + 0.018], 0.0125, 0.007), 0.012);
};
const tool = (x: number, y: number, z: number, p: Pose) => {
  if (!p.pipe) return 9;
  const [a, b] = p.pipe;
  return Math.min(bone(x, y, z, a, b, 0.0155, 0.0175), bone(x, y, z, [b[0] + 0.05, b[1] + 0.03, b[2] - 0.02], [b[0] - 0.045, b[1] - 0.025, b[2] + 0.02], 0.033, 0.03));
};
const nurse = (x: number, y: number, z: number, p: Pose) => {
  const [a, b, c] = straight(x, y, z, p);
  const [hx, hy, hz] = skull(a, b, c, p);
  let head = smin(egg(hx, hy, hz, [0.092, 0.125, 0.108]), egg(hx, hy + 0.06, hz - 0.02, [0.068, 0.075, 0.075]), 0.04);
  if (head < 0.08) {
    // Бинт внахлёст: полосы вокруг головы и стянутые к середине лица складки.
    const band = (hy + 0.3 * hx + 0.016 * Math.sin(hx * 26 + 1)) * 21;
    head -= 0.0075 * (band - Math.floor(band)) - 0.003;
    const wing = Math.hypot(hx * 1.2 - 0.01, hy + 0.02);
    head += 0.008 * Math.sin(Math.atan2(hy + 0.02, hx - 0.01) * 5 + wing * 30) * clamp(1.15 - wing * 11) * clamp(hz * 14);
  }
  let d = smin(bone(a, b, c, [0, 1.47, -0.01], [0, 1.64, 0.01], 0.043, 0.042), head, 0.025);
  d = Math.min(d, limb(a, b, c, p.arms[0], p.palm[0], false), limb(a, b, c, p.arms[1], p.palm[1], Boolean(p.pipe)), tool(a, b, c, p));
  return Math.min(d, leg(x, y, z, p.legs[0]), leg(x, y, z, p.legs[1]), cloth(x, y, z, p));
};
const sew = (p: Pose): Field => (x, y, z) => (tool(...straight(x, y, z, p), p) < 0.008 ? 1 : cloth(x, y, z, p) < 0.008 ? 0.5 : 0);

/** Из чего сделано: 0 — кожа, половина — ткань или стекло, 1 — железо. */
const STUFF: Partial<Record<MeshKind, Field>> = {
  mannequin: (_, y) => (wrap(y) ? 0.5 : 0),
  sleeves: (x, y, z) => (gown(x, y, z) < 0.014 ? 0.5 : 0),
  nurse: sew(POSES.nurse),
  reach: sew(POSES.reach),
  slump: sew(POSES.slump),
  grasp: (x, y, z) => (apron(x, y, z) < 0.016 ? 0.5 : 0),
  pyramid: (x, y, z) => (blade(x, y, z) < 0.014 ? 1 : apron(x, y, z) < 0.016 ? 0.5 : 0),
  car: (x, y, z) => (Math.min(wheel(x, y, z), bumper(x, y, z)) < 0.01 ? 1 : pane(x, y, z))
};

/** Поле, угол коробки, её размер, клетка и сглаживание. */
const BEAST: Record<Exclude<MeshKind, 'ice' | 'helmet' | 'gate'>, [Field, V3, V3, number, number?]> = {
  figure: [figure, [-0.45, -0.04, -0.25], [0.9, 1.95, 0.5], 0.0155],
  wrapped: [wrapped, [-0.5, -0.04, -0.36], [1, 2.05, 0.76], 0.0165],
  mannequin: [mannequin, [-0.3, -0.04, -0.2], [0.6, 2.4, 0.42], 0.0145],
  sleeves: [sleeves, [-0.72, -0.04, -0.3], [1.44, 1.96, 0.82], 0.0165],
  bridge: [bridge, [-1.2, -0.04, -1.2], [2.4, 1.36, 2.4], 0.019],
  nurse: [(x, y, z) => nurse(x, y, z, POSES.nurse), [-0.9, -0.02, -0.28], [1.46, 2.02, 0.76], 0.0118, 0.22],
  reach: [(x, y, z) => nurse(x, y, z, POSES.reach), [-0.64, -0.02, -0.28], [1.6, 2.02, 0.68], 0.0118, 0.22],
  slump: [(x, y, z) => nurse(x, y, z, POSES.slump), [-0.62, -0.02, -0.28], [1.24, 1.98, 1.16], 0.0118, 0.22],
  grasp: [(x, y, z) => butcher(x, y, z, true), [-0.74, -0.04, -0.52], [1.88, 1.92, 1.72], 0.0185, 0.2],
  pyramid: [(x, y, z) => butcher(x, y, z, false), [-2.02, -0.04, -0.52], [3.32, 1.92, 1.04], 0.0195, 0.2],
  car: [car, [-0.96, -0.03, -2.42], [1.92, 1.44, 4.84], 0.0275]
};

export function build(kind: MeshKind): Mesh {
  if (kind === 'ice') return ice();
  if (kind === 'helmet') return helmet();
  if (kind === 'gate') return gate();
  const [field, o, size, cell, smooth = 0.35] = BEAST[kind];
  return nets(field, o, size, cell, smooth, [0.04, 0.1, 0.22], STUFF[kind]);
}
