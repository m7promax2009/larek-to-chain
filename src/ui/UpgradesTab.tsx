import { UPGRADES } from "../engine/catalog";
import { capacityOf, checkoutCapacity } from "../engine/core";
import { expectedFlow } from "../engine/customers";
import { buyUpgrade, upgradeCost } from "../engine/engine";
import type { GameState, Store } from "../engine/types";
import type { GameApi } from "../useGame";
import { money } from "./format";

type Props = { game: GameState; store: Store; act: GameApi["act"] };

/** Every upgrade is a ledger expense and changes a number the engine uses — and the 3D building. */
export function UpgradesTab({ game, store, act }: Props) {
  const flow = expectedFlow(game, store);
  const checkout = checkoutCapacity(game.stage, store);
  return (
    <section className="panel">
      <header className="panel__head">
        <h2>Улучшения «{store.name}»</h2>
        <span className="muted">Видны на 3D-сцене: стеллажи, кассы, неон, реклама, фонарь ночной смены.</span>
      </header>
      <dl className="facts">
        <div>
          <dt>Ожидаемый поток</dt>
          <dd>~{flow.toFixed(0)} покупателей/день</dd>
        </div>
        <div className={checkout < flow ? "is-bad" : ""}>
          <dt>Пропускная способность касс</dt>
          <dd>{checkout} покупателей/день</dd>
        </div>
        <div>
          <dt>Склад на товар</dt>
          <dd>{capacityOf(game.stage, store)} шт.</dd>
        </div>
        <div>
          <dt>Лояльность</dt>
          <dd>{Math.round(store.loyalty)} / 100</dd>
        </div>
      </dl>
      {checkout < flow && (
        <p className="hint hint--bad">Касс меньше, чем покупателей: лишние уходят из очереди («Упущенный спрос: очередь»).</p>
      )}
      <ul className="upgrades">
        {UPGRADES.map((u) => {
          const level = store.upgrades[u.id];
          const maxed = level >= u.maxLevel;
          const cost = maxed ? 0 : upgradeCost(game.stage, u.id, level + 1);
          return (
            <li key={u.id} className={`upgrade ${maxed ? "is-max" : ""}`}>
              <span className="upgrade__icon" aria-hidden>
                {u.icon}
              </span>
              <div className="upgrade__body">
                <h3>{u.name}</h3>
                <p className="muted">{u.effect}</p>
                <div className="pips" aria-label={`Уровень ${level} из ${u.maxLevel}`}>
                  {Array.from({ length: u.maxLevel }, (_, i) => (
                    <i key={i} className={i < level ? "is-on" : ""} />
                  ))}
                </div>
              </div>
              <button
                className="btn btn--neon"
                disabled={maxed}
                onClick={() => act((g) => buyUpgrade(g, store.id, u.id))}
              >
                {maxed ? "Максимум" : `Купить · ${money(cost)}`}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="hint">
        Цена улучшения растёт с этапом и уровнем. Если денег не хватает — покупка не проходит и вы видите, сколько нужно.
        Каждая покупка попадает в журнал как «Улучшение» и в финансы как вложения.
      </p>
    </section>
  );
}
