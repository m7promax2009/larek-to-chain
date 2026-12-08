import { useEffect, useRef, useState } from "react";
import { availableProducts } from "../engine/engine";
import { STAGES } from "../engine/catalog";
import type { GameState, Store } from "../engine/types";

interface Walker {
  id: number;
  face: string;
  bag: string;
  delay: number;
}

const FACES = ["🧑", "👩", "👨", "🧓", "👵", "🧒", "👩‍🦱", "👨‍🦰"];
const MAX_WALKERS = 8;

interface SceneProps {
  game: GameState;
  store: Store;
}

/** Visual world: the storefront changes with the stage, shelves show stock, customers walk in for every new sale. */
export function Scene({ game, store }: SceneProps) {
  const stage = STAGES[game.stage];
  const cap = stage.capacityPerSku;
  const lastSeen = useRef(game.nextOpId);
  const [walkers, setWalkers] = useState<Walker[]>([]);

  useEffect(() => {
    const fresh = game.ops.filter(
      (o) =>
        o.id >= lastSeen.current &&
        o.storeId === store.id &&
        (o.type === "sale" || o.type === "lost_sale"),
    );
    lastSeen.current = game.nextOpId;
    if (!fresh.length) return;
    const shown = fresh.slice(-MAX_WALKERS).map((o, i) => ({
      id: o.id,
      face: FACES[o.id % FACES.length],
      bag: o.type === "sale" ? "🛍️" : "😕",
      delay: i * 0.35,
    }));
    setWalkers(shown);
    const t = setTimeout(() => setWalkers([]), 2600 + shown.length * 350);
    return () => clearTimeout(t);
  }, [game.nextOpId, game.ops, store.id]);

  return (
    <div
      className={`scene scene--s${game.stage}`}
      aria-label={`Вид точки: ${store.name}`}
    >
      <div className="scene__sky">
        <span className="scene__day">День {game.day}</span>
        {game.stores.length > 1 && (
          <div className="scene__skyline" aria-hidden>
            {game.stores.map((s) => (
              <span
                key={s.id}
                className={s.id === store.id ? "is-active" : ""}
                title={s.name}
              >
                🏬
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="building">
        <div className="building__sign">
          {stage.icon} {store.name} <small>· {store.district}</small>
        </div>
        <div className="building__awning" aria-hidden />
        <div className="shelves">
          {availableProducts(game.stage).map((p) => {
            const n = store.stock[p.sku] ?? 0;
            const pct = Math.round((n / cap) * 100);
            return (
              <div
                key={p.sku}
                className={`shelf ${n === 0 ? "is-empty" : pct < 25 ? "is-low" : ""}`}
                title={`${p.name}: ${n} из ${cap}`}
              >
                <span className="shelf__emoji">{p.emoji}</span>
                <span className="shelf__bar">
                  <i style={{ width: `${pct}%` }} />
                </span>
                <span className="shelf__n">{n}</span>
              </div>
            );
          })}
        </div>
        <div className="counter" aria-hidden>
          🧑‍💼
        </div>
      </div>
      <div className="street" aria-hidden>
        {walkers.map((w) => (
          <span
            key={w.id}
            className="walker"
            style={{ animationDelay: `${w.delay}s` }}
          >
            {w.face}
            <b>{w.bag}</b>
          </span>
        ))}
      </div>
    </div>
  );
}
