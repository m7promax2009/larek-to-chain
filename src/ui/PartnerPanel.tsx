import { useEffect, useMemo, useRef, useState } from "react";
import {
  advise,
  answer,
  applyAdvice,
  type Advice,
} from "../engine/partner";
import type { GameState } from "../engine/types";
import type { GameApi } from "../useGame";
import { runAgent, toolLabel, type AgentStep } from "./agentClient";

interface Props {
  game: GameState;
  act: GameApi["act"];
}

interface Message {
  id: number;
  from: "me" | "partner" | "agent" | "action";
  ok?: boolean;
  text: string;
  basis?: string[];
  advice?: Advice[];
}

const QUICK = [
  "Что заказать?",
  "Почему упала выручка?",
  "Как цены?",
  "Кто покупатели?",
  "Новости",
];
const LEVEL_LABEL: Record<Advice["level"], string> = {
  urgent: "срочно",
  opportunity: "возможность",
  info: "на заметку",
};

const MANAGE_TASK =
  "Управляй магазином сам: проверь остатки, цены, оптовые цены, события и деньги, сделай самое выгодное сейчас и коротко отчитайся.";
/** Autopilot runs at most once per game day and never more often than this (rate limits on the server). */
const AUTOPILOT_GAP_MS = 45_000;

function AdviceCard({ a, act }: { a: Advice; act: GameApi["act"] }) {
  const action = a.action;
  return (
    <li className={`advice advice--${a.level}`}>
      <div className="advice__head">
        <span className="advice__level">{LEVEL_LABEL[a.level]}</span>
        <b>{a.title}</b>
      </div>
      <p>{a.text}</p>
      {a.basis.length > 0 && (
        <p className="advice__basis" title="На каких данных основан совет">
          📊 {a.basis.join(" · ")}
        </p>
      )}
      {action && (
        <button
          className="btn btn--small btn--neon"
          onClick={() => act((g) => applyAdvice(g, action))}
        >
          ✓ {a.actionLabel}
        </button>
      )}
    </li>
  );
}

/** «Виртуальный партнёр»: watches the live data, explains it and can act on a tip with one click. */
export function PartnerPanel({ game, act }: Props) {
  const tips = useMemo(() => advise(game), [game]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [autopilot, setAutopilot] = useState(false);
  const nextId = useRef(1);
  const logRef = useRef<HTMLOListElement>(null);
  const gameRef = useRef(game);
  const lastRun = useRef({ day: -1, at: 0 });
  const abort = useRef(new AbortController());
  useEffect(() => {
    gameRef.current = game;
  }, [game]);
  useEffect(() => {
    const ctrl = new AbortController();
    abort.current = ctrl;
    return () => ctrl.abort();
  }, []);

  const push = (m: Omit<Message, "id">): void => {
    setMessages((list) => [...list.slice(-30), { ...m, id: nextId.current++ }]);
    requestAnimationFrame(() =>
      logRef.current?.scrollTo({
        top: logRef.current.scrollHeight,
        behavior: "smooth",
      }),
    );
  };

  const onStep = (step: AgentStep): void => {
    if (step.kind === "final") push({ from: "agent", text: step.text });
    else push({ from: "action", ok: step.ok, text: `${toolLabel(step.tool)}: ${step.message}` });
  };

  /** Ask the AI agent; if it cannot be reached, the local data-based partner answers instead. */
  const delegate = (task: string, shown: string | null): void => {
    if (busy) return;
    if (shown) push({ from: "me", text: shown });
    setBusy(true);
    lastRun.current = { day: gameRef.current.day, at: Date.now() };
    runAgent(task, { getState: () => gameRef.current, act, onStep, signal: abort.current.signal })
      .catch((e: unknown) => {
        if (abort.current.signal.aborted) return;
        // Autopilot must not retry into a dead endpoint every day.
        setAutopilot(false);
        const why = e instanceof Error ? e.message : "ошибка";
        push({ from: "partner", text: `ИИ-агент сейчас недоступен (${why}). Отвечаю по своим расчётам:` });
        push({ from: "partner", ...answer(gameRef.current, shown ?? "что заказать") });
      })
      .finally(() => setBusy(false));
  };

  const ask = (question: string): void => {
    const q = question.trim();
    if (!q) return;
    setInput("");
    delegate(q, q);
  };

  // Autopilot: once per new game day the agent manages the shop on its own.
  useEffect(() => {
    if (!autopilot || busy) return;
    const last = lastRun.current;
    if (game.day === last.day || Date.now() - last.at < AUTOPILOT_GAP_MS) return;
    delegate(MANAGE_TASK, null);
    // delegate is recreated each render; the day is what should trigger a run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autopilot, game.day, busy]);

  return (
    <aside className="partner panel" aria-label="Виртуальный партнёр">
      <header className="partner__head">
        <span className="partner__avatar" aria-hidden>
          🤝
        </span>
        <div>
          <h2>Партнёр Азиз · ИИ-агент</h2>
          <p className="muted">
            Советы с цифрами — сразу. Поручите дело — ИИ сам закупит, поменяет цены и
            купит улучшения; каждое его действие видно в «Журнале».
          </p>
        </div>
      </header>

      <div className="agent-bar">
        <button
          className="btn btn--neon"
          disabled={busy}
          onClick={() => delegate(MANAGE_TASK, "Доверяю тебе магазин — сделай самое выгодное сейчас.")}
        >
          {busy ? "🤖 ИИ думает…" : "🤖 Доверить ИИ"}
        </button>
        <label className="agent-bar__auto">
          <input type="checkbox" checked={autopilot} onChange={(e) => setAutopilot(e.target.checked)} />
          Автопилот каждый день
        </label>
      </div>

      <ol className="advice-list">
        {tips.slice(0, 3).map((a) => (
          <AdviceCard key={a.id} a={a} act={act} />
        ))}
        {!tips.length && (
          <li className="advice advice--info">
            Всё под контролем: полки полные, цены в норме. 👌
          </li>
        )}
      </ol>

      <div className="chat">
        {messages.length > 0 && (
          <ol className="chat__log" ref={logRef} aria-live="polite">
            {messages.map((m) => (
              <li key={m.id} className={`msg msg--${m.from}`}>
                {m.from === "agent" && <span className="msg__tag">🤖 ИИ-агент</span>}
                <p className={m.from === "action" ? (m.ok ? "is-ok" : "is-bad") : undefined}>
                  {m.from === "action" && (m.ok ? "✓ " : "✕ ")}
                  {m.text}
                </p>
                {m.basis && m.basis.length > 0 && (
                  <p className="advice__basis">📊 {m.basis.join(" · ")}</p>
                )}
                {m.advice && m.advice.length > 0 && (
                  <ol className="advice-list">
                    {m.advice.slice(0, 3).map((a) => (
                      <AdviceCard key={a.id} a={a} act={act} />
                    ))}
                  </ol>
                )}
              </li>
            ))}
          </ol>
        )}
        <div className="chips">
          {QUICK.map((q) => (
            <button key={q} className="chip" onClick={() => ask(q)}>
              {q}
            </button>
          ))}
        </div>
        <form
          className="chat__form"
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Спросите или поручите ИИ… (можно по-узбекски)"
            aria-label="Вопрос партнёру"
            maxLength={300}
          />
          <button
            className="btn btn--neon"
            type="submit"
            disabled={busy || !input.trim()}
            aria-label="Отправить"
          >
            {busy ? "…" : "➤"}
          </button>
        </form>
      </div>
    </aside>
  );
}
