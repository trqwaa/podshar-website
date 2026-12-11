import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

/**
 * The linter.
 *
 * There was a `lint` script here long before there was a linter: `next lint`
 * with nothing installed behind it, which does not fail — it stops and asks a
 * question, so in any script or agent it simply hangs. Worse than nothing,
 * because it reads as a check that passes.
 *
 * `next lint` is gone in Next 16, so this is ESLint called directly. Until 16
 * `eslint-config-next` shipped the old config format and `FlatCompat` wrapped
 * it; from 16 it ships flat configs of its own, and the wrapper chokes on them
 * ("Converting circular structure to JSON"), so they are spread in as they are.
 */

const config = [
  {
    // Generated, vendored or built — nothing here was written by a person, and
    // a linter's opinion of it cannot be acted on.
    ignores: [
      '.next/**',
      'node_modules/**',
      'next-env.d.ts',
      'src/generated/**',
      'prisma/generated/**'
    ]
  },

  ...nextVitals,
  ...nextTs,

  {
    rules: {
      /**
       * An unused variable is usually a leftover, but an unused *argument* is
       * often the shape of a signature someone else defined — the `_prev` that
       * every server action here takes and none of them read. Underscore means
       * "deliberately ignored", which is the convention this codebase already
       * follows.
       */
      /**
       * Next 16 brought eslint-plugin-react-hooks 7, and with it five rules
       * written for the React Compiler. The site does not use the compiler,
       * and the code they flag ran fine for months: 54 hits in ~30 files,
       * mostly `setState` inside an effect and `Date.now()` during render.
       * Warnings, so the upgrade stays an upgrade and not a rewrite of half
       * the components. Turning them back into errors is its own job, file
       * by file, with the browser open.
       */
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/error-boundaries': 'warn',

      /**
       * framer-motion грузится частями (`components/MotionProvider.tsx`, 1.60):
       * компоненты берут `m as motion`, а возможности догружаются отдельно.
       * Настоящий `motion` под `LazyMotion` тоже работает, но тащит всё
       * обратно в каждую страницу — поэтому ошибка, а не совет.
       */
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'framer-motion',
              importNames: ['motion'],
              message: "Бери `m as motion` из 'framer-motion': возможности догружает LazyMotion в MotionProvider.tsx."
            }
          ]
        }
      ],

      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrors: 'none'
        }
      ]
    }
  }
];

export default config;
