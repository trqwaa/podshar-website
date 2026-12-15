/**
 * Имена кук и меток кино — отдельно от компонентов: константа из
 * `'use client'`-модуля приезжает в серверный компонент ссылкой, а не строкой.
 */

/** Занавес уже открывался в этот заход: сессионная кука, без срока. */
export const CURTAIN_COOKIE = 'podshar_curtain';

/** Вкладки кино слева направо. Открывается на средней. */
export const CINEMA_TABS = ['profile', 'feed', 'import'] as const;
export type CinemaTab = (typeof CINEMA_TABS)[number];
