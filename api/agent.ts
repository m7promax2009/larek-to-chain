// Server-side proxy for the in-game AI agent. The Gemini key lives only in Vercel env (GEMINI_API_KEY);
// the browser never sees it. The agent loop itself runs in the browser, where the game state lives:
// this function only forwards one model turn, with a fixed system prompt and an allow-listed tool set.

const MODEL = "gemini-3.5-flash";
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const ALLOWED_TOOLS = new Set(["restock_all", "order_goods", "set_price", "buy_upgrade", "upgrade_stage", "open_store"]);
const MAX_BODY = 60_000;
const MAX_TURNS = 24;
const TIMEOUT_MS = 25_000;
const PER_IP = { limit: 60, windowMs: 10 * 60_000 };
const DAILY_LIMIT = 1500;

const SYSTEM = [
  "Ты — ИИ-агент, управляющий магазином в экономической игре «От ларька до сети» (Ташкент, 1990-е).",
  "Твоя цель — прибыль и рост бизнеса: полные полки, разумные цены, своевременные улучшения и переход на следующий этап.",
  "Перед действием смотри на цифры из блока «Состояние»: остатки, прогноз спроса, оптовые цены, кассу, события.",
  "Если владелец поручает дело — действуй инструментами. Если просто спрашивает — ответь по цифрам, действуй только если это явно выгодно. Не трать последние деньги: оставляй запас на аренду и закупку.",
  "Если опт сейчас дороже обычного — не закупай впрок. Цена выше базовой отпугивает бухгалтера.",
  "После действий кратко отчитайся по-русски (2–4 предложения): что сделал и почему, с цифрами.",
  "Владелец может писать по-узбекски — тогда отвечай по-узбекски. Не выдумывай данных. Вопросы не про магазин вежливо отклоняй.",
].join(" ");

// shortcut: counters live in one function instance and reset on cold start; use Upstash/Redis for a hard limit.
const hits = new Map<string, number[]>();
let day = "";
let dayCount = 0;

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

function rateLimited(ip: string, now: number): string | null {
  const today = new Date(now).toISOString().slice(0, 10);
  if (today !== day) {
    day = today;
    dayCount = 0;
    hits.clear();
  }
  if (dayCount >= DAILY_LIMIT) return "Дневной лимит ИИ исчерпан — партнёр отвечает без ИИ до завтра.";
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < PER_IP.windowMs);
  if (recent.length >= PER_IP.limit) return "Слишком много запросов — подождите пару минут.";
  hits.set(ip, [...recent, now]);
  dayCount += 1;
  return null;
}

interface Part {
  text?: unknown;
  functionCall?: unknown;
  functionResponse?: unknown;
  thoughtSignature?: unknown;
}
interface Content {
  role: "user" | "model";
  parts: Part[];
}

const isContent = (c: unknown): c is Content => {
  if (!c || typeof c !== "object") return false;
  const { role, parts } = c as { role?: unknown; parts?: unknown };
  return (role === "user" || role === "model") && Array.isArray(parts) && parts.length > 0 && parts.length <= 12;
};

const isToolDecl = (t: unknown): boolean =>
  !!t && typeof t === "object" && ALLOWED_TOOLS.has(String((t as { name?: unknown }).name));

export async function POST(request: Request): Promise<Response> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return json(503, { error: "ИИ не настроен на сервере" });

  const raw = await request.text();
  if (raw.length > MAX_BODY) return json(413, { error: "Слишком длинный запрос" });
  let body: { contents?: unknown; tools?: unknown };
  try {
    body = JSON.parse(raw) as typeof body;
  } catch {
    return json(400, { error: "Неверный JSON" });
  }
  const { contents, tools } = body;
  if (!Array.isArray(contents) || contents.length === 0 || contents.length > MAX_TURNS || !contents.every(isContent))
    return json(400, { error: "Неверная история диалога" });
  if (!Array.isArray(tools) || tools.length > ALLOWED_TOOLS.size || !tools.every(isToolDecl))
    return json(400, { error: "Неизвестные инструменты" });

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limited = rateLimited(ip, Date.now());
  if (limited) return json(429, { error: limited });

  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM }] },
        contents,
        tools: [{ functionDeclarations: tools }],
        generationConfig: { maxOutputTokens: 1200, temperature: 0.4, thinkingConfig: { thinkingLevel: "low" } },
      }),
    });
    if (!res.ok) {
      console.error("gemini error", res.status, (await res.text()).slice(0, 300));
      return json(res.status === 429 ? 429 : 502, { error: res.status === 429 ? "ИИ перегружен — попробуйте позже" : "ИИ временно недоступен" });
    }
    const data = (await res.json()) as { candidates?: { content?: unknown }[] };
    const content = data.candidates?.[0]?.content;
    if (!isContent(content)) return json(502, { error: "Пустой ответ ИИ" });
    return json(200, { content });
  } catch (e: unknown) {
    const timeout = e instanceof Error && e.name === "TimeoutError";
    console.error("gemini fetch failed", e instanceof Error ? e.message : e);
    return json(504, { error: timeout ? "ИИ не ответил за 25 с" : "Ошибка сети" });
  }
}
