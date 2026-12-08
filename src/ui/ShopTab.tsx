import { useState } from "react";
import { STAGES } from "../engine/catalog";
import {
  availableProducts,
  orderGoods,
  restockAll,
  serveCustomer,
  setPrice,
  simulateDays,
} from "../engine/engine";
import type { GameState, Store } from "../engine/types";
import type { GameApi } from "../useGame";
import { Scene } from "./Scene";
import { money } from "./format";

type Props = {
  game: GameState;
  store: Store;
  act: GameApi["act"];
};

type StockFilter = "all" | "low" | "empty";

function ProductsTable({ game, store, act }: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<StockFilter>("all");
  const [qty, setQty] = useState<Record<string, string>>({});
  const [price, setPriceDraft] = useState<Record<string, string>>({});
  const cap = STAGES[game.stage].capacityPerSku;
  const rows = availableProducts(game.stage).filter((p) => {
    const n = store.stock[p.sku];
    if (query && !p.name.toLowerCase().includes(query.toLowerCase()))
      return false;
    if (filter === "empty") return n === 0;
    if (filter === "low") return n < cap * 0.25;
    return true;
  });
  const stockValue = availableProducts(game.stage).reduce(
    (s, p) => s + store.stock[p.sku] * p.buyPrice,
    0,
  );

  return (
    <section className="panel">
      <header className="panel__head">
        <h2>Товары и остатки</h2>
        <span className="muted">
          Товар на складе по закупочной цене: {money(stockValue)}
        </span>
      </header>
      <div className="toolbar">
        <input
          type="search"
          placeholder="Поиск товара…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Поиск товара"
        />
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value as StockFilter)}
          aria-label="Фильтр по остатку"
        >
          <option value="all">Все товары</option>
          <option value="low">Мало (&lt; 25% склада)</option>
          <option value="empty">Закончились</option>
        </select>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Товар</th>
              <th className="num">Остаток</th>
              <th className="num">Закупка</th>
              <th>Цена продажи</th>
              <th className="num">Прогноз/день</th>
              <th>Заказать</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const n = store.stock[p.sku];
              const forecast = game.adaptation.forecast[store.id][p.sku];
              const q = qty[p.sku] ?? "10";
              const pr = price[p.sku] ?? String(store.prices[p.sku]);
              return (
                <tr
                  key={p.sku}
                  className={
                    n === 0 ? "row-bad" : n < cap * 0.25 ? "row-warn" : ""
                  }
                >
                  <td>
                    {p.emoji} {p.name}
                  </td>
                  <td className="num">
                    {n} <span className="muted">/ {cap}</span>
                  </td>
                  <td className="num">{money(p.buyPrice)}</td>
                  <td>
                    <form
                      className="inline-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        act((g) => setPrice(g, store.id, p.sku, Number(pr)));
                      }}
                    >
                      <input
                        type="number"
                        min={1}
                       
                        value={pr}
                        onChange={(e) =>
                          setPriceDraft({ ...price, [p.sku]: e.target.value })
                        }
                        aria-label={`Цена ${p.name}`}
                      />
                      <button
                        type="submit"
                        className="btn btn--ghost"
                        disabled={Number(pr) === store.prices[p.sku]}
                      >
                        ✓
                      </button>
                    </form>
                  </td>
                  <td className="num">{forecast.toFixed(1)}</td>
                  <td>
                    <form
                      className="inline-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        act((g) => orderGoods(g, store.id, p.sku, Number(q)));
                      }}
                    >
                      <input
                        type="number"
                        min={1}
                        value={q}
                        onChange={(e) =>
                          setQty({ ...qty, [p.sku]: e.target.value })
                        }
                        aria-label={`Количество ${p.name}`}
                      />
                      <button type="submit" className="btn btn--small">
                        −{money(Math.max(0, Number(q) || 0) * p.buyPrice)}
                      </button>
                    </form>
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="empty">
                  Ничего не найдено по фильтру
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="hint">
        Продажа уменьшает остаток и увеличивает кассу. Если денег на заказ не
        хватает — заказ отклоняется целиком (без частичной покупки) и попадает в
        журнал как «Заказ отклонён». Цена выше базовой снижает спрос.
      </p>
    </section>
  );
}

export function ShopTab({ game, store, act }: Props) {
  const [days, setDays] = useState("7");
  return (
    <div className="shop-grid">
      <Scene game={game} store={store} />
      <section className="panel actions">
        <h2>Действия дня</h2>
        <button
          className="btn btn--big"
          onClick={() => act((g) => serveCustomer(g, store.id))}
        >
          🧍 Обслужить покупателя
        </button>
        <button
          className="btn btn--big btn--alt"
          onClick={() => act((g) => restockAll(g, store.id))}
        >
          🚚 Заполнить склад
        </button>
        <button
          className="btn btn--big btn--dark"
          onClick={() => act((g) => simulateDays(g, 1))}
        >
          🌙 Закрыть день {game.day}
        </button>
        <form
          className="sim-form"
          onSubmit={(e) => {
            e.preventDefault();
            act((g) => simulateDays(g, Number(days)));
          }}
        >
          <label>
            Прожить дней
            <input
              type="number"
              min={1}
              max={365}
              value={days}
              onChange={(e) => setDays(e.target.value)}
            />
          </label>
          <button type="submit" className="btn">
            ⏩ Симулировать
          </button>
        </form>
        <p className="hint">
          «Закрыть день»: приходят покупатели всех точек, списывается аренда,
          прогноз спроса обучается на дне, утром срабатывают правила
          автоматизации.
        </p>
      </section>
      <ProductsTable key={store.id} game={game} store={store} act={act} />
    </div>
  );
}
