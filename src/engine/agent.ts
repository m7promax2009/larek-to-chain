// The AI agent's hands: the actions an LLM may take, validated and run through the same engine as the player.
// Every action is logged with cause "agent", so the ledger shows what the agent did and still reconciles.
import { STAGES, UPGRADES, productBySku } from "./catalog";
import { activeEvents } from "./events";
import {
  availableProducts,
  buyUpgrade,
  capacityOf,
  openStore,
  orderGoods,
  restockAll,
  setPrice,
  totalRevenue,
  upgradeCost,
  upgradeStage,
  wholesalePrice,
  type Result,
} from "./engine";
import type { UpgradeId } from "./catalog";
import type { GameState } from "./types";

/** JSON-schema tool declarations in the Gemini `functionDeclarations` format. */
export const AGENT_TOOLS = [
  {
    name: "restock_all",
    description:
      "Пополнить все товары точки до запаса на ~3 дня по адаптивному прогнозу. Если денег мало — всех понемногу.",
    parameters: {
      type: "object",
      properties: { storeId: { type: "string" } },
      required: ["storeId"],
    },
  },
  {
    name: "order_goods",
    description:
      "Купить у поставщика конкретный товар по текущей оптовой цене.",
    parameters: {
      type: "object",
      properties: {
        storeId: { type: "string" },
        sku: { type: "string" },
        qty: { type: "integer" },
      },
      required: ["storeId", "sku", "qty"],
    },
  },
  {
    name: "set_price",
    description:
      "Поставить розничную цену товара (целое число сум, не больше 5× базовой).",
    parameters: {
      type: "object",
      properties: {
        storeId: { type: "string" },
        sku: { type: "string" },
        price: { type: "integer" },
      },
      required: ["storeId", "sku", "price"],
    },
  },
  {
    name: "buy_upgrade",
    description: `Купить улучшение точки. id: ${UPGRADES.map((u) => `${u.id} (${u.name})`).join(", ")}.`,
    parameters: {
      type: "object",
      properties: { storeId: { type: "string" }, id: { type: "string" } },
      required: ["storeId", "id"],
    },
  },
  {
    name: "upgrade_stage",
    description:
      "Перейти на следующий этап бизнеса (ларёк → магазин → супермаркет → сеть), если хватает выручки и денег.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "open_store",
    description: "Открыть новую точку (только на этапе «Сеть»).",
    parameters: { type: "object", properties: {} },
  },
] as const;

const refuse = (s: GameState, message: string): Result => ({
  state: s,
  ok: false,
  message,
});

const str = (v: unknown): string | null =>
  typeof v === "string" && v.length > 0 && v.length < 40 ? v : null;
const int = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) ? v : null;

/**
 * Run one tool call coming from the model. Arguments are untrusted: every id is checked against the
 * game before the engine sees it, and a bad call is refused with a message the model can read.
 */
export function runAgentTool(
  s: GameState,
  name: string,
  args: Record<string, unknown>,
): Result {
  const storeId = str(args.storeId);
  const store = storeId ? s.stores.find((x) => x.id === storeId) : undefined;
  const needsStore = name !== "upgrade_stage" && name !== "open_store";
  if (needsStore && !store)
    return refuse(
      s,
      `Нет точки «${String(args.storeId)}». Есть: ${s.stores.map((x) => x.id).join(", ")}`,
    );
  const sku = str(args.sku);
  const skuOk =
    sku !== null && availableProducts(s.stage).some((p) => p.sku === sku);
  switch (name) {
    case "restock_all":
      return restockAll(s, store!.id, "agent");
    case "order_goods": {
      const qty = int(args.qty);
      if (!skuOk)
        return refuse(s, `Нет товара «${String(args.sku)}» на этом этапе`);
      if (qty === null || qty <= 0 || qty > 10_000)
        return refuse(s, "qty: целое число от 1 до 10 000");
      return orderGoods(s, store!.id, sku!, qty, "agent");
    }
    case "set_price": {
      const price = int(args.price);
      if (!skuOk)
        return refuse(s, `Нет товара «${String(args.sku)}» на этом этапе`);
      if (price === null) return refuse(s, "price: целое число сум");
      return setPrice(s, store!.id, sku!, price, "agent");
    }
    case "buy_upgrade": {
      const id = str(args.id);
      if (!id || !UPGRADES.some((u) => u.id === id))
        return refuse(s, `Нет улучшения «${String(args.id)}»`);
      return buyUpgrade(s, store!.id, id as UpgradeId, "agent");
    }
    case "upgrade_stage":
      return upgradeStage(s, "agent");
    case "open_store":
      return openStore(s, "agent");
    default:
      return refuse(s, `Неизвестное действие «${name}»`);
  }
}

/** What the agent sees each round: compact numbers, nothing the player typed. */
export function agentSnapshot(s: GameState): string {
  const stage = STAGES[s.stage];
  const next = stage.next;
  const lines = [
    `День ${s.day}. Этап: ${stage.name}. Касса: ${s.cash} сум. Выручка за всё время: ${totalRevenue(s.ops)} сум.`,
    next
      ? `Следующий этап: нужно выручка ${next.revenue}, касса ${next.cash}, стоит ${next.cost}.`
      : "Последний этап.",
  ];
  for (const st of s.stores) {
    const fc = s.adaptation.forecast[st.id] ?? {};
    lines.push(
      `Точка ${st.id} «${st.name}» (${st.district}), лояльность ${st.loyalty}/100, вместимость ${capacityOf(s.stage, st)} шт. на товар.`,
    );
    for (const p of availableProducts(s.stage)) {
      lines.push(
        `  ${p.sku} ${p.name}: остаток ${st.stock[p.sku]}, прогноз ${(fc[p.sku] ?? 0).toFixed(1)}/день, цена ${st.prices[p.sku]} (база ${p.basePrice}), опт сейчас ${wholesalePrice(s, p.sku)} (обычно ${productBySku(p.sku).buyPrice})`,
      );
    }
    const upgrades = UPGRADES.map((u) => {
      const lvl = st.upgrades[u.id];
      return lvl >= u.maxLevel
        ? `${u.id} ${lvl}/${u.maxLevel} макс`
        : `${u.id} ${lvl}/${u.maxLevel} след. ${upgradeCost(s.stage, u.id, lvl + 1)}`;
    });
    lines.push(`  Улучшения: ${upgrades.join("; ")}`);
  }
  const events = activeEvents(s);
  if (events.length)
    lines.push(
      `События: ${events.map((e) => `${e.title} — ${e.text}`).join(" | ")}`,
    );
  return lines.join("\n");
}
