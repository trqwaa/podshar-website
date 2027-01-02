import { build, type MeshKind } from './mesh';

/** Фоновый поток: имя фигуры на входе, готовая сетка на выходе, без копирования. */
self.onmessage = ({ data }: MessageEvent<MeshKind>) => {
  const mesh = build(data);
  self.postMessage({ kind: data, mesh }, { transfer: [mesh.pos.buffer, mesh.nor.buffer, mesh.ao.buffer, mesh.idx.buffer] });
};
