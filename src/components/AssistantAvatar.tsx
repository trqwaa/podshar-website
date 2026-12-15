'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { usePathname } from '@/i18n/routing';
import { PodsharMark } from './PodsharMark';

// The gym's drawn pug ships only to the gym: the dog sits in every page's
// shell, and importing the drawing outright put its 5 kB on the home page,
// the calendar and the rest, which only ever show the photo. Gym pages load
// the same chunk for their own header, so there it costs nothing extra.
// Client-only: rendered on the server through the loader, the drawing's
// `useId` came out one level deeper on hydration, and the clip-path ids no
// longer matched. The empty circle under it is the same either way.
const PugAvatar = dynamic(() => import('./gym/PugAvatar').then((m) => m.PugAvatar), { ssr: false });

/**
 * Podshar's face: the pug in a hood.
 *
 * Deliberately a plain `<img>` rather than `next/image`. The file is one small
 * fixed-size asset rendered at 28–56px, so the optimiser has nothing to win,
 * and `onError` — the whole point here — is straightforward on a raw element.
 *
 * If the file is missing or fails to decode, the component falls back to the
 * stroke mark, so a bad deploy loses the joke rather than the interface.
 *
 * The source file is already cropped square and tight on the head (see
 * public/assets/README.md), so `object-center` is correct here — an offset
 * anchor would now push the face off its own circle.
 */
/**
 * Лицо мопса-киношника в кино. Отдельный файл, чтобы заменить картинку, не
 * трогая код: положи фото в `public/assets/podshar-cinema.webp` (квадрат
 * 256 × 256, лицо по центру — как у основного, см. `public/assets/README.md`).
 * Пока там тот же мопс в капюшоне. Не загрузился — основной.
 */
const CINEMA_AVATAR = '/assets/podshar-cinema.webp';
const AVATAR = '/assets/podshar-avatar.webp';

export function AssistantAvatar({ className = 'h-11 w-11' }: { className?: string }) {
  const t = useTranslations('assistant');
  // Какие файлы не загрузились: уход со страницы кино не должен прятать основной.
  const [broken, setBroken] = useState<string[]>([]);
  // В зале мопс снимает капюшон: качок в майке (`gym/PugFace`). Рисунок, а не
  // файл, — ему нечему не загрузиться.
  const path = usePathname();
  const inGym = path.startsWith('/gym');
  // В кино — свой файл, а если его нет, основной: сначала пробуем киношника.
  const sources = path.startsWith('/cinema') ? [CINEMA_AVATAR, AVATAR] : [AVATAR];
  const src = sources.find((s) => !broken.includes(s));

  if (inGym) {
    return (
      <span className={`grid shrink-0 place-items-center overflow-hidden rounded-full border-2 border-rule bg-sunk ${className}`}>
        <PugAvatar className="h-full w-full translate-y-[6%] scale-110" title={t('avatarAlt')} />
      </span>
    );
  }

  return (
    <span
      className={`grid shrink-0 place-items-center overflow-hidden rounded-full border-2 border-rule bg-sunk text-ink ${className}`}
    >
      {!src ? (
        <PodsharMark className="h-[60%] w-[60%]" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={src}
          src={src}
          alt={t('avatarAlt')}
          width={112}
          height={112}
          // `onError` alone is not enough. The element is server-rendered, so a
          // missing file usually errors before React hydrates and that event is
          // simply lost — leaving the browser's broken-image glyph on screen.
          // The ref runs on mount and catches the load that already failed:
          // `complete` with a zero intrinsic width is exactly that state.
          ref={(el) => {
            if (el?.complete && el.naturalWidth === 0 && src) setBroken((b) => (b.includes(src) ? b : [...b, src]));
          }}
          onError={() => src && setBroken((b) => (b.includes(src) ? b : [...b, src]))}
          // An <img> is natively draggable. Left on, a press-and-move over the
          // launcher starts the browser's own image drag-and-drop, which takes
          // the pointer capture and cancels every pointermove after the first —
          // so the launcher simply refuses to move. This is that fix.
          draggable={false}
          className="h-full w-full select-none object-cover object-center"
        />
      )}
    </span>
  );
}
