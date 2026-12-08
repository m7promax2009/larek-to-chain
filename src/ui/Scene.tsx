import { Component, lazy, Suspense, type ReactNode } from "react";
import { STAGES } from "../engine/catalog";
import { availableProducts, capacityOf } from "../engine/core";
import type { GameState, Store } from "../engine/types";
import type { WorldProps } from "./World3D";

// three.js is ~700 KB: load it after the first paint so the tables are usable right away.
const World3D = lazy(() => import("./World3D"));

const hasWebGL = (): boolean => {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
};

const WEBGL = typeof document !== "undefined" && hasWebGL();

/** Error boundaries still have to be class components in React 19. */
class Boundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** No WebGL (old phone, disabled GPU): the same information as flat shelves. */
function Flat({ game, store }: { game: GameState; store: Store }) {
  const cap = capacityOf(game.stage, store);
  return (
    <div className="flat-scene">
      <p className="flat-scene__title">
        {STAGES[game.stage].icon} {store.name} · {store.district}
      </p>
      <div className="flat-scene__shelves">
        {availableProducts(game.stage).map((p) => {
          const n = store.stock[p.sku] ?? 0;
          return (
            <div
              key={p.sku}
              className={`flat-shelf ${n === 0 ? "is-empty" : ""}`}
              title={`${p.name}: ${n} из ${cap}`}
            >
              <span>{p.emoji}</span>
              <i
                style={{
                  transform: `scaleX(${Math.min(1, n / cap)})`,
                  background: p.color,
                }}
              />
              <b>{n}</b>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Scene(props: WorldProps & { children?: ReactNode }) {
  const { game, store, children } = props;
  const flat = <Flat game={game} store={store} />;
  return (
    <section
      className="scene"
      aria-label={`Вид точки «${store.name}». Покупатели приходят, полки показывают остатки.`}
    >
      {WEBGL ? (
        <Boundary fallback={flat}>
          <Suspense
            fallback={<div className="scene__loading">Строим квартал…</div>}
          >
            <World3D {...props} />
          </Suspense>
        </Boundary>
      ) : (
        flat
      )}
      {children}
    </section>
  );
}
