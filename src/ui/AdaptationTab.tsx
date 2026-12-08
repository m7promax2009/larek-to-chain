import { useState } from "react";
import {
  FORECAST_MAX_FACTOR,
  FORECAST_MIN_FACTOR,
  productBySku,
} from "../engine/catalog";
import {
  availableProducts,
  initialForecast,
  resetAdaptation,
} from "../engine/engine";
import type { GameState, Store } from "../engine/types";
import type { GameApi } from "../useGame";

type Props = { game: GameState; store: Store; act: GameApi["act"] };

const LOG_ROWS = 40;

export function AdaptationTab({ game, store, act }: Props) {
  const [sku, setSku] = useState("");
  const fc = game.adaptation.forecast[store.id];
  const log = game.adaptation.log.filter(
    (e) => e.storeId === store.id && (!sku || e.sku === sku),
  );
  const shown = log.slice(-LOG_ROWS).reverse();

  return (
    <div className="two-col">
      <section className="panel">
        <header className="panel__head">
          <h2>Прогноз спроса · {store.name}</h2>
          <button
            className="btn btn--danger"
            onClick={() => {
              if (
                window.confirm(
                  "Сбросить прогноз всех точек к начальным значениям? Операции не изменятся.",
                )
              )
                act(resetAdaptation);
            }}
          >
            ↺ Сбросить адаптацию
          </button>
        </header>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Товар</th>
                <th className="num">Начально</th>
                <th className="num">Сейчас</th>
                <th>Изменение</th>
              </tr>
            </thead>
            <tbody>
              {availableProducts(game.stage).map((p) => {
                const base = initialForecast(game.stage, p.sku);
                const now = fc[p.sku];
                const delta = (now / base - 1) * 100;
                return (
                  <tr key={p.sku}>
                    <td>
                      {p.emoji} {p.name}
                    </td>
                    <td className="num muted">{base.toFixed(1)}</td>
                    <td className="num">
                      <b>{now.toFixed(1)}</b>
                    </td>
                    <td>
                      <div className="delta">
                        <span className="delta__track">
                          <i
                            className={delta >= 0 ? "up" : "down"}
                            style={{
                              width: `${Math.min(50, Math.abs(delta) / 4)}%`,
                            }}
                          />
                        </span>
                        <span className={delta >= 0 ? "pos" : "neg"}>
                          {delta >= 0 ? "+" : ""}
                          {delta.toFixed(0)}%
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="explain">
          <h3>Как это работает</h3>
          <ul>
            <li>
              <b>Сигнал:</b> спрос за закрытый день = продано + упущено из-за
              пустой полки или очереди. Только «продано» учить нельзя: пустая
              полка выглядела бы как отсутствие спроса. Ушедших из-за цены не
              считаем — это не спрос, под который надо закупать.
            </li>
            <li>
              <b>Начально:</b> базовый спрос товара × поток покупателей этапа.
              Реальный спрос района скрыт (Чорсу, Студгородок, Сити, Юнусабад,
              Старый город) — его система должна выучить.
            </li>
            <li>
              <b>Правило:</b> прогноз = прогноз × (1 − α) + α × спрос_дня, α ={" "}
              {game.adaptation.alpha}. Ограничение: от ×{FORECAST_MIN_FACTOR} до
              ×{FORECAST_MAX_FACTOR} начального значения, чтобы один странный
              день не сломал прогноз.
            </li>
            <li>
              <b>На что влияет:</b> «Пополнить» (запас на 3 дня), автозаказ «по
              прогнозу», советы партнёра и размер задания дня. Прошлые операции
              не меняются. Сброс возвращает начальные значения и очищает журнал
              изменений.
            </li>
            <li>
              <b>Хранение:</b> IndexedDB браузера вместе с игрой (
              <code>adaptation.forecast</code>, <code>adaptation.log</code>).
            </li>
          </ul>
        </div>
      </section>

      <section className="panel">
        <header className="panel__head">
          <h2>Какие данные изменили прогноз</h2>
          <select
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            aria-label="Товар"
          >
            <option value="">Все товары</option>
            {availableProducts(game.stage).map((p) => (
              <option key={p.sku} value={p.sku}>
                {p.name}
              </option>
            ))}
          </select>
        </header>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th className="num">День</th>
                <th>Товар</th>
                <th className="num">Спрос дня</th>
                <th className="num">Прогноз</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e, i) => (
                <tr key={`${e.day}-${e.sku}-${i}`}>
                  <td className="num">{e.day}</td>
                  <td>{productBySku(e.sku).name}</td>
                  <td className="num">{e.observed}</td>
                  <td className="num">
                    {e.before.toFixed(2)} →{" "}
                    <b className={e.after > e.before ? "pos" : "neg"}>
                      {e.after.toFixed(2)}
                    </b>
                  </td>
                </tr>
              ))}
              {!shown.length && (
                <tr>
                  <td colSpan={4} className="empty">
                    Изменений пока нет — закройте хотя бы один день с продажами.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="muted">
          Показаны последние {Math.min(LOG_ROWS, log.length)} из {log.length}{" "}
          изменений.
        </p>
      </section>
    </div>
  );
}
