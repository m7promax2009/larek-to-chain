import { describe, expect, test } from "vitest";
import { productBySku, STAGES, START_CASH } from "./catalog";
import {
  addRule,
  createGame,
  initialForecast,
  orderGoods,
  resetAdaptation,
  serveCustomer,
  setPrice,
  simulateDays,
  upgradeStage,
  withdraw,
} from "./engine";
import { reconcile, totals } from "./ledger";
import type { GameState } from "./types";

const must = (r: {
  state: GameState;
  ok: boolean;
  message: string;
}): GameState => {
  if (!r.ok) throw new Error(r.message);
  return r.state;
};

/** Plays a reasonable owner: restock everything to capacity every morning, upgrade whenever possible. */
const playDays = (s: GameState, days: number): GameState => {
  let g = s;
  for (let i = 0; i < days; i++) {
    for (const st of g.stores) {
      for (const sku of Object.keys(st.stock)) {
        const need =
          STAGES[g.stage].capacityPerSku -
          g.stores.find((x) => x.id === st.id)!.stock[sku];
        if (need > 0) g = orderGoods(g, st.id, sku, need).state;
      }
    }
    g = must(simulateDays(g, 1));
    const up = upgradeStage(g);
    if (up.ok) g = up.state;
  }
  return g;
};

describe("operations", () => {
  test("delivery adds stock and takes cash; sale does the opposite", () => {
    const g0 = createGame();
    const water = productBySku("water");
    const g1 = must(orderGoods(g0, "s1", "water", 10));
    expect(g1.stores[0].stock.water).toBe(10);
    expect(g1.cash).toBe(START_CASH - 10 * water.buyPrice);
    expect(g0.stores[0].stock.water).toBe(0); // input state untouched

    const g2 = simulateDays(g1, 1).state;
    const sold = totals(g2.ops).unitsSold;
    expect(sold).toBeGreaterThan(0);
    expect(g2.stores[0].stock.water).toBeGreaterThanOrEqual(0);
  });

  test("cannot sell what is not there: empty shelf makes lost_sale, not a sale", () => {
    const g = serveCustomer(createGame(), "s1");
    expect(g.ok).toBe(false);
    expect(g.state.ops.at(-1)!.type).toBe("lost_sale");
    expect(g.state.cash).toBe(START_CASH);
  });

  test("order without enough cash is rejected whole and logged", () => {
    const g = orderGoods(createGame(), "s1", "tea", 30); // 30 × 12 000 = 360 000 > 300 000
    expect(g.ok).toBe(false);
    expect(g.state.cash).toBe(START_CASH);
    expect(g.state.stores[0].stock.tea).toBe(0);
    expect(g.state.ops.at(-1)!.type).toBe("rejected_order");
    expect(g.message).toContain("не хватает денег");
  });

  test("order is clamped to warehouse capacity", () => {
    const g = must(orderGoods(createGame(), "s1", "water", 500));
    expect(g.stores[0].stock.water).toBe(STAGES[0].capacityPerSku);
  });

  test("invalid input is refused without touching state", () => {
    const g0 = createGame();
    expect(orderGoods(g0, "s1", "water", -3).state).toBe(g0);
    expect(orderGoods(g0, "s1", "water", 1.5).ok).toBe(false);
    expect(withdraw(g0, START_CASH + 1).ok).toBe(false);
    expect(setPrice(g0, "s1", "water", 0).ok).toBe(false);
  });
});

describe("money", () => {
  test("withdrawal goes to owner pocket and is not an expense", () => {
    const g = must(withdraw(createGame(), 100_000));
    const t = totals(g.ops);
    expect(g.ownerPocket).toBe(100_000);
    expect(g.cash).toBe(START_CASH - 100_000);
    expect(t.result).toBe(0);
    expect(t.withdrawals).toBe(100_000);
  });
});

describe("long run", () => {
  test("120 played days: ledger reconciles exactly, stock never negative, business grows", () => {
    let g = playDays(createGame(7), 120);
    g = must(withdraw(g, Math.floor(g.cash / 3)));
    const rec = reconcile(g);
    expect(rec.ok).toBe(true);
    expect(rec.brokenChains).toEqual([]);
    for (const op of g.ops)
      for (const i of op.items) expect(i.stockAfter).toBeGreaterThanOrEqual(0);
    expect(g.stage).toBeGreaterThanOrEqual(1);
    expect(g.ops.length).toBeGreaterThan(1000);
  });

  test("same seed gives the same simulation", () => {
    const a = playDays(createGame(99), 15);
    const b = playDays(createGame(99), 15);
    expect(a.cash).toBe(b.cash);
    expect(a.ops.length).toBe(b.ops.length);
  });
});

describe("adaptation", () => {
  test("forecast learns district demand, affects future only, and resets", () => {
    const g = playDays(createGame(3), 25);
    const fc = g.adaptation.forecast.s1;
    // Market district: bread ×1.6, snacks ×0.6 — the forecast must move in those directions.
    expect(fc.bread).toBeGreaterThan(initialForecast(g.stage, "bread"));
    expect(fc.snacks).toBeLessThan(initialForecast(g.stage, "snacks"));
    expect(g.adaptation.log.length).toBeGreaterThan(0);

    const opsBefore = g.ops;
    const r = must(resetAdaptation(g));
    expect(r.ops).toEqual(opsBefore);
    expect(r.adaptation.log).toEqual([]);
    expect(r.adaptation.forecast.s1.bread).toBe(
      initialForecast(r.stage, "bread"),
    );
  });

  test("automation rule fires next morning and is marked auto", () => {
    let g = playDays(createGame(5), 60);
    expect(g.stage).toBeGreaterThanOrEqual(1);
    g = must(
      addRule(g, {
        storeId: "all",
        sku: "all",
        threshold: 15,
        mode: "forecast",
        amount: 3,
        enabled: true,
      }),
    );
    g = must(simulateDays(g, 3));
    const auto = g.ops.filter((o) => o.cause === "auto");
    expect(auto.length).toBeGreaterThan(0);
    expect(auto[0].note).toContain("Правило #1");
    expect(reconcile(g).ok).toBe(true);
  });
});
