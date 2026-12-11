'use client';

import { useTranslations } from 'next-intl';

/**
 * Скелет страницы, пока сервер её рисует (`loading.tsx`, 1.60).
 *
 * До него ни в одном разделе не было `loading.tsx`: нажал ссылку в шторке — и
 * экран стоит, пока сервер не дорисует страницу целиком. Next 16 подгружает
 * скелет заранее вместе со ссылкой, так что переход начинается в момент
 * нажатия, а страница встаёт на его место, когда готова.
 *
 * Обёртка — та же сетка, что у страниц (`grid … gap-3 p-3 sm:gap-4 sm:p-4`),
 * чтобы карточки встали туда, где был скелет, а не прыгнули. Появляется он с
 * задержкой в 150 мс (`animate-fade-in-late`): быстрый переход проходит без
 * вспышки серых плашек.
 *
 * Слова — только для скринридера. Пространство имён пропом: внутри зала свой
 * провайдер (`GYM`), и строк шторки там нет, поэтому ключ `loading` лежит и в
 * `nav`, и в `gym`.
 */
export function PageSkeleton({ ns }: { ns: 'nav' | 'gym' }) {
  const t = useTranslations(ns);
  return (
    <div role="status" className="grid grid-cols-1 content-start gap-3 p-3 sm:gap-4 sm:p-4">
      <span className="sr-only">{t('loading')}</span>
      <div aria-hidden="true" className="grid animate-fade-in-late grid-cols-1 gap-3 sm:gap-4">
        <div className="block-card flex items-center gap-4 p-4 sm:p-6">
          <span className="h-14 w-14 shrink-0 animate-pulse rounded-full bg-sunk" />
          <span className="flex flex-1 flex-col gap-2">
            <span className="h-3 w-20 animate-pulse rounded-sm bg-sunk" />
            <span className="h-5 w-36 animate-pulse rounded-sm bg-sunk" />
          </span>
        </div>
        <div className="block-card flex flex-col gap-4 p-4 sm:p-6">
          <span className="h-3 w-24 animate-pulse rounded-sm bg-sunk" />
          <span className="h-40 animate-pulse rounded-block bg-sunk" />
          <span className="h-10 animate-pulse rounded-sm bg-sunk" />
          <span className="h-10 animate-pulse rounded-sm bg-sunk" />
        </div>
      </div>
    </div>
  );
}
