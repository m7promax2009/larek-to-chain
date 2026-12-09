import { useCallback, useEffect, useRef, useState } from "react";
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
import { Drawer } from "./ui/Drawer";
import { StageUp, Toast } from "./ui/Effects";
import { useEntrance } from "./ui/motion";
import { Kpi } from "./ui/Kpi";
import { FinanceTab } from "./ui/FinanceTab";
import { GrowthTab } from "./ui/GrowthTab";
import { Intro } from "./ui/Intro";
import { NewsTab } from "./ui/NewsTab";
import { OpsTab } from "./ui/OpsTab";
import { PartnerPanel } from "./ui/PartnerPanel";
import { Scene } from "./ui/Scene";
import { ShopTab } from "./ui/ShopTab";
import { UpgradesTab } from "./ui/UpgradesTab";
import { isMuted, setMuted, sfx } from "./ui/sound";
import { useLiveDay } from "./ui/useLiveDay";
import { readLocal, writeLocal } from "./ui/storage";
import { useGame } from "./useGame";

const SECTIONS = [
  { id: "shop", icon: "📦", label: "Склад", title: "Склад и цены", sub: "Остатки, закупка по живым оптовым ценам, цены на полке" },
  { id: "upgrades", icon: "🛠", label: "Улучшения", title: "Улучшения", sub: "Полки, кассы, реклама, ночная смена — видны в 3D" },
  { id: "growth", icon: "🚀", label: "Рост", title: "Развитие", sub: "Ларёк → магазин → супермаркет → сеть, престиж" },
  { id: "news", icon: "📰", label: "Рынок", title: "Новости и рынок", sub: "События города, оптовые цены, покупатели" },
  { id: "finance", icon: "💰", label: "Финансы", title: "Финансы и сверка", sub: "Прибыль по категориям и сверка кассы с журналом" },
  { id: "ops", icon: "🧾", label: "Журнал", title: "Журнал операций", sub: "Каждая операция: поиск, фильтры, итоги" },
  { id: "auto", icon: "⚙️", label: "Авто", title: "Автоматизация", sub: "Правила автозаказа, которые срабатывают сами" },
  { id: "adapt", icon: "🧠", label: "Адаптация", title: "Адаптация спроса", sub: "Как прогноз учится на продажах; сброс" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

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
  const [section, setSection] = useState<SectionId | null>(null);
  const [storeId, setStoreId] = useState("s1");
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [muted, setMute] = useState(isMuted);
  const [intro, setIntro] = useState(
    () => readLocal(INTRO_KEY) !== "1",
  );
  const closeSection = useCallback(() => setSection(null), []);
  const appRef = useRef<HTMLDivElement>(null);
  useEntrance(appRef, game !== null);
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
  const active = SECTIONS.find((x) => x.id === section);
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
    <div className="app" ref={appRef}>
      <StageUp stage={game.stage} name={stage.name} icon={stage.icon} />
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
          <Kpi label="Касса" value={game.cash} tone={game.cash < 0 ? "bad" : "cash"} />
          <Kpi label="Выручка сегодня" value={today.revenue} />
          <Kpi label="Довольны / все" text={`${today.happy} / ${today.customers}`} />
          <Kpi label="Лояльность" text={String(Math.round(store.loyalty))} />
          <Kpi label="Карман владельца" value={game.ownerPocket} tone="pocket" />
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

      <div className="workspace">
        <nav className="rail" aria-label="Управление магазином">
          {SECTIONS.map((x) => (
            <button
              key={x.id}
              className={section === x.id ? "is-active" : ""}
              onClick={() => setSection(x.id)}
              aria-current={section === x.id}
              title={x.title}
            >
              <span aria-hidden>{x.icon}</span>
              {x.label}
            </button>
          ))}
        </nav>

        <section className="stage" aria-label="Магазин">
          <Scene
            game={game}
            store={store}
            fraction={fraction}
            onSelectStore={setStoreId}
          />
          <div className="stage__top">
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
            <ChallengeCard game={game} />
            {events.length > 0 && (
              <div className="ticker" aria-label="Новости">
                {events.map((e) => (
                  <span key={e.id} className="ticker__item">
                    📰 <b>{e.title}</b> — {e.text}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="dock">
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
            <span className="dock__sep" aria-hidden />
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
        </section>

        <PartnerPanel game={game} act={act} />
      </div>

      {active && (
        <Drawer title={active.title} subtitle={active.sub} onClose={closeSection}>
          {active.id === "shop" && <ShopTab game={game} store={store} act={act} />}
          {active.id === "upgrades" && (
            <UpgradesTab game={game} store={store} act={act} />
          )}
          {active.id === "growth" && (
            <GrowthTab game={game} act={act} hall={hall} onPrestige={prestige} />
          )}
          {active.id === "news" && <NewsTab game={game} />}
          {active.id === "finance" && <FinanceTab game={game} act={act} />}
          {active.id === "ops" && <OpsTab game={game} />}
          {active.id === "auto" && (
            <AutomationTab game={game} act={act} update={update} />
          )}
          {active.id === "adapt" && (
            <AdaptationTab game={game} store={store} act={act} />
          )}
        </Drawer>
      )}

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
          <Toast key={x.id} ok={x.ok}>
            {x.text}
          </Toast>
        ))}
      </div>
    </div>
  );
}
