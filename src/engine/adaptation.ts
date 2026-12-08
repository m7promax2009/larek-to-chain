import {
  FORECAST_ALPHA,
  FORECAST_MAX_FACTOR,
  FORECAST_MIN_FACTOR,
  productBySku,
} from "./catalog";
import { availableProducts, stageScale } from "./core";
import type { Adaptation, GameState, Op, StoreId } from "./types";

/** The starting forecast and the anchor for its clamp. Reset returns the forecast here. */
export const initialForecast = (stage: number, sku: string): number =>
  productBySku(sku).baseDemand * stageScale(stage);

export const forecastFor = (stage: number): Record<string, number> =>
  Object.fromEntries(
    availableProducts(stage).map((p) => [p.sku, initialForecast(stage, p.sku)]),
  );

export const createAdaptation = (
  storeIds: StoreId[],
  stage: number,
): Adaptation => ({
  alpha: FORECAST_ALPHA,
  forecast: Object.fromEntries(storeIds.map((id) => [id, forecastFor(stage)])),
  log: [],
});

/**
 * Demand signal of one day = sold + unmet (out of stock or a too-long queue).
 * "Too expensive" is NOT demand to restock for: the customer would not buy at this price anyway.
 */
export const observedDemand = (
  ops: Op[],
  day: number,
  storeId: string,
): Record<string, number> => {
  const out: Record<string, number> = {};
  // Ops are appended in day order: walk back from the end and stop at the previous day.
  for (let k = ops.length - 1; k >= 0 && ops[k].day >= day; k--) {
    const op = ops[k];
    if (op.day !== day || op.storeId !== storeId) continue;
    if (op.type !== "sale" && op.type !== "lost_sale") continue;
    for (const i of op.items) {
      if (i.reason === "too_expensive") continue;
      out[i.sku] = (out[i.sku] ?? 0) + i.qty;
    }
  }
  return out;
};

/** Exponential smoothing, clamped to [×0.25, ×4] of the initial value; every change is logged. */
export const updateForecast = (d: GameState): void => {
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
  // shortcut: the log keeps the last 5000 changes; enough to explain recent behaviour, keeps saves small.
  if (d.adaptation.log.length > 5000)
    d.adaptation.log = d.adaptation.log.slice(-5000);
};

/** On a stage change customer flow jumps; scale learned values by the same ratio, add new SKUs. */
export const rescaleForecast = (
  d: GameState,
  fromStage: number,
  toStage: number,
): void => {
  const ratio = stageScale(toStage) / stageScale(fromStage);
  for (const store of d.stores) {
    const fc = d.adaptation.forecast[store.id];
    for (const p of availableProducts(toStage))
      fc[p.sku] =
        p.sku in fc ? fc[p.sku] * ratio : initialForecast(toStage, p.sku);
  }
};
