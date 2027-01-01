/**
 * Field encryption for contact details: AES-256-GCM through Web Crypto.
 *
 * DATA_KEY holds one or more keys, newest first: "2:<base64>,1:<base64>".
 * New values use the first key. Old values name the key they used, so a key can
 * be rotated by adding a new one in front and keeping the old one.
 * Each value is bound to its table, record and field: a ciphertext copied to
 * another row or column fails to decrypt.
 */
import { env } from "../_generated/server";
import { fail } from "./errors";

type Key = { version: string; raw: Uint8Array<ArrayBuffer> };
export type FieldRef = { table: string; cryptoId: string; field: string };

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const text = (s: string) => new TextEncoder().encode(s);

function loadKeys(): Key[] {
  const setting = env.DATA_KEY;
  if (!setting) fail("NOT_READY", "Contact details can't be saved yet: the encryption key isn't set up.");
  const keys = setting.split(",").map((part): Key => {
    const match = /^(\d{1,6}):([A-Za-z0-9+/]{43}=)$/.exec(part.trim());
    if (!match) fail("NOT_READY", "Contact details can't be saved yet: the encryption key is not valid.");
    return { version: match[1]!, raw: fromB64(match[2]!) };
  });
  if (new Set(keys.map((k) => k.version)).size !== keys.length) {
    fail("NOT_READY", "Contact details can't be saved yet: two encryption keys share a version.");
  }
  return keys;
}

export function encryptionReady(): boolean {
  try {
    return loadKeys().length > 0;
  } catch {
    return false;
  }
}

const aad = (ref: FieldRef, version: string) =>
  text(JSON.stringify(["inv", version, ref.table, ref.cryptoId, ref.field]));

/** Call from a mutation or action: the nonce must be fresh. */
export async function encryptField(plain: string, ref: FieldRef): Promise<string> {
  const key = loadKeys()[0]!;
  const aes = await crypto.subtle.importKey("raw", key.raw, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(ref, key.version), tagLength: 128 }, aes, text(plain),
  );
  return `${key.version}.${toB64(iv)}.${toB64(new Uint8Array(sealed))}`;
}

export async function decryptField(stored: string, ref: FieldRef): Promise<string> {
  const [version, iv, sealed] = stored.split(".");
  const key = loadKeys().find((k) => k.version === version);
  if (!key || !iv || !sealed) throw new Error("Saved value can't be read: its key is missing.");
  const aes = await crypto.subtle.importKey("raw", key.raw, "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(iv), additionalData: aad(ref, key.version), tagLength: 128 }, aes, fromB64(sealed),
  );
  return new TextDecoder().decode(plain);
}

/**
 * Keyed hashes of a staff email, one per key, newest first. Save the first;
 * look up with all of them so sign-in still works after a key rotation.
 */
export async function emailLookupHashes(email: string): Promise<string[]> {
  return await Promise.all(
    loadKeys().map(async (key) => {
      const base = await crypto.subtle.importKey("raw", key.raw, "HKDF", false, ["deriveKey"]);
      const mac = await crypto.subtle.deriveKey(
        { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: text("inv staff email lookup") },
        base, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"],
      );
      const sig = new Uint8Array(await crypto.subtle.sign("HMAC", mac, text(normalizeEmail(email))));
      return `${key.version}.${toB64(sig)}`;
    }),
  );
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase().normalize("NFC");
}

export function newCryptoId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}
