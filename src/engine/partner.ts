import {
  DISTRICTS,
  PERSONAS,
  STAGES,
  UPGRADES,
  productBySku,
  type UpgradeId,
} from "./catalog";
import {
  availableProducts,
  capacityOf,
  fmt,
  wholesalePrice,
  type Result,
} from "./core";
import { expectedFlow } from "./customers";
import {
  buyUpgrade,
  orderGoods,
  restockAll,
  setPrice,
  totalRevenue,
  upgradeCost,
  upgradeStage,
} from "./engine";
import { activeEvents } from "./events";
import { opsSince, totals } from "./ledger";
import { priceSwing } from "./market";
import type { GameState, Store } from "./types";

/**
 * "Virtual Partner": a rule-based analyst. Every tip is computed from the live game data and lists that
 * data in `basis`, so the player can check it. No LLM is needed; an optional LLM only rephrases (see ui/llm.ts).
 */

export type AdviceAction =
  | { kind: "order"; storeId: string; sku: string; qty: number }
  | { kind: "price"; storeId: string; sku: string; price: number }
  | { kind: "upgrade"; storeId: string; id: UpgradeId }
  | { kind: "stage" }
  | { kind: "restock"; storeId: string };

export interface Advice {
  id: string;
  level: "urgent" | "opportunity" | "info";
  title: string;
  text: string;
  basis: string[];
  action?: AdviceAction;
  actionLabel?: string;
}

const pct = (x: number): string => `${x > 0 ? "+" : ""}${Math.round(x * 100)}%`;
const round = (n: number, step: number): number => Math.round(n / step) * step;
const LEVEL_ORDER = { urgent: 0, opportunity: 1, info: 2 };

const lostByReason = (
  s: GameState,
  storeId: string,
  days: number,
  reason: string,
): Record<string, number> => {
  const out: Record<string, number> = {};
  for (
    let k = s.ops.length - 1;
    k >= 0 && s.ops[k].day > s.day - days - 1;
    k--
  ) {
    const op = s.ops[k];
    if (op.type !== "lost_sale" || op.storeId !== storeId) continue;
    for (const i of op.items)
      if (i.reason === reason) out[i.sku] = (out[i.sku] ?? 0) + i.qty;
  }
  return out;
};

/** Order size the cash can cover, at most `want`. */
const affordable = (s: GameState, sku: string, want: number): number =>
  Math.max(0, Math.min(want, Math.floor(s.cash / wholesalePrice(s, sku))));

const stockAdvice = (s: GameState, store: Store, tag: string): Advice[] => {
  const out: Advice[] = [];
  const cap = capacityOf(s.stage, store);
  for (const p of availableProducts(s.stage)) {
    const fc = s.adaptation.forecast[store.id][p.sku];
    const stock = store.stock[p.sku];
    const daysLeft = fc > 0 ? stock / fc : 99;
    const swing = priceSwing(s, p.sku);
    const unit = wholesalePrice(s, p.sku);
    const basis = [
      `прогноз ${fc.toFixed(1)} шт./день`,
      `остаток ${stock} шт.`,
      `опт сегодня ${fmt(unit)} (${pct(swing)} к среднему за 2 недели)`,
    ];
    if (daysLeft < 1 && fc >= 1) {
      const qty = affordable(
        s,
        p.sku,
        Math.min(cap - stock, Math.ceil(fc * 3) - stock),
      );
      if (qty <= 0) continue;
      out.push({
        id: `runout-${store.id}-${p.sku}`,
        level: "urgent",
        title: `${p.emoji} ${p.name}${tag} закончится ${stock === 0 ? "сегодня — полка уже пустая" : `через ~${daysLeft.toFixed(1)} дн.`}`,
        text: `Закажите ${qty} шт. на ${fmt(qty * unit)} — хватит примерно на 3 дня.`,
        basis: [...basis, `хватит на ${daysLeft.toFixed(1)} дн.`],
        action: { kind: "order", storeId: store.id, sku: p.sku, qty },
        actionLabel: `Заказать ${qty} шт.`,
      });
    } else if (swing < -0.1 && stock < cap * 0.8) {
      const qty = affordable(
        s,
        p.sku,
        Math.min(cap - stock, Math.ceil(fc * 5)),
      );
      if (qty <= 0) continue;
      out.push({
        id: `dip-${store.id}-${p.sku}`,
        level: "opportunity",
        title: `${p.emoji} ${p.name} подешевел оптом на ${Math.round(-swing * 100)}%`,
        text: `Закупите впрок ${qty} шт. — экономия ~${fmt(Math.round(qty * unit * -swing))} против обычной цены.`,
        basis,
        action: { kind: "order", storeId: store.id, sku: p.sku, qty },
        actionLabel: `Закупить ${qty} шт.`,
      });
    } else if (swing > 0.12 && daysLeft >= 1.5) {
      out.push({
        id: `spike-${store.id}-${p.sku}`,
        level: "info",
        title: `${p.emoji} ${p.name}: опт подорожал на ${Math.round(swing * 100)}%`,
        text: `Запаса хватит на ${daysLeft.toFixed(1)} дн. — не закупайте впрок, цена обычно возвращается за 2–4 дня.`,
        basis,
      });
    }
  }
  return out
    .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])
    .slice(0, 4);
};

const priceAdvice = (s: GameState, store: Store, tag: string): Advice[] => {
  const out: Advice[] = [];
  const pricey = lostByReason(s, store.id, 3, "too_expensive");
  for (const p of availableProducts(s.stage)) {
    const price = store.prices[p.sku];
    const unit = wholesalePrice(s, p.sku);
    const lost = pricey[p.sku] ?? 0;
    if (lost >= 4 && price > p.basePrice) {
      const target = Math.max(round(unit * 1.25, 500), p.basePrice);
      out.push({
        id: `pricey-${store.id}-${p.sku}`,
        level: "urgent",
        title: `${p.emoji} ${p.name}${tag}: ${lost} шт. не купили из-за цены за 3 дня`,
        text: `Верните цену к ${fmt(target)}: бухгалтеры и мамы уходят, когда цена выше базовой. Маржа всё равно ${Math.round((target / unit - 1) * 100)}%.`,
        basis: [
          `ваша цена ${fmt(price)}`,
          `базовая ${fmt(p.basePrice)}`,
          `опт ${fmt(unit)}`,
          `ушли из-за цены: ${lost} шт.`,
        ],
        action: { kind: "price", storeId: store.id, sku: p.sku, price: target },
        actionLabel: `Цена ${fmt(target)}`,
      });
    } else if (price < unit * 1.12) {
      const target = round(Math.max(unit * 1.4, p.basePrice), 500);
      out.push({
        id: `margin-${store.id}-${p.sku}`,
        level: "urgent",
        title: `${p.emoji} ${p.name}${tag} продаётся почти без наценки`,
        text: `Опт ${fmt(unit)}, а продаёте за ${fmt(price)}. Поднимите до ${fmt(target)}.`,
        basis: [`наценка ${Math.round((price / unit - 1) * 100)}%`],
        action: { kind: "price", storeId: store.id, sku: p.sku, price: target },
        actionLabel: `Цена ${fmt(target)}`,
      });
    }
  }
  return out.slice(0, 2);
};

const upgradeAdvice = (s: GameState, store: Store, tag: string): Advice[] => {
  const out: Advice[] = [];
  const queue = Object.values(lostByReason(s, store.id, 1, "queue")).reduce(
    (a, b) => a + b,
    0,
  );
  const t = totals(opsSince(s.ops, s.day - 3), {
    storeId: store.id,
    fromDay: s.day - 3,
    toDay: s.day - 1,
  });
  const avgCheck = t.customers ? t.revenue / Math.max(1, t.customers) : 20_000;
  const offer = (
    id: UpgradeId,
    level: Advice["level"],
    title: string,
    text: string,
    basis: string[],
  ): void => {
    const u = UPGRADES.find((x) => x.id === id);
    const lvl = store.upgrades[id];
    if (!u || lvl >= u.maxLevel) return;
    const cost = upgradeCost(s.stage, id, lvl + 1);
    if (cost > s.cash * 0.8) return;
    out.push({
      id: `${id}-${store.id}`,
      level,
      title,
      text: `${text} Стоимость ${fmt(cost)}.`,
      basis,
      action: { kind: "upgrade", storeId: store.id, id },
      actionLabel: `${u.icon} Купить`,
    });
  };
  if (queue >= 3)
    offer(
      "cashier",
      "urgent",
      `🧾 Очередь${tag}: ${queue} шт. товара ушли с покупателями`,
      "Откройте ещё одну кассу.",
      [`вчера ушли из-за очереди: ${queue} шт.`],
    );
  const district = DISTRICTS.find((x) => x.name === store.district);
  if ((district?.crowd.student ?? 0) >= 1 && !store.upgrades.night) {
    offer(
      "night",
      "opportunity",
      `🌙 Ночная смена${tag}`,
      "В районе живут студенты-полуночники — без ночного продавца они почти не приходят.",
      [`студентов в районе: вес ${district?.crowd.student}`],
    );
  }
  const flow = expectedFlow(s, store);
  offer(
    "ads",
    "info",
    `📣 Реклама${tag}`,
    `+15% к потоку ≈ +${Math.round(flow * 0.15)} покупателей в день ≈ +${fmt(round(flow * 0.15 * avgCheck, 1000))} выручки в день.`,
    [
      `поток сейчас ~${flow.toFixed(0)}/день`,
      `средний чек ${fmt(round(avgCheck, 100))}`,
    ],
  );
  return out;
};

/** Several shelves running out at once read better as one «restock everything» tip with one button. */
const mergeRunouts = (s: GameState, store: Store, tag: string, tips: Advice[]): Advice[] => {
  const runouts = tips.filter((t) => t.id.startsWith("runout-"));
  if (runouts.length < 2) return tips;
  const cost = runouts.reduce((sum, t) => (t.action?.kind === "order" ? sum + t.action.qty * wholesalePrice(s, t.action.sku) : sum), 0);
  const skus = runouts.flatMap((t) => (t.action?.kind === "order" ? [productBySku(t.action.sku)] : []));
  const merged: Advice = {
    id: `restock-${store.id}`,
    level: "urgent",
    title: `🚚 Кончаются полки${tag}: ${skus.map((p) => p.emoji).join(" ")}`,
    text: `Пополните всё сразу — примерно ${fmt(cost)}, запас на ~3 дня по прогнозу спроса.`,
    basis: skus.map((p) => `${p.emoji} остаток ${store.stock[p.sku]}, прогноз ${s.adaptation.forecast[store.id][p.sku].toFixed(1)}/день`),
    action: { kind: "restock", storeId: store.id },
    actionLabel: "Пополнить всё",
  };
  return [merged, ...tips.filter((t) => !t.id.startsWith("runout-"))];
};

export const advise = (s: GameState): Advice[] => {
  const multi = s.stores.length > 1;
  const out: Advice[] = [];
  const next = STAGES[s.stage].next;
  // shortcut: one full pass over the ledger per call; fine up to ~10^5 ops, keep a running total if games get longer.
  const revenue = next ? totalRevenue(s.ops) : 0;
  if (next && revenue >= next.revenue && s.cash >= next.cash) {
    out.push({
      id: "stage",
      level: "opportunity",
      title: `🚀 Можно расти: «${STAGES[s.stage + 1].name}»`,
      text: `Условия выполнены. Откроется: ${next.unlocks}.`,
      basis: [`выручка ${fmt(revenue)}`, `касса ${fmt(s.cash)}`],
      action: { kind: "stage" },
      actionLabel: "Расширяться",
    });
  }
  for (const e of activeEvents(s)) {
    if (!e.demand) continue;
    out.push({
      id: `event-${e.id}`,
      level: "info",
      title: `📰 ${e.title}`,
      text: `${e.text} Прогноз про это не знает — запасите ${Object.keys(
        e.demand,
      )
        .map((k) => productBySku(k).emoji)
        .join(" ")} вдвое.`,
      basis: [`событие до дня ${e.endDay}`],
    });
  }
  for (const store of s.stores) {
    const tag = multi ? ` («${store.name}»)` : "";
    out.push(
      ...mergeRunouts(s, store, tag, stockAdvice(s, store, tag)),
      ...priceAdvice(s, store, tag),
      ...upgradeAdvice(s, store, tag),
    );
    if (store.loyalty < 35)
      out.push({
        id: `loyal-${store.id}`,
        level: "info",
        title: `💔 Лояльность${tag} ${Math.round(store.loyalty)}/100`,
        text: "Покупатели обижены пустыми полками и ценами — поток упал. Держите полки полными пару дней.",
        basis: [`лояльность ${Math.round(store.loyalty)}`],
      });
  }
  if (STAGES[s.stage].automation && !s.rules.length) {
    out.push({
      id: "rules",
      level: "info",
      title: "⚙️ Настройте автозаказ",
      text: "Правило «если < 10 → запас на 3 дня по прогнозу» во вкладке «Автоматизация» уберёт рутину.",
      basis: [`правил: 0`],
    });
  }
  return out.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
};

export const applyAdvice = (s: GameState, a: AdviceAction): Result => {
  switch (a.kind) {
    case "order":
      return orderGoods(s, a.storeId, a.sku, a.qty, "partner");
    case "price":
      return setPrice(s, a.storeId, a.sku, a.price, "partner");
    case "upgrade":
      return buyUpgrade(s, a.storeId, a.id, "partner");
    case "stage":
      return upgradeStage(s);
    case "restock":
      return restockAll(s, a.storeId, "partner");
  }
};

// ---------- chat: local intent matching over the same data ----------

export interface Reply {
  text: string;
  basis: string[];
  advice: Advice[];
}

const yesterdayReport = (s: GameState): Reply => {
  const y = s.day - 1;
  if (y < 1)
    return {
      text: "Сегодня первый день — сравнивать пока не с чем. Закажите товар и закройте день.",
      basis: [],
      advice: [],
    };
  const recent = opsSince(s.ops, y - 7);
  const t = totals(recent, { fromDay: y, toDay: y });
  const prev = totals(recent, { fromDay: Math.max(1, y - 7), toDay: y - 1 });
  const prevDays = Math.max(1, Math.min(7, y - 1));
  const avg = prev.revenue / prevDays;
  const lines = [
    `Вчера (день ${y}) выручка ${fmt(t.revenue)}${y > 1 ? `, в среднем за прошлую неделю ${fmt(Math.round(avg))} (${pct(avg ? t.revenue / avg - 1 : 0)})` : ""}.`,
  ];
  if (t.lostOutOfStock)
    lines.push(
      `Пустые полки: ${t.lostOutOfStock} шт. не купили, потому что товара не было.`,
    );
  if (t.lostExpensive)
    lines.push(`Цены: ${t.lostExpensive} шт. не купили из-за дорогой цены.`);
  if (t.lostQueue)
    lines.push(
      `Очередь: ${t.lostQueue} шт. ушли вместе с покупателями, не дождавшимися кассы.`,
    );
  if (t.fines) lines.push(`Штраф: ${fmt(t.fines)}.`);
  const ev = activeEvents(s, y);
  if (ev.length) lines.push(`События: ${ev.map((e) => e.title).join("; ")}.`);
  return {
    text: lines.join(" "),
    basis: [
      `покупателей ${t.customers}`,
      `довольных ${t.happy}`,
      `операций ${t.count}`,
    ],
    advice: advise(s).slice(0, 3),
  };
};

const crowdReport = (s: GameState): Reply => {
  const from = Math.max(1, s.day - 3);
  const stats = PERSONAS.map((p) => {
    const ops = s.ops.filter((o) => o.day >= from && o.persona === p.id);
    const happy = ops.filter((o) => o.mood === "happy").length;
    const angry = ops.filter((o) => o.mood === "angry").length;
    return { p, happy, angry, total: happy + angry };
  }).filter((x) => x.total > 0);
  if (!stats.length)
    return {
      text: "Покупателей за последние дни ещё не было.",
      basis: [],
      advice: [],
    };
  const text = stats
    .map(
      (x) =>
        `${x.p.emoji} ${x.p.name}: ${x.happy} довольны, ${x.angry} ушли ни с чем`,
    )
    .join(". ");
  return {
    text: `За 3 дня: ${text}.`,
    basis: s.stores.map(
      (st) => `лояльность «${st.name}» ${Math.round(st.loyalty)}`,
    ),
    advice: [],
  };
};

const INTENTS: [RegExp, (s: GameState) => Reply][] = [
  [
    /заказ|закуп|запас|склад|zakaz|xarid|ombor|tovar/i,
    (s) => {
      const advice = advise(s).filter((a) => a.action?.kind === "order" || a.action?.kind === "restock");
      return {
        text: advice.length ? "Вот что стоит заказать прямо сейчас:" : "Заказывать сейчас ничего не нужно: запаса хватает больше чем на день, а опт без скидок.",
        basis: [],
        advice,
      };
    },
  ],
  [
    /цен|наценк|narx|qimmat/i,
    (s) => ({
      text: "По ценам:",
      basis: [],
      advice: advise(s).filter(
        (a) =>
          a.action?.kind === "price" ||
          a.id.startsWith("spike") ||
          a.id.startsWith("dip"),
      ),
    }),
  ],
  [/почему|выручк|упал|nega|daromad|tushdi|вчера|kecha/i, yesterdayReport],
  [/покупател|клиент|лоял|mijoz|xaridor/i, crowdReport],
  [
    /событ|новост|погод|yangilik|voqea/i,
    (s) => ({
      text: activeEvents(s).length
        ? activeEvents(s)
            .map((e) => `📰 ${e.title}: ${e.text}`)
            .join(" ")
        : "Сейчас в городе спокойно — активных событий нет.",
      basis: [],
      advice: [],
    }),
  ],
  [
    /прибыл|итог|результат|foyda|natija/i,
    (s) => {
      const t = totals(s.ops);
      return {
        text: `За всё время: выручка ${fmt(t.revenue)}, закупки ${fmt(t.purchases)}, аренда ${fmt(t.rent)}, вложения ${fmt(t.expansion + t.upgrades)}. Результат ${fmt(t.result)}. Владелец забрал ${fmt(t.withdrawals)}.`,
        basis: [`операций ${t.count}`],
        advice: [],
      };
    },
  ],
];

export const answer = (s: GameState, question: string): Reply => {
  for (const [rx, fn] of INTENTS) if (rx.test(question)) return fn(s);
  const top = advise(s).slice(0, 3);
  return {
    text: top.length
      ? "Главное на сейчас:"
      : "Всё под контролем: полки полные, цены в норме. Можно закрывать день.",
    basis: [
      "Спросите: «что заказать?», «почему упала выручка?», «как цены?», «кто покупатели?», «новости»",
    ],
    advice: top,
  };
};
