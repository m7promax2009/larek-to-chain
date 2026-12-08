// Static game data. All money is integer сум.

export interface Product {
  sku: string;
  name: string;
  emoji: string;
  /** Base wholesale price; the live market price floats around it. */
  buyPrice: number;
  basePrice: number;
  /** Initial guess of units/day at the kiosk stage — the starting point of the adaptive forecast. */
  baseDemand: number;
  unlockStage: number;
  color: string;
}

export const PRODUCTS: Product[] = [
  {
    sku: "water",
    name: "Вода 1л",
    emoji: "💧",
    buyPrice: 2000,
    basePrice: 3500,
    baseDemand: 9,
    unlockStage: 0,
    color: "#5ec8ff",
  },
  {
    sku: "soda",
    name: "Газировка",
    emoji: "🥤",
    buyPrice: 4000,
    basePrice: 7000,
    baseDemand: 7,
    unlockStage: 0,
    color: "#ff5d73",
  },
  {
    sku: "paper",
    name: "Газета",
    emoji: "📰",
    buyPrice: 1500,
    basePrice: 3000,
    baseDemand: 4,
    unlockStage: 0,
    color: "#e8e2d0",
  },
  {
    sku: "snacks",
    name: "Чипсы",
    emoji: "🍟",
    buyPrice: 6000,
    basePrice: 10000,
    baseDemand: 5,
    unlockStage: 0,
    color: "#ffc94a",
  },
  {
    sku: "bread",
    name: "Лепёшка",
    emoji: "🫓",
    buyPrice: 2500,
    basePrice: 4000,
    baseDemand: 8,
    unlockStage: 1,
    color: "#d9a066",
  },
  {
    sku: "tea",
    name: "Чай",
    emoji: "🍵",
    buyPrice: 11000,
    basePrice: 18000,
    baseDemand: 3,
    unlockStage: 1,
    color: "#7bd389",
  },
  {
    sku: "energy",
    name: "Энергетик",
    emoji: "⚡",
    buyPrice: 9000,
    basePrice: 15000,
    baseDemand: 3,
    unlockStage: 1,
    color: "#b6ff3b",
  },
  {
    sku: "juice",
    name: "Сок",
    emoji: "🧃",
    buyPrice: 9000,
    basePrice: 14000,
    baseDemand: 3,
    unlockStage: 1,
    color: "#ff9f43",
  },
  {
    sku: "milk",
    name: "Молоко",
    emoji: "🥛",
    buyPrice: 9000,
    basePrice: 13000,
    baseDemand: 4,
    unlockStage: 2,
    color: "#f4f6ff",
  },
  {
    sku: "eggs",
    name: "Яйца 10шт",
    emoji: "🥚",
    buyPrice: 14000,
    basePrice: 19000,
    baseDemand: 3,
    unlockStage: 2,
    color: "#ffe8c2",
  },
  {
    sku: "rice",
    name: "Рис 1кг",
    emoji: "🍚",
    buyPrice: 15000,
    basePrice: 21000,
    baseDemand: 3,
    unlockStage: 2,
    color: "#fffbe6",
  },
];

const BY_SKU = new Map(PRODUCTS.map((p) => [p.sku, p]));

export const productBySku = (sku: string): Product => {
  const p = BY_SKU.get(sku);
  if (!p) throw new Error(`Unknown sku ${sku}`);
  return p;
};

export interface Stage {
  name: string;
  icon: string;
  rentPerStore: number;
  capacityPerSku: number;
  /** Expected customers per store per day before upgrades, loyalty and events. */
  customersPerDay: number;
  maxStores: number;
  automation: boolean;
  next: { revenue: number; cash: number; cost: number; unlocks: string } | null;
}

export const STAGES: Stage[] = [
  {
    name: "Ларёк",
    icon: "🏮",
    rentPerStore: 10_000,
    capacityPerSku: 40,
    customersPerDay: 14,
    maxStores: 1,
    automation: false,
    next: {
      revenue: 1_500_000,
      cash: 1_100_000,
      cost: 500_000,
      unlocks:
        "магазин со стеклянной витриной, +4 товара (хлеб, чай, энергетик, сок), склад 100 шт., автоматизация",
    },
  },
  {
    name: "Магазин",
    icon: "🏪",
    rentPerStore: 35_000,
    capacityPerSku: 100,
    customersPerDay: 28,
    maxStores: 1,
    automation: true,
    next: {
      revenue: 9_000_000,
      cash: 4_000_000,
      cost: 2_500_000,
      unlocks:
        "супермаркет, +3 товара (молоко, яйца, рис), склад 200 шт., поток покупателей ×1.9",
    },
  },
  {
    name: "Супермаркет",
    icon: "🏬",
    rentPerStore: 80_000,
    capacityPerSku: 200,
    customersPerDay: 52,
    maxStores: 1,
    automation: true,
    next: {
      revenue: 40_000_000,
      cash: 10_000_000,
      cost: 6_000_000,
      unlocks: "торговая сеть: карта города и филиалы в новых районах",
    },
  },
  {
    name: "Торговая сеть",
    icon: "🌆",
    rentPerStore: 80_000,
    capacityPerSku: 200,
    customersPerDay: 52,
    maxStores: 5,
    automation: true,
    next: null,
  },
];

export const NEW_STORE_COST = 8_000_000;
export const START_CASH = 300_000;

// ---------- districts: hidden "true" demand the forecast has to learn ----------

export interface District {
  name: string;
  storeName: string;
  /** Hidden demand multipliers per SKU. */
  mult: Record<string, number>;
  /** Who lives here: persona id -> weight. */
  crowd: Record<string, number>;
  /** Position on the city map (grid cells). */
  map: [number, number];
}

export const DISTRICTS: District[] = [
  {
    name: "Чорсу",
    storeName: "Ларёк у базара",
    mult: { bread: 1.6, tea: 1.4, paper: 1.3, snacks: 0.7 },
    crowd: {
      grandpa: 3,
      accountant: 2,
      mom: 2,
      student: 1,
      office: 1,
      tourist: 2,
    },
    map: [0, 0],
  },
  {
    name: "Студгородок",
    storeName: "У общаги",
    mult: { energy: 2.2, snacks: 1.8, soda: 1.5, paper: 0.4, rice: 0.4 },
    crowd: { student: 5, mom: 1, office: 1, accountant: 1 },
    map: [2, 0],
  },
  {
    name: "Сити",
    storeName: "Офисный",
    mult: { water: 1.8, tea: 1.5, energy: 1.3, bread: 0.6, eggs: 0.5 },
    crowd: { office: 5, accountant: 2, tourist: 1 },
    map: [1, 2],
  },
  {
    name: "Юнусабад",
    storeName: "У дома",
    mult: { milk: 1.7, eggs: 1.7, rice: 1.6, bread: 1.3, energy: 0.5 },
    crowd: { mom: 4, grandpa: 3, accountant: 1, student: 1 },
    map: [3, 2],
  },
  {
    name: "Старый город",
    storeName: "У медресе",
    mult: { water: 1.5, soda: 1.4, juice: 1.4, paper: 0.6 },
    crowd: { tourist: 5, grandpa: 1, mom: 1 },
    map: [0, 3],
  },
];

// ---------- personas: AI customers with character (behaviour rules, no LLM needed) ----------

export interface Persona {
  id: string;
  name: string;
  emoji: string;
  color: string;
  /** SKU preference weights. */
  prefs: Record<string, number>;
  basket: [number, number];
  /** Walks away if price / base price is above this. */
  tolerance: number;
  /** Only comes when a night seller is hired. */
  night?: boolean;
  happy: string[];
  angry: string[];
  pricey: string[];
}

export const PERSONAS: Persona[] = [
  {
    id: "student",
    name: "Студент-полуночник",
    emoji: "🧛",
    color: "#9b7bff",
    prefs: { energy: 5, snacks: 3, soda: 3, water: 1 },
    basket: [1, 3],
    tolerance: 1.15,
    night: true,
    happy: ["Энергос есть — сессия спасена!", "Лучший ларёк района"],
    angry: ["Опять энергетиков нет…", "Пойду в другой"],
    pricey: ["Я студент, а не олигарх", "Дороговато для стипендии"],
  },
  {
    id: "accountant",
    name: "Строгий бухгалтер",
    emoji: "🧐",
    color: "#5ec8ff",
    prefs: { water: 3, bread: 3, milk: 2, tea: 2, paper: 2 },
    basket: [1, 3],
    tolerance: 1.02,
    happy: ["Цена соответствует рынку", "Чек сходится"],
    angry: ["Нет в наличии — минус в отчёт", "Неэффективно"],
    pricey: ["Через дорогу на 300 дешевле", "Наценка выше нормы"],
  },
  {
    id: "grandpa",
    name: "Добрый дедушка",
    emoji: "👴",
    color: "#ffc94a",
    prefs: { bread: 4, milk: 3, tea: 3, paper: 3, rice: 2 },
    basket: [3, 6],
    tolerance: 1.45,
    happy: ["Возьму ещё внукам!", "Спасибо, сынок"],
    angry: ["Эх, в наше время всё было", "Лепёшки кончились…"],
    pricey: ["Ну и цены нынче!", "Пенсии не хватит"],
  },
  {
    id: "mom",
    name: "Мама с детьми",
    emoji: "👩‍👧",
    color: "#ff7ab6",
    prefs: { juice: 4, milk: 4, snacks: 2, eggs: 3, bread: 2, water: 1 },
    basket: [2, 5],
    tolerance: 1.12,
    happy: ["Дети довольны!", "Всё нашла за минуту"],
    angry: ["Сока нет — дети плачут", "Придётся ехать дальше"],
    pricey: ["Семейный бюджет не резиновый", "Дорого на каждый день"],
  },
  {
    id: "office",
    name: "Офисный работник",
    emoji: "👨‍💼",
    color: "#7bd389",
    prefs: { water: 4, tea: 3, energy: 2, snacks: 2, soda: 1 },
    basket: [1, 3],
    tolerance: 1.25,
    happy: ["Успел до созвона", "Быстро и чётко"],
    angry: ["Нет воды? Серьёзно?", "Опоздаю на митинг"],
    pricey: ["В офисе кулер бесплатный", "Ну такое"],
  },
  {
    id: "tourist",
    name: "Турист",
    emoji: "🧳",
    color: "#ff9f43",
    prefs: { water: 5, soda: 3, juice: 2, snacks: 2, paper: 1 },
    basket: [1, 4],
    tolerance: 1.6,
    happy: ["Rahmat! Very nice!", "Как дёшево у вас!"],
    angry: ["No water?!", "Где же купить воды…"],
    pricey: ["Even for tourist expensive", "Дорого даже для меня"],
  },
];

export const personaById = (id: string): Persona =>
  PERSONAS.find((p) => p.id === id) ?? PERSONAS[0];

// ---------- upgrades: change the building and the numbers ----------

export type UpgradeId = "shelves" | "cashier" | "neon" | "ads" | "night";

export interface Upgrade {
  id: UpgradeId;
  name: string;
  icon: string;
  maxLevel: number;
  /** Cost of level n (1-based) = cost × stage multiplier × n. */
  cost: number;
  effect: string;
}

export const UPGRADES: Upgrade[] = [
  {
    id: "shelves",
    name: "Стеллажи",
    icon: "🗄️",
    maxLevel: 3,
    cost: 150_000,
    effect: "+40% места на складе за уровень",
  },
  {
    id: "cashier",
    name: "Касса",
    icon: "🧾",
    maxLevel: 3,
    cost: 200_000,
    effect: "+1 касса: на 60% больше покупателей без очереди",
  },
  {
    id: "neon",
    name: "Неоновая вывеска",
    icon: "💡",
    maxLevel: 2,
    cost: 120_000,
    effect: "+12% покупателей за уровень — видно издалека",
  },
  {
    id: "ads",
    name: "Реклама",
    icon: "📣",
    maxLevel: 3,
    cost: 180_000,
    effect: "+15% покупателей за уровень",
  },
  {
    id: "night",
    name: "Ночной продавец",
    icon: "🌙",
    maxLevel: 1,
    cost: 250_000,
    effect: "работа ночью: приходят студенты-полуночники",
  },
];

export const STAGE_COST_MULT = [1, 2.5, 6, 6];

/** One checkout serves this many customers a day (× stage flow); extra customers queue up and leave. */
export const CHECKOUT_THROUGHPUT = 1.25;
export const CHECKOUT_PER_LEVEL = 0.6;

// ---------- economy tuning ----------

export const FORECAST_ALPHA = 0.3;
export const FORECAST_MIN_FACTOR = 0.25;
export const FORECAST_MAX_FACTOR = 4;
export const LOYALTY_START = 50;
export const MARKET_MIN = 0.7;
export const MARKET_MAX = 1.5;
export const MARKET_HISTORY = 14;
export const LIVE_DAY_MS = 30_000;
