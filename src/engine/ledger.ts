import type { GameState, Op } from "./types";

export interface Totals {
  revenue: number;
  rewards: number;
  purchases: number;
  rent: number;
  expansion: number;
  upgrades: number;
  fines: number;
  /** Result = revenue + rewards − purchases − rent − expansion − upgrades − fines. Withdrawals are NOT expenses. */
  result: number;
  withdrawals: number;
  unitsSold: number;
  unitsLost: number;
  lostOutOfStock: number;
  lostExpensive: number;
  lostQueue: number;
  customers: number;
  happy: number;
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

/** Ops are appended in day order: the tail from `day` on, found by walking back — O(ops of those days), not O(all). */
export const opsSince = (ops: Op[], day: number): Op[] => {
  let k = ops.length;
  while (k > 0 && ops[k - 1].day >= day) k--;
  return ops.slice(k);
};

const EMPTY: Totals = {
  revenue: 0,
  rewards: 0,
  purchases: 0,
  rent: 0,
  expansion: 0,
  upgrades: 0,
  fines: 0,
  result: 0,
  withdrawals: 0,
  unitsSold: 0,
  unitsLost: 0,
  lostOutOfStock: 0,
  lostExpensive: 0,
  lostQueue: 0,
  customers: 0,
  happy: 0,
  count: 0,
};

/** Which Totals field each cash-moving op type feeds, with the sign that makes the field positive. */
const MONEY_FIELD: Partial<Record<Op["type"], [keyof Totals, 1 | -1]>> = {
  sale: ["revenue", 1],
  reward: ["rewards", 1],
  delivery: ["purchases", -1],
  rent: ["rent", -1],
  expansion: ["expansion", -1],
  upgrade: ["upgrades", -1],
  event: ["fines", -1],
  withdrawal: ["withdrawals", -1],
};

export const totals = (ops: Op[], f: OpFilter = {}): Totals => {
  const t: Totals = { ...EMPTY };
  for (const op of ops) {
    if (!matches(op, f)) continue;
    t.count++;
    const money = MONEY_FIELD[op.type];
    if (money) t[money[0]] += money[1] * op.cashDelta;
    if (op.type === "sale") {
      t.unitsSold += op.items.reduce((s, i) => s + i.qty, 0);
      t.customers++;
      if (op.mood === "happy") t.happy++;
    }
    if (op.type === "lost_sale") {
      if (op.mood === "angry") t.customers++;
      for (const i of op.items) {
        t.unitsLost += i.qty;
        if (i.reason === "too_expensive") t.lostExpensive += i.qty;
        else if (i.reason === "queue") t.lostQueue += i.qty;
        else t.lostOutOfStock += i.qty;
      }
    }
  }
  t.result =
    t.revenue +
    t.rewards -
    t.purchases -
    t.rent -
    t.expansion -
    t.upgrades -
    t.fines;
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
  /** The same cash rebuilt from the per-category breakdown — proves no op type is missing from the P&L. */
  cashByCategories: number;
  pocketExpected: number;
  pocketActual: number;
  stock: StockCheck[];
  brokenChains: number[];
  ok: boolean;
}

/** Rebuild cash, owner pocket and every stock level purely from the ledger and compare with live state. */
export const reconcile = (s: GameState): Reconciliation => {
  const t = totals(s.ops);
  const cashExpected = s.ops.reduce(
    (sum, op) => sum + op.cashDelta,
    s.startCash,
  );
  const cashByCategories = s.startCash + t.result - t.withdrawals;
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
    cashByCategories === s.cash &&
    t.withdrawals === s.ownerPocket &&
    brokenChains.length === 0 &&
    stock.every((c) => c.expected === c.actual);
  return {
    cashExpected,
    cashActual: s.cash,
    cashByCategories,
    pocketExpected: t.withdrawals,
    pocketActual: s.ownerPocket,
    stock,
    brokenChains,
    ok,
  };
};
