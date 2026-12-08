import { useState } from "react";
import { STAGES } from "./engine/catalog";
import { totals } from "./engine/ledger";
import { AdaptationTab } from "./ui/AdaptationTab";
import { AutomationTab } from "./ui/AutomationTab";
import { FinanceTab } from "./ui/FinanceTab";
import { GrowthTab } from "./ui/GrowthTab";
import { OpsTab } from "./ui/OpsTab";
import { ShopTab } from "./ui/ShopTab";
import { money } from "./ui/format";
import { useGame } from "./useGame";

const TABS = [
  { id: "shop", label: "Магазин" },
  { id: "growth", label: "Развитие" },
  { id: "finance", label: "Финансы и сверка" },
  { id: "ops", label: "Операции" },
  { id: "auto", label: "Автоматизация" },
  { id: "adapt", label: "Адаптация" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function App() {
  const { game, loadError, saveError, toasts, act, replace, resetGame } =
    useGame();
  const [tab, setTab] = useState<TabId>("shop");
  const [storeId, setStoreId] = useState("s1");

  if (!game) {
    return (
      <div className="loading" role="status">
        <span className="loading__icon">⛺</span>
        Открываем ларёк…
      </div>
    );
  }

  const store = game.stores.find((s) => s.id === storeId) ?? game.stores[0];
  const t = totals(game.ops);
  const stage = STAGES[game.stage];
  const unitsInStock = game.stores.reduce(
    (sum, s) => sum + Object.values(s.stock).reduce((a, n) => a + n, 0),
    0,
  );

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="brand__icon">{stage.icon}</span>
          <div>
            <h1>От ларька до сети</h1>
            <p>
              Этап: <b>{stage.name}</b> · День {game.day} · Точек:{" "}
              {game.stores.length}
            </p>
          </div>
        </div>
        <dl className="kpis">
          <div className={`kpi ${game.cash < 0 ? "kpi--bad" : ""}`}>
            <dt>Касса магазина</dt>
            <dd>{money(game.cash)}</dd>
          </div>
          <div className="kpi">
            <dt>Выручка всего</dt>
            <dd>{money(t.revenue)}</dd>
          </div>
          <div className="kpi">
            <dt>Расходы всего</dt>
            <dd>{money(t.purchases + t.rent + t.expansion)}</dd>
          </div>
          <div className="kpi">
            <dt>Товара на складах</dt>
            <dd>{unitsInStock} шт.</dd>
          </div>
          <div className="kpi kpi--pocket">
            <dt>Карман владельца</dt>
            <dd>{money(game.ownerPocket)}</dd>
          </div>
        </dl>
      </header>

      {loadError && <div className="banner banner--bad">{loadError}</div>}
      {saveError && <div className="banner banner--bad">{saveError}</div>}
      {game.cash < 0 && (
        <div className="banner banner--bad">
          Касса в минусе: аренда списана в долг. Заказы невозможны, пока продажи
          не вернут деньги.
        </div>
      )}

      <nav className="tabs" aria-label="Разделы">
        {TABS.map((x) => (
          <button
            key={x.id}
            className={tab === x.id ? "is-active" : ""}
            onClick={() => setTab(x.id)}
            aria-current={tab === x.id}
          >
            {x.label}
          </button>
        ))}
        {game.stores.length > 1 && (
          <select
            className="store-pick"
            value={store.id}
            onChange={(e) => setStoreId(e.target.value)}
            aria-label="Текущая точка"
          >
            {game.stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.district})
              </option>
            ))}
          </select>
        )}
      </nav>

      <main>
        {tab === "shop" && <ShopTab game={game} store={store} act={act} />}
        {tab === "growth" && <GrowthTab game={game} act={act} />}
        {tab === "finance" && <FinanceTab game={game} act={act} />}
        {tab === "ops" && <OpsTab game={game} />}
        {tab === "auto" && (
          <AutomationTab game={game} act={act} replace={replace} />
        )}
        {tab === "adapt" && (
          <AdaptationTab game={game} store={store} act={act} />
        )}
      </main>

      <footer className="foot">
        <span>
          Прогресс сохраняется в браузере (IndexedDB). Операций:{" "}
          {game.ops.length.toLocaleString("ru-RU")}.
        </span>
        <button
          className="btn btn--ghost"
          onClick={() => {
            if (
              window.confirm(
                "Начать заново? Все операции, правила и адаптация будут удалены.",
              )
            )
              resetGame();
          }}
        >
          Начать игру заново
        </button>
      </footer>

      <div className="toasts" aria-live="polite">
        {toasts.map((x) => (
          <div
            key={x.id}
            className={`toast ${x.ok ? "toast--ok" : "toast--bad"}`}
          >
            {x.text}
          </div>
        ))}
      </div>
    </div>
  );
}
