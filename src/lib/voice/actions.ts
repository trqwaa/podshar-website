'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { prisma } from '@/lib/db';
import { readSession } from '@/lib/auth/session';
import { voiceKey } from './pref';

/** Переключатель в настройках. Человек — из сессии: чужую настройку не поменять. */
export async function saveVoiceSend(input: unknown): Promise<{ ok?: true; error?: string }> {
  const session = await readSession();
  if (!session) return { error: 'signedOut' };
  const parsed = z.object({ send: z.boolean() }).safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const key = voiceKey(session.userId);
  const label = parsed.data.send ? 'send' : 'text';
  await prisma.countdown.upsert({ where: { key }, update: { label, targetAt: new Date() }, create: { key, label, targetAt: new Date() } });
  revalidatePath('/[locale]', 'layout');
  return { ok: true };
}
