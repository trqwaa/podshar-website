/**
 * Блины на одну сторону грифа по весу лучшего подхода со штангой: гриф 20 кг,
 * остальное поровну — двадцатки, потом десятка или пятёрка. Не больше двух на
 * сторону: на стойке подвала больше и не повесить.
 */
export function platesFor(kg: number | null): number[] {
  if (!kg || kg <= 20) return [];
  let side = (kg - 20) / 2;
  const out: number[] = [];
  while (side >= 20 && out.length < 2) {
    out.push(20);
    side -= 20;
  }
  if (out.length < 2 && side >= 10) out.push(10);
  else if (out.length < 2 && side >= 5) out.push(5);
  return out;
}
/** Высота блина в подвале; на двери — вполовину. */
export const PLATE_H: Record<number, number> = { 20: 74, 10: 56, 5: 40 };
