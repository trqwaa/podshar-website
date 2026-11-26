import { prisma } from '@/lib/db';

/**
 * Голосовой ввод: отпустил микрофон — сразу отправить или только вписать
 * текстом, чтобы поправить. Настройка аккаунта, а не браузера: один и тот же
 * человек говорит в телефон и в ноутбук, и переключатель, который есть на
 * одном и пропал на другом, перестают трогать. Без миграции — в `countdowns`,
 * `voice:<id>`, в `label` — `send` или `text`. Удаляя человека, убери и её.
 * По умолчанию — текстом: распознавание ошибается, и первым делом стоит
 * увидеть, что оно услышало.
 */
export const voiceKey = (userId: string) => `voice:${userId}`;

export async function voiceSendOf(userId: string): Promise<boolean> {
  const row = await prisma.countdown.findUnique({ where: { key: voiceKey(userId) }, select: { label: true } });
  return row?.label === 'send';
}
