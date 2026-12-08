// Optional: the partner can rephrase its data-based answer through Gemini with the player's OWN key.
// The key stays in this browser (localStorage) and goes only to Google's API. Without a key nothing is sent.
import { readLocal, writeLocal } from "./storage";

const KEY_STORE = "larek:gemini-key";
const MODEL = "gemini-3.8-flash";
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const TIMEOUT_MS = 15_000;

const SYSTEM = [
  "Ты — деловой партнёр владельца магазина в экономической игре.",
  "Отвечай по-русски, 2–4 короткими предложениями, дружелюбно и конкретно.",
  "Используй ТОЛЬКО цифры из блока «Данные». Ничего не выдумывай. Если данных не хватает — так и скажи.",
].join(" ");

export const getGeminiKey = (): string => readLocal(KEY_STORE) ?? "";
export const setGeminiKey = (key: string): void => {
  writeLocal(KEY_STORE, key.trim() || null);
};

const textOf = (data: unknown): string | null => {
  if (!data || typeof data !== "object") return null;
  const candidates = (data as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates)) return null;
  const parts = (candidates[0] as { content?: { parts?: unknown } } | undefined)?.content?.parts;
  if (!Array.isArray(parts)) return null;
  const text = parts.map((p: unknown) => (p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : "")).join("").trim();
  return text || null;
};

export const askGemini = async (key: string, question: string, facts: string): Promise<string> => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM }] },
        contents: [{ parts: [{ text: `Данные:\n${facts}\n\nВопрос владельца: ${question}` }] }],
      }),
    });
    if (!res.ok) throw new Error(res.status === 400 || res.status === 403 ? "ключ не подошёл" : `ответ ${res.status}`);
    const text = textOf(await res.json());
    if (!text) throw new Error("пустой ответ");
    return text;
  } catch (e: unknown) {
    throw new Error(e instanceof Error && e.name === "AbortError" ? "нет ответа за 15 с" : e instanceof Error ? e.message : "ошибка сети", { cause: e });
  } finally {
    clearTimeout(timer);
  }
};
