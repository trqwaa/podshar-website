import 'server-only';

import { HB_STOP, searchStations } from '@/lib/sbb';
import type { Station } from '@/lib/types';

/**
 * Станция по слову из разговора с мопсом.
 *
 * На странице станцию выбирают из списка, а угадывать нельзя: поле, бравшее
 * первое совпадение, однажды месяцами показывало чужие поезда. У мопса списка
 * нет, есть слово — «oerlikon», «домой», «к борису». Поэтому правило то же,
 * только сказано словами: берём станцию, **только если она одна подходит**,
 * и всегда называем взятую. Подходят несколько — инструмент отдаёт их
 * списком, и мопс переспрашивает.
 *
 * «Подходит» — это вокзал без запятой в имени, который равен слову или
 * кончается/начинается им: «oerlikon» → Zürich Oerlikon, а не «Zürich,
 * Sternen Oerlikon». Имя с запятой у SBB — остановка внутри населённого
 * пункта (трамвай, автобус); вокзал так не называется. Замерено 11 декабря
 * 2026 на oerlikon, hardbrücke, stadelhofen, winterthur, bern, hb.
 */

export type Resolved =
  | { kind: 'ok'; station: Station; how: string }
  | { kind: 'many'; options: Station[] }
  | { kind: 'none' }
  | { kind: 'noHome'; who: string };

export type Member = { id: string; name: string; station: Station | null };

const fold = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[äöüß]/g, (c) => (c === 'ä' ? 'a' : c === 'ö' ? 'o' : c === 'ü' ? 'u' : 'ss'))
    .replace(/\s+/g, ' ');

const HOME_WORDS = new Set(['', 'home', 'домой', 'дом', 'додому', 'дім', 'zuhause', 'nach hause', 'heim']);
const HB_WORDS = new Set(['hb', 'zurich', 'zurich hb', 'zuerich', 'цюрих', 'хб']);

export async function resolvePlace(
  said: string,
  asker: Member,
  members: Member[],
  /** Что значит пустая строка: дом спрашивающего или Zürich HB. */
  empty: 'home' | 'hb'
): Promise<Resolved> {
  const word = fold(said);

  if (word === '' && empty === 'hb') return { kind: 'ok', station: { id: HB_STOP, name: 'Zürich HB' }, how: 'Zürich HB' };
  if (HOME_WORDS.has(word)) {
    return asker.station
      ? { kind: 'ok', station: asker.station, how: 'their own home station' }
      : { kind: 'noHome', who: asker.name };
  }
  if (HB_WORDS.has(word)) return { kind: 'ok', station: { id: HB_STOP, name: 'Zürich HB' }, how: 'Zürich HB' };

  // Имя одного из троих — его станция: «к борису», «от неллета».
  const member = members.find((m) => fold(m.name) === word || fold(m.name).split(' ')[0] === word);
  if (member) {
    return member.station
      ? { kind: 'ok', station: member.station, how: `${member.name}'s home station` }
      : { kind: 'noHome', who: member.name };
  }

  if (word.length < 2) return { kind: 'none' };
  const found = await searchStations(said, 7);
  if (found.length === 0) return { kind: 'none' };

  const exact = found.find((s) => fold(s.name) === word);
  if (exact) return { kind: 'ok', station: exact, how: `"${said}"` };

  const fits = found.filter((s) => {
    const name = fold(s.name);
    return !name.includes(',') && (name.endsWith(` ${word}`) || name.startsWith(`${word} `));
  });
  if (fits.length === 1) return { kind: 'ok', station: fits[0], how: `"${said}"` };

  return { kind: 'many', options: (fits.length > 1 ? fits : found).slice(0, 5) };
}
