/**
 * Один раз после выкатки бота (1.70): сказать телеграму, куда слать
 * сообщения, и показать команды в меню бота на четырёх языках.
 *
 *   TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... node scripts/telegram-setup.mjs
 *
 * Те же значения, что на Vercel. Адрес — канонический домен, не vercel.app.
 * Токен в вывод не попадает.
 */
const token = process.env.TELEGRAM_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
if (!token || !secret) {
  console.error('нужны TELEGRAM_BOT_TOKEN и TELEGRAM_WEBHOOK_SECRET');
  process.exit(1);
}
if (!/^[A-Za-z0-9_-]{16,256}$/.test(secret)) {
  console.error('секрет: 16–256 символов, только A-Z a-z 0-9 _ -');
  process.exit(1);
}
const url = process.env.TELEGRAM_WEBHOOK_URL ?? 'https://www.podshar.ch/api/telegram';

async function call(method, body) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  console.log(method, data.ok ? 'ok' : `не вышло: ${data.description}`);
  return data;
}

await call('setWebhook', { url, secret_token: secret, allowed_updates: ['message'], drop_pending_updates: true });

const COMMANDS = {
  ru: [['photo', 'ответом на фото — забрать в галерею'], ['games', 'кто сегодня во что катал'], ['slang', 'новые слова из чата'], ['here', 'считать слова в этой группе'], ['help', 'что я умею']],
  uk: [['photo', 'відповіддю на фото — забрати в галерею'], ['games', 'хто сьогодні у що грав'], ['slang', 'нові слова з чату'], ['here', 'рахувати слова в цій групі'], ['help', 'що я вмію']],
  en: [['photo', 'reply to a photo to save it to the gallery'], ['games', 'who played what today'], ['slang', 'new words from the chat'], ['here', 'count words in this group'], ['help', 'what i do']],
  de: [['photo', 'auf ein foto antworten, ab in die galerie'], ['games', 'wer heute was gespielt hat'], ['slang', 'neue wörter aus dem chat'], ['here', 'wörter in dieser gruppe zählen'], ['help', 'was ich kann']]
};
for (const [lang, list] of Object.entries(COMMANDS)) {
  const commands = list.map(([command, description]) => ({ command, description }));
  await call('setMyCommands', { commands, ...(lang === 'ru' ? {} : { language_code: lang }) });
}

const info = await call('getWebhookInfo', {});
console.log('вебхук:', info.result?.url, '· ждут:', info.result?.pending_update_count, info.result?.last_error_message ?? '');
