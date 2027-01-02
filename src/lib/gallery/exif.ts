/**
 * Когда снято — из EXIF. Больше из него не берём ничего: там же лежит место
 * съёмки, и оно до хранилища не доезжает (`intake.ts` пересобирает картинку без
 * метаданных).
 *
 * Чистый модуль без импортов: браузер читает дату до того, как сожмёт фото (при
 * сжатии EXIF теряется), сервер — у фото, пришедших как есть.
 *
 * Заголовок «Exif\0\0» ищется по всему куску, а не только по разметке JPEG: у
 * HEIC с айфона он стоит внутри контейнера, а дальше всё одинаково.
 */
export type Taken = {
  /** `2027-01-02T14:33:05`, часы самой камеры. */
  local: string;
  /** `+01:00`, если камера его записала. */
  offset: string | null;
};

const TAG_EXIF = 0x8769;
const TAG_TAKEN = 0x9003;
const TAG_OFFSET = 0x9011;

export function takenFrom(bytes: Uint8Array): Taken | null {
  try {
    const start = find(bytes);
    if (start < 0) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset + start, bytes.byteLength - start);
    const order = view.getUint16(0);
    if (order !== 0x4949 && order !== 0x4d4d) return null;
    const little = order === 0x4949;
    const u16 = (at: number) => view.getUint16(at, little);
    const u32 = (at: number) => view.getUint32(at, little);
    if (u16(2) !== 42) return null;

    const entries = (ifd: number) => {
      const out = new Map<number, number>();
      const n = Math.min(u16(ifd), 200);
      for (let i = 0; i < n; i++) out.set(u16(ifd + 2 + i * 12), ifd + 2 + i * 12);
      return out;
    };
    const text = (entry: number | undefined) => {
      if (entry === undefined) return null;
      const length = Math.min(u32(entry + 4), 64);
      const at = length <= 4 ? entry + 8 : u32(entry + 8);
      let out = '';
      for (let i = 0; i < length; i++) {
        const code = view.getUint8(at + i);
        if (!code) break;
        out += String.fromCharCode(code);
      }
      return out.trim();
    };

    const pointer = entries(u32(4)).get(TAG_EXIF);
    if (pointer === undefined) return null;
    const exif = entries(u32(pointer + 8));
    const taken = text(exif.get(TAG_TAKEN))?.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
    if (!taken || taken[1] === '0000') return null;
    const offset = text(exif.get(TAG_OFFSET));
    return {
      local: `${taken[1]}-${taken[2]}-${taken[3]}T${taken[4]}:${taken[5]}:${taken[6]}`,
      offset: offset && /^[+-]\d{2}:\d{2}$/.test(offset) ? offset : null
    };
  } catch {
    // Битый EXIF — это «даты нет», а не повод не принять фото.
    return null;
  }
}

/** Где начинается TIFF: сразу после «Exif\0\0» и перед «II» или «MM». */
function find(bytes: Uint8Array): number {
  for (let i = 0; i + 8 < bytes.length; i++) {
    if (
      bytes[i] === 0x45 && bytes[i + 1] === 0x78 && bytes[i + 2] === 0x69 && bytes[i + 3] === 0x66 &&
      bytes[i + 4] === 0 && bytes[i + 5] === 0 &&
      ((bytes[i + 6] === 0x49 && bytes[i + 7] === 0x49) || (bytes[i + 6] === 0x4d && bytes[i + 7] === 0x4d))
    ) {
      return i + 6;
    }
  }
  return -1;
}
