'use client';

import { createContext, useContext } from 'react';

/**
 * Настройка голосового ввода на весь сайт (`lib/voice/pref.ts`): отпустил
 * микрофон — отправить сразу или только вписать текстом. Читает её сервер в
 * `(app)/layout.tsx`, сюда она приезжает пропом — и мопс в шторке, и поле
 * «что съел?» в зале берут одно и то же значение без своего запроса.
 */
const VoiceSend = createContext(false);

export function VoiceProvider({ send, children }: { send: boolean; children: React.ReactNode }) {
  return <VoiceSend.Provider value={send}>{children}</VoiceSend.Provider>;
}

export const useVoiceSend = () => useContext(VoiceSend);
