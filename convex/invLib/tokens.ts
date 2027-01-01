/** Random tokens, typed codes, and hashing. Only hashes are ever stored. */

const B64URL = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** 256 random bits. Call from a mutation or action, never a query or module scope. */
export function newToken(): string {
  return B64URL(crypto.getRandomValues(new Uint8Array(32)));
}

// No 0/O, 1/I/L, or U, so codes can be read aloud and typed.
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A short typed code. Every use must be rate limited and short lived. */
export function newCode(length: number): string {
  let out = "";
  const limit = 256 - (256 % CODE_ALPHABET.length); // rejection sampling: no modulo bias
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (b < limit && out.length < length) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
    }
  }
  return out;
}

/** What a person typed, as the code we issued: upper case, no spaces or dashes. */
export function normalizeCode(typed: string): string {
  return typed.slice(0, 64).toUpperCase().replace(/[\s-]/g, "");
}

/** `purpose` keeps a hash for one kind of token from matching another kind. */
export type TokenPurpose = "invite" | "checkin" | "team" | "tv" | "tvpoll" | "tvcode" | "eventcode";

export async function hashToken(purpose: TokenPurpose, token: string): Promise<string> {
  const data = new TextEncoder().encode(`${purpose}:${token}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Cheap shape check before any hashing or database work. */
export function looksLikeToken(value: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(value);
}

/** Compare secrets without leaking how many characters match. */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all(
    [a, b].map(async (s) => new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))),
  );
  let diff = 0;
  for (let i = 0; i < 32; i++) diff |= (x![i] ?? 0) ^ (y![i] ?? 0);
  return diff === 0;
}
