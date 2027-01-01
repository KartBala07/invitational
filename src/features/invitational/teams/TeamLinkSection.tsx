import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { dayAndClock } from "../shared/time";
import { Confirm, Notice, Section } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { siteUrl } from "../shared/siteUrl";

export function TeamLinkSection({ teamId, timeZone }: { teamId: Id<"invTeams">; timeZone: string }) {
  const status = useQuery(api.invTeamLinks.status, { teamId });
  const create = useMutation(api.invTeamLinks.create);
  const turnOff = useMutation(api.invTeamLinks.turnOff);
  const { act, busy, error, setError } = useAct();
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState(false);

  const make = async () => {
    setCopied(false);
    const made = await act(() => create({ teamId }));
    if (made) setLink(siteUrl(`t#${made.token}`));
  };
  const copy = (text: string) => navigator.clipboard.writeText(text).then(
    () => setCopied(true), () => setError("Copying didn’t work. Select the link and copy it yourself."),
  );
  const shown = status && link;
  return (
    <Section title="Private link">
      <p className="pt-3 text-muted-foreground">Lets the team see and fix its own name, headcount, needs and contact. It stops when the event ends.</p>
      <p className="py-2">{status === undefined ? "Loading…" : status ? `A link is working now. Made ${dayAndClock(status.createdAt, timeZone)}.` : "No link is working right now."}</p>
      {shown && (
        <div className="mb-3">
          <p className="mb-2 font-medium">Copy this now. It’s shown only once.</p>
          <div className="flex flex-wrap gap-2">
            <Input readOnly aria-label="Private link" className="min-w-0 flex-1 basis-60" value={link} onFocus={(e) => e.currentTarget.select()} />
            <Button onClick={() => void copy(link)}>{copied ? "Copied" : "Copy link"}</Button>
          </div>
        </div>
      )}
      <Notice>{error}</Notice>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy || status === undefined} onClick={() => { if (status) setAsking(true); else void make(); }}>{busy ? "Working…" : status ? "Make a new link" : "Make a link"}</Button>
        {status && <Button variant="outline" disabled={busy} onClick={() => void act(() => turnOff({ teamId }))}>Turn off the link</Button>}
      </div>
      <Confirm
        open={asking} title="Make a new link?" body="The link you sent before stops working right away." action="Make a new link"
        onClose={() => setAsking(false)} onConfirm={() => void make()}
      />
    </Section>
  );
}
