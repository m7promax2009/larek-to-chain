import {
  MARKET_HISTORY,
  MARKET_MAX,
  MARKET_MIN,
  PRODUCTS,
  productBySku,
} from "./catalog";
import { rand, wholesalePrice } from "./core";
import type { GameState, Market } from "./types";

export const createMarket = (): Market => ({
  mult: Object.fromEntries(PRODUCTS.map((p) => [p.sku, 1])),
  history: Object.fromEntries(PRODUCTS.map((p) => [p.sku, [p.buyPrice]])),
});

/** Approximate N(0,1) from three uniforms — enough for a price wiggle. */
const noise = (d: GameState): number => (rand(d) + rand(d) + rand(d) - 1.5) * 2;

/** New day on the wholesale market: mean-reverting random walk. Supply events act in wholesalePrice. */
export const moveMarket = (d: GameState): void => {
  for (const p of PRODUCTS) {
    const m = d.market.mult[p.sku] ?? 1;
    const drift = 0.25 * (1 - m) + 0.06 * noise(d);
    d.market.mult[p.sku] = Math.min(
      MARKET_MAX,
      Math.max(MARKET_MIN, m + drift),
    );
    const hist = [...(d.market.history[p.sku] ?? []), wholesalePrice(d, p.sku)];
    d.market.history[p.sku] = hist.slice(-MARKET_HISTORY);
  }
};

export const avgWholesale = (s: GameState, sku: string): number => {
  const h = s.market.history[sku] ?? [];
  return h.length
    ? h.reduce((a, b) => a + b, 0) / h.length
    : productBySku(sku).buyPrice;
};

/** Today's price vs its recent average, e.g. −0.18 = 18% cheaper than usual. */
export const priceSwing = (s: GameState, sku: string): number =>
  wholesalePrice(s, sku) / avgWholesale(s, sku) - 1;
