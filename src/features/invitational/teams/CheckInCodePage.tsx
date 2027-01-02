import { useMutation, useQuery } from "convex/react";
import QRCode from "qrcode";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { dayAndClock } from "../shared/time";
import { Confirm, Loading, Notice, Page } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { siteUrl } from "../shared/siteUrl";

/** A QR code as plain SVG, which prints sharply at any size. Always dark on white so cameras can read it. */
function QrCode({ text, className }: { text: string; className?: string }) {
  const { size, path } = useMemo(() => {
    const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
    let d = "";
    for (let y = 0; y < modules.size; y++) {
      for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) d += `M${x} ${y}h1v1h-1z`;
    }
    return { size: modules.size, path: d };
  }, [text]);
  // Four empty squares on every side are part of the QR standard.
  return (
    <svg role="img" aria-label="Check-in QR code" viewBox={`-4 -4 ${size + 8} ${size + 8}`} shapeRendering="crispEdges" className={className}>
      <rect x="-4" y="-4" width={size + 8} height={size + 8} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
}

const STEPS = [
  "Point your phone’s camera at the code and open the link.",
  "Fill in your team number, how many people came, and one adult’s name and number.",
  "Tap “Check in”, then follow the directions on your phone.",
];

/** Sized in millimetres to fit one page of both A4 and Letter with normal margins. */
function Poster({ eventName, address }: { eventName: string; address: string }) {
  return (
    <section aria-label="Poster" className="mx-auto max-w-[170mm] bg-white px-4 py-6 text-center text-black print:max-h-[235mm] print:overflow-hidden print:p-0">
      <p className="text-3xl font-semibold text-balance wrap-anywhere print:text-[24pt]">{eventName}</p>
      <p className="mt-1 text-xl print:text-[18pt]">Team check-in</p>
      <QrCode text={address} className="mx-auto my-4 w-full max-w-[115mm] print:my-[4mm] print:w-[115mm]" />
      <ol className="mx-auto max-w-[150mm] list-decimal space-y-2 pl-8 text-left text-lg print:text-[14pt]">
        {STEPS.map((step) => <li key={step}>{step}</li>)}
      </ol>
      <p className="mt-4 text-left text-lg print:text-[14pt]">No phone, or it isn’t working? Go to Event Admin.</p>
      <p className="mt-4 border-t border-black pt-2 font-mono text-sm break-all print:text-[10pt]">{address}</p>
    </section>
  );
}

export default function CheckInCodePage() {
  const status = useQuery(api.invCheckIn.codeStatus, {});
  const event = useQuery(api.invEvent.publicInfo, {});
  const newCode = useMutation(api.invCheckIn.newCode);
  const turnOff = useMutation(api.invCheckIn.turnOff);
  const { act, busy, error } = useAct();
  const [token, setToken] = useState<string | null>(null);
  const [asking, setAsking] = useState<"replace" | "off" | null>(null);

  if (status === undefined || event === undefined) return <Loading />;
  if (event === null) return <Page title="Check-in QR code">Set up the event first, in Settings.</Page>;

  const make = async () => {
    const made = await act(() => newCode({}));
    if (made) setToken(made.token);
  };
  const when = (at: number) => dayAndClock(at, event.timeZone);
  // If someone else replaced or turned off the code, this poster is dead: don't offer to print it.
  const poster = status && token;
  return (
    <>
      <div className="print:hidden">
        <Page title="Check-in QR code" note="Print one poster and put it where teams arrive. They scan it and check in on their own phones.">
          <p className="mb-4">
            {status ? `A code is working now. Made ${when(status.createdAt)}. It stops ${when(status.expiresAt)}.` : "No code is working right now."}
          </p>
          <Notice>{error}</Notice>
          <div className="flex flex-wrap gap-2">
            {poster && <Button size="lg" onClick={() => window.print()}>Print the poster</Button>}
            <Button size="lg" variant={poster ? "outline" : "default"} disabled={busy} onClick={() => { if (status) setAsking("replace"); else void make(); }}>
              {busy ? "Working…" : status ? "Make a new code" : "Make a code"}
            </Button>
            {status && <Button size="lg" variant="outline" disabled={busy} onClick={() => setAsking("off")}>Turn off the code</Button>}
          </div>
          <p className="mt-4 max-w-prose text-muted-foreground">
            {poster
              ? "Print it now. For safety the app doesn’t keep the code, so you can’t print this poster again after you leave this page."
              : status
                ? "The poster can only be printed right after the code is made. If you’ve lost it, make a new code. That turns the old poster off."
                : "You’ll print the poster right after you make the code. Making another code later turns the old poster off."}
          </p>
        </Page>
      </div>
      {poster && <Poster eventName={event.name} address={siteUrl(`c#${token}`)} />}
      <Confirm
        open={asking === "replace"} title="Replace the code?" action="Make a new code" onClose={() => setAsking(null)} onConfirm={() => void make()}
        body="Every poster you’ve already printed stops working right away. You’ll need to print the new one."
      />
      <Confirm
        open={asking === "off"} title="Turn off the code?" action="Turn it off" onClose={() => setAsking(null)} onConfirm={() => void act(() => turnOff({}))}
        body="Posters stop working right away. Teams will need to check in with Event Admin."
      />
    </>
  );
}
