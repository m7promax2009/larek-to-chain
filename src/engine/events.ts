import { productBySku } from "./catalog";
import { availableProducts, fmt, pick, pushOp, rand } from "./core";
import type { EventKind, GameEvent, GameState, StoreId } from "./types";

/** Chance per morning that something happens in the city. */
const EVENT_CHANCE = 0.28;
const MAX_ACTIVE = 2;

export const activeEvents = (s: GameState, day = s.day): GameEvent[] =>
  s.events.filter((e) => e.startDay <= day && e.endDay >= day);

const affects = (e: GameEvent, storeId: StoreId): boolean =>
  !e.storeId || e.storeId === storeId;

export const eventFlow = (s: GameState, storeId: StoreId): number =>
  activeEvents(s)
    .filter((e) => affects(e, storeId))
    .reduce((m, e) => m * (e.flow ?? 1), 1);

export const eventDemand = (
  s: GameState,
  storeId: StoreId,
  sku: string,
): number =>
  activeEvents(s)
    .filter((e) => affects(e, storeId))
    .reduce((m, e) => m * (e.demand?.[sku] ?? 1), 1);

type Draft = Omit<GameEvent, "id" | "startDay">;

const build = (d: GameState, kind: EventKind): Draft => {
  const store = pick(d, d.stores);
  const skus = availableProducts(d.stage).map((p) => p.sku);
  const sku = pick(d, skus);
  const name = productBySku(sku).name;
  switch (kind) {
    case "fair":
      return {
        kind,
        title: `Ярмарка в районе ${store.district}`,
        text: "Народ гуляет до ночи — покупателей на 40% больше два дня.",
        endDay: d.day + 1,
        storeId: store.id,
        flow: 1.4,
      };
    case "competitor":
      return {
        kind,
        title: `«Ракета Маркет» открылся рядом с «${store.name}»`,
        text: "Конкурент демпингует открытием: поток −25% на 4 дня. Удержите лояльность ценами и полными полками.",
        endDay: d.day + 3,
        storeId: store.id,
        flow: 0.75,
      };
    case "heat":
      return {
        kind,
        title: "Жара +41°C",
        text: "Вода, газировка, сок и энергетики уходят вдвое быстрее три дня.",
        endDay: d.day + 2,
        demand: { water: 2, soda: 1.8, juice: 1.6, energy: 1.4 },
      };
    case "supply":
      return {
        kind,
        title: `Логистика встала: ${name} дорожает`,
        text: `Оптовая цена «${name}» растёт ~25% на три дня. Не закупайте впрок.`,
        endDay: d.day + 2,
        wholesale: { [sku]: 1.25 },
      };
    case "sale_off":
      return {
        kind,
        title: `Оптовик распродаёт ${name}`,
        text: `Оптом «${name}» дешевле на ~20% — хороший момент закупиться на неделю.`,
        endDay: d.day + 1,
        wholesale: { [sku]: 0.8 },
      };
    case "holiday":
      return {
        kind,
        title: "Праздник: город выходит гулять",
        text: "Во всех точках на 30% больше покупателей два дня.",
        endDay: d.day + 1,
        flow: 1.3,
      };
    case "inspection":
      return {
        kind,
        title: `Проверка в «${store.name}»`,
        text: "Инспектор нашёл просрочку на складе — штраф.",
        endDay: d.day,
        storeId: store.id,
      };
  }
};

const KINDS: EventKind[] = [
  "fair",
  "competitor",
  "heat",
  "supply",
  "sale_off",
  "holiday",
  "inspection",
];

/** Morning roll: maybe start a new event. Inspections cost money right away and go to the ledger. */
export const rollEvents = (d: GameState): GameEvent | null => {
  d.events = d.events.filter((e) => e.endDay >= d.day - 10); // keep recent ones for the news feed
  if (activeEvents(d).length >= MAX_ACTIVE || rand(d) > EVENT_CHANCE)
    return null;
  const kind = pick(d, KINDS);
  const event: GameEvent = {
    ...build(d, kind),
    id: d.nextEventId++,
    startDay: d.day,
  };
  d.events.push(event);
  if (kind === "inspection" && event.storeId) {
    const fine = Math.max(
      20_000,
      Math.round((Math.max(0, d.cash) * 0.04) / 1000) * 1000,
    );
    event.text = `${event.text} Штраф ${fmt(fine)}.`;
    pushOp(d, {
      type: "event",
      storeId: event.storeId,
      cashDelta: -fine,
      cause: "event",
      note: `${event.title}: штраф ${fmt(fine)}`,
    });
  }
  return event;
};
