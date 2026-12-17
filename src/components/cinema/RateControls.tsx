"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/routing";

import {
  addByTitle,
  addFound,
  editMark,
  findTitles,
} from "@/lib/cinema/actions";
import { posterUrl } from "@/lib/cinema/poster";
import type { FoundLine } from "@/lib/cinema/types";
import { RateDialog, type RatePreview } from "./RateDialog";
import { TitleOpener } from "./TitleDialog";
import { BUTTON, GHOST, GHOST_LIGHT, INPUT } from "./styles";

/**
 * Оценка из профиля: кнопка «оценить» у любого тайтла и поиск «найти и
 * оценить». Обе открывают одно окно (`RateDialog`). Видит только хозяин
 * профиля, а действия ещё раз берут человека из сессии.
 */

/**
 * «Оценить» у строки профиля или совета критика. Совет вне каталога (`title`
 * без `id`) сначала ищется в TMDB и заводится — только по нажатию.
 */
export function RateButton({
  id,
  title,
  year = null,
  preview,
  rated = false,
  light = false,
}: {
  id?: string;
  title?: string;
  year?: number | null;
  preview: RatePreview;
  rated?: boolean;
  /** На серой подложке — белая кнопка. */
  light?: boolean;
}) {
  const t = useTranslations("cinema.profile");
  const [open, setOpen] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "missing">("idle");
  if (state === "missing")
    return <span className="text-xs text-ink-muted">{t("rateMissing")}</span>;
  return (
    <>
      <button
        type="button"
        disabled={state === "busy"}
        aria-label={t("rateLabel", { name: preview.name })}
        onClick={async () => {
          if (id) return setOpen(id);
          if (!title) return;
          setState("busy");
          const res = await addByTitle({ title, year }).catch(
            () => ({ error: "failed" }) as { error: string; id?: string },
          );
          setState(res.id ? "idle" : "missing");
          if (res.id) setOpen(res.id);
        }}
        className={`${light ? GHOST_LIGHT : GHOST} shrink-0 !px-3 !py-1 text-xs`}
      >
        {state === "busy" ? t("rateBusy") : rated ? t("rerate") : t("rate")}
      </button>
      {open ? (
        <RateDialog id={open} preview={preview} onClose={() => setOpen(null)} />
      ) : null}
    </>
  );
}

type Found = { local: FoundLine[]; remote: FoundLine[] | null };

/**
 * «Найти и оценить»: пишешь «зелёная миля» — сначала ищется свой каталог
 * (названия на всех языках, как у мопса; с задержкой, это своя база), по
 * Enter или кнопке — ещё и TMDB. TMDB на каждую букву не дёргается: это его
 * лимит и наша секунда ожидания. Нашёл — «оценить» (то же окно) или «хочу
 * глянуть»; строка из TMDB заводится в каталог только тогда.
 */
export function FindAndRate({ tmdb }: { tmdb: boolean }) {
  const t = useTranslations("cinema.profile");
  const types = useTranslations("cinema.types");
  const locale = useLocale();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [searching, setSearching] = useState<"local" | "tmdb" | null>(null);
  const [rating, setRating] = useState<{ id: string; line: FoundLine } | null>(
    null,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const seq = useRef(0);
  const pending = useRef<number | null>(null);

  const run = async (q: string, withTmdb: boolean) => {
    // Enter сразу после буквы: отложенный поиск по каталогу не должен перебить TMDB.
    if (pending.current) window.clearTimeout(pending.current);
    pending.current = null;
    const n = ++seq.current;
    setSearching(withTmdb ? "tmdb" : "local");
    const res = await findTitles({ query: q, locale, tmdb: withTmdb }).catch(
      () =>
        ({ error: "failed" }) as {
          error: string;
          local?: FoundLine[];
          remote?: FoundLine[];
        },
    );
    if (n !== seq.current) return;
    setSearching(null);
    setFound({
      local: res.local ?? [],
      remote: withTmdb ? (res.remote ?? []) : null,
    });
  };

  // Свой каталог — пока пишешь, с задержкой: своя база, не TMDB.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    pending.current = window.setTimeout(() => void run(q, false), 300);
    return () => {
      if (pending.current) window.clearTimeout(pending.current);
    };
    // `run` новый на каждый рендер, а искать надо только по смене запроса.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // Ключ строки не меняется, когда строка из TMDB получает id каталога.
  const key = (l: FoundLine) => l.tmdb ?? l.id ?? l.name;
  const patch = (k: string, next: Partial<FoundLine>) =>
    setFound((f) =>
      f
        ? {
            local: f.local.map((l) => (key(l) === k ? { ...l, ...next } : l)),
            remote:
              f.remote?.map((l) => (key(l) === k ? { ...l, ...next } : l)) ??
              null,
          }
        : f,
    );

  /** Строке из TMDB нужен id каталога: завести по нажатию. */
  const ensure = async (line: FoundLine): Promise<string | null> => {
    if (line.id) return line.id;
    if (!line.tmdb) return null;
    const res = await addFound({ tmdb: line.tmdb }).catch(
      () => ({ error: "failed" }) as { error: string; id?: string },
    );
    if (!res.id) return null;
    patch(key(line), { id: res.id });
    return res.id;
  };

  const rate = async (line: FoundLine) => {
    setBusy(key(line));
    const id = await ensure(line);
    setBusy(null);
    if (id) setRating({ id, line: { ...line, id } });
  };

  const want = async (line: FoundLine) => {
    setBusy(key(line));
    const id = await ensure(line);
    const res = id
      ? await editMark({ id, action: line.want ? "unwant" : "want" }).catch(
          () => ({ error: "failed" }),
        )
      : { error: "notFound" };
    setBusy(null);
    if ("error" in res && res.error) return;
    patch(key(line), { id, want: !line.want });
    router.refresh();
  };

  const q = query.trim();
  const rows = (list: FoundLine[]) => (
    <ul className="flex flex-col gap-1.5">
      {list.map((line) => {
        const k = key(line);
        const src = posterUrl(line.poster, "w92");
        return (
          <li
            key={k}
            className="flex items-center gap-3 rounded-block bg-sunk p-2 pr-2.5"
          >
            {/* Постер и название — окно фильма со всей инфой. */}
            <TitleOpener
              id={line.id}
              tmdb={line.tmdb}
              preview={{
                name: line.name,
                year: line.year,
                poster: line.poster,
              }}
              className="flex min-w-0 flex-1 items-center gap-3"
            >
              {src ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={src}
                  alt=""
                  loading="lazy"
                  className="h-[4.5rem] w-12 shrink-0 rounded-[5px] bg-surface object-cover"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="flex h-[4.5rem] w-12 shrink-0 items-end overflow-hidden rounded-[5px] bg-ink p-1 text-[0.5rem] font-bold lowercase leading-tight text-surface"
                >
                  {line.name}
                </span>
              )}
              <span className="block min-w-0 flex-1">
                <span className="line-clamp-2 font-semibold leading-tight">
                  {line.name}
                </span>
                <span className="mt-0.5 line-clamp-2 text-sm text-ink-muted">
                  {[
                    line.year,
                    line.series ? types("series") : null,
                    line.original,
                    line.rating !== null
                      ? t("yours", {
                          n: Number.isInteger(line.rating)
                            ? line.rating
                            : line.rating.toLocaleString(locale, {
                                maximumFractionDigits: 1,
                              }),
                        })
                      : line.watched
                        ? t("seen")
                        : null,
                    line.podshar !== null
                      ? t("podshar", {
                          avg: line.podshar.toLocaleString(locale, {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 1,
                          }),
                        })
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </TitleOpener>
            <div className="flex shrink-0 flex-col items-stretch gap-1 sm:flex-row sm:items-center">
              <button
                type="button"
                disabled={busy === k}
                onClick={() => void rate(line)}
                aria-label={t("rateLabel", { name: line.name })}
                className={`${GHOST_LIGHT} !px-3 !py-1 text-xs`}
              >
                {busy === k
                  ? t("rateBusy")
                  : line.rating !== null
                    ? t("rerate")
                    : t("rate")}
              </button>
              {line.rating === null && !line.watched ? (
                <button
                  type="button"
                  disabled={busy === k}
                  onClick={() => void want(line)}
                  className={`${GHOST_LIGHT} !px-3 !py-1 text-xs ${line.want ? "text-ink-muted" : ""}`}
                >
                  {line.want ? t("findWanted") : t("findWant")}
                </button>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );

  return (
    <section className="block-card flex flex-col gap-3 p-4 sm:p-5">
      <h2 className="ps-label">{t("findTitle")}</h2>
      <form
        role="search"
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.length >= 2) void run(q, tmdb);
        }}
      >
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            // Стёр запрос — и результаты с ним; запоздавший ответ уже не ляжет.
            if (e.target.value.trim().length < 2) {
              seq.current++;
              setFound(null);
              setSearching(null);
            }
          }}
          placeholder={t("findPlaceholder")}
          aria-label={t("findLabel")}
          enterKeyHint="search"
          maxLength={120}
          className={INPUT}
        />
        <button
          type="submit"
          disabled={q.length < 2 || searching === "tmdb"}
          className={`${BUTTON} shrink-0`}
        >
          {searching === "tmdb" ? t("findBusy") : t("findButton")}
        </button>
      </form>

      {found ? (
        <div className="flex flex-col gap-3">
          {found.local.length ? (
            <div className="flex flex-col gap-1.5">
              <p className="ps-label">{t("findLocal")}</p>
              {rows(found.local)}
            </div>
          ) : null}
          {found.remote?.length ? (
            <div className="flex flex-col gap-1.5">
              <p className="ps-label">{t("findRemote")}</p>
              {rows(found.remote)}
            </div>
          ) : null}
          {found.remote === null ? (
            <p className="text-sm text-ink-muted">
              {tmdb
                ? found.local.length
                  ? t("findMore")
                  : t("findNothing")
                : found.local.length
                  ? null
                  : t("findNothingNoTmdb")}
            </p>
          ) : found.local.length + found.remote.length === 0 ? (
            <p className="text-sm text-ink-muted">{t("findNowhere")}</p>
          ) : null}
        </div>
      ) : searching ? (
        <p className="text-sm text-ink-muted">{t("findBusy")}</p>
      ) : null}

      {rating ? (
        <RateDialog
          id={rating.id}
          preview={{
            name: rating.line.name,
            year: rating.line.year,
            poster: rating.line.poster,
          }}
          onClose={() => setRating(null)}
          onChanged={(s) =>
            patch(key(rating.line), {
              id: s.id,
              rating: s.rating,
              watched: s.watched,
              want: s.want,
            })
          }
        />
      ) : null}
    </section>
  );
}
