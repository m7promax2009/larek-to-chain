import type { Cause, OpType } from "../engine/types";

export const money = (n: number): string => `${n.toLocaleString("ru-RU")} сум`;

export const OP_LABEL: Record<OpType, string> = {
  sale: "Продажа",
  lost_sale: "Упущенный спрос",
  delivery: "Поставка",
  rejected_order: "Заказ отклонён",
  rent: "Аренда",
  expansion: "Расширение",
  withdrawal: "Владелец забрал",
  price_change: "Смена цены",
};

export const CAUSE_LABEL: Record<Cause, string> = {
  manual: "Игрок",
  sim: "Симуляция",
  auto: "Автоматизация",
};
