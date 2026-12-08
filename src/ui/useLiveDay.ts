import { useEffect, useRef, useState } from "react";
import { LIVE_DAY_MS } from "../engine/catalog";
import { advanceLive, simulateDays } from "../engine/engine";
import type { GameState } from "../engine/types";
import type { GameApi } from "../useGame";

const TICK_MS = 200;
/** A background tab gets throttled timers; never jump more than this in one tick. */
const MAX_STEP_MS = 1000;

/** Where the day stands for a saved game: the arrival time of the last customer already served. */
const fractionOf = (g: GameState): number => {
  const p = g.plan;
  if (!p || p.day !== g.day || p.cursor === 0) return 0;
  return p.queue[p.cursor - 1]?.at ?? 0;
};

/**
 * The live 30-second day. It drives the same engine as «Закрыть день»: customers whose arrival time has
 * passed are served now; at the end the day is closed (the rest, rent, learning). Same seed → same ledger.
 */
export const useLiveDay = (
  game: GameState | null,
  api: Pick<GameApi, "act" | "update">,
  playing: boolean,
  speed: number,
): number => {
  const [fraction, setFraction] = useState(0);
  const frac = useRef(0);
  /** seed:day — a reset or prestige starts a new game on the same day number. */
  const dayKey = useRef<string | null>(null);
  const { act, update } = api;

  useEffect(() => {
    const key = game && `${game.seed}:${game.day}`;
    if (!game || dayKey.current === key) return;
    dayKey.current = key;
    frac.current = fractionOf(game);
    setFraction(frac.current);
  }, [game]);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      const step = Math.min(MAX_STEP_MS, now - last) * speed;
      last = now;
      frac.current += step / LIVE_DAY_MS;
      if (frac.current >= 1) {
        frac.current = 0;
        act((g) => simulateDays(g, 1));
      } else {
        const f = frac.current;
        update((g) => advanceLive(g, f));
      }
      setFraction(frac.current);
    }, TICK_MS);
    return () => clearInterval(id);
  }, [playing, speed, act, update]);

  return fraction;
};
