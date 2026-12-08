import { del, get, set } from "idb-keyval";
import { useCallback, useEffect, useRef, useState } from "react";
import { createGame, type Result } from "./engine/engine";
import type { GameState } from "./engine/types";

// IndexedDB, not localStorage: a long game produces tens of thousands of ops, more than localStorage's ~5 MB.
const KEY = "larek-to-chain:v2";
const HALL_KEY = "larek-to-chain:hall";
/** The live day changes state several times a second; write to disk at most this often. */
const SAVE_DEBOUNCE_MS = 1200;
/** …but never wait longer than this, or a crash during a busy live day would lose minutes of play. */
const SAVE_MAX_WAIT_MS = 5000;

export interface Toast {
  id: number;
  ok: boolean;
  text: string;
}

export interface HallEntry {
  at: string;
  prestige: number;
  value: number;
  day: number;
  stores: number;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object";

/** Saved data is outside our control (old version, manual edits): accept only the expected shape. */
export const isGameState = (v: unknown): v is GameState => {
  if (!isRecord(v)) return false;
  const g = v as Partial<GameState>;
  const ints = [
    g.cash,
    g.day,
    g.stage,
    g.ownerPocket,
    g.nextOpId,
    g.nextRuleId,
    g.startCash,
    g.prestige,
    g.seed,
    g.rngCalls,
    g.nextEventId,
  ];
  const plan = g.plan;
  return (
    g.version === 2 &&
    ints.every((n) => Number.isInteger(n)) &&
    Array.isArray(g.stores) &&
    g.stores.length > 0 &&
    Array.isArray(g.ops) &&
    Array.isArray(g.rules) &&
    Array.isArray(g.events) &&
    isRecord(g.market?.mult) &&
    isRecord(g.market?.history) &&
    (plan === null || (isRecord(plan) && Array.isArray(plan.queue) && isRecord(plan.served))) &&
    Array.isArray(g.adaptation?.log) &&
    g.stores.every(
      (s) =>
        isRecord(s?.stock) &&
        isRecord(s.prices) &&
        isRecord(s.upgrades) &&
        typeof s.loyalty === "number" &&
        isRecord(g.adaptation?.forecast?.[s.id]),
    )
  );
};

const newSeed = (): number => Date.now() % 100000;

export interface GameApi {
  game: GameState | null;
  loadError: string | null;
  saveError: string | null;
  toasts: Toast[];
  hall: HallEntry[];
  act: (fn: (g: GameState) => Result) => Result | null;
  replace: (g: GameState) => void;
  /** Silent state step (live day): no toast; nothing happens if fn returns the same object. */
  update: (fn: (g: GameState) => GameState) => void;
  toast: (ok: boolean, text: string) => void;
  resetGame: () => void;
  addToHall: (e: HallEntry) => void;
}

export const useGame = (): GameApi => {
  const [game, setGame] = useState<GameState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [hall, setHall] = useState<HallEntry[]>([]);
  const toastId = useRef(0);
  const gameRef = useRef<GameState | null>(null);
  const lastSave = useRef(0);

  useEffect(() => {
    get(KEY)
      .then((saved: unknown) => {
        const g =
          saved === undefined
            ? createGame(newSeed())
            : isGameState(saved)
              ? saved
              : null;
        if (!g)
          setLoadError(
            "Сохранение повреждено или от старой версии — начата новая игра.",
          );
        const next = g ?? createGame(newSeed());
        gameRef.current = next;
        setGame(next);
      })
      .catch((e: unknown) => {
        setLoadError(
          `Хранилище браузера недоступно (${e instanceof Error ? e.message : "ошибка"}). Прогресс не сохранится.`,
        );
        const next = createGame(42);
        gameRef.current = next;
        setGame(next);
      });
    get(HALL_KEY)
      .then((h: unknown) => {
        if (Array.isArray(h)) setHall(h as HallEntry[]);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!game) return;
    const wait = Date.now() - lastSave.current > SAVE_MAX_WAIT_MS ? 0 : SAVE_DEBOUNCE_MS;
    const t = setTimeout(() => {
      lastSave.current = Date.now();
      set(KEY, game)
        .then(() => setSaveError(null))
        .catch((e: unknown) =>
          setSaveError(
            `Не удалось сохранить: ${e instanceof Error ? e.message : "ошибка"}`,
          ),
        );
    }, wait);
    return () => clearTimeout(t);
  }, [game]);

  // Flush the latest state when the tab is hidden or closed, so the debounce never loses progress.
  useEffect(() => {
    const flush = (): void => {
      if (gameRef.current) set(KEY, gameRef.current).catch(() => undefined);
    };
    const onVisibility = (): void => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
    };
  }, []);

  const toast = useCallback((ok: boolean, text: string) => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-3), { id, ok, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  const act = useCallback(
    (fn: (g: GameState) => Result): Result | null => {
      const current = gameRef.current;
      if (!current) return null;
      const r = fn(current);
      gameRef.current = r.state;
      setGame(r.state);
      toast(r.ok, r.message);
      return r;
    },
    [toast],
  );

  const update = useCallback((fn: (g: GameState) => GameState) => {
    const current = gameRef.current;
    if (!current) return;
    const next = fn(current);
    if (next === current) return;
    gameRef.current = next;
    setGame(next);
  }, []);

  const replace = useCallback((g: GameState) => {
    gameRef.current = g;
    setGame(g);
  }, []);

  const resetGame = useCallback(() => {
    del(KEY).catch(() => undefined);
    replace(createGame(newSeed()));
    toast(true, "Новая игра: операции, правила и адаптация удалены.");
  }, [replace, toast]);

  const addToHall = useCallback((e: HallEntry) => {
    setHall((h) => {
      const next = [...h, e].sort((a, b) => b.value - a.value).slice(0, 10);
      set(HALL_KEY, next).catch(() => undefined);
      return next;
    });
  }, []);

  return {
    game,
    loadError,
    saveError,
    toasts,
    hall,
    act,
    replace,
    update,
    toast,
    resetGame,
    addToHall,
  };
};
