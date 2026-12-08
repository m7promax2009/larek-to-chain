import { productBySku } from "./catalog";
import { availableProducts, fmt, pick, pushOp } from "./core";
import type { Challenge, GameState } from "./types";

const roundTo = (n: number, step: number): number =>
  Math.max(step, Math.round(n / step) * step);

/** A small goal for today, sized from the current forecast so it is reachable but not free. */
export const makeChallenge = (d: GameState): Challenge => {
  const store = d.stores[0];
  const fc = d.adaptation.forecast[store.id];
  const kinds: Challenge["kind"][] = [
    "sell_sku",
    "revenue",
    "no_empty",
    "happy",
  ];
  const kind = pick(d, kinds);
  const reward = roundTo(25_000 * (1 + d.stage * 1.5), 5000);
  if (kind === "sell_sku") {
    const sku = pick(d, availableProducts(d.stage)).sku;
    const target = Math.max(3, Math.round(fc[sku] * d.stores.length * 1.15));
    return {
      day: d.day,
      kind,
      sku,
      target,
      reward,
      title: `Продать ${target} × ${productBySku(sku).name}`,
    };
  }
  if (kind === "revenue") {
    const units = availableProducts(d.stage).reduce(
      (s, p) => s + fc[p.sku] * p.basePrice,
      0,
    );
    const target = roundTo(units * d.stores.length * 0.9, 10_000);
    return {
      day: d.day,
      kind,
      target,
      reward,
      title: `Выручка дня от ${fmt(target)}`,
    };
  }
  if (kind === "no_empty")
    return {
      day: d.day,
      kind,
      target: 0,
      reward,
      title: "Ни одного покупателя без товара из-за пустой полки",
    };
  return {
    day: d.day,
    kind,
    target: 10,
    reward,
    title: "10 довольных покупателей 😊",
  };
};

const progressOf = (s: GameState, c: Challenge): number => {
  let value = 0;
  for (let k = s.ops.length - 1; k >= 0 && s.ops[k].day >= c.day; k--) {
    const op = s.ops[k];
    if (op.day !== c.day) continue;
    if (c.kind === "sell_sku" && op.type === "sale")
      value += op.items.find((i) => i.sku === c.sku)?.qty ?? 0;
    if (c.kind === "revenue" && op.type === "sale") value += op.cashDelta;
    if (c.kind === "no_empty" && op.type === "lost_sale")
      value += op.items.filter((i) => i.reason === "out_of_stock").length;
    if (c.kind === "happy" && op.mood === "happy" && op.type === "sale")
      value += 1;
  }
  return value;
};

export const challengeProgress = (
  s: GameState,
): { value: number; done: boolean } | null => {
  const c = s.challenge;
  if (!c) return null;
  const value = progressOf(s, c);
  return {
    value,
    done: c.kind === "no_empty" ? value === 0 : value >= c.target,
  };
};

/** Evening: pay the prize if the goal was met. The prize is a ledger op, so reconciliation still holds. */
export const settleChallenge = (d: GameState): boolean => {
  const p = challengeProgress(d);
  const c = d.challenge;
  if (!c || !p?.done) return false;
  pushOp(d, {
    type: "reward",
    storeId: d.stores[0].id,
    cashDelta: c.reward,
    cause: "event",
    note: `Задание дня выполнено: ${c.title}`,
  });
  return true;
};
