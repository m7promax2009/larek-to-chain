import {
  CHECKOUT_PER_LEVEL,
  CHECKOUT_THROUGHPUT,
  PRODUCTS,
  STAGES,
  productBySku,
  type Product,
} from "./catalog";
import { rngAt } from "./rng";
import type { Cause, GameState, Op, OpItem, OpType, Store } from "./types";

export interface Result {
  state: GameState;
  ok: boolean;
  message: string;
}

export const fmt = (n: number): string => `${n.toLocaleString("ru-RU")} сум`;

export const isPosInt = (n: number): boolean => Number.isInteger(n) && n > 0;

export const availableProducts = (stage: number): Product[] =>
  PRODUCTS.filter((p) => p.unlockStage <= stage);

/** Customer flow grows with the stage; it is part of both true demand and the initial forecast. */
export const stageScale = (stage: number): number =>
  STAGES[stage].customersPerDay / STAGES[0].customersPerDay;

export const capacityOf = (stage: number, store: Store): number =>
  Math.round(STAGES[stage].capacityPerSku * (1 + 0.4 * store.upgrades.shelves));

export const checkoutCapacity = (stage: number, store: Store): number =>
  Math.round(
    STAGES[stage].customersPerDay *
      CHECKOUT_THROUGHPUT *
      (1 + CHECKOUT_PER_LEVEL * store.upgrades.cashier),
  );

/** Live wholesale price, rounded to 100 сум. */
/** Supply events multiply today's price on their days only — on top of the market walk, never compounded into it. */
export const eventShock = (s: GameState, sku: string): number =>
  s.events
    .filter((e) => e.wholesale?.[sku] && e.startDay <= s.day && e.endDay >= s.day)
    .reduce((m, e) => m * (e.wholesale?.[sku] ?? 1), 1);

export const wholesalePrice = (s: GameState, sku: string): number =>
  Math.round((productBySku(sku).buyPrice * (s.market.mult[sku] ?? 1) * eventShock(s, sku)) / 100) * 100;

/** Every action works on a fresh copy; the input state is never mutated. */
export const draftOf = (s: GameState): GameState => ({
  ...s,
  stores: s.stores.map((st) => ({
    ...st,
    stock: { ...st.stock },
    prices: { ...st.prices },
    upgrades: { ...st.upgrades },
  })),
  ops: [...s.ops],
  rules: [...s.rules],
  adaptation: {
    ...s.adaptation,
    forecast: Object.fromEntries(
      Object.entries(s.adaptation.forecast).map(([k, v]) => [k, { ...v }]),
    ),
    log: [...s.adaptation.log],
  },
  market: {
    mult: { ...s.market.mult },
    history: Object.fromEntries(
      Object.entries(s.market.history).map(([k, v]) => [k, [...v]]),
    ),
  },
  events: [...s.events],
  plan: s.plan ? { ...s.plan, queue: s.plan.queue } : null,
});

export const rand = (d: GameState): number => rngAt(d.seed, d.rngCalls++);

export const randInt = (d: GameState, min: number, max: number): number =>
  min + Math.floor(rand(d) * (max - min + 1));

export const pick = <T>(d: GameState, list: T[]): T =>
  list[Math.floor(rand(d) * list.length)];

export const pickWeighted = (
  d: GameState,
  weights: [string, number][],
): string => {
  const total = weights.reduce((s, [, w]) => s + w, 0);
  let r = rand(d) * total;
  for (const [key, w] of weights) {
    r -= w;
    if (r <= 0) return key;
  }
  return weights[weights.length - 1][0];
};

export const storeOf = (d: GameState, storeId: string): Store => {
  const s = d.stores.find((x) => x.id === storeId);
  if (!s) throw new Error(`Unknown store ${storeId}`);
  return s;
};

export interface OpInput {
  type: OpType;
  storeId: string;
  items?: OpItem[];
  cashDelta?: number;
  cause: Cause;
  note: string;
  persona?: string;
  mood?: Op["mood"];
  quote?: string;
}

export const pushOp = (d: GameState, input: OpInput): Op => {
  const cashDelta = input.cashDelta ?? 0;
  d.cash += cashDelta;
  const op: Op = {
    id: d.nextOpId++,
    day: d.day,
    items: [],
    ...input,
    cashDelta,
    cashAfter: d.cash,
  };
  d.ops.push(op);
  return op;
};
