'use client';

import type { ComponentType } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useTranslations } from 'next-intl';

import { AppleIcon, MoonIcon, SunIcon, SunriseIcon } from './icons';

export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type Meal = (typeof MEALS)[number];

/** Значок приёма — один на весь зал: в переключателе и у заголовков дневника. */
export const MEAL_ICON: Record<Meal, ComponentType<{ className?: string }>> = {
  breakfast: SunriseIcon,
  lunch: SunIcon,
  dinner: MoonIcon,
  snack: AppleIcon
};

/**
 * Приём пищи — переключателем, выбранный подсвечен плашкой, которая переезжает.
 * Плашка своя у каждого переключателя (`layout`): у «что съел?» и у кладовки
 * общая перелетала бы из одного в другой.
 *
 * Значки везде, слово — только у выбранного (второй проход значками, как цели
 * в 1.56): четыре слова в ряд на телефоне читались строкой текста. Выбранный
 * берёт ширину по слову, значки делят остаток: в четверти ряда немецкое
 * «mittagessen» обрезалось до «mitt…». С планшета и шире места под слова
 * хватает всем четырём, и ряд из одних значков смотрелся пустым — там слова
 * у всех, четверти ровные. Имя
 * приёма у невыбранных — в `aria-label` и подсказке при наведении.
 */
export function MealSwitch({ meal, onPick, layout = 'food-meal' }: { meal: Meal; onPick: (meal: Meal) => void; layout?: string }) {
  const t = useTranslations('gym');
  const still = useReducedMotion();
  return (
    <div role="radiogroup" aria-label={t('food.mealPick')} className="flex gap-1 rounded-full bg-sunk p-1">
      {MEALS.map((m) => {
        const Icon = MEAL_ICON[m];
        const on = meal === m;
        return (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={on}
          aria-label={t(`food.meals.${m}`)}
          title={t(`food.meals.${m}`)}
          onClick={() => onPick(m)}
          className={`relative rounded-full py-2 text-[0.8rem] font-semibold lowercase sm:text-sm ${on ? 'flex-none px-3' : 'min-w-0 flex-1 basis-0 px-1'} sm:min-w-0 sm:flex-1 sm:basis-0 sm:px-1`}
        >
          {on ? (
            <motion.span
              layoutId={layout}
              className="absolute inset-0 rounded-full bg-ink"
              transition={still ? { duration: 0 } : { type: 'spring', stiffness: 500, damping: 38 }}
            />
          ) : null}
          <span className={`relative flex items-center justify-center gap-1 transition-colors ${on ? 'text-surface' : 'text-ink-muted'}`}>
            <Icon className="h-4 w-4 shrink-0" />
            <span className={`whitespace-nowrap ${on ? '' : 'hidden sm:inline'}`} aria-hidden>
              {t(`food.meals.${m}`)}
            </span>
          </span>
        </button>
        );
      })}
    </div>
  );
}
