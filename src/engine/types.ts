// All money is integer сум: never floats, so reconciliation over 100k ops stays exact.
export type Sku = string;
export type StoreId = string;

export type OpType =
  | "sale" // customer bought something: stock −, cash +
  | "lost_sale" // customer wanted goods that were out of stock: nothing changes, demand is recorded
  | "delivery" // supplier batch: stock +, cash −
  | "rejected_order" // order refused (not enough cash / no space): nothing changes, reason in note
  | "rent" // daily rent per store: cash −
  | "expansion" // stage upgrade or new store: cash −
  | "withdrawal" // owner takes money: cash −, ownerPocket +
  | "price_change"; // sell price changed: no money moves

export type Cause = "manual" | "sim" | "auto";

export interface OpItem {
  sku: Sku;
  qty: number;
  unitPrice: number;
  stockBefore: number;
  stockAfter: number;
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
}

export interface Store {
  id: StoreId;
  name: string;
  district: string;
  stock: Record<Sku, number>;
  prices: Record<Sku, number>;
}

export type RuleMode = "fixed" | "forecast";

export interface AutomationRule {
  id: number;
  storeId: StoreId | "all";
  sku: Sku | "all";
  /** Fires in the morning when stock < threshold. */
  threshold: number;
  mode: RuleMode;
  /** fixed: units to order; forecast: days of forecast demand to cover. */
  amount: number;
  enabled: boolean;
}

/** One recorded change of a forecast weight, so the UI can show "which data changed behaviour". */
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
  /** storeId -> sku -> forecast units/day. */
  forecast: Record<StoreId, Record<Sku, number>>;
  log: AdaptationEvent[];
}

export interface GameState {
  version: 1;
  day: number;
  stage: number;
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
}
