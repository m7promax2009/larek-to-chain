import { useMemo, useState } from "react";
import { productBySku } from "../engine/catalog";
import { withdraw } from "../engine/engine";
import { reconcile, totals } from "../engine/ledger";
import type { GameState } from "../engine/types";
import type { GameApi } from "../useGame";
import { money } from "./format";

type Props = { game: GameState; act: GameApi["act"] };

const CHART_DAYS = 30;

function RevenueChart({ game }: { game: GameState }) {
  const from = Math.max(1, game.day - CHART_DAYS);
  const days = Array.from({ length: game.day - from }, (_, i) => from + i);
  const data = days.map((d) => ({
    d,
    ...totals(game.ops, { fromDay: d, toDay: d }),
  }));
  const max = Math.max(
    1,
    ...data.map((x) => Math.max(x.revenue, x.purchases + x.rent)),
  );
  if (!data.length)
    return (
      <p className="empty">График появится после первого закрытого дня.</p>
    );
  return (
    <div className="chart" role="img" aria-label="Выручка и расходы по дням">
      {data.map((x) => (
        <div
          key={x.d}
          className="chart__col"
          title={`День ${x.d}: выручка ${money(x.revenue)}, закупки+аренда ${money(x.purchases + x.rent)}`}
        >
          <i
            className="chart__rev"
            style={{ height: `${(x.revenue / max) * 100}%` }}
          />
          <i
            className="chart__exp"
            style={{ height: `${((x.purchases + x.rent) / max) * 100}%` }}
          />
        </div>
      ))}
    </div>
  );
}

export function FinanceTab({ game, act }: Props) {
  const [amount, setAmount] = useState("100000");
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
  const filter = {
    fromDay: fromDay ? Number(fromDay) : undefined,
    toDay: toDay ? Number(toDay) : undefined,
  };
  const all = totals(game.ops, filter);
  const rec = useMemo(() => reconcile(game), [game]);
  const badStock = rec.stock.filter((c) => c.expected !== c.actual);

  return (
    <div className="two-col">
      <section className="panel">
        <header className="panel__head">
          <h2>Итоги за период</h2>
          <div className="toolbar">
            <input
              className="short"
              type="number"
              min={1}
              placeholder="С дня"
              value={fromDay}
              onChange={(e) => setFromDay(e.target.value)}
              aria-label="С дня"
            />
            <input
              className="short"
              type="number"
              min={1}
              placeholder="По день"
              value={toDay}
              onChange={(e) => setToDay(e.target.value)}
              aria-label="По день"
            />
          </div>
        </header>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Точка</th>
                <th className="num">Выручка</th>
                <th className="num">Закупки</th>
                <th className="num">Аренда</th>
                <th className="num">Вложения</th>
                <th className="num">Штрафы</th>
                <th className="num">Призы</th>
                <th className="num">Результат</th>
              </tr>
            </thead>
            <tbody>
              {game.stores.map((s) => {
                const t = totals(game.ops, { ...filter, storeId: s.id });
                return (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td className="num pos">{money(t.revenue)}</td>
                    <td className="num neg">{money(t.purchases)}</td>
                    <td className="num neg">{money(t.rent)}</td>
                    <td className="num neg">{money(t.expansion + t.upgrades)}</td>
                    <td className="num neg">{money(t.fines)}</td>
                    <td className="num pos">{money(t.rewards)}</td>
                    <td className={`num ${t.result >= 0 ? "pos" : "neg"}`}>
                      {money(t.result)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td>Всего</td>
                <td className="num pos">{money(all.revenue)}</td>
                <td className="num neg">{money(all.purchases)}</td>
                <td className="num neg">{money(all.rent)}</td>
                <td className="num neg">{money(all.expansion + all.upgrades)}</td>
                    <td className="num neg">{money(all.fines)}</td>
                    <td className="num pos">{money(all.rewards)}</td>
                <td className={`num ${all.result >= 0 ? "pos" : "neg"}`}>
                  {money(all.result)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="hint">
          <b>Результат = выручка + призы − закупки − аренда − вложения (расширение и улучшения) − штрафы</b> (кассовый
          метод: закупка считается расходом в момент оплаты). Деньги, которые
          забрал владелец, — не расход магазина и в результат не входят.
          Упущенный спрос в деньгах не учитывается — он виден в «Операциях».
        </p>
        <h3>Выручка и расходы, последние {CHART_DAYS} дней</h3>
        <RevenueChart game={game} />
        <div className="legend">
          <span className="legend__rev">выручка</span>
          <span className="legend__exp">закупки + аренда</span>
        </div>
      </section>

      <div className="stack">
        <section className="panel pocket">
          <h2>Карман владельца</h2>
          <p className="pocket__sum">{money(game.ownerPocket)}</p>
          <p className="muted">
            Отдельно от кассы магазина ({money(game.cash)}).
          </p>
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              act((g) => withdraw(g, Number(amount)));
            }}
          >
            <input
              type="number"
              min={1}
             
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              aria-label="Сумма"
            />
            <button type="submit" className="btn">
              💰 Забрать себе
            </button>
          </form>
        </section>

        <section
          className={`panel recon ${rec.ok ? "recon--ok" : "recon--bad"}`}
        >
          <h2>{rec.ok ? "✅ Сверка сходится" : "❌ Расхождение"}</h2>
          <p className="muted">
            Касса, карман и каждый остаток пересчитаны заново только из журнала
            операций ({game.ops.length.toLocaleString("ru-RU")} записей).
          </p>
          <table>
            <thead>
              <tr>
                <th />
                <th className="num">По журналу</th>
                <th className="num">Сейчас</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Касса</td>
                <td className="num">{money(rec.cashExpected)}</td>
                <td className="num">{money(rec.cashActual)}</td>
              </tr>
              <tr>
                <td>Карман владельца</td>
                <td className="num">{money(rec.pocketExpected)}</td>
                <td className="num">{money(rec.pocketActual)}</td>
              </tr>
              <tr>
                <td>Остатки (позиций)</td>
                <td className="num">
                  {rec.stock.length - badStock.length} совпало
                </td>
                <td className="num">{badStock.length} расхождений</td>
              </tr>
              <tr>
                <td>Цепочки остатков</td>
                <td className="num" colSpan={2}>
                  {rec.brokenChains.length
                    ? `разрывы в операциях №${rec.brokenChains.slice(0, 5).join(", ")}`
                    : "каждая операция продолжает предыдущую"}
                </td>
              </tr>
            </tbody>
          </table>
          {badStock.length > 0 && (
            <ul>
              {badStock.map((c) => (
                <li key={`${c.storeId}${c.sku}`}>
                  {c.storeId} · {productBySku(c.sku).name}: журнал {c.expected},
                  склад {c.actual}
                </li>
              ))}
            </ul>
          )}
          <p className="hint">
            Формула кассы: стартовые {money(game.startCash)} + продажи + призы −
            закупки − аренда − расширение − улучшения − штрафы − изъятия
            владельца. Проверяется двумя способами: суммой всех операций и
            суммой по статьям отчёта — {rec.cashByCategories === game.cash ? "совпадает" : "НЕ совпадает"}.
          </p>
        </section>
      </div>
    </div>
  );
}
