import { Handjet, Old_Standard_TT, Unbounded } from 'next/font/google';

import type { PultTheme } from '@/lib/shop/catalog';

/**
 * У каждой темы пульта своё лицо (владелец, 2 января 2027): ядро — широкий
 * космический, рой — буквы, сложенные из точек, сайлент хилл — антиква со
 * старых больничных бланков. У льда — общий Manrope.
 *
 * `preload: false`: файл шрифта едет только тому, у кого эта тема на экране.
 * Все три кладутся в одну переменную `--face`, стили темы знают только её.
 */
const core = Unbounded({ subsets: ['latin', 'cyrillic'], variable: '--face', display: 'swap', preload: false });
const swarm = Handjet({ subsets: ['latin', 'cyrillic'], axes: ['ELGR', 'ELSH'], variable: '--face', display: 'swap', preload: false });
const hill = Old_Standard_TT({ subsets: ['latin', 'cyrillic'], weight: ['400', '700'], variable: '--face', display: 'swap', preload: false });

export const FACE: Record<PultTheme, string> = { ice: '', core: core.variable, swarm: swarm.variable, hill: hill.variable };
