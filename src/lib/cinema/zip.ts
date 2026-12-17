/**
 * ZIP выгрузки Letterboxd — без библиотеки.
 *
 * Архив маленький (несколько CSV), а нужное браузер умеет сам:
 * `DecompressionStream('deflate-raw')` распаковывает то, чем жмёт ZIP. Читаем
 * центральный каталог в конце файла — в нём честные размеры, даже когда в
 * локальных заголовках их нет (флаг «дескриптор данных»). ZIP64 не нужен:
 * выгрузка на троих не дорастёт до четырёх гигабайт.
 *
 * Отдаём только CSV из списка `wanted`, по пути внутри архива без первой папки:
 * Letterboxd кладёт файлы в корень, но кто-то перепакует архив с папкой.
 */

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/**
 * `wanted` — список путей (Letterboxd) или условие на путь (Trakt: имена его
 * JSON-файлов меняются от выгрузки к выгрузке, берём все `*.json`).
 */
export async function readZip(data: ArrayBuffer, wanted: readonly string[] | ((path: string) => boolean)): Promise<Record<string, string>> {
  const view = new DataView(data);
  const bytes = new Uint8Array(data);

  // Конец центрального каталога: с конца, за ним может быть комментарий до 64 КБ.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === EOCD) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('not a zip');

  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const names = new TextDecoder();
  const out: Record<string, string> = {};

  for (let n = 0; n < count && at + 46 <= bytes.length; n++) {
    if (view.getUint32(at, true) !== CENTRAL) break;
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = names.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;

    const path = normalisePath(name, wanted);
    if (!path || view.getUint32(local, true) !== LOCAL) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const slice = bytes.slice(start, start + packed);

    if (method === 0) out[path] = new TextDecoder().decode(slice);
    else if (method === 8) out[path] = await inflate(slice);
  }
  return out;
}

function normalisePath(name: string, wanted: readonly string[] | ((path: string) => boolean)): string | null {
  const clean = name.replace(/\\/g, '/').toLowerCase();
  if (typeof wanted === 'function') return wanted(clean) ? clean : null;
  if (wanted.includes(clean)) return clean;
  // Перепакованный архив: «letterboxd-user-2026/ratings.csv».
  const tail = clean.split('/').slice(1).join('/');
  return wanted.includes(tail) ? tail : null;
}

async function inflate(slice: Uint8Array): Promise<string> {
  const stream = new Blob([slice as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}
