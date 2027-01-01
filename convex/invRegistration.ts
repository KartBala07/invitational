/** The public registration form. */
import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { getEvent } from "./invEvent";
import { cleanContact, saveContact } from "./invLib/contacts";
import { encryptionReady } from "./invLib/fieldCrypto";
import { logHistory } from "./invLib/history";
import { limits } from "./invLib/limits";
import { cleanTeamNumber } from "./invLib/validate";
import { cleanHeadcount, cleanNeeds, cleanTeamName, teamByNumber } from "./invTeams";

/** Public: anyone may ask for a place. Returns failures so limits still count. */
export const register = mutation({
  args: {
    teamNumber: v.number(), teamName: v.string(), contactName: v.string(), contactEmail: v.string(), contactPhone: v.string(),
    headcount: v.number(), needs: v.string(), website: v.string(),
  },
  returns: v.union(v.object({ status: v.literal("done") }), v.object({ status: v.literal("error"), message: v.string() })),
  handler: async (ctx, args) => {
    const error = (message: string) => ({ status: "error" as const, message });
    const done = { status: "done" as const };
    const event = await getEvent(ctx);
    if (!event?.registrationOpen || event.endsAt <= Date.now()) return error("Registration is closed.");
    if (args.website !== "") return done;

    const number = cleanTeamNumber(args.teamNumber);
    if (!number.ok) return error(number.message);
    const name = cleanTeamName(args.teamName);
    if (!name.ok) return error(name.message);
    const contact = cleanContact({ name: args.contactName, email: args.contactEmail, phone: args.contactPhone }, "emailAndPhone");
    if (!contact.ok) return error(contact.message);
    const headcount = cleanHeadcount(args.headcount);
    if (!headcount.ok) return error(headcount.message);
    const needs = cleanNeeds(args.needs);
    if (!needs.ok) return error(needs.message);
    if (!encryptionReady()) return error("Registration isn't ready yet. Please try again later.");

    const allowed =
      (await limits.limit(ctx, "registerOverall")).ok &&
      (await limits.limit(ctx, "registerPerTeam", { key: String(number.value) })).ok;
    if (!allowed) return error("There have been too many tries. Wait an hour and try again.");

    // The same answer either way, so the form never shows which teams are registered.
    if (await teamByNumber(ctx, number.value)) {
      await logHistory(ctx, "public", "Repeat registration", `Team ${number.value}`);
      return done;
    }
    const teamId = await ctx.db.insert("invTeams", {
      number: number.value, name: name.value, status: "requested", requestedAt: Date.now(), headcount: headcount.value,
      needs: needs.value || undefined, feeReceived: false, formsReceived: false, checkIn: "none",
    });
    await saveContact(ctx, contact.value, "registration", teamId);
    await logHistory(ctx, "public", "Registered", `Team ${number.value}`);
    return done;
  },
});
