import { challengeProgress } from "../engine/challenges";
import type { GameState } from "../engine/types";
import { money } from "./format";

/** Today's goal. The prize is paid in the evening as a ledger op «Приз за задание». */
export function ChallengeCard({ game }: { game: GameState }) {
  const c = game.challenge;
  const p = challengeProgress(game);
  if (!c || !p) return null;
  const pct = c.kind === "no_empty" ? (p.done ? 100 : 0) : Math.min(100, (p.value / c.target) * 100);
  const status = c.kind === "no_empty" ? (p.done ? "пока ни одного" : `пустых полок: ${p.value}`) : `${p.value.toLocaleString("ru-RU")} / ${c.target.toLocaleString("ru-RU")}`;
  return (
    <section className={`challenge ${p.done ? "is-done" : ""}`} aria-label="Задание дня">
      <span className="challenge__tag">🎯 Задание дня {game.day}</span>
      <b>{c.title}</b>
      <div className="challenge__bar">
        <i style={{ transform: `scaleX(${pct / 100})` }} />
      </div>
      <span className="muted">
        {status} · приз {money(c.reward)} {p.done ? "✓" : ""}
      </span>
    </section>
  );
}
