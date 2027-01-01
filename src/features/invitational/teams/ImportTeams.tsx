import { useConvex, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { MAX_IMPORT_BYTES } from "../../../../convex/invLib/csv";
import { Field, Notice, Row, Rows, Section, Status } from "../shared/ui";
import { useAct } from "../shared/useAct";

type Preview = FunctionReturnType<typeof api.invTeams.importPreview>;

/** Choose a file, see exactly what it would do, then import it. */
export function ImportTeams({ onDone }: { onDone: (message: string) => void }) {
  const convex = useConvex();
  const importTeams = useMutation(api.invTeams.importTeams);
  const { act, busy, error, setError } = useAct();
  const [loaded, setLoaded] = useState<{ csv: string; preview: Preview } | null>(null);

  const choose = async (file: File | undefined) => {
    setLoaded(null);
    setError(null);
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) return setError("The file is too big. Keep it under 200 kB.");
    const next = await act(async () => {
      const csv = await file.text();
      return { csv, preview: await convex.query(api.invTeams.importPreview, { csv }) };
    });
    if (next) setLoaded(next);
  };
  const save = async (csv: string, check: string) => {
    const done = await act(() => importTeams({ csv, check }));
    if (done) onDone(`Imported. ${done.added} added, ${done.changed} changed.`);
  };

  const preview = loaded?.preview;
  const adding = preview?.rows.filter((r) => r.kind === "add") ?? [];
  const changing = preview?.rows.filter((r) => r.kind === "change") ?? [];
  const same = (preview?.rows.length ?? 0) - adding.length - changing.length;
  return (
    <Section title="Import teams">
      <div className="pt-4">
        <Field
          label="CSV file" type="file" accept=".csv,text/csv" disabled={busy} onChange={(e) => void choose(e.target.files?.[0])}
          hint="The first line needs column titles, like an export from this page. Up to 500 teams. You’ll see every change before anything is saved."
        />
        {busy && <p role="status">Working…</p>}
        <Notice>{error}</Notice>
        {loaded && preview && (preview.problems.length > 0 ? (
          <>
            <Notice>Nothing can be imported until these are fixed. Change the file, then choose it again.</Notice>
            <Rows>{preview.problems.map((p, i) => <Row key={i}><span className="w-20 font-medium">Line {p.line}</span><span className="min-w-0 flex-1 basis-60">{p.message}</span></Row>)}</Rows>
          </>
        ) : (
          <>
            <p className="font-medium">{adding.length} to add, {changing.length} to change, {same} already the same.</p>
            {preview.ignored.length > 0 && <p className="text-muted-foreground">Columns that won’t be used: {preview.ignored.join(", ")}.</p>}
            <p className="text-muted-foreground">Blank cells never erase anything.</p>
            <Rows>
              {[...changing, ...adding].map((r) => (
                <Row key={r.line} className="items-start">
                  <div className="min-w-0 basis-52"><p className="font-medium">Team {r.number} · {r.name}</p><Status attention={r.kind === "change"}>{r.kind === "add" ? "New team" : "Will change"}</Status></div>
                  <ul className="min-w-0 flex-1 basis-60">{r.changes.map((c) => <li key={c} className="whitespace-pre-line">{c}</li>)}</ul>
                </Row>
              ))}
            </Rows>
            <Button size="lg" className="mt-4" disabled={busy || adding.length + changing.length === 0} onClick={() => void save(loaded.csv, preview.check)}>
              {busy ? "Importing…" : adding.length + changing.length === 0 ? "Nothing to import" : `Import ${adding.length + changing.length} teams`}
            </Button>
          </>
        ))}
      </div>
    </Section>
  );
}
