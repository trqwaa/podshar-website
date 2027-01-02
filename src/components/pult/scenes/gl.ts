/**
 * Общее для сцен пульта: программы, шум, случайные числа с зерном и то, что
 * сцена знает о кадре. Чистый WebGL2 без библиотек: three.js тянет ~150 КБ ради
 * того, что здесь умещается в сотню строк.
 */

/** Небо над водой: облака, осадки, туман, кровавая луна — каждое долей от 0 до 1. */
export type Weather = { cloud: number; rain: number; snow: number; fog: number; blood: number };

export type Frame = {
  /** Секунды сцены и шаг кадра. */
  t: number;
  dt: number;
  /** Размер холста в его точках и плотность. */
  w: number;
  h: number;
  dpr: number;
  /** Во сколько раз мельче считать тяжёлое. */
  soft: number;
  night: number;
  /** Где сцена сейчас (дробью) и куда едет: номер раздела из `n`. */
  pick: number;
  target: number;
  n: number;
  /** Курсор: сглаженный, −1…1, и точный — в координатах экрана GL. */
  px: number;
  py: number;
  mx: number;
  my: number;
  phone: boolean;
  /** Пока ничего не выбрано. */
  idle: boolean;
  /** Просили меньше движения. */
  still: boolean;
  /** 0…1 — раздел выбран, сцена ныряет в него. */
  go: number;
  weather: Weather;
};

export type Scene = {
  /** Мельче какой плотности экрана рисовать незачем. */
  maxScale: number;
  /** Крупнее какой — тоже: сцена без своего сглаживания просит считать гуще экрана. */
  minScale?: number;
  /** Шейдеры собраны: до этого рисовать нечего, на экране цвет темы. */
  ready(): boolean;
  draw(frame: Frame): void;
  /** Какие буквы читаются поверх: у строки поиска и у списка порознь. */
  pale: { head: boolean; list: boolean };
};

export type GL = WebGL2RenderingContext;
export type Program = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null>; a(name: string): number; ok(): boolean };

/**
 * Программа собирается, не останавливая страницу: драйвер компилирует в стороне,
 * а сцена спрашивает `ok()`. Прямой вопрос о статусе сразу после `linkProgram`
 * ждал бы компиляцию на месте — на Windows это до секунды замёрзшего экрана.
 */
export function program(gl: GL, vs: string, fs: string): Program {
  const p = gl.createProgram();
  const shaders = ([[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const).map(([type, src]) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, `#version 300 es\nprecision highp float;\n${src}`);
    gl.compileShader(s);
    gl.attachShader(p, s);
    return s;
  });
  gl.linkProgram(p);
  const later = gl.getExtension('KHR_parallel_shader_compile');
  const self: Program = { p, u: {}, a: (name) => gl.getAttribLocation(p, name), ok: () => false };
  let done = false;
  self.ok = () => {
    if (done) return true;
    if (later && !gl.getProgramParameter(p, later.COMPLETION_STATUS_KHR)) return false;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      if (gl.isContextLost()) return false;
      throw new Error(`[podshar] shader: ${shaders.map((s) => gl.getShaderInfoLog(s)).join('\n')}${gl.getProgramInfoLog(p)}`);
    }
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number; i < n; i++) {
      const name = gl.getActiveUniform(p, i)?.name;
      if (name) self.u[name] = gl.getUniformLocation(p, name);
    }
    return (done = true);
  };
  return self;
}

/** Один треугольник на весь экран: сцены, которые рисуются целиком в шейдере. */
export function quad(gl: GL): WebGLVertexArrayObject {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return vao;
}

export function attr(gl: GL, loc: number, data: AllowSharedBufferSource, size: number, usage: number = gl.STATIC_DRAW): WebGLBuffer {
  const b = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, data, usage);
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  return b;
}

export const QUAD_VS = 'layout(location=0) in vec2 xy; void main(){ gl_Position=vec4(xy,0.,1.); }';

export const NOISE = `
float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float h13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
float vn3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h13(i),h13(i+vec3(1,0,0)),f.x),mix(h13(i+vec3(0,1,0)),h13(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h13(i+vec3(0,0,1)),h13(i+vec3(1,0,1)),f.x),mix(h13(i+vec3(0,1,1)),h13(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<4;i++){ s+=a*vn(p); p=mat2(.8,.6,-.6,.8)*p*2.03+17.1; a*=.5; } return s; }
`;

/** Одинаковые случайные числа при одинаковом зерне: айсберг у троих один. */
export function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Шум картинкой: четыре октавы сложены заранее, и шейдеру хватает одного
 * чтения вместо шестнадцати хешей. Повторяется без шва; `N(p)` — в тех же
 * клетках, что `fbm(p)`.
 */
export function noiseTexture(gl: GL): WebGLTexture {
  const size = 256;
  const rand = random(77);
  const sum = new Float32Array(size * size);
  let amp = 0.5;
  for (let cells = 16; cells <= 128; cells *= 2, amp /= 2) {
    const grid = Float32Array.from({ length: cells * cells }, rand);
    const step = size / cells;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const [gx, gy] = [x / step, y / step];
        const [i, j] = [Math.floor(gx), Math.floor(gy)];
        const ease = (f: number) => f * f * f * (f * (f * 6 - 15) + 10);
        const [u, v] = [ease(gx - i), ease(gy - j)];
        const g = (a: number, b: number) => grid[((b + cells) % cells) * cells + ((a + cells) % cells)];
        const top = g(i, j) + (g(i + 1, j) - g(i, j)) * u;
        const low = g(i, j + 1) + (g(i + 1, j + 1) - g(i, j + 1)) * u;
        sum[y * size + x] += amp * (top + (low - top) * v);
      }
  }
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, size, size, 0, gl.RED, gl.UNSIGNED_BYTE, Uint8Array.from(sum, (v) => v * 255));
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return tex;
}
export const NOISE_TEX = 'uniform sampler2D nz; float N(vec2 p){ return texture(nz,p*.0625).r; }\n';
