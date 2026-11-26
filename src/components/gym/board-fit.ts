/**
 * Строка «сделано» на доске подвала: галочка и лучший подход дня —
 * «100×5 жим штанги лёжа». Упражнений 252, самое длинное — сорок с лишним
 * букв, а места между галочкой и кружками троих — сотня с небольшим единиц.
 * Резать по числу букв (как в 1.57) значило обрезать даже жим лёжа: буквы
 * разной ширины, у кириллицы шире.
 *
 * Поэтому — по настоящей ширине: одной строкой, сколько влезет от крупного
 * к мелкому, а не влезло — в две строки помельче, переносом по словам и
 * после дефиса. Вторая строка идёт под кружками троих — они поднимаются к
 * первой. Многоточие — только если и двух не хватило. Мельче последнего из
 * `TWO` не уменьшаем: на телефоне доска нарисована вполовину, мельче там уже
 * не прочесть.
 *
 * Проверено холстом в браузере на 12 096 сочетаниях: 252 упражнения × 4 языка
 * × 0–3 кружка × подходы «80×5», «102,5×12» и «1002,5×100». Многоточие — у
 * семи: три самых длинных названия («концентрированный подъём обратным
 * хватом», «negativbankdrücken an der multipresse») при двух-трёх кружках.
 */
export const ONE = [13, 12.5, 12, 11.5] as const;
export const TWO = [11.5, 11, 10.5, 10] as const;

export type Measure = (text: string, size: number) => number;
export type Fit = { size: number; lines: string[] };

/** Куски для переноса: по пробелам и после дефиса — «ягодично-|бедренный», «kurzhantel-|bankdrücken». */
const pieces = (text: string) => text.split(' ').flatMap((word) => word.split(/(?<=-)/));
const glue = (parts: string[]) => parts.reduce((line, part) => (line === '' ? part : line.endsWith('-') ? line + part : `${line} ${part}`), '');

function clip(text: string, size: number, max: number, measure: Measure) {
  if (measure(text, size) <= max) return text;
  let cut = text;
  while (cut.length > 1 && measure(`${cut}…`, size) > max) cut = cut.slice(0, -1).trimEnd();
  return `${cut}…`;
}

/**
 * Две строки поровну: из всех мест переноса — где длинная строка короче.
 * Первая стоит рядом с кружками троих (`max`), вторая проходит под ними до
 * края доски (`wide`). Дефис в конце строки — чуть хуже пробела.
 */
function balanced(text: string, size: number, max: number, wide: number, measure: Measure) {
  const parts = pieces(text);
  let best: { score: number; lines: string[] } | null = null;
  for (let i = 1; i < parts.length; i++) {
    const lines = [glue(parts.slice(0, i)), glue(parts.slice(i))];
    const [a, b] = lines.map((line) => measure(line, size));
    if (a > max || b > wide) continue;
    const score = Math.max(a, b) + (lines[0].endsWith('-') ? 8 : 0);
    if (!best || score < best.score) best = { score, lines };
  }
  return best?.lines;
}

export function fitDone(text: string, max: number, wide: number, measure: Measure): Fit {
  for (const size of ONE) if (measure(text, size) <= max) return { size, lines: [text] };
  // В две строки лучше всего — подход сверху, упражнение целиком под ним;
  // не влезло упражнение одной строкой (или подхода нет, только название —
  // упражнение без веса) — тогда поровну.
  const [set, ...name] = text.split(' ');
  for (const size of TWO) {
    if (set.includes('×') && name.length && measure(set, size) <= max && measure(name.join(' '), size) <= wide) return { size, lines: [set, name.join(' ')] };
    const lines = balanced(text, size, max, wide, measure);
    if (lines) return { size, lines };
  }
  // Не влезло и в две мелкие — так бывает, только когда в этот день качаются
  // все трое, подход шире «100×5» и упражнение из самых длинных: первая
  // строка сколько влезет, вторая с многоточием.
  const size = TWO[TWO.length - 1];
  const parts = pieces(text);
  let i = 1;
  while (i < parts.length && measure(glue(parts.slice(0, i + 1)), size) <= max) i++;
  const rest = glue(parts.slice(i));
  return { size, lines: [clip(glue(parts.slice(0, i)), size, max, measure), ...(rest ? [clip(rest, size, wide, measure)] : [])] };
}

/** До шрифтов и на сервере — прикидка: средняя буква Manrope жирным — чуть больше половины кегля. */
export const roughly: Measure = (text, size) => text.length * size * 0.6;
