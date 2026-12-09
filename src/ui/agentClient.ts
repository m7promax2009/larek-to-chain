// The in-game AI agent loop: the model reads the shop's numbers, calls tools, sees what happened
// and decides again, up to MAX_ROUNDS times, then reports. Tools run locally through the engine
// (cause "agent"); /api/agent only forwards one model turn and keeps the key on the server.
import { agentSnapshot, runAgentTool } from "../engine/agent";
import type { Result } from "../engine/engine";
import type { GameState } from "../engine/types";

const MAX_ROUNDS = 5;
const TIMEOUT_MS = 30_000;

interface Part {
  text?: string;
  functionCall?: { name?: string; args?: Record<string, unknown>; id?: string };
  thought?: boolean;
  thoughtSignature?: string;
}
interface Content {
  role: "user" | "model";
  parts: Part[];
}

export type AgentStep =
  | { kind: "action"; tool: string; ok: boolean; message: string }
  | { kind: "final"; text: string };

export interface AgentHooks {
  /** Latest game state (the loop runs across renders). */
  getState: () => GameState;
  /** Apply an action through the game store; returns the engine result. */
  act: (fn: (g: GameState) => Result) => Result | null;
  onStep: (step: AgentStep) => void;
  /** Aborted when the panel unmounts: no more actions on a game the player left. */
  signal: AbortSignal;
}

async function modelTurn(contents: Content[], signal: AbortSignal): Promise<Content> {
  const res = await fetch("/api/agent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    body: JSON.stringify({ contents }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    content?: Content;
    error?: string;
  };
  if (!res.ok || !data.content)
    throw new Error(data.error ?? `сервер ответил ${res.status}`);
  return data.content;
}

const TOOL_LABEL: Record<string, string> = {
  restock_all: "Пополнение склада",
  order_goods: "Закупка",
  set_price: "Новая цена",
  buy_upgrade: "Улучшение",
  upgrade_stage: "Новый этап",
  open_store: "Новая точка",
};
export const toolLabel = (name: string): string => TOOL_LABEL[name] ?? name;

/** Run the agent on one task. Throws if the AI is unreachable, so the caller can fall back to the local partner. */
export async function runAgent(task: string, hooks: AgentHooks): Promise<void> {
  // React state updates land after a render; the engine result already carries the new state.
  let state = hooks.getState();
  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: `Состояние:\n${agentSnapshot(state)}\n\nЗадача владельца: ${task}`,
        },
      ],
    },
  ];
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const reply = await modelTurn(contents, hooks.signal);
    // A new game (reset / prestige) started while the model was thinking: stop acting on it.
    if (hooks.signal.aborted || hooks.getState().seed !== state.seed) return;
    // The model's turn goes back verbatim: Gemini 3 needs its thought signatures to continue.
    contents.push(reply);
    const calls = reply.parts.filter((p) => p.functionCall?.name);
    if (!calls.length) {
      const text = reply.parts
        .filter((p) => p.text && !p.thought)
        .map((p) => p.text)
        .join("")
        .trim();
      hooks.onStep({ kind: "final", text: text || "Готово." });
      return;
    }
    const responses = calls.map((p, i) => {
      const call = p.functionCall!;
      const name = call.name!;
      const result = hooks.act((g) => runAgentTool(g, name, call.args ?? {}));
      if (result) state = result.state;
      const ok = result?.ok ?? false;
      const message = result?.message ?? "Игра ещё не загружена";
      hooks.onStep({ kind: "action", tool: name, ok, message });
      const response: Record<string, unknown> = { ok, message };
      // After the last action of the round the model sees the new numbers.
      if (i === calls.length - 1)
        response.state = agentSnapshot(state);
      return { functionResponse: { name, id: call.id, response } };
    });
    contents.push({ role: "user", parts: responses as Part[] });
  }
  hooks.onStep({
    kind: "final",
    text: "Сделал всё, что успел за один заход. Спросите ещё раз, если нужно продолжить.",
  });
}
