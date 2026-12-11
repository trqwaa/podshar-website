import type { EventIconKey } from '@/lib/calendar/icons';

/**
 * Рисунки значков событий.
 *
 * Те же правила, что у `components/Icons.tsx`: сетка 16×16, одна линия в
 * 1.5, цвет от текста рядом (`currentColor`), без заливок и теней. Значок
 * никогда не единственный носитель смысла — рядом всегда название события,
 * поэтому `aria-hidden`.
 *
 * Без `'use client'` и без хуков: рисуется и в серверных компонентах
 * (карточка события на поездах), и в клиентских (календарь).
 */
const PATHS: Record<EventIconKey, React.ReactNode> = {
  // Хлопушка: корпус и косая планка с полосками.
  cinema: (
    <>
      <rect x="2" y="6.5" width="12" height="7" rx="1.2" />
      <path d="m2.2 6.4-.4-1.8 10.8-2.6.4 1.8zM5.4 5.6l-.9-1.9M9 4.7l-.9-1.9" />
    </>
  ),
  gym: <path d="M5.2 8h5.6M3.6 5.2v5.6M5.2 4.4v7.2M12.4 5.2v5.6M10.8 4.4v7.2M1.8 8h1.8M12.4 8h1.8" />,
  // Скалодром: стена и зацепы.
  climbing: (
    <>
      <path d="M3 14.2V2h10v12.2" />
      <circle cx="6" cy="4.6" r="0.9" />
      <circle cx="10" cy="6.8" r="1.1" />
      <circle cx="5.6" cy="9.4" r="1" />
      <circle cx="9.6" cy="11.8" r="0.9" />
    </>
  ),
  burger: (
    <>
      <path d="M2.6 7.2a5.4 4.2 0 0 1 10.8 0z" />
      <path d="M2 9.6h12M2.8 11.8h10.4l-.6 1.7H3.4z" />
    </>
  ),
  // Картошка в пакете — мак.
  fries: <path d="M3.5 7.5h9l-1.3 6h-6.4zM5 7.5 4.5 3M7 7.5V2.4M9 7.5l.3-4.6M11 7.5l.7-3.6" />,
  // Шаурма на вертеле.
  kebab: <path d="M8 1.4v13.2M5.4 3.8h5.2l-.9 7.4H6.3zM5.8 6.2h4.4M6.1 8.6h3.8M6.4 14.6h3.2" />,
  pizza: (
    <>
      <path d="M2.4 4.4Q8 1.4 13.6 4.4L8 14.6z" />
      <path d="M3.4 6.2Q8 4 12.6 6.2" />
      <circle cx="7" cy="8" r="0.7" />
      <circle cx="9.2" cy="10" r="0.7" />
    </>
  ),
  coffee: <path d="M3 6h8v4a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zM11 7h.8a1.5 1.5 0 0 1 0 3H11M6 2.4v1.8M8.6 2.4v1.8" />,
  music: (
    <>
      <path d="M6 12.5V3.6l7-1.6v9" />
      <circle cx="4.5" cy="12.5" r="1.5" />
      <circle cx="11.5" cy="11" r="1.5" />
    </>
  ),
  // Торт со свечкой — днюха.
  cake: <path d="M3 8.5h10v5H3zM3 10.8c1.3 1 2.7 1 4 0s2.7-1 4 0c.8.6 1.5.7 2 .5M8 8.5V6.2M8 3.6v.4" />,
  ball: (
    <>
      <circle cx="8" cy="8" r="5.8" />
      <path d="M2.4 6.6c3 1.2 8.2 1.2 11.2 0M8 2.2c-2 3.5-2 8 0 11.6M8 2.2c2 3.5 2 8 0 11.6" />
    </>
  ),
  games: (
    <path d="M4.8 4.6h6.4a3 3 0 0 1 2.9 2.3l.7 3.3a1.6 1.6 0 0 1-2.7 1.4L10.6 10H5.4l-1.5 1.6a1.6 1.6 0 0 1-2.7-1.4l.7-3.3a3 3 0 0 1 2.9-2.3ZM5.4 6.6v2M4.4 7.6h2" />
  ),
  study: (
    <path d="M2.5 3.5h4A1.5 1.5 0 0 1 8 5v8.5A1.5 1.5 0 0 0 6.5 12h-4zM13.5 3.5h-4A1.5 1.5 0 0 0 8 5v8.5A1.5 1.5 0 0 1 9.5 12h4z" />
  ),
  // Морда поезда — поездка.
  trip: (
    <>
      <rect x="4" y="2" width="8" height="9.5" rx="2" />
      <path d="M4 7h8M6 13.8l-1-2.3M10 13.8l1-2.3M6.2 9.2h.01M9.8 9.2h.01" />
    </>
  )
};

export function EventIcon({ name, className = 'h-4 w-4' }: { name: EventIconKey; className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={`${className} shrink-0`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}
