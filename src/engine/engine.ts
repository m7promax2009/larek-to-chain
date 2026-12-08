import {
  DISTRICTS,
  FORECAST_ALPHA,
  FORECAST_MAX_FACTOR,
  FORECAST_MIN_FACTOR,
  NEW_STORE_COST,
  PRICE_ELASTICITY,
  PRODUCTS,
  STAGES,
  START_CASH,
  productBySku,
  type Product,
} from "./catalog";
import { rngAt } from "./rng";
import type {
  AutomationRule,
  Cause,
  GameState,
  Op,
  OpItem,
  OpType,
  Store,
} from "./types";

export interface Result {
  state: GameState;
  ok: boolean;
  message: string;
}

/** Customer flow grows with the stage; it is part of both true demand and the initial forecast. */
export const stageScale = (stage: number): number =>
  STAGES[stage].customersPerDay / STAGES[0].customersPerDay;

export const availableProducts = (stage: number): Product[] =>
  PRODUCTS.filter((p) => p.unlockStage <= stage);

/** The starting forecast and the anchor for its clamp. Reset returns the forecast here. */
export const initialForecast = (stage: number, sku: string): number =>
  productBySku(sku).baseDemand * stageScale(stage);

export const priceFactor = (sku: string, price: number): number => {
  const f = (productBySku(sku).basePrice / price) ** PRICE_ELASTICITY;
  return Math.min(3, Math.max(0.05, f));
};

/** Hidden real demand of a district. The player and the forecast never read this directly. */
export const trueDemand = (
  state: GameState,
  store: Store,
  sku: string,
): number => {
  const district = DISTRICTS.find((d) => d.name === store.district);
  const mult = district?.mult[sku] ?? 1;
  return (
    productBySku(sku).baseDemand *
    mult *
    stageScale(state.stage) *
    priceFactor(sku, store.prices[sku])
  );
};

// ---------- draft helpers: every action works on a fresh copy, the input state is never touched ----------

const draftOf = (s: GameState): GameState => ({
  ...s,
  stores: s.stores.map((st) => ({
    ...st,
    stock: { ...st.stock },
    prices: { ...st.prices },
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
});

const rand = (d: GameState): number => rngAt(d.seed, d.rngCalls++);

const poisson = (d: GameState, lambda: number): number => {
  const limit = Math.exp(-lambda);
  let k = 0;
  let p = rand(d);
  while (p > limit) {
    k++;
    p *= rand(d);
  }
  return k;
};

const storeOf = (d: GameState, storeId: string): Store => {
  const s = d.stores.find((x) => x.id === storeId);
  if (!s) throw new Error(`Unknown store ${storeId}`);
  return s;
};

interface OpInput {
  type: OpType;
  storeId: string;
  items?: OpItem[];
  cashDelta?: number;
  cause: Cause;
  note: string;
}

const pushOp = (d: GameState, input: OpInput): Op => {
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

const isPosInt = (n: number): boolean => Number.isInteger(n) && n > 0;

const fmt = (n: number): string => `${n.toLocaleString("ru-RU")} сум`;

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
  };
};

const forecastFor = (stage: number): Record<string, number> =>
  Object.fromEntries(
    availableProducts(stage).map((p) => [p.sku, initialForecast(stage, p.sku)]),
  );

export const createGame = (seed = 42): GameState => {
  const store = makeStore(0, 0);
  return {
    version: 1,
    day: 1,
    stage: 0,
    cash: START_CASH,
    ownerPocket: 0,
    seed,
    rngCalls: 0,
    stores: [store],
    ops: [],
    nextOpId: 1,
    rules: [],
    nextRuleId: 1,
    adaptation: {
      alpha: FORECAST_ALPHA,
      forecast: { [store.id]: forecastFor(0) },
      log: [],
    },
  };
};

// ---------- purchases ----------

const orderInto = (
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
  const space = STAGES[d.stage].capacityPerSku - before;
  const label = `${product.name} ×${wanted}`;
  if (space <= 0) {
    return pushOp(d, {
      type: "rejected_order",
      storeId,
      cause,
      note: `${why}${label}: склад полон (${before} шт.)`,
    });
  }
  const qty = Math.min(wanted, space);
  const cost = qty * product.buyPrice;
  if (cost > d.cash) {
    // No partial buys: the order is refused whole and the reason stays in the ledger.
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
        unitPrice: product.buyPrice,
        stockBefore: before,
        stockAfter: before + qty,
      },
    ],
    note: `${why}Поставка ${product.name} ×${qty}${clamp}`,
  });
};

/** One click: order every product up to capacity. Each order is a separate ledger row; unaffordable ones are rejected. */
export const restockAll = (s: GameState, storeId: string): Result => {
  const d = draftOf(s);
  const store = storeOf(d, storeId);
  const cap = STAGES[d.stage].capacityPerSku;
  const ops = availableProducts(d.stage)
    .filter((p) => store.stock[p.sku] < cap)
    .map((p) =>
      orderInto(d, storeId, p.sku, cap - store.stock[p.sku], "manual", ""),
    );
  const ok = ops.filter((o) => o.type === "delivery").length;
  const bad = ops.length - ok;
  if (!ops.length) return { state: s, ok: false, message: "Склад уже полный" };
  return {
    state: d,
    ok: ok > 0,
    message: `Поставок: ${ok}${bad ? `, отклонено: ${bad} (см. «Операции»)` : ""}`,
  };
};

export const orderGoods = (
  s: GameState,
  storeId: string,
  sku: string,
  qty: number,
): Result => {
  if (!isPosInt(qty))
    return {
      state: s,
      ok: false,
      message: "Количество должно быть целым числом больше 0",
    };
  const d = draftOf(s);
  const op = orderInto(d, storeId, sku, qty, "manual", "");
  return { state: d, ok: op.type === "delivery", message: op.note };
};

// ---------- sales ----------

/** One customer with a basket of requested units. Sells what is in stock, records the rest as lost demand. */
const serveBasket = (
  d: GameState,
  store: Store,
  wanted: Record<string, number>,
  cause: Cause,
): Op => {
  const items: OpItem[] = [];
  const lost: OpItem[] = [];
  for (const [sku, qty] of Object.entries(wanted)) {
    const before = store.stock[sku];
    const sold = Math.min(qty, before);
    const price = store.prices[sku];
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
      });
  }
  const lostNote = lost.length
    ? `; не было: ${lost.map((i) => `${productBySku(i.sku).name} ×${i.qty}`).join(", ")}`
    : "";
  if (lost.length) {
    pushOp(d, {
      type: "lost_sale",
      storeId: store.id,
      items: lost,
      cause,
      note: `Покупатель не нашёл товар${lostNote}`,
    });
  }
  const revenue = items.reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
  const last = d.ops[d.ops.length - 1];
  if (!items.length) return last;
  return pushOp(d, {
    type: "sale",
    storeId: store.id,
    items,
    cashDelta: revenue,
    cause,
    note: `Продажа на ${fmt(revenue)}${lostNote}`,
  });
};

const pickWeighted = (d: GameState, weights: [string, number][]): string => {
  const total = weights.reduce((s, [, w]) => s + w, 0);
  let r = rand(d) * total;
  for (const [sku, w] of weights) {
    r -= w;
    if (r <= 0) return sku;
  }
  return weights[weights.length - 1][0];
};

export const serveCustomer = (s: GameState, storeId: string): Result => {
  const d = draftOf(s);
  const store = storeOf(d, storeId);
  const weights = availableProducts(d.stage).map((p): [string, number] => [
    p.sku,
    trueDemand(d, store, p.sku),
  ]);
  const wanted: Record<string, number> = {};
  const units = 1 + Math.floor(rand(d) * 3);
  for (let i = 0; i < units; i++) {
    const sku = pickWeighted(d, weights);
    wanted[sku] = (wanted[sku] ?? 0) + 1;
  }
  const op = serveBasket(d, store, wanted, "manual");
  return { state: d, ok: op.type === "sale", message: op.note };
};

/** A day of customers: per-SKU Poisson demand, shuffled and split into baskets of 1–3 units. */
const runCustomers = (d: GameState, store: Store): void => {
  const units: string[] = [];
  for (const p of availableProducts(d.stage)) {
    const n = poisson(d, trueDemand(d, store, p.sku));
    for (let i = 0; i < n; i++) units.push(p.sku);
  }
  for (let i = units.length - 1; i > 0; i--) {
    const j = Math.floor(rand(d) * (i + 1));
    [units[i], units[j]] = [units[j], units[i]];
  }
  let i = 0;
  while (i < units.length) {
    const size = 1 + Math.floor(rand(d) * 3);
    const wanted: Record<string, number> = {};
    for (const sku of units.slice(i, i + size))
      wanted[sku] = (wanted[sku] ?? 0) + 1;
    serveBasket(d, store, wanted, "sim");
    i += size;
  }
};

// ---------- adaptation ----------

/** Observed demand = sold + lost. Using only "sold" would teach the forecast that empty shelves mean no demand. */
export const observedDemand = (
  ops: Op[],
  day: number,
  storeId: string,
): Record<string, number> => {
  const out: Record<string, number> = {};
  // Ops are appended in day order: walk back from the end and stop at the previous day.
  for (let k = ops.length - 1; k >= 0 && ops[k].day >= day; k--) {
    const op = ops[k];
    if (
      op.day !== day ||
      op.storeId !== storeId ||
      (op.type !== "sale" && op.type !== "lost_sale")
    )
      continue;
    for (const i of op.items) out[i.sku] = (out[i.sku] ?? 0) + i.qty;
  }
  return out;
};

const updateForecast = (d: GameState): void => {
  const { alpha } = d.adaptation;
  for (const store of d.stores) {
    const observed = observedDemand(d.ops, d.day, store.id);
    const fc = d.adaptation.forecast[store.id];
    for (const p of availableProducts(d.stage)) {
      const anchor = initialForecast(d.stage, p.sku);
      const obs = observed[p.sku] ?? 0;
      const before = fc[p.sku];
      const raw = before * (1 - alpha) + alpha * obs;
      const after = Math.min(
        anchor * FORECAST_MAX_FACTOR,
        Math.max(anchor * FORECAST_MIN_FACTOR, raw),
      );
      if (Math.abs(after - before) < 0.005) continue;
      fc[p.sku] = after;
      d.adaptation.log.push({
        day: d.day,
        storeId: store.id,
        sku: p.sku,
        observed: obs,
        before,
        after,
      });
    }
  }
};

export const resetAdaptation = (s: GameState): Result => {
  const d = draftOf(s);
  d.adaptation = {
    alpha: FORECAST_ALPHA,
    forecast: Object.fromEntries(
      d.stores.map((st) => [st.id, forecastFor(d.stage)]),
    ),
    log: [],
  };
  return {
    state: d,
    ok: true,
    message:
      "Прогноз спроса сброшен к начальным значениям. Прошлые операции не изменены.",
  };
};

// ---------- automation ----------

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

// ---------- day cycle ----------

/** Close the current day: rent, forecast learning, then the next morning's automation. */
const closeDay = (d: GameState): void => {
  const rent = STAGES[d.stage].rentPerStore;
  for (const store of d.stores) {
    pushOp(d, {
      type: "rent",
      storeId: store.id,
      cashDelta: -rent,
      cause: "sim",
      note: `Аренда за день ${d.day}`,
    });
  }
  updateForecast(d);
  d.day += 1;
  runAutomation(d);
};

export const simulateDays = (s: GameState, days: number): Result => {
  if (!isPosInt(days) || days > 365)
    return { state: s, ok: false, message: "Дней: от 1 до 365" };
  const d = draftOf(s);
  const firstOp = d.nextOpId;
  for (let i = 0; i < days; i++) {
    for (const store of d.stores) runCustomers(d, store);
    closeDay(d);
  }
  const made = d.nextOpId - firstOp;
  return {
    state: d,
    ok: true,
    message: `Прожито дней: ${days}. Создано операций: ${made}. Сейчас день ${d.day}.`,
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
    message: `Вы забрали ${fmt(amount)}. Это не расход магазина — сумма в «Карман владельца».`,
  };
};

export const setPrice = (
  s: GameState,
  storeId: string,
  sku: string,
  price: number,
): Result => {
  const p = productBySku(sku);
  if (!isPosInt(price) || price > p.basePrice * 5) {
    return {
      state: s,
      ok: false,
      message: `Цена: целое число от 1 до ${fmt(p.basePrice * 5)}`,
    };
  }
  const d = draftOf(s);
  const store = storeOf(d, storeId);
  const old = store.prices[sku];
  store.prices[sku] = price;
  pushOp(d, {
    type: "price_change",
    storeId,
    cause: "manual",
    note: `${p.name}: ${fmt(old)} → ${fmt(price)}`,
  });
  return {
    state: d,
    ok: true,
    message: `Цена ${p.name} теперь ${fmt(price)}. Выше цена — меньше покупателей.`,
  };
};

export const totalRevenue = (ops: Op[]): number =>
  ops.reduce((s, o) => (o.type === "sale" ? s + o.cashDelta : s), 0);

/** Add newly unlocked SKUs to every store and their forecasts, scale old forecasts to the new customer flow. */
const applyStage = (d: GameState, stage: number): void => {
  const ratio = stageScale(stage) / stageScale(d.stage);
  d.stage = stage;
  for (const store of d.stores) {
    const fc = d.adaptation.forecast[store.id];
    for (const p of availableProducts(stage)) {
      if (!(p.sku in store.stock)) {
        store.stock[p.sku] = 0;
        store.prices[p.sku] = p.basePrice;
        fc[p.sku] = initialForecast(stage, p.sku);
      } else {
        fc[p.sku] *= ratio;
      }
    }
  }
};

const addStore = (d: GameState): Store => {
  const store = makeStore(d.stores.length, d.stage);
  d.stores.push(store);
  d.adaptation.forecast[store.id] = forecastFor(d.stage);
  return store;
};

export const upgradeStage = (s: GameState): Result => {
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
    cause: "manual",
    note: `Переход: ${STAGES[target].name}`,
  });
  applyStage(d, target);
  if (target === 2) addStore(d);
  return {
    state: d,
    ok: true,
    message: `Новый этап: ${STAGES[target].name}! Открыто: ${next.unlocks}`,
  };
};

export const openStore = (s: GameState): Result => {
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
    cause: "manual",
    note: `Открыта точка «${store.name}» (${store.district})`,
  });
  return {
    state: d,
    ok: true,
    message: `Открыта точка «${store.name}». Спрос в районе пока неизвестен — прогноз научится по продажам.`,
  };
};
