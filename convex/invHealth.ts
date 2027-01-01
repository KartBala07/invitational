/** Whether the live app is working. Public, so it holds only yes/no answers and a build name. */
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { httpAction, internalQuery } from "./_generated/server";
import { getEvent } from "./invEvent";
import { encryptionReady } from "./invLib/fieldCrypto";
import { jsonReply } from "./invLib/headers";
import { CONTACT_RETENTION_MS, HOUR } from "./invLib/time";

/** The deletion job runs daily, so a contact is only overdue after a full day and a bit. */
const GRACE_MS = 26 * HOUR;

export const check = internalQuery({
  args: {},
  returns: v.object({ setup: v.union(v.literal("open"), v.literal("closed")), contactsOverdue: v.boolean(), build: v.string() }),
  handler: async (ctx) => {
    const event = await getEvent(ctx);
    const oldest = await ctx.db.query("invContacts").first();
    const site = await ctx.runQuery(components.staticHosting.lib.getCurrentDeployment, {});
    return {
      setup: (await ctx.db.query("invSetup").first()) ? "closed" as const : "open" as const,
      contactsOverdue: event !== null && oldest !== null
        && Date.now() > Math.max(event.endsAt + CONTACT_RETENTION_MS, oldest._creationTime) + GRACE_MS,
      build: site?.currentDeploymentId ?? "none",
    };
  },
});

export const health = httpAction(async (ctx) => {
  const encryption = encryptionReady();
  try {
    const found = await ctx.runQuery(internal.invHealth.check, {});
    return jsonReply({ ok: encryption, database: true, encryption, ...found }, encryption ? 200 : 503);
  } catch {
    return jsonReply({ ok: false, database: false, encryption, setup: "closed", contactsOverdue: false, build: "none" }, 503);
  }
});
