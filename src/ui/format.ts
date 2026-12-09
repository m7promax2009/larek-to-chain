import type { Cause, OpType } from "../engine/types";

export const money = (n: number): string => `${n.toLocaleString("ru-RU")} сум`;

/** Short form for tight HUD spots: 1,2 млн / 350 тыс. */
export const short = (n: number): string => {
  const a = Math.abs(n);
  if (a >= 1_000_000) return `${(n / 1_000_000).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} млн`;
  if (a >= 10_000) return `${Math.round(n / 1000).toLocaleString("ru-RU")} тыс`;
  return n.toLocaleString("ru-RU");
};

export const OP_LABEL: Record<OpType, string> = {
  sale: "Продажа",
  lost_sale: "Упущенный спрос",
  delivery: "Поставка",
  rejected_order: "Заказ отклонён",
  rent: "Аренда",
  expansion: "Расширение",
  upgrade: "Улучшение",
  event: "Событие (штраф)",
  reward: "Приз за задание",
  withdrawal: "Владелец забрал",
  price_change: "Смена цены",
};

export const CAUSE_LABEL: Record<Cause, string> = {
  manual: "Игрок",
  sim: "Симуляция",
  auto: "Автоматизация",
  partner: "Совет партнёра",
  agent: "ИИ-агент",
  event: "Событие",
};
