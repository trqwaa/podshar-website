import css from './festive.module.css';

/**
 * Неподвижное во дворе: ёлка, снеговики и сугробы. Рисуется на сервере, без
 * скрипта; мигают только лампочки, и те — на CSS.
 */
const INK = 'rgb(var(--ink))';
const SNOW = 'rgb(var(--surface))';
const FROST = 'rgb(var(--flake))';
const FIR = 'rgb(var(--fir))';
const line = { stroke: INK, strokeWidth: 2, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;

const BULBS: [number, number, string][] = [
  [58, 62, 'red'],
  [78, 74, 'gold'],
  [44, 92, 'blue'],
  [70, 104, 'green'],
  [90, 112, 'red'],
  [36, 134, 'gold'],
  [62, 146, 'red'],
  [88, 150, 'blue'],
  [104, 152, 'green']
];

export function Fir({ className = '' }: { className?: string }) {
  return (
    <svg data-day="" viewBox="0 0 140 200" aria-hidden="true" className={className}>
      <path d="M62 168H78V196H62Z" fill="color-mix(in oklab, rgb(var(--curtain-gold)) 30%, rgb(var(--pug-mask)))" {...line} />
      <path d="M70 92L124 162Q112 170 100 164Q92 172 80 167Q70 174 60 167Q48 172 40 164Q28 170 16 162Z" fill={FIR} {...line} />
      <path d="M70 56L112 116Q102 123 92 118Q82 126 70 120Q58 126 48 118Q38 123 28 116Z" fill={FIR} {...line} />
      <path d="M70 18L100 74Q92 80 84 76Q77 82 70 78Q63 82 56 76Q48 80 40 74Z" fill={FIR} {...line} />
      {/* Снег на лапах. */}
      <path d="M70 18L83 42Q77 48 71 43Q64 49 57 42Z" fill={SNOW} {...line} strokeWidth={1.6} />
      <path d="M100 74Q92 80 84 76Q80 79 77 79.6L88 62ZM40 74Q48 80 56 76L50 62ZM112 116Q102 123 92 118L100 102ZM28 116Q38 123 48 118L42 100ZM124 162Q112 170 100 164L112 148ZM16 162Q28 170 40 164L30 146Z" fill={SNOW} fillOpacity={0.92} />
      {/* Гирлянда. */}
      <path d="M50 58Q72 74 92 66M36 96Q66 114 104 104M24 138Q64 160 116 148" stroke="rgb(var(--curtain-gold))" strokeWidth={1.4} fill="none" strokeOpacity={0.7} />
      {BULBS.map(([x, y, colour], i) => (
        <g key={i} className={css.bulb} style={{ animationDelay: `${-0.45 * i}s` }}>
          <circle cx={x} cy={y} r={7} fill={`rgb(var(--bulb-${colour}))`} fillOpacity={0.22} />
          <circle cx={x} cy={y} r={3.6} fill={`rgb(var(--bulb-${colour}))`} />
        </g>
      ))}
      <path d="M70 2L74.6 12.4L86 13.4L77.4 20.8L80 32L70 26L60 32L62.6 20.8L54 13.4L65.4 12.4Z" fill="rgb(var(--bulb-gold))" {...line} strokeWidth={1.6} />
    </svg>
  );
}

/** Большой снеговик: ведро, морковка, красный шарф. Он же — выключатель снега. */
export function SnowmanBig({ className = '', asleep = false }: { className?: string; asleep?: boolean }) {
  return (
    <svg data-day="" viewBox="0 0 120 180" aria-hidden="true" className={className}>
      <path d="M22 92L4 74M4 74L2 62M4 74L-2 78" stroke="rgb(var(--pug-mask))" strokeWidth={3.4} fill="none" strokeLinecap="round" transform="translate(6 0)" />
      <path d="M92 94L112 72M112 72L112 60M112 72L120 72" stroke="rgb(var(--pug-mask))" strokeWidth={3.4} fill="none" strokeLinecap="round" transform="translate(-4 0)" />
      <circle cx={60} cy={142} r={36} fill={SNOW} {...line} />
      <path d="M26 154A36 36 0 0 0 92 158Q60 172 26 154Z" fill={FROST} fillOpacity={0.35} />
      <circle cx={60} cy={92} r={27} fill={SNOW} {...line} />
      <path d="M35 102A27 27 0 0 0 85 102Q60 114 35 102Z" fill={FROST} fillOpacity={0.35} />
      <circle cx={60} cy={52} r={21} fill={SNOW} {...line} />
      {/* Ведро набекрень. */}
      <g transform="rotate(9 60 32)">
        <path d="M44 34L49 8H71L76 34Z" fill="color-mix(in oklab, rgb(var(--ink)) 40%, rgb(var(--surface)))" {...line} />
        <path d="M46.6 20H73.4" stroke={INK} strokeOpacity={0.4} strokeWidth={1.6} />
        <path d="M40 34H80" {...line} strokeWidth={3.4} />
      </g>
      {asleep ? (
        <path d="M48 50Q51 53 54 50M66 50Q69 53 72 50" {...line} strokeWidth={2.2} fill="none" />
      ) : (
        <>
          <circle cx={52} cy={49} r={2.7} fill={INK} />
          <circle cx={68} cy={49} r={2.7} fill={INK} />
        </>
      )}
      <path d="M59 54L82 58.6L59.6 60.4Q57 57 59 54Z" fill="color-mix(in oklab, rgb(var(--bulb-red)) 45%, rgb(var(--bulb-gold)))" {...line} strokeWidth={1.5} />
      {asleep ? null : <path d="M49 63Q56 69 64 65.6" {...line} strokeWidth={1.8} fill="none" />}
      <path d="M38 70Q60 82 82 70L84 78Q60 91 36 78Z" fill="rgb(var(--curtain))" {...line} strokeWidth={1.7} />
      <path d="M72 80L78 106L88 102L82 77Z" fill="rgb(var(--curtain))" {...line} strokeWidth={1.7} />
      <path d="M76.6 100L86 97" stroke={SNOW} strokeWidth={2.2} />
      <circle cx={57} cy={94} r={2.6} fill={INK} />
      <circle cx={57} cy={106} r={2.6} fill={INK} />
    </svg>
  );
}

/** Маленький — в шапке и шарфе, для компании. */
export function SnowmanSmall({ className = '' }: { className?: string }) {
  return (
    <svg data-day="" viewBox="0 0 90 120" aria-hidden="true" className={className}>
      <path d="M18 72L4 60M72 72L86 62" stroke="rgb(var(--pug-mask))" strokeWidth={3} strokeLinecap="round" />
      <circle cx={45} cy={88} r={28} fill={SNOW} {...line} />
      <path d="M19 98A28 28 0 0 0 71 98Q45 112 19 98Z" fill={FROST} fillOpacity={0.35} />
      <circle cx={45} cy={46} r={19} fill={SNOW} {...line} />
      <path d="M27 38Q26 18 45 17Q64 18 63 38Z" fill="rgb(var(--bulb-blue))" {...line} />
      <path d="M25 40Q24 33 30 33.4Q45 30 60 33.4Q66 33 65 40Q45 35 25 40Z" fill={SNOW} {...line} strokeWidth={1.7} />
      <circle cx={45} cy={14.6} r={5} fill={SNOW} {...line} strokeWidth={1.7} />
      <circle cx={39} cy={45} r={2.3} fill={INK} />
      <circle cx={51} cy={45} r={2.3} fill={INK} />
      <path d="M44 49L26 53L44 54.6Q46 52 44 49Z" fill="color-mix(in oklab, rgb(var(--bulb-red)) 45%, rgb(var(--bulb-gold)))" {...line} strokeWidth={1.4} />
      <path d="M41 58.4Q46 61 51 57.4" {...line} strokeWidth={1.7} fill="none" />
      <path d="M27 60Q45 70 63 60L64.6 67Q45 77 25.4 67Z" fill="rgb(var(--bulb-gold))" {...line} strokeWidth={1.6} />
      <circle cx={45} cy={84} r={2.2} fill={INK} />
      <circle cx={45} cy={94} r={2.2} fill={INK} />
    </svg>
  );
}

/** Сугробы: дальний — в тени, ближний — белый. Тянутся на всю ширину плитки. */
export function Drifts({ className = '' }: { className?: string }) {
  return (
    <svg data-day="" viewBox="0 0 1000 120" preserveAspectRatio="none" aria-hidden="true" className={className}>
      <path d="M0 58C90 26 190 24 300 52C400 76 470 62 560 48C680 28 790 22 890 40C940 48 975 50 1000 46V120H0Z" fill="color-mix(in oklab, rgb(var(--flake)) 34%, rgb(var(--surface)))" />
      <path d="M0 84C70 62 180 56 280 78C380 100 500 98 610 82C730 64 850 58 1000 84V120H0Z" fill={SNOW} />
      <path d="M0 84C70 62 180 56 280 78C380 100 500 98 610 82C730 64 850 58 1000 84" fill="none" stroke={INK} strokeOpacity={0.2} strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
