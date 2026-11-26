'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useLocale, useTranslations } from 'next-intl';

/**
 * Голосовой ввод — кнопка с микрофоном в поле: мопсу (и тренеру в зале, и
 * помощнику на остальном сайте) и «что съел?» в питании.
 *
 * Распознаёт сам браузер (Web Speech API): Chrome и Edge — серверами Google,
 * Safari — Apple. Ключей, денег и своего сервера не нужно, распознаёт на
 * языке сайта. Нет его — Firefox, сайт с экрана «Домой» на старом айфоне, —
 * кнопки нет совсем, а не серая.
 *
 * Пока слушает, вместо микрофона — эквалайзер: пять полосок по громкости
 * голоса из микрофона (`AnalyserNode`). На айфоне микрофон вторым потоком
 * рядом с распознаванием не открываем — Safari там отдаёт звук одному из
 * двоих, — и полоски прыгают по тому, что распознавание слышит речь.
 * Полоски двигаются мимо React: `transform` пишется прямо в DOM каждый кадр.
 *
 * Слова появляются в поле по ходу речи. Конец — второе нажатие или три
 * секунды тишины после сказанного; дальше `onDone`, а отправить ли сразу —
 * решает настройка в профиле (`VoiceProvider`).
 */

type Alternative = { transcript: string };
type Result = { 0: Alternative; isFinal: boolean; length: number };
type ResultEvent = { results: { length: number; [i: number]: Result } };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: ResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionCtor = new () => Recognition;

const ctor = (): RecognitionCtor | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
const never = () => () => {};

/** Язык распознавания по языку сайта. Немецкий — литературный: швейцарский распознаётся хуже. */
const LANG: Record<string, string> = { ru: 'ru-RU', uk: 'uk-UA', de: 'de-DE', en: 'en-US' };

/** Сказал и замолчал на столько — запись кончилась. */
const SILENCE_MS = 3000;
/** Потолок одной записи: забытый включённым микрофон не слушает комнату вечно. */
const MAX_MS = 90_000;
const BARS = 5;
/** Полоса частот на полоску, Гц — голос живёт между сотней и пятью тысячами. Средняя — самая громкая. */
const BANDS: [number, number][] = [
  [1400, 2600],
  [500, 1000],
  [120, 500],
  [1000, 1400],
  [2600, 5000]
];
/** Без движения — ровная лесенка. */
const STILL = [0.45, 0.75, 1, 0.75, 0.45];

const apple = () => typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

/**
 * Итог распознавания из всех кусков. Chrome на Android присылает каждый
 * следующий кусок вместе с предыдущими («жим», «жим лёжа», «жим лёжа сто») —
 * склеенные подряд, они повторили бы фразу трижды. Кусок, который начинается
 * с прошлого, его заменяет.
 */
function transcriptOf(e: ResultEvent) {
  const parts: string[] = [];
  for (let i = 0; i < e.results.length; i++) {
    const text = e.results[i][0].transcript.trim();
    if (!text) continue;
    const last = parts[parts.length - 1];
    if (last && text.toLowerCase().startsWith(last.toLowerCase())) parts[parts.length - 1] = text;
    else if (!last || !last.toLowerCase().startsWith(text.toLowerCase())) parts.push(text);
  }
  return parts.join(' ');
}

export type MicControl = { stop: () => void; abort: () => void };

type Run = {
  rec: Recognition;
  text: string;
  heard: boolean;
  lastHeard: number;
  started: number;
  failed: boolean;
  stream?: MediaStream;
  audio?: AudioContext;
  analyser?: AnalyserNode;
  frame: number;
  watch: number;
  levels: number[];
};

export function MicButton({
  base,
  onText,
  onDone,
  onError,
  control,
  disabled = false,
  className = ''
}: {
  /** Что уже набрано в поле: сказанное дописывается после. */
  base: () => string;
  /** Текст поля по ходу речи. */
  onText: (text: string) => void;
  /** Запись кончилась. `heard` — было ли что-то сказано. */
  onDone: (text: string, heard: boolean) => void;
  /** Слово для человека, когда не вышло, или `null`, когда снова можно. */
  onError?: (message: string | null) => void;
  /** Поле может остановить запись само — например, когда отправили рукой. */
  control?: React.MutableRefObject<MicControl | null>;
  disabled?: boolean;
  className?: string;
}) {
  const t = useTranslations('voice');
  const locale = useLocale();
  const still = useReducedMotion();
  const supported = useSyncExternalStore(never, () => ctor() !== null, () => false);
  const [listening, setListening] = useState(false);
  const run = useRef<Run | null>(null);
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  const calls = useRef({ base, onText, onDone, onError });
  calls.current = { base, onText, onDone, onError };

  const paint = (levels: number[]) => {
    bars.current.forEach((bar, i) => {
      if (bar) bar.style.transform = `scaleY(${Math.max(0.16, Math.min(1, levels[i] ?? 0))})`;
    });
  };

  // Полоски: из микрофона, а без него — по тому, слышит ли распознавание речь.
  const draw = () => {
    const r = run.current;
    if (!r) return;
    const now = performance.now();
    let target: number[];
    if (r.analyser && r.audio) {
      const data = new Uint8Array(r.analyser.frequencyBinCount);
      r.analyser.getByteFrequencyData(data);
      const hz = r.audio.sampleRate / r.analyser.fftSize;
      target = BANDS.map(([from, to]) => {
        const a = Math.max(1, Math.floor(from / hz));
        const b = Math.max(a + 1, Math.ceil(to / hz));
        let sum = 0;
        for (let i = a; i < b && i < data.length; i++) sum += data[i];
        return Math.pow(Math.min(1, (sum / (b - a) / 255) * 1.9), 0.8);
      });
    } else {
      const talking = now - r.lastHeard < 450;
      target = STILL.map((k, i) => (talking ? k * (0.45 + 0.55 * Math.abs(Math.sin(now / (110 + i * 37) + i))) : 0.18 + 0.06 * Math.sin(now / 300 + i)));
    }
    // Вверх — быстро, вниз — плавно: так полоски выглядят звуком, а не дрожью.
    r.levels = r.levels.map((v, i) => (target[i] > v ? v + (target[i] - v) * 0.55 : v + (target[i] - v) * 0.18));
    paint(r.levels);
    r.frame = requestAnimationFrame(draw);
  };

  const cleanup = (r: Run) => {
    cancelAnimationFrame(r.frame);
    clearInterval(r.watch);
    r.stream?.getTracks().forEach((track) => track.stop());
    void r.audio?.close().catch(() => {});
  };

  const start = () => {
    const Ctor = ctor();
    if (!Ctor || run.current) return;
    calls.current.onError?.(null);
    const rec = new Ctor();
    rec.lang = LANG[locale] ?? locale;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    const before = calls.current.base().trimEnd();
    const r: Run = { rec, text: before, heard: false, lastHeard: 0, started: performance.now(), failed: false, frame: 0, watch: 0, levels: [0, 0, 0, 0, 0] };
    run.current = r;

    rec.onresult = (e) => {
      const said = transcriptOf(e);
      if (!said) return;
      r.heard = true;
      r.lastHeard = performance.now();
      r.text = before ? `${before} ${said}` : said;
      calls.current.onText(r.text);
    };
    rec.onspeechstart = () => {
      r.lastHeard = performance.now();
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      r.failed = true;
      const key = e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'denied' : e.error === 'network' ? 'network' : e.error === 'audio-capture' ? 'noMic' : 'failed';
      calls.current.onError?.(t(key));
    };
    rec.onend = () => {
      cleanup(r);
      if (run.current === r) run.current = null;
      setListening(false);
      if (!r.failed) calls.current.onDone(r.text, r.heard);
    };

    try {
      rec.start();
    } catch {
      run.current = null;
      calls.current.onError?.(t('failed'));
      return;
    }
    setListening(true);

    // Тишина после сказанного и потолок записи.
    r.watch = window.setInterval(() => {
      const now = performance.now();
      if ((r.heard && now - r.lastHeard > SILENCE_MS) || now - r.started > MAX_MS) rec.stop();
    }, 250);

    if (still) {
      requestAnimationFrame(() => paint(STILL));
      return;
    }
    r.frame = requestAnimationFrame(draw);
    if (apple() || !navigator.mediaDevices?.getUserMedia) return;
    navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      .then((stream) => {
        if (run.current !== r) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const audio = new AudioContext();
        const analyser = audio.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.5;
        audio.createMediaStreamSource(stream).connect(analyser);
        Object.assign(r, { stream, audio, analyser });
      })
      .catch(() => {
        // Полоски останутся на распознавании — само распознавание идёт.
      });
  };

  const stop = () => run.current?.rec.stop();
  const abort = () => {
    const r = run.current;
    if (!r) return;
    r.failed = true;
    r.rec.abort();
  };

  useEffect(() => {
    if (control) control.current = { stop, abort };
  });
  // Ушли со страницы или закрыли шторку — микрофон гаснет.
  useEffect(
    () => () => {
      const r = run.current;
      if (!r) return;
      r.failed = true;
      cleanup(r);
      r.rec.abort();
    },
    []
  );

  if (!supported) return null;
  return (
    <button
      type="button"
      disabled={disabled && !listening}
      onClick={() => (listening ? stop() : start())}
      aria-pressed={listening}
      aria-label={listening ? t('stop') : t('start')}
      title={listening ? t('stop') : t('start')}
      className={`ps-press grid shrink-0 place-items-center rounded-full transition-colors disabled:opacity-30 ${
        listening ? 'bg-accent text-accent-ink' : 'text-ink-muted hover:bg-sunk hover:text-ink'
      } ${className}`}
    >
      {listening ? (
        <span className="flex h-4 items-center gap-[3px]" aria-hidden="true">
          {Array.from({ length: BARS }, (_, i) => (
            <span
              key={i}
              ref={(el) => {
                bars.current[i] = el;
              }}
              className="block h-full w-[3px] origin-center rounded-full bg-current"
              style={{ transform: `scaleY(${still ? STILL[i] : 0.16})` }}
            />
          ))}
        </span>
      ) : (
        <svg viewBox="0 0 16 16" className="h-[1.15rem] w-[1.15rem]" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="5.7" y="1.8" width="4.6" height="8" rx="2.3" />
          <path d="M3.4 7.6a4.6 4.6 0 0 0 9.2 0M8 12.2v2M6 14.2h4" />
        </svg>
      )}
    </button>
  );
}
