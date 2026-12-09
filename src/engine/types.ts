import type { UpgradeId } from "./catalog";

// All money is integer сум: never floats, so reconciliation over 100k ops stays exact.
export type Sku = string;
export type StoreId = string;

export type OpType =
  | "sale" // customer bought something: stock −, cash +
  | "lost_sale" // customer left without (some) goods: nothing moves, the reason is recorded
  | "delivery" // supplier batch at the live wholesale price: stock +, cash −
  | "rejected_order" // order refused (no cash / no space): nothing moves
  | "rent" // daily rent per store: cash −
  | "expansion" // stage upgrade or a new store: cash −
  | "upgrade" // shelves, checkout, neon, ads, night seller: cash −
  | "event" // random event with money effect (inspection fine): cash −
  | "reward" // daily challenge prize: cash +
  | "withdrawal" // owner takes money: cash −, ownerPocket +
  | "price_change"; // sell price changed: nothing moves

export type Cause = "manual" | "sim" | "auto" | "partner" | "agent" | "event";

/** Why a customer did not get an item. Only out_of_stock and queue count as unmet demand for the forecast. */
export type LostReason = "out_of_stock" | "too_expensive" | "queue";

export type Mood = "happy" | "neutral" | "angry";

export interface OpItem {
  sku: Sku;
  qty: number;
  unitPrice: number;
  stockBefore: number;
  stockAfter: number;
  reason?: LostReason;
}

export interface Op {
  id: number;
  day: number;
  type: OpType;
  storeId: StoreId;
  items: OpItem[];
  /** Signed change of business cash. Withdrawal is negative here and positive in ownerPocket. */
  cashDelta: number;
  cashAfter: number;
  cause: Cause;
  note: string;
  persona?: string;
  mood?: Mood;
  /** What the customer said: the persona's line for this visit. */
  quote?: string;
}

export interface Store {
  id: StoreId;
  name: string;
  district: string;
  stock: Record<Sku, number>;
  prices: Record<Sku, number>;
  upgrades: Record<UpgradeId, number>;
  /** 0..100: grows with happy visits, falls with empty shelves and high prices; scales customer flow. */
  loyalty: number;
}

export type RuleMode = "fixed" | "forecast";

export interface AutomationRule {
  id: number;
  storeId: StoreId | "all";
  sku: Sku | "all";
  threshold: number;
  mode: RuleMode;
  amount: number;
  enabled: boolean;
}

export interface AdaptationEvent {
  day: number;
  storeId: StoreId;
  sku: Sku;
  observed: number;
  before: number;
  after: number;
}

export interface Adaptation {
  alpha: number;
  forecast: Record<StoreId, Record<Sku, number>>;
  log: AdaptationEvent[];
}

export interface Market {
  /** Live wholesale price multiplier per SKU (× catalog buyPrice). */
  mult: Record<Sku, number>;
  /** Last days of real wholesale prices, oldest first. */
  history: Record<Sku, number[]>;
}

export type EventKind =
  | "fair"
  | "competitor"
  | "heat"
  | "supply"
  | "sale_off"
  | "inspection"
  | "holiday";

export interface GameEvent {
  id: number;
  kind: EventKind;
  title: string;
  text: string;
  startDay: number;
  endDay: number;
  storeId?: StoreId;
  flow?: number;
  demand?: Record<Sku, number>;
  wholesale?: Record<Sku, number>;
}

export interface PlannedCustomer {
  storeId: StoreId;
  persona: string;
  wanted: Record<Sku, number>;
  /** Personal price tolerance with a bit of noise. */
  tolerance: number;
  /** 0..1 — time of the day the customer walks in. */
  at: number;
}

export interface DayPlan {
  day: number;
  queue: PlannedCustomer[];
  cursor: number;
  /** Customers already served today per store — compared with checkout capacity. */
  served: Record<StoreId, number>;
}

export type ChallengeKind = "sell_sku" | "revenue" | "no_empty" | "happy";

export interface Challenge {
  day: number;
  kind: ChallengeKind;
  sku?: Sku;
  target: number;
  reward: number;
  title: string;
}

export interface GameState {
  version: 2;
  day: number;
  stage: number;
  startCash: number;
  cash: number;
  ownerPocket: number;
  seed: number;
  rngCalls: number;
  stores: Store[];
  ops: Op[];
  nextOpId: number;
  rules: AutomationRule[];
  nextRuleId: number;
  adaptation: Adaptation;
  market: Market;
  events: GameEvent[];
  nextEventId: number;
  plan: DayPlan | null;
  challenge: Challenge | null;
  prestige: number;
}
