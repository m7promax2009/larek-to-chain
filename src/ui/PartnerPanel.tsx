import { useMemo, useRef, useState } from "react";
import {
  advise,
  answer,
  applyAdvice,
  type Advice,
  type Reply,
} from "../engine/partner";
import type { GameState } from "../engine/types";
import type { GameApi } from "../useGame";
import { askGemini, getGeminiKey, setGeminiKey } from "./llm";

interface Props {
  game: GameState;
  act: GameApi["act"];
}

interface Message {
  id: number;
  from: "me" | "partner" | "llm";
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

const factsOf = (r: Reply): string =>
  [
    r.text,
    ...r.basis,
    ...r.advice.map(
      (a) => `${a.title}. ${a.text} (основа: ${a.basis.join("; ")})`,
    ),
  ].join("\n");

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
  const [key, setKey] = useState(getGeminiKey);
  const [keyDraft, setKeyDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const nextId = useRef(1);
  const logRef = useRef<HTMLOListElement>(null);

  const push = (m: Omit<Message, "id">): void => {
    setMessages((list) => [...list.slice(-20), { ...m, id: nextId.current++ }]);
    requestAnimationFrame(() =>
      logRef.current?.scrollTo({
        top: logRef.current.scrollHeight,
        behavior: "smooth",
      }),
    );
  };

  const ask = (question: string): void => {
    const q = question.trim();
    if (!q || busy) return;
    setInput("");
    push({ from: "me", text: q });
    const reply = answer(game, q);
    push({ from: "partner", ...reply });
    if (!key) return;
    setBusy(true);
    askGemini(key, q, factsOf(reply))
      .then((text) => push({ from: "llm", text }))
      .catch((e: unknown) =>
        push({
          from: "llm",
          text: `Gemini недоступен (${e instanceof Error ? e.message : "ошибка"}). Ответ выше посчитан локально.`,
        }),
      )
      .finally(() => setBusy(false));
  };

  return (
    <aside className="partner panel" aria-label="Виртуальный партнёр">
      <header className="partner__head">
        <span className="partner__avatar" aria-hidden>
          🤝
        </span>
        <div>
          <h2>Партнёр Азиз</h2>
          <p className="muted">
            Следит за цифрами и подсказывает. У каждого совета видно, на каких
            данных он основан.
          </p>
        </div>
      </header>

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
                {m.from === "llm" && (
                  <span className="msg__tag">✨ Gemini</span>
                )}
                <p>{m.text}</p>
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
            placeholder="Спросите партнёра… (можно по-узбекски)"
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
        <details className="llm">
          <summary>
            {key
              ? "✨ Gemini подключён"
              : "✨ Подключить Gemini (необязательно)"}
          </summary>
          <p className="hint">
            Партнёр работает без интернета и без ключей. С вашим ключом Gemini
            он дополнительно перескажет ответ живым языком — только по цифрам
            игры. Ключ хранится только в этом браузере.
          </p>
          {key ? (
            <button
              className="btn btn--ghost"
              onClick={() => {
                setGeminiKey("");
                setKey("");
              }}
            >
              Удалить ключ
            </button>
          ) : (
            <form
              className="inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                setGeminiKey(keyDraft);
                setKey(keyDraft.trim());
                setKeyDraft("");
              }}
            >
              <input
                type="password"
                value={keyDraft}
                onChange={(e) => setKeyDraft(e.target.value)}
                placeholder="API-ключ Gemini"
                aria-label="API-ключ Gemini"
                autoComplete="off"
              />
              <button className="btn" type="submit" disabled={!keyDraft.trim()}>
                Сохранить
              </button>
            </form>
          )}
        </details>
      </div>
    </aside>
  );
}
