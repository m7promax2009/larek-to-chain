// Server-side proxy for the in-game AI agent. The Gemini key lives only in Vercel env (GEMINI_API_KEY);
// the browser never sees it. The agent loop itself runs in the browser, where the game state lives:
// this function only forwards one model turn, with a fixed system prompt and an allow-listed tool set.

/** On a 429 (free-tier per-minute quota) the next model takes the same turn; each has its own quota. */
const MODELS = ["gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
const endpoint = (model: string): string => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
// The server owns the tool set; the client only executes the calls (src/engine/agent.ts → runAgentTool).
/** JSON-schema tool declarations in the Gemini `functionDeclarations` format. */
export const AGENT_TOOLS = [
  {
    name: "restock_all",
    description:
      "Пополнить все товары точки до запаса на ~3 дня по адаптивному прогнозу. Если денег мало — всех понемногу.",
    parameters: {
      type: "object",
      properties: { storeId: { type: "string" } },
      required: ["storeId"],
    },
  },
  {
    name: "order_goods",
    description:
      "Купить у поставщика конкретный товар по текущей оптовой цене.",
    parameters: {
      type: "object",
      properties: {
        storeId: { type: "string" },
        sku: { type: "string" },
        qty: { type: "integer" },
      },
      required: ["storeId", "sku", "qty"],
    },
  },
  {
    name: "set_price",
    description:
      "Поставить розничную цену товара (целое число сум, не больше 5× базовой).",
    parameters: {
      type: "object",
      properties: {
        storeId: { type: "string" },
        sku: { type: "string" },
        price: { type: "integer" },
      },
      required: ["storeId", "sku", "price"],
    },
  },
  {
    name: "buy_upgrade",
    description: "Купить улучшение точки. id: shelves (полки), cashier (касса), neon (вывеска), ads (реклама), night (ночной продавец).",
    parameters: {
      type: "object",
      properties: { storeId: { type: "string" }, id: { type: "string" } },
      required: ["storeId", "id"],
    },
  },
  {
    name: "upgrade_stage",
    description:
      "Перейти на следующий этап бизнеса (ларёк → магазин → супермаркет → сеть), если хватает выручки и денег.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "open_store",
    description: "Открыть новую точку (только на этапе «Сеть»).",
    parameters: { type: "object", properties: {} },
  },
] as const;
const ALLOWED_TOOLS: ReadonlySet<string> = new Set(AGENT_TOOLS.map((t) => t.name));
const MAX_TEXT = 4000;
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
  if (hits.size > 5000) hits.clear();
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

const PART_KEYS = new Set(["text", "thought", "functionCall", "functionResponse", "thoughtSignature"]);
const toolName = (v: unknown): boolean =>
  !!v && typeof v === "object" && ALLOWED_TOOLS.has(String((v as { name?: unknown }).name));

/** Only text and calls of our own tools: the endpoint must not work as a general Gemini proxy. */
const isPart = (p: unknown): boolean => {
  if (!p || typeof p !== "object") return false;
  const part = p as Part;
  if (!Object.keys(part).every((k) => PART_KEYS.has(k))) return false;
  if (part.text !== undefined && (typeof part.text !== "string" || part.text.length > MAX_TEXT)) return false;
  if (part.functionCall !== undefined && !toolName(part.functionCall)) return false;
  if (part.functionResponse !== undefined && !toolName(part.functionResponse)) return false;
  return true;
};

const isContent = (c: unknown): c is Content => {
  if (!c || typeof c !== "object") return false;
  const { role, parts } = c as { role?: unknown; parts?: unknown };
  return (role === "user" || role === "model") && Array.isArray(parts) && parts.length > 0 && parts.length <= 12;
};

export async function POST(request: Request): Promise<Response> {
  // Typed loosely: this file is also type-checked by the browser tsconfig through the shared test.
  const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env;
  const key = env?.GEMINI_API_KEY;
  if (!key) return json(503, { error: "ИИ не настроен на сервере" });

  // Only the game page itself: blocks cross-site form posts burning the quota.
  const site = request.headers.get("sec-fetch-site");
  if (!request.headers.get("content-type")?.startsWith("application/json") || (site && site !== "same-origin"))
    return json(403, { error: "Запрос не из игры" });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return json(413, { error: "Слишком длинный запрос" });
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json(413, { error: "Слишком длинный запрос" });
  let body: { contents?: unknown };
  try {
    body = JSON.parse(raw) as typeof body;
  } catch {
    return json(400, { error: "Неверный JSON" });
  }
  const { contents } = body;
  if (
    !Array.isArray(contents) ||
    contents.length === 0 ||
    contents.length > MAX_TURNS ||
    !contents.every((c) => isContent(c) && c.parts.every(isPart))
  )
    return json(400, { error: "Неверная история диалога" });

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limited = rateLimited(ip, Date.now());
  if (limited) return json(429, { error: limited });

  const payload = JSON.stringify({
    system_instruction: { parts: [{ text: SYSTEM }] },
    contents,
    tools: [{ functionDeclarations: AGENT_TOOLS }],
    generationConfig: { maxOutputTokens: 1200, temperature: 0.4, thinkingConfig: { thinkingLevel: "low" } },
  });
  const deadline = AbortSignal.timeout(TIMEOUT_MS);
  try {
    for (const model of MODELS) {
      const res = await fetch(endpoint(model), {
        method: "POST",
        signal: deadline,
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: payload,
      });
      if (res.status === 429) continue;
      if (!res.ok) {
        console.error("gemini error", model, res.status, (await res.text()).slice(0, 300));
        return json(502, { error: "ИИ временно недоступен" });
      }
      const data = (await res.json()) as { candidates?: { content?: unknown }[] };
      const content = data.candidates?.[0]?.content;
      if (!isContent(content)) return json(502, { error: "Пустой ответ ИИ" });
      return json(200, { content });
    }
    return json(429, { error: "ИИ перегружен — попробуйте через минуту" });
  } catch (e: unknown) {
    const timeout = e instanceof Error && e.name === "TimeoutError";
    console.error("gemini fetch failed", e instanceof Error ? e.message : e);
    return json(504, { error: timeout ? "ИИ не ответил за 25 с" : "Ошибка сети" });
  }
}
