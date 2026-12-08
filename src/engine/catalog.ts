export interface Product {
  sku: string;
  name: string;
  emoji: string;
  buyPrice: number;
  basePrice: number;
  /** Initial guess of units/day, the starting value of the adaptive forecast. */
  baseDemand: number;
  unlockStage: number;
}

export const PRODUCTS: Product[] = [
  {
    sku: "water",
    name: "Вода 1л",
    emoji: "💧",
    buyPrice: 2000,
    basePrice: 3500,
    baseDemand: 10,
    unlockStage: 0,
  },
  {
    sku: "bread",
    name: "Лепёшка",
    emoji: "🫓",
    buyPrice: 2500,
    basePrice: 4000,
    baseDemand: 10,
    unlockStage: 0,
  },
  {
    sku: "snacks",
    name: "Чипсы",
    emoji: "🍟",
    buyPrice: 6000,
    basePrice: 10000,
    baseDemand: 6,
    unlockStage: 0,
  },
  {
    sku: "tea",
    name: "Чай",
    emoji: "🍵",
    buyPrice: 11000,
    basePrice: 18000,
    baseDemand: 4,
    unlockStage: 0,
  },
  {
    sku: "milk",
    name: "Молоко",
    emoji: "🥛",
    buyPrice: 9000,
    basePrice: 12000,
    baseDemand: 5,
    unlockStage: 1,
  },
  {
    sku: "eggs",
    name: "Яйца 10шт",
    emoji: "🥚",
    buyPrice: 14000,
    basePrice: 19000,
    baseDemand: 4,
    unlockStage: 1,
  },
  {
    sku: "juice",
    name: "Сок",
    emoji: "🧃",
    buyPrice: 10000,
    basePrice: 15000,
    baseDemand: 4,
    unlockStage: 1,
  },
  {
    sku: "rice",
    name: "Рис 1кг",
    emoji: "🍚",
    buyPrice: 15000,
    basePrice: 20000,
    baseDemand: 3,
    unlockStage: 1,
  },
];

export const productBySku = (sku: string): Product => {
  const p = PRODUCTS.find((x) => x.sku === sku);
  if (!p) throw new Error(`Unknown sku ${sku}`);
  return p;
};

export interface Stage {
  name: string;
  icon: string;
  rentPerStore: number;
  capacityPerSku: number;
  customersPerDay: number;
  maxStores: number;
  automation: boolean;
  /** Requirements to move to the NEXT stage (null for the last one). */
  next: { revenue: number; cash: number; cost: number; unlocks: string } | null;
}

export const STAGES: Stage[] = [
  {
    name: "Ларёк",
    icon: "⛺",
    rentPerStore: 10000,
    capacityPerSku: 40,
    customersPerDay: 14,
    maxStores: 1,
    automation: false,
    next: {
      revenue: 1_500_000,
      cash: 700_000,
      cost: 500_000,
      unlocks: "+4 товара, склад ×2.5, больше покупателей, автоматизация",
    },
  },
  {
    name: "Магазин",
    icon: "🏪",
    rentPerStore: 40000,
    capacityPerSku: 100,
    customersPerDay: 30,
    maxStores: 1,
    automation: true,
    next: {
      revenue: 8_000_000,
      cash: 3_000_000,
      cost: 2_500_000,
      unlocks: "Второй магазин в новом районе, затем до 4 точек",
    },
  },
  {
    name: "Торговая сеть",
    icon: "🏬",
    rentPerStore: 40000,
    capacityPerSku: 100,
    customersPerDay: 30,
    maxStores: 4,
    automation: true,
    next: null,
  },
];

export const NEW_STORE_COST = 2_500_000;
export const START_CASH = 300_000;

/** Hidden "true" demand multipliers. The forecast does not know them; it has to learn them from sales. */
export interface District {
  name: string;
  storeName: string;
  mult: Record<string, number>;
}

export const DISTRICTS: District[] = [
  {
    name: "Рынок",
    storeName: "Точка на рынке",
    mult: { bread: 1.6, tea: 1.4, snacks: 0.6 },
  },
  {
    name: "Возле школы",
    storeName: "У школы",
    mult: { snacks: 2.0, juice: 1.8, water: 1.3, tea: 0.4, rice: 0.4 },
  },
  {
    name: "Бизнес-центр",
    storeName: "Офисный",
    mult: { water: 1.8, tea: 1.6, bread: 0.6, eggs: 0.5 },
  },
  {
    name: "Жилой массив",
    storeName: "У дома",
    mult: { milk: 1.7, eggs: 1.7, rice: 1.6, bread: 1.3, snacks: 0.7 },
  },
];

/** Demand drops when the price is above base and grows when it is below. */
export const PRICE_ELASTICITY = 1.6;
export const FORECAST_ALPHA = 0.3;
export const FORECAST_MIN_FACTOR = 0.25;
export const FORECAST_MAX_FACTOR = 4;
