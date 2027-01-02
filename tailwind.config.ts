import type { Config } from 'tailwindcss';

/**
 * Podshar design tokens — everyday minimalism.
 *
 * Nothing here is a literal colour. Every token resolves to a CSS variable
 * declared in src/app/globals.css, where two palettes ("Graphite" and "Paper")
 * live side by side and one is switched on. That indirection is the whole point:
 * a re-skin is one edit in one file, and no component ever learns a hex.
 *
 *   canvas   page ground
 *   surface  block fill — the one raised surface
 *   sunk     recessed fill, for the block the eye should land in last
 *   ink      text and outlines
 *   accent   the single interactive colour: hover, active, selection
 *   reactor  the warning red. The "ПХ" core, and nothing else.
 *
 * The `rgb(var(--x) / <alpha-value>)` form keeps Tailwind's alpha modifiers
 * working, so `border-ink/20` is available without a token for every opacity.
 *
 * One typeface, Manrope, at every size and weight. Hierarchy is carried by
 * weight, size and letter-spacing — never by a second family. Nothing lighter
 * than 400 is used anywhere: this palette is too pale to carry hairline type.
 */
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  // Ночь на сайте (1.91) — палитрой, а не классами: `dark:` нужен там, где одной
  // подмены токенов мало, то есть почти нигде.
  darkMode: ['selector', ':root[data-night]'],
  theme: {
    extend: {
      colors: {
        canvas: 'rgb(var(--canvas) / <alpha-value>)',
        surface: 'rgb(var(--surface) / <alpha-value>)',
        sunk: 'rgb(var(--sunk) / <alpha-value>)',
        ink: 'rgb(var(--ink) / <alpha-value>)',
        accent: 'rgb(var(--accent) / <alpha-value>)',
        'accent-ink': 'rgb(var(--accent-ink) / <alpha-value>)',
        reactor: 'rgb(var(--reactor) / <alpha-value>)',
        ice: 'rgb(var(--ice) / <alpha-value>)',
        water: 'rgb(var(--water) / <alpha-value>)',
        // Затемнение под окнами: ночью `ink` светлый и дал бы белёсую пелену.
        veil: 'rgb(var(--veil) / <alpha-value>)',
        deep: 'rgb(var(--deep) / <alpha-value>)',
        halo: 'rgb(var(--halo) / <alpha-value>)',
        // Исход матча. Значение, а не оттенок палитры — см. globals.css.
        win: 'rgb(var(--win) / <alpha-value>)',
        loss: 'rgb(var(--loss) / <alpha-value>)',
        amber: 'rgb(var(--amber) / <alpha-value>)',
        // Бумага листочков на доске задач — общая для всех палитр.
        'note-yellow': 'rgb(var(--note-yellow) / <alpha-value>)',
        'note-pink': 'rgb(var(--note-pink) / <alpha-value>)',
        'note-mint': 'rgb(var(--note-mint) / <alpha-value>)',
        'note-sky': 'rgb(var(--note-sky) / <alpha-value>)',
        'note-peach': 'rgb(var(--note-peach) / <alpha-value>)',
        'note-plain': 'rgb(var(--note-plain) / <alpha-value>)',
        // Зал: мопс, его маска, доска в подвале и зеленца, когда ему плохо.
        pug: 'rgb(var(--pug) / <alpha-value>)',
        'pug-mask': 'rgb(var(--pug-mask) / <alpha-value>)',
        chalkboard: 'rgb(var(--chalkboard) / <alpha-value>)',
        queasy: 'rgb(var(--queasy) / <alpha-value>)',
        // Красная кнопка сканера в питании — луч кассы, не реактор.
        laser: 'rgb(var(--laser) / <alpha-value>)',
        // Кино: бархат занавеса на свету и в складке, золото шнура.
        curtain: 'rgb(var(--curtain) / <alpha-value>)',
        'curtain-deep': 'rgb(var(--curtain-deep) / <alpha-value>)',
        'curtain-gold': 'rgb(var(--curtain-gold) / <alpha-value>)',
        // Новогодняя неделя: снежинки, ёлка, лампочки гирлянды.
        flake: 'rgb(var(--flake) / <alpha-value>)',
        fir: 'rgb(var(--fir) / <alpha-value>)',
        'bulb-red': 'rgb(var(--bulb-red) / <alpha-value>)',
        'bulb-gold': 'rgb(var(--bulb-gold) / <alpha-value>)',
        'bulb-green': 'rgb(var(--bulb-green) / <alpha-value>)',
        'bulb-blue': 'rgb(var(--bulb-blue) / <alpha-value>)',
        // Derived, never hand-typed at call sites.
        'ink-muted': 'rgb(var(--ink) / 0.62)',
        'ink-faint': 'rgb(var(--ink) / 0.34)',
        hairline: 'rgb(var(--ink) / 0.08)',
        // The outline every block is drawn with. Carried at 2px, so it is the
        // separation between blocks rather than a hairline decorating them.
        rule: 'rgb(var(--ink) / 0.26)',
        // Half-strength, for divisions *inside* a block — panel headers, the
        // rule under the profile. Keeping these lighter is what stops the 2px
        // outline from reading as noise.
        'rule-soft': 'rgb(var(--ink) / 0.13)'
      },
      fontFamily: {
        // Manrope everywhere. `display` is kept as an alias so no call site has
        // to change to prove there is only one family in the system.
        sans: ['var(--font-sans)', 'Manrope', 'system-ui', 'sans-serif'],
        display: ['var(--font-sans)', 'Manrope', 'system-ui', 'sans-serif']
      },
      letterSpacing: {
        label: '0.12em',
        wordmark: '0.26em'
      },
      fontSize: {
        // The greeting is the only thing allowed to run this large.
        greeting: ['clamp(1.75rem, 5vw, 4rem)', { lineHeight: '1.06', letterSpacing: '-0.03em' }],
        // Labels sat at 10px, which is a caption size, not a heading size. At
        // 12px they are still quiet but no longer something you have to lean in
        // for — and the tracking does the "label" work anyway.
        label: ['0.75rem', { lineHeight: '1', letterSpacing: '0.12em' }],
        stat: ['clamp(1.5rem, 2.6vw, 2.25rem)', { lineHeight: '1', letterSpacing: '-0.02em' }]
      },
      width: {
        // Panel widths live here so the shell and the panels cannot drift apart.
        sidebar: '17rem',
        'sidebar-lg': '20rem',
        chat: '21rem'
      },
      borderRadius: {
        // Softened in v0.6. Blocks are still blocks — this is a 14px round on a
        // 2px outline, not a pill — but the sharp corner was the last piece of
        // the old severe look, and it fought the round objects on the page (the
        // reactor, the dog).
        //
        //   block  the bento cards and panels
        //   DEFAULT / sm  controls inside a block: inputs, buttons, chips
        block: '14px',
        DEFAULT: '8px',
        sm: '6px'
      },
      boxShadow: {
        // Nothing casts a shadow. Kept as an explicit token so a call site that
        // reaches for `shadow-block` gets flatness rather than a Tailwind grey.
        block: 'none',
        none: 'none'
      },
      transitionTimingFunction: {
        // One easing for every panel and hover in the system.
        drape: 'cubic-bezier(0.22, 1, 0.36, 1)'
      },
      transitionDuration: {
        drape: '420ms',
        // Отклик кнопки: быстрее шторы, иначе нажатие кажется незасчитанным.
        180: '180ms'
      },
      keyframes: {
        'wisp-drift': {
          '0%, 100%': { transform: 'translateY(0) rotate(0deg)' },
          '50%': { transform: 'translateY(-3px) rotate(-4deg)' }
        },
        'rise-in': {
          from: { opacity: '0', transform: 'translateY(10px)' },
          to: { opacity: '1', transform: 'translateY(0)' }
        },
        // The reactor's idle breath. Scale only — the opacity swing rides on
        // the proximity value, and stacking the two would double-dip.
        breathe: {
          '0%, 100%': { transform: 'scale(0.94)' },
          '50%': { transform: 'scale(1.06)' }
        },
        // The ray layer turns, slowly enough that you never catch it moving —
        // you only notice the glow is never quite the same shape twice.
        'sun-turn': {
          from: { transform: 'rotate(0deg)' },
          to: { transform: 'rotate(360deg)' }
        },
        // The dog gathering himself before he speaks. Each dot spends most of
        // the cycle down and dim and only briefly comes up, so what travels
        // along the row is a highlight rather than a wave — three dots bobbing
        // in unison would just be a pulse with extra steps.
        'dot-hop': {
          '0%, 70%, 100%': { transform: 'translateY(0)', opacity: '0.3' },
          '35%': { transform: 'translateY(-4px)', opacity: '0.85' }
        },
        // Панель, которая выпрыгивает из кнопки: чуть меньше, чуть выше и
        // прозрачная — за 220 мс на месте. Дольше делает её дверью, короче
        // превращает в мигание.
        'pop-in': {
          from: { opacity: '0', transform: 'translateY(-6px) scale(0.97)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' }
        },
        // Колонка с расписанным путём приезжает сбоку — оттуда, куда на неё и
        // смотрят, нажав поездку слева.
        'slide-in': {
          from: { opacity: '0', transform: 'translateX(12px)' },
          to: { opacity: '1', transform: 'translateX(0)' }
        },
        // On and off, never in between: a caret that fades is a caret that looks
        // like it is being animated. This one looks like a cursor.
        'caret-blink': {
          '0%, 45%': { opacity: '1' },
          '55%, 100%': { opacity: '0' }
        },
        // Мопс в зале моргает: раз в пять секунд, быстро. Веко растёт сверху вниз.
        'pug-blink': {
          '0%, 93%, 100%': { transform: 'scaleY(0)' },
          '96.5%': { transform: 'scaleY(1)' }
        },
        // «z» над невыспавшимся мопсом: всплывает и тает.
        'pug-z': {
          '0%': { opacity: '0', transform: 'translate(0, 4px)' },
          '30%': { opacity: '1' },
          '100%': { opacity: '0', transform: 'translate(6px, -12px)' }
        },
        // Подвал: лампочка качается на проводе, пыль плавает в свете, свет
        // иногда мигает, за окном проходят ботинки. Всё медленное: подвал, а
        // не дискотека.
        'gym-swing': {
          '0%, 100%': { transform: 'rotate(-2.4deg)' },
          '50%': { transform: 'rotate(2.4deg)' }
        },
        'gym-flicker': {
          '0%, 86%, 100%': { opacity: '1' },
          '88%': { opacity: '0.55' },
          '90%': { opacity: '1' },
          '92%': { opacity: '0.7' }
        },
        'gym-mote': {
          '0%': { opacity: '0', transform: 'translate(0, 0)' },
          '25%': { opacity: '0.7' },
          '100%': { opacity: '0', transform: 'translate(16px, -46px)' }
        },
        'gym-walk': {
          '0%': { transform: 'translateX(0)' },
          '30%': { transform: 'translateX(300px)' },
          '100%': { transform: 'translateX(300px)' }
        },
        // Слюна у переспавшего тянется и подбирается.
        'pug-drip': {
          '0%, 100%': { transform: 'scaleY(1)' },
          '50%': { transform: 'scaleY(1.45)' }
        },
        // Кнопка кладовки горит: кольцо расходится и тает — рамкой, не тенью.
        'pantry-glow': {
          '0%': { transform: 'scale(1)', opacity: '0.6' },
          '100%': { transform: 'scale(1.6)', opacity: '0' }
        },
        // Искры вокруг божества мерцают по очереди.
        'pantry-spark': {
          '0%, 100%': { transform: 'scale(0.3) rotate(0deg)', opacity: '0' },
          '50%': { transform: 'scale(1) rotate(45deg)', opacity: '1' }
        },
        // Недавнее в режиме правки покачивается, как иконки айфона.
        'chip-wiggle': {
          '0%, 100%': { transform: 'rotate(-1.5deg)' },
          '50%': { transform: 'rotate(1.5deg)' }
        },
        // Схемы подключений: по стрелкам бегут точки, значки вспыхивают по очереди.
        'flow-dash': {
          to: { strokeDashoffset: '-12' }
        },
        'step-pulse': {
          '0%': { transform: 'scale(1)', opacity: '0.6' },
          '60%, 100%': { transform: 'scale(1.45)', opacity: '0' }
        },
        // Луч кассы в прицеле сканера ходит вверх-вниз.
        'pantry-laser': {
          '0%, 100%': { transform: 'translateY(-2.4rem)' },
          '50%': { transform: 'translateY(2.4rem)' }
        }
      },
      animation: {
        'wisp-drift': 'wisp-drift 6s ease-in-out infinite',
        'rise-in': 'rise-in 0.5s cubic-bezier(0.22, 1, 0.36, 1) both',
        breathe: 'breathe 3.6s cubic-bezier(0.45, 0, 0.55, 1) infinite',
        'sun-turn': 'sun-turn 48s linear infinite',
        'dot-hop': 'dot-hop 1.15s cubic-bezier(0.45, 0, 0.55, 1) infinite',
        'caret-blink': 'caret-blink 1.05s steps(1, end) infinite',
        'pop-in': 'pop-in 0.22s cubic-bezier(0.22, 1, 0.36, 1) both',
        'slide-in': 'slide-in 0.34s cubic-bezier(0.22, 1, 0.36, 1) both',
        'pug-blink': 'pug-blink 5.2s linear infinite',
        'pug-z': 'pug-z 2.4s ease-out infinite',
        'pug-drip': 'pug-drip 2.8s ease-in-out infinite',
        'gym-swing': 'gym-swing 5.5s ease-in-out infinite',
        'gym-flicker': 'gym-flicker 9s linear infinite',
        'gym-mote': 'gym-mote 12s ease-in-out infinite',
        'gym-walk': 'gym-walk 19s linear infinite',
        'pantry-glow': 'pantry-glow 2.2s cubic-bezier(0.22, 1, 0.36, 1) infinite',
        'pantry-spark': 'pantry-spark 2.4s ease-in-out infinite',
        'pantry-laser': 'pantry-laser 1.8s ease-in-out infinite',
        'chip-wiggle': 'chip-wiggle 0.3s ease-in-out infinite',
        'flow-dash': 'flow-dash 0.9s linear infinite',
        'step-pulse': 'step-pulse 2.7s ease-out infinite'
      }
    }
  },
  plugins: []
};

export default config;
