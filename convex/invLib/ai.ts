/** Rules for what may be sent to the AI, and for reading what comes back. No network here. */

const EMAIL = /[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+/g;
const NUMBER = /\+?\(?\d[\d\s().\-–]{5,}\d/g;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Takes out email addresses and phone numbers. The facts below never include the contact fields.
 * This catches one that somebody typed into a title or a request.
 */
export function withoutContacts(text: string): string {
  return text.replace(EMAIL, "[removed]").replace(NUMBER, (found) =>
    found.replace(/\D/g, "").length < 7 || ISO_DATE.test(found.trim()) ? found : "[removed]");
}

export type Fix = { title: string; fromMin: number; toMin: number; savesMin: number };
export type Ranked = { fix: Fix; why: string }[];

export const fixesPrompt = (facts: string, fixes: Fix[]) => `${facts}

Ways to catch up that the app has worked out:
${fixes.map((f, i) => `${i + 1}. Shorten "${f.title}" from ${f.fromMin} to ${f.toMin} minutes. Saves ${f.savesMin} minutes.`).join("\n")}

Put these in the order an organizer should try them, best first. Hurt the teams as little as possible. Use each number once. Give one short reason for each.`;

export const RANKING_SCHEMA = {
  type: "object",
  properties: {
    order: {
      type: "array",
      items: {
        type: "object",
        properties: { number: { type: "integer" }, why: { type: "string" } },
        required: ["number", "why"],
        additionalProperties: false,
      },
    },
  },
  required: ["order"],
  additionalProperties: false,
};

/** The AI may only reorder fixes the app worked out. Anything else is refused. */
export function readRanking(text: string, fixes: Fix[]): Ranked | null {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return null; }
  const order = (parsed as { order?: unknown } | null)?.order;
  if (!Array.isArray(order) || order.length !== fixes.length) return null;
  const used = new Set<number>();
  const ranked: Ranked = [];
  for (const item of order as { number?: unknown; why?: unknown }[]) {
    const n = item?.number;
    if (typeof n !== "number" || used.has(n) || !fixes[n - 1] || typeof item.why !== "string") return null;
    used.add(n);
    ranked.push({ fix: fixes[n - 1]!, why: item.why.slice(0, 300) });
  }
  return ranked;
}
