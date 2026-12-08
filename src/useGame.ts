import { del, get, set } from "idb-keyval";
import { useCallback, useEffect, useRef, useState } from "react";
import { createGame, type Result } from "./engine/engine";
import type { GameState } from "./engine/types";

// IndexedDB, not localStorage: a long simulation produces tens of thousands of ops, more than localStorage's ~5 MB.
const KEY = "larek-to-chain:v1";

export interface Toast {
  id: number;
  ok: boolean;
  text: string;
}

/** Saved data is outside our control (old version, manual edits): accept only the expected shape. */
const isGameState = (v: unknown): v is GameState => {
  if (!v || typeof v !== "object") return false;
  const g = v as Partial<GameState>;
  return (
    g.version === 1 &&
    Number.isInteger(g.cash) &&
    Number.isInteger(g.day) &&
    Array.isArray(g.stores) &&
    g.stores.length > 0 &&
    Array.isArray(g.ops) &&
    Array.isArray(g.rules) &&
    Number.isInteger(g.stage) &&
    Number.isInteger(g.ownerPocket) &&
    Number.isInteger(g.nextOpId) &&
    Number.isInteger(g.nextRuleId) &&
    Array.isArray(g.adaptation?.log) &&
    g.stores.every(
      (s) =>
        typeof s?.stock === "object" &&
        typeof s.prices === "object" &&
        typeof g.adaptation?.forecast?.[s.id] === "object",
    )
  );
};

export interface GameApi {
  game: GameState | null;
  loadError: string | null;
  saveError: string | null;
  toasts: Toast[];
  act: (fn: (g: GameState) => Result) => void;
  replace: (g: GameState) => void;
  resetGame: () => void;
}

export const useGame = (): GameApi => {
  const [game, setGame] = useState<GameState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  useEffect(() => {
    get(KEY)
      .then((saved: unknown) => {
        if (saved === undefined)
          return setGame(createGame(Date.now() % 100000));
        if (isGameState(saved)) return setGame(saved);
        setLoadError("Сохранение повреждено или устарело — начата новая игра.");
        setGame(createGame(Date.now() % 100000));
      })
      .catch((e: unknown) => {
        setLoadError(
          `Хранилище браузера недоступно (${e instanceof Error ? e.message : "ошибка"}). Прогресс не сохранится.`,
        );
        setGame(createGame(42));
      });
  }, []);

  useEffect(() => {
    if (!game) return;
    set(KEY, game)
      .then(() => setSaveError(null))
      .catch((e: unknown) =>
        setSaveError(
          `Не удалось сохранить: ${e instanceof Error ? e.message : "ошибка"}`,
        ),
      );
  }, [game]);

  const toast = useCallback((ok: boolean, text: string) => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-3), { id, ok, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  const act = useCallback(
    (fn: (g: GameState) => Result) => {
      if (!game) return;
      const r = fn(game);
      setGame(r.state);
      toast(r.ok, r.message);
    },
    [game, toast],
  );

  const resetGame = useCallback(() => {
    del(KEY).catch(() => undefined);
    setGame(createGame(Date.now() % 100000));
    toast(true, "Новая игра: все операции, правила и адаптация удалены.");
  }, [toast]);

  return {
    game,
    loadError,
    saveError,
    toasts,
    act,
    replace: setGame,
    resetGame,
  };
};
