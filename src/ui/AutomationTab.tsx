import { useState } from "react";
import { STAGES, productBySku } from "../engine/catalog";
import { addRule, availableProducts, updateRules } from "../engine/engine";
import type { GameState, RuleMode } from "../engine/types";
import type { GameApi } from "../useGame";
import { money } from "./format";

type Props = {
  game: GameState;
  act: GameApi["act"];
  replace: GameApi["replace"];
};

const RECENT = 15;

export function AutomationTab({ game, act, replace }: Props) {
  const [storeId, setStoreId] = useState("all");
  const [sku, setSku] = useState("all");
  const [threshold, setThreshold] = useState("10");
  const [mode, setMode] = useState<RuleMode>("forecast");
  const [amount, setAmount] = useState("3");

  if (!STAGES[game.stage].automation) {
    return (
      <section className="panel locked">
        <h2>🔒 Автоматизация</h2>
        <p>
          Открывается на этапе «Магазин». Пока заказывайте товар вручную во
          вкладке «Магазин» или кнопкой «Заполнить склад».
        </p>
      </section>
    );
  }

  const autoOps = game.ops.filter((o) => o.cause === "auto");
  const recent = autoOps.slice(-RECENT).reverse();
  const storeName = (id: string) =>
    id === "all"
      ? "Все точки"
      : (game.stores.find((s) => s.id === id)?.name ?? id);

  return (
    <div className="two-col">
      <section className="panel">
        <h2>Правила автозаказа</h2>
        <form
          className="rule-form"
          onSubmit={(e) => {
            e.preventDefault();
            act((g) =>
              addRule(g, {
                storeId,
                sku,
                threshold: Number(threshold),
                mode,
                amount: Number(amount),
                enabled: true,
              }),
            );
          }}
        >
          <label>
            Точка
            <select
              value={storeId}
              onChange={(e) => setStoreId(e.target.value)}
            >
              <option value="all">Все точки</option>
              {game.stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Товар
            <select value={sku} onChange={(e) => setSku(e.target.value)}>
              <option value="all">Все товары</option>
              {availableProducts(game.stage).map((p) => (
                <option key={p.sku} value={p.sku}>
                  {p.emoji} {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Если остаток меньше
            <input
              type="number"
              min={1}
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
            />
          </label>
          <label>
            То заказать
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as RuleMode)}
            >
              <option value="forecast">запас на N дней по прогнозу</option>
              <option value="fixed">фиксированно N штук</option>
            </select>
          </label>
          <label>
            N
            <input
              type="number"
              min={1}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <button type="submit" className="btn">
            ＋ Добавить правило
          </button>
        </form>
        <p className="hint">
          Правила проверяются каждое утро по порядку. Одна позиция заказывается
          за утро не больше одного раза. Режим «по прогнозу» заказывает{" "}
          <code>⌈прогноз × N⌉ − остаток</code> — он использует адаптивный
          прогноз спроса. Если денег не хватает, заказ отклоняется и это видно в
          журнале.
        </p>

        <ul className="rules">
          {game.rules.map((r) => (
            <li key={r.id} className={r.enabled ? "" : "is-off"}>
              <span>
                <b>#{r.id}</b> {storeName(r.storeId)} ·{" "}
                {r.sku === "all" ? "все товары" : productBySku(r.sku).name} ·
                если &lt; {r.threshold} →{" "}
                {r.mode === "fixed"
                  ? `${r.amount} шт.`
                  : `запас на ${r.amount} дн.`}
              </span>
              <span className="rules__btns">
                <button
                  className="btn btn--ghost"
                  onClick={() =>
                    replace(
                      updateRules(
                        game,
                        game.rules.map((x) =>
                          x.id === r.id ? { ...x, enabled: !x.enabled } : x,
                        ),
                      ),
                    )
                  }
                >
                  {r.enabled ? "Выключить" : "Включить"}
                </button>
                <button
                  className="btn btn--ghost"
                  onClick={() =>
                    replace(
                      updateRules(
                        game,
                        game.rules.filter((x) => x.id !== r.id),
                      ),
                    )
                  }
                >
                  Удалить
                </button>
              </span>
            </li>
          ))}
          {!game.rules.length && (
            <li className="empty">
              Правил нет. Пример: «Все точки · все товары · если &lt; 15 → запас
              на 3 дня».
            </li>
          )}
        </ul>
      </section>

      <section className="panel">
        <header className="panel__head">
          <h2>Что сделала автоматизация</h2>
          <span className="muted">Всего срабатываний: {autoOps.length}</span>
        </header>
        <ul className="feed">
          {recent.map((o) => (
            <li
              key={o.id}
              className={o.type === "delivery" ? "feed--ok" : "feed--bad"}
            >
              <span className="feed__day">День {o.day}</span>
              <span>
                {storeName(o.storeId)}: {o.note}
              </span>
              {o.items[0] && (
                <span className="muted">
                  остаток {o.items[0].stockBefore} → {o.items[0].stockAfter},
                  касса {money(o.cashDelta)}
                </span>
              )}
            </li>
          ))}
          {!recent.length && (
            <li className="empty">
              Пока не срабатывала. Добавьте правило и закройте день.
            </li>
          )}
        </ul>
      </section>
    </div>
  );
}
