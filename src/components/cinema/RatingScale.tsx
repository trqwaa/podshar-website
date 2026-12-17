'use client';

import { useRef } from 'react';
import { useTranslations } from 'next-intl';

/**
 * Шкала оценки 1–10 — одна на весь раздел: окно оценки берёт её отсюда.
 *
 * Не звёзды: NellleT не хочет банальных звёзд, а свой знак «из подшара» ещё
 * не выбран. Пока — десять шагов с цифрами, залитых до выбранного. Знак
 * шага — `StepMark`: заменить символ — значит поменять только его, а
 * поведение (наведение, палец по шкале, стрелки, выбор) остаётся.
 *
 * Палец можно вести по шкале: мопс над ней следит за тем шагом, что под
 * пальцем, а оценка ставится там, где палец отпустили. Мышь — наведение и
 * клик, клавиатура — стрелки и Enter (цифры 1–9 и 0 ловит само окно).
 */

export const STEPS = Array.from({ length: 10 }, (_, k) => k + 1);

/** Сам знак шага. Свой символ «из подшара» — сюда, вместо цифры. */
function StepMark({ n }: { n: number }) {
  return <span className="text-base font-bold tabular-nums sm:text-lg">{n}</span>;
}

export function RatingScale({
  value,
  current = value,
  preview,
  disabled = false,
  frozen = false,
  onPreview,
  onPick
}: {
  /** Что стоит сейчас (у сериала может быть дробным — среднее по сезонам). */
  value: number | null;
  /** Что уже записано — точка под шагом; выбранное, но не поставленное, её не двигает. */
  current?: number | null;
  /** Шаг под мышью или пальцем. */
  preview: number | null;
  /** Пока окно ждёт ответа сервера — шкала бледная. */
  disabled?: boolean;
  /** Оценку уже выбрали, мопс держит гримасу: шкала не тускнеет, но и не трогается. */
  frozen?: boolean;
  onPreview: (n: number | null) => void;
  onPick: (n: number) => void;
}) {
  const t = useTranslations('cinema.rate');
  const pressed = useRef(false);
  const locked = disabled || frozen;
  const shown = preview ?? (value !== null ? Math.round(value) : null);
  const stepAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-step]');
    const n = Number(el?.dataset.step);
    return Number.isInteger(n) && n >= 1 && n <= 10 ? n : null;
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div
        role="radiogroup"
        aria-label={t('scaleLabel')}
        data-no-swipe=""
        className="flex touch-none select-none gap-1 sm:gap-1.5"
        onPointerDown={(e) => {
          if (locked) return;
          pressed.current = true;
          onPreview(stepAt(e.clientX, e.clientY));
        }}
        onPointerMove={(e) => {
          if (locked) return;
          // Мышь без нажатия — наведение; палец или нажатая мышь — ведут по шкале.
          if (e.pointerType === 'mouse' && !pressed.current) onPreview(stepAt(e.clientX, e.clientY));
          else if (pressed.current) onPreview(stepAt(e.clientX, e.clientY));
        }}
        onPointerUp={(e) => {
          if (locked || !pressed.current) return;
          pressed.current = false;
          const n = stepAt(e.clientX, e.clientY);
          if (n) onPick(n);
          else onPreview(null);
        }}
        onPointerCancel={() => {
          pressed.current = false;
          onPreview(null);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse' && !pressed.current) onPreview(null);
        }}
      >
        {STEPS.map((n) => {
          const filled = shown !== null && n <= shown;
          const exact = current !== null && Math.round(current) === n;
          const focusable = value !== null ? Math.round(value) === n : n === 1;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={value !== null && Math.round(value) === n}
              aria-label={t('label', { n })}
              data-step={n}
              disabled={disabled}
              tabIndex={focusable ? 0 : -1}
              onClick={(e) => {
                // Указатель ставит оценку на отпускании (выше); здесь — только клавиатура.
                if (e.detail === 0 && !locked) onPick(n);
              }}
              onFocus={() => onPreview(n)}
              onBlur={() => onPreview(null)}
              onKeyDown={(e) => {
                const step = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
                if (!step) return;
                e.preventDefault();
                const next = Math.min(10, Math.max(1, n + step));
                e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-step="${next}"]`)?.focus();
              }}
              className={`ps-press relative flex h-12 min-w-0 flex-1 items-center justify-center rounded-[10px] transition-colors duration-150 disabled:opacity-40 sm:h-14 ${
                filled ? 'bg-ink text-surface' : 'bg-sunk text-ink hover:bg-rule-soft'
              }`}
            >
              <StepMark n={n} />
              {exact ? <span aria-hidden="true" className={`absolute bottom-1 h-1 w-1 rounded-full ${filled ? 'bg-surface' : 'bg-ink'}`} /> : null}
            </button>
          );
        })}
      </div>
      <div aria-hidden="true" className="flex justify-between px-0.5 text-xs font-semibold lowercase text-ink-faint">
        <span>{t('low')}</span>
        <span>{t('high')}</span>
      </div>
    </div>
  );
}
