import { useMemo, useState } from "react";
import { productBySku } from "../engine/catalog";
import { totals } from "../engine/ledger";
import type { Cause, GameState, Op, OpType } from "../engine/types";
import { CAUSE_LABEL, OP_LABEL, money } from "./format";

const PAGE = 50;

type Props = { game: GameState };

const itemsText = (op: Op): string =>
  op.items
    .map(
      (i) =>
        `${productBySku(i.sku).emoji} ${productBySku(i.sku).name} ×${i.qty} (${i.stockBefore}→${i.stockAfter})`,
    )
    .join(", ");

export function OpsTab({ game }: Props) {
  const [query, setQuery] = useState("");
  const [type, setType] = useState<OpType | "">("");
  const [storeId, setStoreId] = useState("");
  const [cause, setCause] = useState<Cause | "">("");
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const from = fromDay ? Number(fromDay) : -Infinity;
    const to = toDay ? Number(toDay) : Infinity;
    return game.ops.filter(
      (o) =>
        (!type || o.type === type) &&
        (!storeId || o.storeId === storeId) &&
        (!cause || o.cause === cause) &&
        o.day >= from &&
        o.day <= to &&
        (!q ||
          o.note.toLowerCase().includes(q) ||
          itemsText(o).toLowerCase().includes(q) ||
          String(o.id) === q),
    );
  }, [game.ops, query, type, storeId, cause, fromDay, toDay]);

  const sum = useMemo(() => totals(filtered), [filtered]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pages - 1);
  const rows = filtered
    .slice()
    .reverse()
    .slice(current * PAGE, current * PAGE + PAGE);
  const storeName = (id: string) =>
    game.stores.find((s) => s.id === id)?.name ?? id;
  const resetPage =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(0);
    };

  return (
    <section className="panel">
      <header className="panel__head">
        <h2>Журнал операций</h2>
        <span className="muted">
          Найдено {filtered.length.toLocaleString("ru-RU")} из{" "}
          {game.ops.length.toLocaleString("ru-RU")}
        </span>
      </header>
      <div className="toolbar toolbar--wrap">
        <input
          type="search"
          placeholder="Поиск: товар, текст, № операции"
          value={query}
          onChange={(e) => resetPage(setQuery)(e.target.value)}
          aria-label="Поиск операций"
        />
        <select
          value={type}
          onChange={(e) => resetPage(setType)(e.target.value as OpType | "")}
          aria-label="Тип операции"
        >
          <option value="">Все типы</option>
          {Object.entries(OP_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select
          value={storeId}
          onChange={(e) => resetPage(setStoreId)(e.target.value)}
          aria-label="Точка"
        >
          <option value="">Все точки</option>
          {game.stores.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          value={cause}
          onChange={(e) => resetPage(setCause)(e.target.value as Cause | "")}
          aria-label="Источник"
        >
          <option value="">Любой источник</option>
          {Object.entries(CAUSE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <input
          type="number"
          min={1}
          placeholder="С дня"
          value={fromDay}
          onChange={(e) => resetPage(setFromDay)(e.target.value)}
          aria-label="С дня"
          className="short"
        />
        <input
          type="number"
          min={1}
          placeholder="По день"
          value={toDay}
          onChange={(e) => resetPage(setToDay)(e.target.value)}
          aria-label="По день"
          className="short"
        />
      </div>

      <div className="sumline">
        <span>
          Выручка <b className="pos">{money(sum.revenue)}</b>
        </span>
        <span>
          Закупки <b className="neg">{money(sum.purchases)}</b>
        </span>
        <span>
          Аренда <b className="neg">{money(sum.rent)}</b>
        </span>
        <span>
          Вложения <b className="neg">{money(sum.expansion + sum.upgrades)}</b>
        </span>
        <span>
          Штрафы <b className="neg">{money(sum.fines)}</b>
        </span>
        <span>
          Призы <b className="pos">{money(sum.rewards)}</b>
        </span>
        <span>
          Результат{" "}
          <b className={sum.result >= 0 ? "pos" : "neg"}>{money(sum.result)}</b>
        </span>
        <span>
          Забрал владелец <b>{money(sum.withdrawals)}</b>
        </span>
        <span>
          Продано / упущено <b>{sum.unitsSold}</b> / <b>{sum.unitsLost}</b> шт.
        </span>
      </div>

      <div className="table-wrap">
        <table className="ops">
          <thead>
            <tr>
              <th className="num">№</th>
              <th className="num">День</th>
              <th>Тип</th>
              <th>Точка</th>
              <th>Товары (остаток до→после)</th>
              <th className="num">Деньги</th>
              <th className="num">Касса после</th>
              <th>Источник</th>
              <th>Описание</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => (
              <tr
                key={o.id}
                className={`op op--${o.type} ${o.cause === "auto" ? "op--auto" : ""}`}
              >
                <td className="num muted">{o.id}</td>
                <td className="num">{o.day}</td>
                <td>
                  <span className={`tag tag--${o.type}`}>
                    {OP_LABEL[o.type]}
                  </span>
                </td>
                <td>{storeName(o.storeId)}</td>
                <td className="items">{itemsText(o) || "—"}</td>
                <td
                  className={`num ${o.cashDelta > 0 ? "pos" : o.cashDelta < 0 ? "neg" : "muted"}`}
                >
                  {o.cashDelta > 0 ? "+" : ""}
                  {o.cashDelta ? money(o.cashDelta) : "—"}
                </td>
                <td className="num">{money(o.cashAfter)}</td>
                <td>{CAUSE_LABEL[o.cause]}</td>
                <td className="note">
                  {o.note}
                  {o.quote && <i className="quote"> «{o.quote}»</i>}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={9} className="empty">
                  {game.ops.length
                    ? "Нет операций по фильтру"
                    : "Операций пока нет — закажите товар во вкладке «Магазин»"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <nav className="pager" aria-label="Страницы">
        <button
          className="btn btn--ghost"
          disabled={current === 0}
          onClick={() => setPage(0)}
        >
          «
        </button>
        <button
          className="btn btn--ghost"
          disabled={current === 0}
          onClick={() => setPage(current - 1)}
        >
          ‹
        </button>
        <span>
          Стр. {current + 1} / {pages}
        </span>
        <button
          className="btn btn--ghost"
          disabled={current >= pages - 1}
          onClick={() => setPage(current + 1)}
        >
          ›
        </button>
        <button
          className="btn btn--ghost"
          disabled={current >= pages - 1}
          onClick={() => setPage(pages - 1)}
        >
          »
        </button>
      </nav>
    </section>
  );
}
