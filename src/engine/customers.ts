import {
  DISTRICTS,
  PERSONAS,
  STAGES,
  personaById,
  productBySku,
} from "./catalog";
import {
  availableProducts,
  checkoutCapacity,
  fmt,
  pick,
  pickWeighted,
  pushOp,
  rand,
  randInt,
  storeOf,
} from "./core";
import { eventDemand, eventFlow } from "./events";
import type {
  DayPlan,
  GameState,
  LostReason,
  Mood,
  Op,
  OpItem,
  PlannedCustomer,
  Store,
} from "./types";

const NIGHT_START = 0.75;
const NIGHT_WEIGHT_WITHOUT_SELLER = 0.15;
const LOYALTY_DELTA: Record<Mood, number> = {
  happy: 0.6,
  neutral: 0,
  angry: -0.9,
};

const poisson = (d: GameState, lambda: number): number => {
  if (lambda > 400)
    return Math.round(
      lambda + Math.sqrt(lambda) * (rand(d) + rand(d) + rand(d) - 1.5) * 2,
    );
  const limit = Math.exp(-lambda);
  let k = 0;
  let p = rand(d);
  while (p > limit) {
    k++;
    p *= rand(d);
  }
  return k;
};

/** Expected customers today: stage flow × loyalty × neon × ads × events × prestige. */
export const expectedFlow = (s: GameState, store: Store): number =>
  STAGES[s.stage].customersPerDay *
  (0.7 + (0.6 * store.loyalty) / 100) *
  (1 + 0.12 * store.upgrades.neon) *
  (1 + 0.15 * store.upgrades.ads) *
  eventFlow(s, store.id) *
  (1 + 0.05 * s.prestige);

const crowdOf = (store: Store): [string, number][] => {
  const district =
    DISTRICTS.find((x) => x.name === store.district) ?? DISTRICTS[0];
  return PERSONAS.map((p): [string, number] => {
    const w = district.crowd[p.id] ?? 0.3;
    return [
      p.id,
      p.night && !store.upgrades.night ? w * NIGHT_WEIGHT_WITHOUT_SELLER : w,
    ];
  });
};

const basketFor = (
  d: GameState,
  store: Store,
  personaId: string,
): Record<string, number> => {
  const persona = personaById(personaId);
  const district = DISTRICTS.find((x) => x.name === store.district);
  const weights = availableProducts(d.stage).map((p): [string, number] => [
    p.sku,
    (persona.prefs[p.sku] ?? 0.4) *
      (district?.mult[p.sku] ?? 1) *
      eventDemand(d, store.id, p.sku),
  ]);
  const wanted: Record<string, number> = {};
  const units = randInt(d, persona.basket[0], persona.basket[1]);
  for (let i = 0; i < units; i++) {
    const sku = pickWeighted(d, weights);
    wanted[sku] = (wanted[sku] ?? 0) + 1;
  }
  return wanted;
};

export const makeCustomer = (
  d: GameState,
  store: Store,
  at?: number,
): PlannedCustomer => {
  const persona = pickWeighted(d, crowdOf(store));
  const night = personaById(persona).night && store.upgrades.night > 0;
  return {
    storeId: store.id,
    persona,
    wanted: basketFor(d, store, persona),
    tolerance: personaById(persona).tolerance * (0.92 + rand(d) * 0.16),
    at:
      at ??
      (night
        ? NIGHT_START + rand(d) * (1 - NIGHT_START)
        : rand(d) * NIGHT_START),
  };
};

/** Morning: decide who will come today. Stored in state so a live day survives a page reload. */
export const planDay = (d: GameState): DayPlan => {
  const queue: PlannedCustomer[] = [];
  for (const store of d.stores) {
    const n = poisson(d, expectedFlow(d, store));
    for (let i = 0; i < n; i++) queue.push(makeCustomer(d, store));
  }
  queue.sort((a, b) => a.at - b.at);
  return { day: d.day, queue, cursor: 0, served: {} };
};

const lineFor = (
  d: GameState,
  personaId: string,
  mood: Mood,
  reasons: Set<LostReason>,
): string => {
  const p = personaById(personaId);
  if (mood === "happy") return pick(d, p.happy);
  if (reasons.has("queue")) return "Очередь до утра — ухожу!";
  return pick(
    d,
    reasons.has("too_expensive") && !reasons.has("out_of_stock")
      ? p.pricey
      : p.angry,
  );
};

/**
 * One customer at the counter. Sells what is in stock at an acceptable price; the rest is lost
 * with a reason. Writes a sale op and/or a lost_sale op, updates loyalty.
 */
export const serveCustomer = (
  d: GameState,
  c: PlannedCustomer,
  cause: Op["cause"],
  overCapacity: boolean,
): Op => {
  const store = storeOf(d, c.storeId);
  const items: OpItem[] = [];
  const lost: OpItem[] = [];
  for (const [sku, qty] of Object.entries(c.wanted)) {
    const before = store.stock[sku] ?? 0;
    const price = store.prices[sku];
    const tooExpensive = price / productBySku(sku).basePrice > c.tolerance;
    const reason: LostReason | null = overCapacity
      ? "queue"
      : tooExpensive
        ? "too_expensive"
        : null;
    const sold = reason ? 0 : Math.min(qty, before);
    if (sold > 0) {
      store.stock[sku] = before - sold;
      items.push({
        sku,
        qty: sold,
        unitPrice: price,
        stockBefore: before,
        stockAfter: before - sold,
      });
    }
    if (qty > sold)
      lost.push({
        sku,
        qty: qty - sold,
        unitPrice: price,
        stockBefore: before - sold,
        stockAfter: before - sold,
        reason: reason ?? "out_of_stock",
      });
  }
  const reasons = new Set(lost.map((i) => i.reason as LostReason));
  const mood: Mood = !items.length
    ? "angry"
    : lost.length
      ? "neutral"
      : "happy";
  const quote = lineFor(d, c.persona, mood, reasons);
  store.loyalty = Math.min(
    100,
    Math.max(0, store.loyalty + LOYALTY_DELTA[mood]),
  );
  const who = personaById(c.persona);
  if (lost.length) {
    const what = lost
      .map((i) => `${productBySku(i.sku).name} ×${i.qty}`)
      .join(", ");
    const why = reasons.has("queue")
      ? "очередь"
      : reasons.has("too_expensive") && !reasons.has("out_of_stock")
        ? "дорого"
        : "нет на полке";
    pushOp(d, {
      type: "lost_sale",
      storeId: store.id,
      items: lost,
      cause,
      note: `${who.name}: не купил ${what} (${why})`,
      persona: c.persona,
      mood,
      quote: items.length ? undefined : quote,
    });
  }
  if (!items.length) return d.ops[d.ops.length - 1];
  const revenue = items.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  return pushOp(d, {
    type: "sale",
    storeId: store.id,
    items,
    cashDelta: revenue,
    cause,
    note: `${who.name}: покупка на ${fmt(revenue)}`,
    persona: c.persona,
    mood,
    quote,
  });
};

/** Serve the planned customers up to `fraction` of the day (1 = everyone). */
export const servePlanned = (
  d: GameState,
  fraction: number,
  cause: Op["cause"],
): number => {
  const plan = d.plan;
  if (!plan) return 0;
  let n = 0;
  const served = { ...plan.served };
  let cursor = plan.cursor;
  while (cursor < plan.queue.length && plan.queue[cursor].at <= fraction) {
    const c = plan.queue[cursor];
    const store = storeOf(d, c.storeId);
    const count = served[c.storeId] ?? 0;
    serveCustomer(d, c, cause, count >= checkoutCapacity(d.stage, store));
    served[c.storeId] = count + 1;
    cursor++;
    n++;
  }
  d.plan = { ...plan, cursor, served };
  return n;
};
