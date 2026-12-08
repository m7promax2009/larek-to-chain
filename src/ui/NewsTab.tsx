import { PERSONAS, personaById, productBySku } from "../engine/catalog";
import { availableProducts, wholesalePrice } from "../engine/core";
import { activeEvents } from "../engine/events";
import { priceSwing } from "../engine/market";
import type { GameState } from "../engine/types";
import { money } from "./format";

type Props = { game: GameState };

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="muted">—</span>;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - min) / span) * 24}`).join(" ");
  return (
    <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden>
      <polyline points={points} />
    </svg>
  );
}

/** In-game news: city events (fiction), the wholesale market, and what customers say. */
export function NewsTab({ game }: Props) {
  const active = activeEvents(game);
  const past = game.events.filter((e) => e.endDay < game.day).slice(-6).reverse();
  const voices = [];
  for (let k = game.ops.length - 1; k >= 0 && voices.length < 14; k--) if (game.ops[k].quote) voices.push(game.ops[k]);
  return (
    <div className="two-col">
      <section className="panel">
        <h2>📰 Новости города</h2>
        <p className="hint">Игровые события: меняют поток, спрос или оптовые цены на несколько дней. Прогноз о них не знает — в этом и смысл совета партнёра.</p>
        <ul className="news">
          {active.map((e) => (
            <li key={e.id} className="news__item is-live">
              <span className="pill">сейчас · до дня {e.endDay}</span>
              <h3>{e.title}</h3>
              <p>{e.text}</p>
            </li>
          ))}
          {!active.length && <li className="news__item muted">Сегодня в городе спокойно.</li>}
          {past.map((e) => (
            <li key={e.id} className="news__item is-past">
              <span className="muted">дни {e.startDay}–{e.endDay}</span>
              <h3>{e.title}</h3>
            </li>
          ))}
        </ul>
        <h2>🗣 Что говорят покупатели</h2>
        <ul className="voices">
          {voices.map((o) => {
            const p = personaById(o.persona ?? "");
            return (
              <li key={o.id} className={`voice voice--${o.mood}`}>
                <span className="voice__face">{p.emoji}</span>
                <div>
                  <b>{p.name}</b> <span className="muted">· день {o.day}</span>
                  <p>«{o.quote}»</p>
                </div>
              </li>
            );
          })}
          {!voices.length && <li className="muted">Покупателей ещё не было.</li>}
        </ul>
      </section>
      <section className="panel">
        <h2>📈 Оптовый рынок</h2>
        <p className="hint">Цены закупки каждый день немного гуляют и тянутся к норме. Дёшево — повод закупить впрок.</p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Товар</th>
                <th className="num">Опт сегодня</th>
                <th className="num">К среднему</th>
                <th>14 дней</th>
              </tr>
            </thead>
            <tbody>
              {availableProducts(game.stage).map((p) => {
                const swing = priceSwing(game, p.sku);
                return (
                  <tr key={p.sku}>
                    <td>
                      {p.emoji} {productBySku(p.sku).name}
                    </td>
                    <td className="num">{money(wholesalePrice(game, p.sku))}</td>
                    <td className={`num ${swing < -0.05 ? "pos" : swing > 0.05 ? "neg" : "muted"}`}>
                      {swing > 0 ? "+" : ""}
                      {Math.round(swing * 100)}%
                    </td>
                    <td>
                      <Sparkline values={game.market.history[p.sku] ?? []} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <h2>👥 Кто ходит</h2>
        <ul className="personas">
          {PERSONAS.map((p) => (
            <li key={p.id}>
              <span>{p.emoji}</span>
              <div>
                <b>{p.name}</b>
                <p className="muted">
                  Уходит, если цена выше базовой на {Math.round((p.tolerance - 1) * 100)}%
                  {p.night ? " · приходит ночью, нужен ночной продавец" : ""}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
