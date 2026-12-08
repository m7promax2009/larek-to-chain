import { NEW_STORE_COST, STAGES } from "../engine/catalog";
import { canPrestige, empireValue, openStore, totalRevenue, upgradeStage } from "../engine/engine";
import type { GameState } from "../engine/types";
import type { GameApi, HallEntry } from "../useGame";
import { money } from "./format";

type Props = {
  game: GameState;
  act: GameApi["act"];
  hall: HallEntry[];
  onPrestige: () => void;
};

function Progress({
  label,
  have,
  need,
}: {
  label: string;
  have: number;
  need: number;
}) {
  const pct = Math.min(100, Math.max(0, (have / need) * 100));
  return (
    <div className="progress">
      <div className="progress__label">
        <span>{label}</span>
        <span>
          {money(have)} / {money(need)}
        </span>
      </div>
      <div className="progress__bar">
        <i
          style={{ width: `${pct}%` }}
          className={pct >= 100 ? "is-done" : ""}
        />
      </div>
    </div>
  );
}

export function GrowthTab({ game, act, hall, onPrestige }: Props) {
  const revenue = totalRevenue(game.ops);
  const stage = STAGES[game.stage];
  return (
    <section className="panel">
      <h2>Путь: от ларька до сети</h2>
      <ol className="ladder">
        {STAGES.map((s, i) => (
          <li
            key={s.name}
            className={
              i < game.stage
                ? "is-past"
                : i === game.stage
                  ? "is-now"
                  : "is-future"
            }
          >
            <div className="ladder__icon">{s.icon}</div>
            <div className="ladder__body">
              <h3>
                {s.name}{" "}
                {i === game.stage && <span className="pill">вы здесь</span>}
              </h3>
              <p className="muted">
                Склад до {s.capacityPerSku} шт. на товар · аренда{" "}
                {money(s.rentPerStore)}/день за точку · покупателей ×
                {(s.customersPerDay / STAGES[0].customersPerDay).toFixed(1)}
                {s.automation ? " · автоматизация" : ""} · точек до{" "}
                {s.maxStores}
              </p>
              {s.next && i === game.stage && (
                <div className="ladder__next">
                  <Progress
                    label="Выручка за всё время"
                    have={revenue}
                    need={s.next.revenue}
                  />
                  <Progress
                    label="Деньги в кассе"
                    have={game.cash}
                    need={s.next.cash}
                  />
                  <p>
                    Стоимость перехода: <b>{money(s.next.cost)}</b>. Откроется:{" "}
                    {s.next.unlocks}.
                  </p>
                  <button
                    className="btn btn--big"
                    onClick={() => act(upgradeStage)}
                  >
                    ⬆ Перейти на «{STAGES[i + 1].name}»
                  </button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
      {game.stage === STAGES.length - 1 && (
        <div className="open-store">
          <p>
            Точек: <b>{game.stores.length}</b> из {stage.maxStores}. Новая точка
            стоит {money(NEW_STORE_COST)} и открывается в новом районе с другим
            спросом — прогноз сначала его не знает и учится по продажам.
          </p>
          <button
            className="btn btn--big"
            disabled={game.stores.length >= stage.maxStores}
            onClick={() => act(openStore)}
          >
            🏬 Открыть точку
          </button>
        </div>
      )}
      <div className="prestige">
        <h3>👑 Продать империю (престиж {game.prestige})</h3>
        <p className="muted">
          На этапе «Торговая сеть» с 3+ точками можно продать всё за{" "}
          <b>{money(empireValue(game))}</b> (касса + товар по опту + половина вложений) и начать заново:
          +50% стартовых денег и +5% покупателей за каждый уровень престижа.
        </p>
        <button
          className="btn btn--neon"
          disabled={!canPrestige(game)}
          onClick={() => {
            if (window.confirm("Продать империю и начать с ларька с бонусом престижа?")) onPrestige();
          }}
        >
          Продать империю
        </button>
        {hall.length > 0 && (
          <table className="hall">
            <caption>Лучшие империи в этом браузере</caption>
            <thead>
              <tr>
                <th>Дата</th>
                <th className="num">Стоимость</th>
                <th className="num">День</th>
                <th className="num">Точек</th>
              </tr>
            </thead>
            <tbody>
              {hall.map((h) => (
                <tr key={h.at}>
                  <td>{new Date(h.at).toLocaleDateString("ru-RU")}</td>
                  <td className="num">{money(h.value)}</td>
                  <td className="num">{h.day}</td>
                  <td className="num">{h.stores}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="hint">
        Зачем расти: больше покупателей и товаров дают больше выручки, но аренда
        и склад тоже растут. Без автоматизации сеть трудно держать заполненной
        вручную.
      </p>
    </section>
  );
}
