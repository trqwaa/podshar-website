import { Fascinate_Inline, Limelight } from 'next/font/google';

/**
 * Шрифты вывески «podshar cinema» — только в кино, остальной сайт на одном
 * Manrope. NellleT попросил надпись «прям величественную, ебанутый шрифт»:
 * «podshar» — Fascinate Inline (ар-деко с прорезью, как буквы над входом
 * старого кинотеатра, и со строчными), «cinema» — Limelight, вразрядку.
 *
 * Латиница — вывеска одна на все четыре языка («podshar cinema» и в ru).
 * Модуль импортируют только компоненты кино, поэтому и файлы шрифтов едут
 * только со страницей кино.
 */
export const marquee = Fascinate_Inline({ weight: '400', subsets: ['latin'], display: 'swap', variable: '--font-marquee' });
export const deco = Limelight({ weight: '400', subsets: ['latin'], display: 'swap', variable: '--font-deco' });
