'use client';

import dynamic from 'next/dynamic';

/**
 * Окна раздела — отдельными кусками, по первому нажатию. Окно оценки тянет
 * за собой голову мопса из зала и его кадры, окно фильма — своё; со страницей
 * кино их везти незачем: открывают их не на каждом заходе. Импортировать окна
 * отсюда, а не из их файлов — иначе они снова поедут в общий кусок.
 */
export const RateDialog = dynamic(() => import('./RateDialog').then((m) => m.RateDialog), { ssr: false });
export const TitleDialog = dynamic(() => import('./TitleDialog').then((m) => m.TitleDialog), { ssr: false });
