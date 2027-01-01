/**
 * The only code that saves or reads outside contact details.
 * Read only in a function that called requireOrganizer, or for a team through
 * its own valid private link. Never log or put a value in an error message.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { decryptField, encryptField, newCryptoId } from "./fieldCrypto";
import { cleanEmail, cleanLine, cleanPhone, type Checked } from "./validate";

export type Contact = { name?: string; email?: string; phone?: string };
type Source = Doc<"invContacts">["source"];
const MAX_CONTACTS_PER_TEAM = 20;

/** Clean a contact. Blank fields are left out. Always needs a name and the fields in `need`, or any way to reach them. */
export function cleanContact(raw: Contact, need: "emailAndPhone" | "phone" | "either"): Checked<Contact> {
  const name = cleanLine(raw.name ?? "", "The adult contact's name", 80);
  if (!name.ok) return name;
  const contact: Contact = { name: name.value };
  if (raw.email?.trim() || need === "emailAndPhone") {
    const email = cleanEmail(raw.email ?? "");
    if (!email.ok) return email;
    contact.email = email.value;
  }
  if (raw.phone?.trim() || need !== "either") {
    const phone = cleanPhone(raw.phone ?? "");
    if (!phone.ok) return phone;
    contact.phone = phone.value;
  }
  if (!contact.email && !contact.phone) return { ok: false, message: "Add an email or a phone number for the adult contact." };
  return { ok: true, value: contact };
}

/** Encrypt and save. Throws before writing anything if the key is missing: public forms check encryptionReady() first. */
export async function saveContact(
  ctx: MutationCtx, contact: Contact, source: Source, teamId?: Id<"invTeams">,
): Promise<Id<"invContacts">> {
  const cryptoId = newCryptoId();
  const seal = async (field: keyof Contact) => {
    const value = contact[field];
    return value ? await encryptField(value, { table: "invContacts", cryptoId, field }) : undefined;
  };
  return await ctx.db.insert("invContacts", {
    teamId, source, cryptoId, createdAt: Date.now(),
    nameEnc: await seal("name"), emailEnc: await seal("email"), phoneEnc: await seal("phone"),
  });
}

/** `readable` is false when the key that saved it is gone, so one bad row can't break a whole page. */
export async function readContact(row: Doc<"invContacts">): Promise<Contact & { readable: boolean }> {
  const open = async (sealed: string | undefined, field: keyof Contact) =>
    sealed === undefined ? undefined : await decryptField(sealed, { table: "invContacts", cryptoId: row.cryptoId, field });
  try {
    return {
      name: await open(row.nameEnc, "name"), email: await open(row.emailEnc, "email"), phone: await open(row.phoneEnc, "phone"),
      readable: true,
    };
  } catch {
    return { readable: false };
  }
}

/** A team's contacts, main one first. Check-in contacts are extras unless the team has nothing else. */
export async function teamContacts(ctx: QueryCtx | MutationCtx, teamId: Id<"invTeams">): Promise<Doc<"invContacts">[]> {
  const rows = await ctx.db.query("invContacts").withIndex("by_teamId", (q) => q.eq("teamId", teamId)).take(MAX_CONTACTS_PER_TEAM);
  return [...rows.filter((r) => r.source !== "checkin"), ...rows.filter((r) => r.source === "checkin")];
}

/** Change only the typed fields of a saved contact, so two people can fix different ones. */
export async function mergeContact(
  saved: Doc<"invContacts"> | undefined, typed: { contactName?: string; contactEmail?: string; contactPhone?: string },
): Promise<Checked<Contact>> {
  const old = saved && (await readContact(saved));
  return cleanContact({ name: typed.contactName ?? old?.name, email: typed.contactEmail ?? old?.email, phone: typed.contactPhone ?? old?.phone }, "either");
}

/** Save a new main contact in place of the old one. Check-in contacts stay as extras. */
export async function replaceMainContact(ctx: MutationCtx, teamId: Id<"invTeams">, contact: Contact, source: Source): Promise<void> {
  const old = (await teamContacts(ctx, teamId)).filter((r) => r.source !== "checkin");
  await saveContact(ctx, contact, source, teamId);
  for (const row of old) await ctx.db.delete("invContacts", row._id);
}
