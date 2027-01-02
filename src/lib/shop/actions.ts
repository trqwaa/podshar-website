'use server';

import { readSession } from '@/lib/auth/session';
import * as write from './write';
import type { ShopResult } from './write';

/** Кнопки магазина. Каждый экспорт — открытый POST: человек только из сессии. */
async function me(work: (userId: string) => Promise<ShopResult>): Promise<ShopResult> {
  const session = await readSession();
  return session ? work(session.userId) : { error: 'signedOut' };
}

export const takeTheme = async (theme: string) => me((id) => write.takeThemeFor(id, theme));
export const takeToggle = async () => me((id) => write.takeToggleFor(id));
export const wearTheme = async (theme: string) => me((id) => write.wearThemeFor(id, theme));
export const setLight = async (light: string) => me((id) => write.setLightFor(id, light));
