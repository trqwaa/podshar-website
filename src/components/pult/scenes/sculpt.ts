import type { Mesh, MeshKind } from './mesh';

/**
 * Сетка по имени — один раз за страницу. Считает фоновый поток; не завёлся он
 * (старый браузер, запрет) — считаем здесь же, с одной заминкой.
 */
const ready = new Map<MeshKind, Promise<Mesh>>();
let worker: Worker | null | undefined;
const waiting = new Map<MeshKind, { ok(mesh: Mesh): void; no(): void }>();

function thread(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./mesh.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<{ kind: MeshKind; mesh: Mesh }>) => {
      waiting.get(data.kind)?.ok(data.mesh);
      waiting.delete(data.kind);
    };
    worker.onerror = () => {
      worker?.terminate();
      worker = null;
      for (const w of waiting.values()) w.no();
      waiting.clear();
    };
  } catch {
    worker = null;
  }
  return worker;
}

export function sculpt(kind: MeshKind): Promise<Mesh> {
  const known = ready.get(kind);
  if (known) return known;
  const here = () => import('./mesh').then((m) => m.build(kind));
  const t = thread();
  const made = t
    ? new Promise<Mesh>((ok, no) => {
        waiting.set(kind, { ok, no: () => no(new Error('worker')) });
        t.postMessage(kind);
      }).catch(here)
    : here();
  ready.set(kind, made);
  return made;
}
