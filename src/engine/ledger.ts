import { START_CASH } from "./catalog";
import type { GameState, Op } from "./types";

export interface Totals {
  revenue: number;
  purchases: number;
  rent: number;
  expansion: number;
  /** Cash-basis result of the business: revenue − purchases − rent − expansion. Withdrawals are NOT expenses. */
  result: number;
  withdrawals: number;
  unitsSold: number;
  unitsLost: number;
  count: number;
}

export interface OpFilter {
  storeId?: string;
  fromDay?: number;
  toDay?: number;
}

export const matches = (op: Op, f: OpFilter): boolean =>
  (!f.storeId || op.storeId === f.storeId) &&
  (f.fromDay === undefined || op.day >= f.fromDay) &&
  (f.toDay === undefined || op.day <= f.toDay);

export const totals = (ops: Op[], f: OpFilter = {}): Totals => {
  const t: Totals = {
    revenue: 0,
    purchases: 0,
    rent: 0,
    expansion: 0,
    result: 0,
    withdrawals: 0,
    unitsSold: 0,
    unitsLost: 0,
    count: 0,
  };
  for (const op of ops) {
    if (!matches(op, f)) continue;
    t.count++;
    const units = op.items.reduce((s, i) => s + i.qty, 0);
    switch (op.type) {
      case "sale":
        t.revenue += op.cashDelta;
        t.unitsSold += units;
        break;
      case "lost_sale":
        t.unitsLost += units;
        break;
      case "delivery":
        t.purchases -= op.cashDelta;
        break;
      case "rent":
        t.rent -= op.cashDelta;
        break;
      case "expansion":
        t.expansion -= op.cashDelta;
        break;
      case "withdrawal":
        t.withdrawals -= op.cashDelta;
        break;
    }
  }
  t.result = t.revenue - t.purchases - t.rent - t.expansion;
  return t;
};

export interface StockCheck {
  storeId: string;
  sku: string;
  expected: number;
  actual: number;
}

export interface Reconciliation {
  cashExpected: number;
  cashActual: number;
  pocketExpected: number;
  pocketActual: number;
  stock: StockCheck[];
  /** Ops whose stockBefore does not continue the previous op's stockAfter for the same store/sku. */
  brokenChains: number[];
  ok: boolean;
}

/** Rebuild cash, owner pocket and every stock level purely from the ledger and compare with live state. */
export const reconcile = (s: GameState): Reconciliation => {
  const t = totals(s.ops);
  const cashExpected =
    START_CASH + t.revenue - t.purchases - t.rent - t.expansion - t.withdrawals;
  const stockSum = new Map<string, number>();
  const lastAfter = new Map<string, number>();
  const brokenChains: number[] = [];
  for (const op of s.ops) {
    const sign = op.type === "sale" ? -1 : op.type === "delivery" ? 1 : 0;
    if (!sign) continue;
    for (const i of op.items) {
      const key = `${op.storeId}:${i.sku}`;
      stockSum.set(key, (stockSum.get(key) ?? 0) + sign * i.qty);
      if ((lastAfter.get(key) ?? 0) !== i.stockBefore) brokenChains.push(op.id);
      lastAfter.set(key, i.stockAfter);
    }
  }
  const stock = s.stores.flatMap((st) =>
    Object.entries(st.stock).map(([sku, actual]) => ({
      storeId: st.id,
      sku,
      actual,
      expected: stockSum.get(`${st.id}:${sku}`) ?? 0,
    })),
  );
  const ok =
    cashExpected === s.cash &&
    t.withdrawals === s.ownerPocket &&
    brokenChains.length === 0 &&
    stock.every((c) => c.expected === c.actual);
  return {
    cashExpected,
    cashActual: s.cash,
    pocketExpected: t.withdrawals,
    pocketActual: s.ownerPocket,
    stock,
    brokenChains,
    ok,
  };
};
