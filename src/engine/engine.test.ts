import { describe, expect, test } from "vitest";
import { observedDemand } from "./adaptation";
import { STAGES, START_CASH, productBySku } from "./catalog";
import {
  addRule,
  advanceLive,
  buyUpgrade,
  canPrestige,
  capacityOf,
  createGame,
  initialForecast,
  orderGoods,
  resetAdaptation,
  restockAll,
  serveWalkIn,
  setPrice,
  simulateDays,
  upgradeStage,
  wholesalePrice,
  withdraw,
} from "./engine";
import { reconcile, totals } from "./ledger";
import { advise, answer, applyAdvice } from "./partner";
import { agentSnapshot, runAgentTool } from "./agent";
import { AGENT_TOOLS } from "../../api/agent";
import type { GameState } from "./types";

const must = (r: {
  state: GameState;
  ok: boolean;
  message: string;
}): GameState => {
  if (!r.ok) throw new Error(r.message);
  return r.state;
};

/** A reasonable owner: restock every morning, buy affordable upgrades, grow whenever possible. */
const playDays = (s: GameState, days: number, upgrades = true): GameState => {
  let g = s;
  for (let i = 0; i < days; i++) {
    for (const st of g.stores) g = restockAll(g, st.id).state;
    g = must(simulateDays(g, 1));
    const up = upgradeStage(g);
    if (up.ok) g = up.state;
    if (upgrades && g.cash > 2_000_000) {
      for (const id of ["cashier", "shelves", "neon"] as const) {
        const r = buyUpgrade(g, g.stores[0].id, id);
        if (r.ok && r.state.cash > 1_000_000) g = r.state;
      }
    }
  }
  return g;
};

describe("operations", () => {
  test("delivery adds stock and takes cash at the live wholesale price", () => {
    const g0 = createGame();
    const unit = wholesalePrice(g0, "water");
    const g1 = must(orderGoods(g0, "s1", "water", 10));
    expect(g1.stores[0].stock.water).toBe(10);
    expect(g1.cash).toBe(START_CASH - 10 * unit);
    expect(g1.ops.at(-1)!.items[0].unitPrice).toBe(unit);
    expect(g0.stores[0].stock.water).toBe(0); // input state untouched
  });

  test("cannot sell what is not there: empty shelf → lost_sale out_of_stock, angry customer", () => {
    const r = serveWalkIn(createGame(), "s1");
    const op = r.state.ops.at(-1)!;
    expect(op.type).toBe("lost_sale");
    expect(op.items.every((i) => i.reason === "out_of_stock")).toBe(true);
    expect(op.mood).toBe("angry");
    expect(r.state.cash).toBe(START_CASH);
  });

  test("order without enough cash is rejected whole and logged", () => {
    const r = orderGoods(createGame(), "s1", "snacks", 40); // 40 × ~6000 = 240k < 300k → ok; then another 40 fails
    const r2 = orderGoods(must(r), "s1", "soda", 40);
    expect(r2.ok).toBe(false);
    expect(r2.state.ops.at(-1)!.type).toBe("rejected_order");
    expect(r2.message).toContain("не хватает денег");
    expect(r2.state.stores[0].stock.soda).toBe(0);
  });

  test("order is clamped to warehouse capacity", () => {
    const g = must(orderGoods(createGame(), "s1", "water", 500));
    expect(g.stores[0].stock.water).toBe(capacityOf(0, g.stores[0]));
  });

  test("invalid input is refused without touching state", () => {
    const g0 = createGame();
    expect(orderGoods(g0, "s1", "water", -3).state).toBe(g0);
    expect(orderGoods(g0, "s1", "water", 1.5).ok).toBe(false);
    expect(withdraw(g0, START_CASH + 1).ok).toBe(false);
    expect(setPrice(g0, "s1", "water", 0).ok).toBe(false);
  });

  test("too expensive: price far above base makes customers leave and is NOT counted as demand", () => {
    let g = must(restockAll(createGame(3), "s1"));
    for (const sku of Object.keys(g.stores[0].prices))
      g = must(setPrice(g, "s1", sku, productBySku(sku).basePrice * 3));
    for (let i = 0; i < 15; i++) g = serveWalkIn(g, "s1").state;
    const pricey = g.ops.filter(
      (o) =>
        o.type === "lost_sale" &&
        o.items.some((i) => i.reason === "too_expensive"),
    );
    expect(pricey.length).toBeGreaterThan(5);
    const obs = observedDemand(g.ops, g.day, "s1");
    const lostExpensive = totals(g.ops).lostExpensive;
    const sold = totals(g.ops).unitsSold;
    const observedTotal = Object.values(obs).reduce((a, b) => a + b, 0);
    expect(observedTotal).toBe(
      sold + totals(g.ops).lostOutOfStock + totals(g.ops).lostQueue,
    );
    expect(lostExpensive).toBeGreaterThan(0);
  });
});

describe("money", () => {
  test("withdrawal goes to owner pocket and is not an expense", () => {
    const g = must(withdraw(createGame(), 100_000));
    const t = totals(g.ops);
    expect(g.ownerPocket).toBe(100_000);
    expect(t.result).toBe(0);
    expect(t.withdrawals).toBe(100_000);
  });

  test("upgrade is a ledger expense and changes capacity", () => {
    let g = createGame();
    const cap0 = capacityOf(0, g.stores[0]);
    g = must(buyUpgrade(g, "s1", "shelves"));
    expect(capacityOf(0, g.stores[0])).toBeGreaterThan(cap0);
    expect(totals(g.ops).upgrades).toBe(START_CASH - g.cash);
    expect(reconcile(g).ok).toBe(true);
  });
});

describe("long run", () => {
  test("150 days with events, fines, prizes, upgrades and price swings: ledger reconciles exactly", () => {
    let g = playDays(createGame(7), 150);
    g = must(withdraw(g, Math.floor(g.cash / 3)));
    const rec = reconcile(g);
    expect(rec.brokenChains).toEqual([]);
    expect(rec.cashExpected).toBe(g.cash);
    expect(rec.cashByCategories).toBe(g.cash);
    expect(rec.ok).toBe(true);
    for (const op of g.ops)
      for (const i of op.items) expect(i.stockAfter).toBeGreaterThanOrEqual(0);
    expect(g.stage).toBeGreaterThanOrEqual(2);
    const types = new Set(g.ops.map((o) => o.type));
    for (const t of [
      "sale",
      "lost_sale",
      "delivery",
      "rent",
      "expansion",
      "upgrade",
      "reward",
    ] as const)
      expect(types.has(t)).toBe(true);
    expect(
      g.events.length + g.ops.filter((o) => o.type === "event").length,
    ).toBeGreaterThan(0);
  });

  test("same seed gives the same simulation", () => {
    const a = playDays(createGame(99), 20);
    const b = playDays(createGame(99), 20);
    expect(a.cash).toBe(b.cash);
    expect(a.ops.length).toBe(b.ops.length);
  });

  test("live day (step by step) and instant close produce the same ledger", () => {
    const base = must(restockAll(createGame(11), "s1"));
    let live = base;
    for (let f = 0.05; f <= 1; f += 0.05) live = advanceLive(live, f);
    live = must(simulateDays(live, 1));
    const instant = must(simulateDays(base, 1));
    expect(live.ops.map((o) => [o.type, o.cashDelta, o.persona])).toEqual(
      instant.ops.map((o) => [o.type, o.cashDelta, o.persona]),
    );
    expect(live.cash).toBe(instant.cash);
  });
});

describe("adaptation", () => {
  test("forecast follows the EMA rule on observed demand, and reset restores it without touching ops", () => {
    const g = playDays(createGame(3), 12, false);
    const lastDay = g.day - 1;
    const changes = g.adaptation.log.filter((e) => e.day === lastDay);
    expect(changes.length).toBeGreaterThan(0);
    for (const e of changes) {
      const anchor = initialForecast(g.stage, e.sku);
      const raw = e.before * 0.7 + 0.3 * e.observed;
      expect(e.after).toBeCloseTo(
        Math.min(anchor * 4, Math.max(anchor * 0.25, raw)),
        6,
      );
    }
    const r = must(resetAdaptation(g));
    expect(r.ops).toEqual(g.ops);
    expect(r.adaptation.log).toEqual([]);
    expect(r.adaptation.forecast.s1.water).toBe(
      initialForecast(r.stage, "water"),
    );
  });

  test("automation rule fires next morning and is marked auto", () => {
    let g = playDays(createGame(5), 40);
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

describe("virtual partner", () => {
  test("empty shelves → urgent order advice with real numbers; Apply writes a partner delivery", () => {
    const g = createGame();
    const tips = advise(g);
    const order = tips.find((t) => t.action?.kind === "restock");
    expect(order?.level).toBe("urgent");
    expect(order?.basis.join(" ")).toMatch(/остаток 0, прогноз \d/);
    const r = must(applyAdvice(g, order!.action!));
    expect(r.ops.at(-1)!.cause).toBe("partner");
    expect(r.ops.at(-1)!.type).toBe("delivery");
  });

  test("chat understands Russian and Uzbek questions", () => {
    const g = playDays(createGame(2), 3);
    expect(answer(g, "почему упала выручка?").text).toContain("выручка");
    expect(answer(g, "nima zakaz qilay").text).toMatch(/Заказ|заказ/);
  });

  test("prestige needs a chain of 3+ stores", () => {
    expect(canPrestige(createGame())).toBe(false);
    expect(STAGES.length).toBe(4);
  });
});

describe('persistence', () => {
  test('a fresh and a long-played game both pass the save validator', async () => {
    const { isGameState } = await import('../useGame')
    expect(isGameState(createGame())).toBe(true)
    expect(isGameState(JSON.parse(JSON.stringify(playDays(createGame(4), 30))))).toBe(true)
    expect(isGameState({ version: 1 })).toBe(false)
  })

  test('partner merges several empty shelves into one restock tip that works', () => {
    const g = createGame()
    const tip = advise(g).find((t) => t.action?.kind === 'restock')
    expect(tip).toBeDefined()
    const r = must(applyAdvice(g, tip!.action!))
    expect(r.ops.every((o) => o.cause === 'partner')).toBe(true)
    expect(reconcile(r).ok).toBe(true)
  })
})

describe('market events', () => {
  test('a supply shock raises today\'s price on its own days only and never compounds into the market walk', () => {
    const g = createGame(8)
    const base = wholesalePrice(g, 'water')
    const shocked: GameState = { ...g, events: [{ id: 99, kind: 'supply', title: 't', text: 't', startDay: g.day, endDay: g.day + 1, wholesale: { water: 1.25 } }] }
    expect(wholesalePrice(shocked, 'water')).toBe(Math.round((base * 1.25) / 100) * 100)
    const after = must(simulateDays(shocked, 3))
    expect(after.market.mult.water).toBeGreaterThan(0.69)
    expect(after.market.mult.water).toBeLessThan(1.3)
    expect(wholesalePrice(after, 'water')).toBe(Math.round((productBySku('water').buyPrice * after.market.mult.water) / 100) * 100)
  })
})

describe("AI agent tools", () => {
  test("a model tool call runs through the engine, is logged as the agent and the ledger still reconciles", () => {
    const g = createGame();
    const restocked = must(runAgentTool(g, "restock_all", { storeId: "s1" }));
    const sku = Object.keys(restocked.stores[0].stock)[0];
    const priced = must(runAgentTool(restocked, "set_price", { storeId: "s1", sku, price: productBySku(sku).basePrice + 500 }));
    const agentOps = priced.ops.filter((o) => o.cause === "agent");
    expect(agentOps.some((o) => o.type === "delivery")).toBe(true);
    expect(agentOps.at(-1)!.type).toBe("price_change");
    expect(agentOps.find((o) => o.type === "delivery")!.note).toMatch(/^ИИ-агент: /);
    expect(reconcile(priced).ok).toBe(true);
    expect(agentSnapshot(priced)).toMatch(/Точка s1/);
  });

  test("untrusted arguments are refused and the state is left untouched", () => {
    const g = createGame();
    for (const [name, args] of [
      ["restock_all", { storeId: "nope" }],
      ["order_goods", { storeId: "s1", sku: "caviar", qty: 5 }],
      ["order_goods", { storeId: "s1", sku: Object.keys(g.stores[0].stock)[0], qty: 2.5 }],
      ["buy_upgrade", { storeId: "s1", id: "__proto__" }],
      ["drop_table", {}],
    ] as const) {
      const r = runAgentTool(g, name, args as Record<string, unknown>);
      expect(r.ok).toBe(false);
      expect(r.state).toBe(g);
    }
  });
});

test("every tool the server offers the model is one the client can execute", () => {
  const g = createGame();
  for (const t of AGENT_TOOLS) {
    expect(runAgentTool(g, t.name, { storeId: "s1" }).message).not.toMatch(/Неизвестное действие/);
  }
});
