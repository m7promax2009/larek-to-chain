import {
  createAdaptation,
  forecastFor,
  rescaleForecast,
  updateForecast,
} from "./adaptation";
import {
  DISTRICTS,
  NEW_STORE_COST,
  LOYALTY_START,
  STAGES,
  STAGE_COST_MULT,
  START_CASH,
  UPGRADES,
  productBySku,
  type UpgradeId,
} from "./catalog";
import { makeChallenge, settleChallenge } from "./challenges";
import {
  availableProducts,
  capacityOf,
  draftOf,
  fmt,
  isPosInt,
  pushOp,
  storeOf,
  wholesalePrice,
  type Result,
} from "./core";
import {
  makeCustomer,
  planDay,
  serveCustomer,
  servePlanned,
} from "./customers";
import { rollEvents } from "./events";
import { createMarket, moveMarket } from "./market";
import type { AutomationRule, Cause, GameState, Op, Store } from "./types";

export type { Result } from "./core";
export {
  availableProducts,
  capacityOf,
  checkoutCapacity,
  wholesalePrice,
  stageScale,
} from "./core";
export { initialForecast } from "./adaptation";

// ---------- setup ----------

const makeStore = (index: number, stage: number): Store => {
  const district = DISTRICTS[index];
  const skus = availableProducts(stage);
  return {
    id: `s${index + 1}`,
    name: district.storeName,
    district: district.name,
    stock: Object.fromEntries(skus.map((p) => [p.sku, 0])),
    prices: Object.fromEntries(skus.map((p) => [p.sku, p.basePrice])),
    upgrades: { shelves: 0, cashier: 0, neon: 0, ads: 0, night: 0 },
    loyalty: LOYALTY_START,
  };
};

/** Morning of the current day: city events, today's challenge, today's customers. Idempotent. */
const beginDay = (d: GameState): void => {
  d.challenge = makeChallenge(d);
  d.plan = planDay(d);
};

const openDay = (d: GameState): void => {
  if (d.plan?.day === d.day) return;
  rollEvents(d);
  beginDay(d);
};

export const createGame = (seed = 42, prestige = 0): GameState => {
  const store = makeStore(0, 0);
  const startCash = Math.round(START_CASH * (1 + 0.5 * prestige));
  const g: GameState = {
    version: 2,
    day: 1,
    stage: 0,
    startCash,
    cash: startCash,
    ownerPocket: 0,
    seed,
    rngCalls: 0,
    stores: [store],
    ops: [],
    nextOpId: 1,
    rules: [],
    nextRuleId: 1,
    adaptation: createAdaptation([store.id], 0),
    market: createMarket(),
    events: [],
    nextEventId: 1,
    plan: null,
    challenge: null,
    prestige,
  };
  openDay(g);
  return g;
};

// ---------- purchases ----------

/** Buy at the live wholesale price. Not enough cash → the whole order is refused and logged; no partial buys. */
export const orderInto = (
  d: GameState,
  storeId: string,
  sku: string,
  wanted: number,
  cause: Cause,
  why: string,
): Op => {
  const store = storeOf(d, storeId);
  const product = productBySku(sku);
  const before = store.stock[sku];
  const space = capacityOf(d.stage, store) - before;
  const label = `${product.name} ×${wanted}`;
  if (space <= 0)
    return pushOp(d, {
      type: "rejected_order",
      storeId,
      cause,
      note: `${why}${label}: склад полон (${before} шт.)`,
    });
  const qty = Math.min(wanted, space);
  const unit = wholesalePrice(d, sku);
  const cost = qty * unit;
  if (cost > d.cash) {
    return pushOp(d, {
      type: "rejected_order",
      storeId,
      cause,
      note: `${why}${label}: не хватает денег — нужно ${fmt(cost)}, в кассе ${fmt(d.cash)}`,
    });
  }
  store.stock[sku] = before + qty;
  const clamp = qty < wanted ? ` (урезано до ${qty}: место на складе)` : "";
  return pushOp(d, {
    type: "delivery",
    storeId,
    cause,
    cashDelta: -cost,
    items: [
      {
        sku,
        qty,
        unitPrice: unit,
        stockBefore: before,
        stockAfter: before + qty,
      },
    ],
    note: `${why}Поставка ${product.name} ×${qty} по ${fmt(unit)}${clamp}`,
  });
};

export const orderGoods = (
  s: GameState,
  storeId: string,
  sku: string,
  qty: number,
  cause: Cause = "manual",
): Result => {
  if (!isPosInt(qty))
    return {
      state: s,
      ok: false,
      message: "Количество должно быть целым числом больше 0",
    };
  const d = draftOf(s);
  const op = orderInto(
    d,
    storeId,
    sku,
    qty,
    cause,
    whyOf(cause),
  );
  return { state: d, ok: op.type === "delivery", message: op.note };
};

/** Days of stock that «Пополнить склад» buys, using the adaptive forecast. */
const whyOf = (cause: Cause): string =>
  cause === "partner" ? "Совет партнёра: " : cause === "agent" ? "ИИ-агент: " : "";

export const RESTOCK_DAYS = 3

/**
 * One click restock: bring every product up to forecast × 3 days (capped by shelf space).
 * If cash is short, every line is scaled down by the same share, so no product is left empty.
 */
export const restockAll = (s: GameState, storeId: string, cause: Cause = 'manual'): Result => {
  const d = draftOf(s)
  const store = storeOf(d, storeId)
  const cap = capacityOf(d.stage, store)
  const fc = d.adaptation.forecast[storeId]
  const needs = availableProducts(d.stage)
    .map((p) => ({ sku: p.sku, qty: Math.min(cap, Math.ceil(fc[p.sku] * RESTOCK_DAYS)) - store.stock[p.sku] }))
    .filter((n) => n.qty > 0)
  if (!needs.length) return { state: s, ok: false, message: `Запаса уже хватает на ${RESTOCK_DAYS} дня по прогнозу` }
  const total = needs.reduce((sum, n) => sum + n.qty * wholesalePrice(d, n.sku), 0)
  const share = Math.min(1, Math.max(0, d.cash) / total)
  const scaled = needs.map((n) => ({ ...n, qty: Math.floor(n.qty * share) })).filter((n) => n.qty > 0)
  if (!scaled.length) return { state: s, ok: false, message: `Не хватает денег: нужно ${fmt(total)}, в кассе ${fmt(d.cash)}` }
  const ops = scaled.map((n) => orderInto(d, storeId, n.sku, n.qty, cause, whyOf(cause)))
  const spent = -ops.reduce((sum, o) => sum + o.cashDelta, 0)
  const partial = share < 1 ? ` Денег хватило на ${Math.round(share * 100)}% — взяли каждого товара понемногу.` : ''
  return { state: d, ok: true, message: `Пополнено ${ops.length} товаров на ${fmt(spent)} — запас на ~${RESTOCK_DAYS} дня по прогнозу.${partial}` }
}

// ---------- customers & the day ----------

/** A walk-in customer right now (button «Позвать покупателя»). */
export const serveWalkIn = (s: GameState, storeId: string): Result => {
  const d = draftOf(s);
  const store = storeOf(d, storeId);
  const op = serveCustomer(d, makeCustomer(d, store, 0.5), "manual", false);
  return {
    state: d,
    ok: op.type === "sale",
    message: op.quote ? `«${op.quote}» — ${op.note}` : op.note,
  };
};

/** Live mode: serve everyone whose arrival time is before `fraction` of the day. */
export const advanceLive = (s: GameState, fraction: number): GameState => {
  if (
    !s.plan ||
    s.plan.cursor >= s.plan.queue.length ||
    (s.plan.queue[s.plan.cursor]?.at ?? 2) > fraction
  )
    return s;
  const d = draftOf(s);
  servePlanned(d, fraction, "sim");
  return d;
};

const ruleTargets = (d: GameState, rule: AutomationRule): [Store, string][] => {
  const stores =
    rule.storeId === "all"
      ? d.stores
      : d.stores.filter((s) => s.id === rule.storeId);
  const skus = availableProducts(d.stage).map((p) => p.sku);
  return stores.flatMap((st) =>
    (rule.sku === "all" ? skus : skus.filter((x) => x === rule.sku)).map(
      (sku): [Store, string] => [st, sku],
    ),
  );
};

const runAutomation = (d: GameState): void => {
  if (!STAGES[d.stage].automation) return;
  const done = new Set<string>();
  for (const rule of d.rules) {
    if (!rule.enabled) continue;
    for (const [store, sku] of ruleTargets(d, rule)) {
      const key = `${store.id}:${sku}`;
      const stock = store.stock[sku];
      if (done.has(key) || stock >= rule.threshold) continue;
      done.add(key);
      const forecast = d.adaptation.forecast[store.id][sku];
      const qty =
        rule.mode === "fixed"
          ? rule.amount
          : Math.max(1, Math.ceil(forecast * rule.amount) - stock);
      const how =
        rule.mode === "fixed"
          ? `${rule.amount} шт.`
          : `прогноз ${forecast.toFixed(1)}/день × ${rule.amount} дн.`;
      orderInto(
        d,
        store.id,
        sku,
        qty,
        "auto",
        `Правило #${rule.id} (остаток ${stock} < ${rule.threshold}, заказ: ${how}): `,
      );
    }
  }
};

/** Evening → next morning: remaining customers, rent, prize, forecast learning, market, automation, new plan. */
const closeDay = (d: GameState): void => {
  servePlanned(d, 2, "sim");
  const rent = STAGES[d.stage].rentPerStore;
  for (const store of d.stores)
    pushOp(d, {
      type: "rent",
      storeId: store.id,
      cashDelta: -rent,
      cause: "sim",
      note: `Аренда за день ${d.day}`,
    });
  settleChallenge(d);
  updateForecast(d);
  // Loyalty slowly drifts back to neutral, so one bad day does not doom a store forever.
  for (const store of d.stores) store.loyalty += (LOYALTY_START - store.loyalty) * 0.08;
  d.day += 1;
  d.plan = null;
  // Events first: a supply shock rolled this morning must already show in today's price and automation.
  rollEvents(d);
  moveMarket(d);
  runAutomation(d);
  beginDay(d);
};

export const simulateDays = (s: GameState, days: number): Result => {
  if (!isPosInt(days) || days > 365)
    return { state: s, ok: false, message: "Дней: от 1 до 365" };
  const d = draftOf(s);
  const firstOp = d.nextOpId;
  const cash0 = d.cash;
  for (let i = 0; i < days; i++) {
    openDay(d);
    closeDay(d);
  }
  const delta = d.cash - cash0;
  return {
    state: d,
    ok: true,
    message: `${days === 1 ? "День закрыт" : `Прожито дней: ${days}`}. Операций: ${d.nextOpId - firstOp}. Касса ${delta >= 0 ? "+" : ""}${fmt(delta)}. Сейчас день ${d.day}.`,
  };
};

// ---------- rules & adaptation ----------

export const addRule = (
  s: GameState,
  rule: Omit<AutomationRule, "id">,
): Result => {
  if (!STAGES[s.stage].automation)
    return {
      state: s,
      ok: false,
      message: "Автоматизация открывается на этапе «Магазин»",
    };
  if (
    !Number.isInteger(rule.threshold) ||
    rule.threshold < 1 ||
    !isPosInt(rule.amount)
  ) {
    return {
      state: s,
      ok: false,
      message: "Порог и количество должны быть целыми числами больше 0",
    };
  }
  const d = draftOf(s);
  d.rules.push({ ...rule, id: d.nextRuleId++ });
  return {
    state: d,
    ok: true,
    message: `Правило #${d.nextRuleId - 1} добавлено. Сработает утром следующего дня.`,
  };
};

export const updateRules = (
  s: GameState,
  rules: AutomationRule[],
): GameState => ({ ...s, rules });

export const resetAdaptation = (s: GameState): Result => {
  const d = draftOf(s);
  d.adaptation = createAdaptation(
    d.stores.map((st) => st.id),
    d.stage,
  );
  return {
    state: d,
    ok: true,
    message:
      "Прогноз спроса сброшен к начальным значениям. Прошлые операции не изменены.",
  };
};

// ---------- money & growth ----------

export const withdraw = (s: GameState, amount: number): Result => {
  if (!isPosInt(amount))
    return {
      state: s,
      ok: false,
      message: "Сумма должна быть целым числом больше 0",
    };
  if (amount > s.cash)
    return { state: s, ok: false, message: `В кассе только ${fmt(s.cash)}` };
  const d = draftOf(s);
  d.ownerPocket += amount;
  pushOp(d, {
    type: "withdrawal",
    storeId: d.stores[0].id,
    cashDelta: -amount,
    cause: "manual",
    note: `Владелец забрал ${fmt(amount)}`,
  });
  return {
    state: d,
    ok: true,
    message: `Вы забрали ${fmt(amount)}. Это не расход магазина — сумма в «Кармане владельца».`,
  };
};

export const setPrice = (
  s: GameState,
  storeId: string,
  sku: string,
  price: number,
  cause: Cause = "manual",
): Result => {
  const p = productBySku(sku);
  if (!isPosInt(price) || price > p.basePrice * 5)
    return {
      state: s,
      ok: false,
      message: `Цена: целое число от 1 до ${fmt(p.basePrice * 5)}`,
    };
  const d = draftOf(s);
  const store = storeOf(d, storeId);
  const old = store.prices[sku];
  store.prices[sku] = price;
  pushOp(d, {
    type: "price_change",
    storeId,
    cause,
    note: `${p.name}: ${fmt(old)} → ${fmt(price)}`,
  });
  return {
    state: d,
    ok: true,
    message: `Цена «${p.name}» теперь ${fmt(price)}. Бухгалтер уходит, если цена выше базовой; дедушке почти всё равно.`,
  };
};

export const upgradeCost = (
  stage: number,
  id: UpgradeId,
  nextLevel: number,
): number => {
  const u = UPGRADES.find((x) => x.id === id);
  if (!u) throw new Error(`Unknown upgrade ${id}`);
  return (
    Math.round((u.cost * STAGE_COST_MULT[stage] * nextLevel) / 1000) * 1000
  );
};

export const buyUpgrade = (
  s: GameState,
  storeId: string,
  id: UpgradeId,
  cause: Cause = "manual",
): Result => {
  const u = UPGRADES.find((x) => x.id === id);
  if (!u) return { state: s, ok: false, message: "Неизвестное улучшение" };
  const level = storeOf(s, storeId).upgrades[id];
  if (level >= u.maxLevel)
    return { state: s, ok: false, message: `«${u.name}» уже на максимуме` };
  const cost = upgradeCost(s.stage, id, level + 1);
  if (cost > s.cash)
    return {
      state: s,
      ok: false,
      message: `«${u.name}» стоит ${fmt(cost)}, в кассе ${fmt(s.cash)}`,
    };
  const d = draftOf(s);
  const store = storeOf(d, storeId);
  store.upgrades[id] = level + 1;
  pushOp(d, {
    type: "upgrade",
    storeId,
    cashDelta: -cost,
    cause,
    note: `${u.icon} ${u.name} → уровень ${level + 1}`,
  });
  return {
    state: d,
    ok: true,
    message: `${u.icon} ${u.name}: уровень ${level + 1}. ${u.effect}.`,
  };
};

export const totalRevenue = (ops: Op[]): number =>
  ops.reduce((s, o) => (o.type === "sale" ? s + o.cashDelta : s), 0);

const addStore = (d: GameState): Store => {
  const store = makeStore(d.stores.length, d.stage);
  d.stores.push(store);
  d.adaptation.forecast[store.id] = forecastFor(d.stage);
  return store;
};

const applyStage = (d: GameState, stage: number): void => {
  rescaleForecast(d, d.stage, stage);
  d.stage = stage;
  for (const store of d.stores) {
    for (const p of availableProducts(stage)) {
      if (p.sku in store.stock) continue;
      store.stock[p.sku] = 0;
      store.prices[p.sku] = p.basePrice;
    }
  }
};

export const upgradeStage = (s: GameState, cause: Cause = "manual"): Result => {
  const next = STAGES[s.stage].next;
  if (!next)
    return { state: s, ok: false, message: "Вы уже на последнем этапе" };
  const rev = totalRevenue(s.ops);
  if (rev < next.revenue || s.cash < next.cash) {
    return {
      state: s,
      ok: false,
      message: `Нужно: выручка ${fmt(next.revenue)} (есть ${fmt(rev)}), касса ${fmt(next.cash)} (есть ${fmt(s.cash)})`,
    };
  }
  const d = draftOf(s);
  const target = d.stage + 1;
  pushOp(d, {
    type: "expansion",
    storeId: d.stores[0].id,
    cashDelta: -next.cost,
    cause,
    note: `Переход: ${STAGES[target].name}`,
  });
  applyStage(d, target);
  if (target === STAGES.length - 1) addStore(d);
  // Today's customers were planned for the old stage; the new stage starts with tomorrow's plan.
  return {
    state: d,
    ok: true,
    message: `Новый этап: ${STAGES[target].name}! Открыто: ${next.unlocks}`,
  };
};

export const openStore = (s: GameState, cause: Cause = "manual"): Result => {
  const stage = STAGES[s.stage];
  if (s.stores.length >= stage.maxStores)
    return {
      state: s,
      ok: false,
      message: `Максимум точек на этапе «${stage.name}»: ${stage.maxStores}`,
    };
  if (s.cash < NEW_STORE_COST)
    return {
      state: s,
      ok: false,
      message: `Новая точка стоит ${fmt(NEW_STORE_COST)}, в кассе ${fmt(s.cash)}`,
    };
  const d = draftOf(s);
  const store = addStore(d);
  pushOp(d, {
    type: "expansion",
    storeId: store.id,
    cashDelta: -NEW_STORE_COST,
    cause,
    note: `Открыт филиал «${store.name}» (${store.district})`,
  });
  return {
    state: d,
    ok: true,
    message: `Открыт филиал «${store.name}» в районе ${store.district}. Спрос там пока неизвестен — прогноз научится по продажам.`,
  };
};

/** What the empire would sell for: cash + goods at wholesale + half the money put into stores and upgrades. */
export const empireValue = (s: GameState): number => {
  const goods = s.stores.reduce(
    (sum, st) =>
      sum +
      Object.entries(st.stock).reduce(
        (a, [sku, n]) => a + n * wholesalePrice(s, sku),
        0,
      ),
    0,
  );
  const invested = s.ops
    .filter((o) => o.type === "expansion" || o.type === "upgrade")
    .reduce((a, o) => a - o.cashDelta, 0);
  return s.cash + goods + Math.round(invested / 2);
};

export const canPrestige = (s: GameState): boolean =>
  s.stage === STAGES.length - 1 && s.stores.length >= 3;

/** Sell the empire and start over: +50% start cash and +5% customers per prestige level. */
export const prestigeRestart = (s: GameState): Result => {
  if (!canPrestige(s))
    return {
      state: s,
      ok: false,
      message: "Продать империю можно на этапе «Торговая сеть» с 3+ точками",
    };
  const next = createGame((s.seed * 7 + s.day) % 100000, s.prestige + 1);
  return {
    state: next,
    ok: true,
    message: `Империя продана за ${fmt(empireValue(s))}! Престиж ${next.prestige}: старт с ${fmt(next.startCash)} и +${next.prestige * 5}% покупателей.`,
  };
};
