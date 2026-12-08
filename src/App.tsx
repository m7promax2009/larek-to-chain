import { useEffect, useRef, useState } from "react";
import { STAGES } from "./engine/catalog";
import {
  empireValue,
  prestigeRestart,
  restockAll,
  serveWalkIn,
  simulateDays,
} from "./engine/engine";
import { activeEvents } from "./engine/events";
import { opsSince, totals } from "./engine/ledger";
import type { GameState } from "./engine/types";
import { AdaptationTab } from "./ui/AdaptationTab";
import { AutomationTab } from "./ui/AutomationTab";
import { ChallengeCard } from "./ui/ChallengeCard";
import { FinanceTab } from "./ui/FinanceTab";
import { GrowthTab } from "./ui/GrowthTab";
import { Intro } from "./ui/Intro";
import { NewsTab } from "./ui/NewsTab";
import { OpsTab } from "./ui/OpsTab";
import { PartnerPanel } from "./ui/PartnerPanel";
import { Scene } from "./ui/Scene";
import { ShopTab } from "./ui/ShopTab";
import { UpgradesTab } from "./ui/UpgradesTab";
import { money, short } from "./ui/format";
import { isMuted, setMuted, sfx } from "./ui/sound";
import { useLiveDay } from "./ui/useLiveDay";
import { readLocal, writeLocal } from "./ui/storage";
import { useGame } from "./useGame";

const TABS = [
  { id: "shop", label: "📦 Склад и цены" },
  { id: "upgrades", label: "🛠 Улучшения" },
  { id: "growth", label: "🚀 Развитие" },
  { id: "news", label: "📰 Новости и рынок" },
  { id: "finance", label: "💰 Финансы и сверка" },
  { id: "ops", label: "🧾 Операции" },
  { id: "auto", label: "⚙️ Автоматизация" },
  { id: "adapt", label: "🧠 Адаптация" },
] as const;

type TabId = (typeof TABS)[number]["id"];

const INTRO_KEY = "larek:intro-seen";
const DAY_START_HOUR = 8;
const DAY_HOURS = 16;

const clockOf = (fraction: number): string => {
  const minutes = Math.floor((DAY_START_HOUR + fraction * DAY_HOURS) * 60);
  return `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};

/** One sound per batch of new ops, by the most important thing that happened. */
const useSounds = (game: GameState | null): void => {
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (!game) return;
    const from = seen.current ?? game.nextOpId;
    seen.current = game.nextOpId;
    if (from >= game.nextOpId) return;
    const fresh = game.ops.slice(-(game.nextOpId - from));
    const has = (t: string): boolean => fresh.some((o) => o.type === t);
    if (has("expansion") || has("upgrade") || has("reward")) sfx.level();
    else if (has("rent")) sfx.day();
    else if (has("sale")) sfx.coin();
    else if (has("delivery")) sfx.buy();
    else if (has("lost_sale")) sfx.miss();
  }, [game]);
};

export function App() {
  const {
    game,
    loadError,
    saveError,
    toasts,
    hall,
    act,
    update,
    resetGame,
    addToHall,
  } = useGame();
  const [tab, setTab] = useState<TabId>("shop");
  const [storeId, setStoreId] = useState("s1");
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [muted, setMute] = useState(isMuted);
  const [intro, setIntro] = useState(
    () => readLocal(INTRO_KEY) !== "1",
  );
  const fraction = useLiveDay(game, { act, update }, playing && !intro, speed);
  useSounds(game);

  if (!game) {
    return (
      <div className="loading" role="status">
        <span className="loading__icon">🏮</span>
        Открываем ларёк…
      </div>
    );
  }

  const store = game.stores.find((s) => s.id === storeId) ?? game.stores[0];
  const stage = STAGES[game.stage];
  const today = totals(opsSince(game.ops, game.day));
  const events = activeEvents(game);
  const closeIntro = (): void => {
    writeLocal(INTRO_KEY, "1");
    setIntro(false);
  };
  const prestige = (): void => {
    const entry = {
      at: new Date().toISOString(),
      prestige: game.prestige,
      value: empireValue(game),
      day: game.day,
      stores: game.stores.length,
    };
    if (act(prestigeRestart)?.ok) {
      addToHall(entry);
      setStoreId("s1");
    }
  };

  return (
    <div className="app">
      <header className="hud">
        <div className="brand">
          <span className="brand__icon" aria-hidden>
            {stage.icon}
          </span>
          <div>
            <h1>Ларёк → Сеть</h1>
            <p>
              {stage.name} · {store.district}
              {game.prestige > 0 && ` · 👑 престиж ${game.prestige}`}
            </p>
          </div>
        </div>
        <div
          className="clock"
          aria-label={`День ${game.day}, время ${clockOf(fraction)}`}
        >
          <span className="clock__day">День {game.day}</span>
          <div className="clock__bar">
            <i style={{ transform: `scaleX(${fraction})` }} />
          </div>
          <span className="clock__time">
            {fraction > 0.65 ? "🌙" : "☀️"} {clockOf(fraction)}
          </span>
        </div>
        <dl className="kpis">
          <div className={`kpi kpi--cash ${game.cash < 0 ? "kpi--bad" : ""}`}>
            <dt>Касса</dt>
            <dd title={money(game.cash)}>{short(game.cash)}</dd>
          </div>
          <div className="kpi">
            <dt>Выручка сегодня</dt>
            <dd title={money(today.revenue)}>{short(today.revenue)}</dd>
          </div>
          <div className="kpi">
            <dt>Довольны / все</dt>
            <dd>
              {today.happy} / {today.customers}
            </dd>
          </div>
          <div className="kpi">
            <dt>Лояльность</dt>
            <dd>{Math.round(store.loyalty)}</dd>
          </div>
          <div className="kpi kpi--pocket">
            <dt>Карман владельца</dt>
            <dd title={money(game.ownerPocket)}>{short(game.ownerPocket)}</dd>
          </div>
        </dl>
        <div className="hud__tools">
          <button
            className="icon-btn"
            onClick={() => {
              setMuted(!muted);
              setMute(!muted);
            }}
            aria-label={muted ? "Включить звук" : "Выключить звук"}
            title={muted ? "Включить звук" : "Выключить звук"}
          >
            {muted ? "🔇" : "🔊"}
          </button>
          <button
            className="icon-btn"
            onClick={() => setIntro(true)}
            aria-label="Как играть"
            title="Как играть"
          >
            ?
          </button>
        </div>
      </header>

      {loadError && <div className="banner banner--bad">{loadError}</div>}
      {saveError && <div className="banner banner--bad">{saveError}</div>}
      {game.cash < 0 && (
        <div className="banner banner--bad">
          Касса в минусе: аренда списана в долг. Заказы невозможны, пока продажи
          не вернут деньги.
        </div>
      )}

      <div className="stage-row">
        <div className="stage-main">
          {game.stores.length > 1 && (
            <nav className="store-tabs" aria-label="Точки сети">
              {game.stores.map((s) => (
                <button
                  key={s.id}
                  className={s.id === store.id ? "is-active" : ""}
                  onClick={() => setStoreId(s.id)}
                  aria-current={s.id === store.id}
                >
                  {s.name}
                  <small>{s.district}</small>
                </button>
              ))}
            </nav>
          )}
          <Scene
            game={game}
            store={store}
            fraction={fraction}
            onSelectStore={setStoreId} />
            <div className="actionbar">
              <button
                className={`btn btn--play ${playing ? "is-on" : ""}`}
                onClick={() => setPlaying(!playing)}
              >
                {playing ? "⏸ Пауза" : "▶ Начать день"}
              </button>
              <button
                className="btn btn--ghost"
                onClick={() => setSpeed(speed === 1 ? 3 : 1)}
                title="Скорость живого дня"
                aria-label={`Скорость ×${speed}`}
              >
                ×{speed}
              </button>
              <button
                className="btn"
                onClick={() => act((g) => restockAll(g, store.id))}
              >
                🚚 Пополнить
              </button>
              <button
                className="btn"
                onClick={() => act((g) => serveWalkIn(g, store.id))}
              >
                🧍 Покупатель
              </button>
              <button
                className="btn"
                onClick={() => act((g) => simulateDays(g, 1))}
              >
                🌙 Закрыть день
              </button>
              <button
                className="btn btn--ghost"
                onClick={() => act((g) => simulateDays(g, 7))}
                title="Прожить 7 дней сразу"
              >
                ⏩ 7 дней
              </button>
            </div>
          
          <div className="strip">
            <ChallengeCard game={game} />
            <div className="ticker" aria-label="Новости">
              {events.length ? (
                events.map((e) => (
                  <span key={e.id} className="ticker__item">
                    📰 <b>{e.title}</b> — {e.text}
                  </span>
                ))
              ) : (
                <span className="muted">
                  📰 В городе спокойно. Оптовые цены — во вкладке «Новости и
                  рынок».
                </span>
              )}
            </div>
          </div>
        </div>
        <PartnerPanel game={game} act={act} />
      </div>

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
      </nav>

      <main>
        {tab === "shop" && <ShopTab game={game} store={store} act={act} />}
        {tab === "upgrades" && (
          <UpgradesTab game={game} store={store} act={act} />
        )}
        {tab === "growth" && (
          <GrowthTab game={game} act={act} hall={hall} onPrestige={prestige} />
        )}
        {tab === "news" && <NewsTab game={game} />}
        {tab === "finance" && <FinanceTab game={game} act={act} />}
        {tab === "ops" && <OpsTab game={game} />}
        {tab === "auto" && (
          <AutomationTab game={game} act={act} update={update} />
        )}
        {tab === "adapt" && (
          <AdaptationTab game={game} store={store} act={act} />
        )}
      </main>

      <footer className="foot">
        <span>
          Прогресс сохраняется в этом браузере (IndexedDB). Операций:{" "}
          {game.ops.length.toLocaleString("ru-RU")}. Сид мира: {game.seed}.
        </span>
        <button
          className="btn btn--ghost"
          onClick={() => {
            if (
              window.confirm(
                "Начать заново? Все операции, правила и адаптация будут удалены.",
              )
            ) {
              setPlaying(false);
              setStoreId("s1");
              resetGame();
            }
          }}
        >
          Начать игру заново
        </button>
      </footer>

      {intro && <Intro onClose={closeIntro} />}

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
