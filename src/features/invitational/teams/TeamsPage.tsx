import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api } from "../../../../convex/_generated/api";
import { Empty, Loading, Notice, Page, Row, Rows, Section, Status } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { isOrganizer, useMe } from "../shared/useMe";
import { AddTeam } from "./AddTeam";
import { CheckInLists } from "./CheckInLists";
import { ImportTeams } from "./ImportTeams";
import { matchesPlayed } from "../shared/words";
import { STATUSES, STATUS_WORD, overLimit, people, presence, matches, type TeamStatus } from "./words";

const DEFAULT_ZONE = "America/Los_Angeles";

function TeamLink({ number, name }: { number: number; name: string }) {
  return (
    <Link to={`/app/teams/${number}`} className="flex min-h-11 min-w-0 flex-1 basis-60 items-center font-medium hover:underline">
      <span className="min-w-0 wrap-anywhere">{number} · {name}</span>
    </Link>
  );
}
function Search({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <Input type="search" aria-label="Search by number or name" placeholder="Search by number or name" className="min-w-0 flex-1 basis-52" value={value} onChange={(e) => onChange(e.target.value)} />;
}

function download(csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "invitational-teams.csv";
  link.click();
  // Some browsers start the download a moment after the click.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function OrganizerTeams({ timeZone, most }: { timeZone: string; most: number | null }) {
  const data = useQuery(api.invTeams.list, {});
  const exportCsv = useMutation(api.invTeams.exportCsv);
  const { act, busy, error } = useAct();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<TeamStatus | "all">("all");
  const [open, setOpen] = useState<"add" | "import" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  if (!data) return <Loading />;

  const count = (s: TeamStatus) => data.teams.filter((t) => t.status === s).length;
  const shown = data.teams.filter((t) => (status === "all" || t.status === status) && matches(t, search));
  const toggle = (what: "add" | "import") => { setMessage(null); setOpen(open === what ? null : what); };
  const finish = (text: string) => { setOpen(null); setMessage(text); };
  const save = async () => {
    setMessage(null);
    const file = await act(() => exportCsv({}));
    if (!file) return;
    download(file.csv);
    setMessage(`Exported ${file.count} teams${file.more ? ", but there are more than fit in one file" : ""}. The file has contact details that aren’t encrypted, so keep it somewhere safe and delete it when you’re done.`);
  };
  return (
    <Page
      title="Teams" note={`${count("accepted")} accepted of ${data.teamCap}. ${count("requested")} waiting for an answer.`}
      actions={<>
        <Button aria-expanded={open === "add"} onClick={() => toggle("add")}>{open === "add" ? "Close" : "Add a team"}</Button>
        <Button variant="outline" aria-expanded={open === "import"} onClick={() => toggle("import")}>{open === "import" ? "Close" : "Import"}</Button>
        <Button variant="outline" disabled={busy} onClick={() => void save()}>{busy ? "Exporting…" : "Export with contacts"}</Button>
      </>}
    >
      <Notice>{error}</Notice>
      <Notice kind="ok">{message}</Notice>
      {open === "add" && <AddTeam onDone={finish} />}
      {open === "import" && <ImportTeams onDone={finish} />}
      <CheckInLists organizer timeZone={timeZone} />
      <Section title="All teams">
        <div className="flex flex-wrap gap-2 py-3">
          <Search value={search} onChange={setSearch} />
          <NativeSelect aria-label="Show teams with status" value={status} onChange={(e) => setStatus(STATUSES.find((s) => s === e.target.value) ?? "all")}>
            <NativeSelectOption value="all">All ({data.teams.length})</NativeSelectOption>
            {STATUSES.map((s) => <NativeSelectOption key={s} value={s}>{STATUS_WORD[s]} ({count(s)})</NativeSelectOption>)}
          </NativeSelect>
        </div>
        {data.more && <Notice>There are too many teams to list here. Some aren’t shown.</Notice>}
        {shown.length === 0 && <Empty>{data.teams.length === 0 ? "No teams yet. Add one, import a list, or share the registration page." : "No teams match. Clear the search or choose another status."}</Empty>}
        <Rows>
          {shown.map((t) => {
            const missing = [data.teamsPayFee && !t.feeReceived && "fee", !t.formsReceived && "forms", !t.pit && "pit"].filter(Boolean).join(", ");
            return (
              <Row key={t.id}>
                <TeamLink number={t.number} name={t.name} />
                <div className="basis-64 text-sm">
                  <Status attention={t.status === "requested"}>{STATUS_WORD[t.status]}</Status>
                  {t.status === "accepted" && <span className="text-muted-foreground"> · {presence(t)} · {matchesPlayed(t.played)}<br />{missing ? `Still needs: ${missing}` : `Pit ${t.pit}. ${data.teamsPayFee ? "Fee and forms" : "Forms"} received.`}</span>}
                  {t.status === "accepted" && overLimit(t.headcount, most) && <span className="block"><Status attention>{people(t.headcount ?? 0)}. {overLimit(t.headcount, most)}.</Status></span>}
                </div>
              </Row>
            );
          })}
        </Rows>
      </Section>
    </Page>
  );
}

function StaffTeams({ timeZone }: { timeZone: string }) {
  const teams = useQuery(api.invTeams.staffList, {});
  const [search, setSearch] = useState("");
  if (!teams) return <Loading />;
  const shown = teams.filter((t) => matches(t, search));
  const out = teams.filter((t) => t.checkedOut).length;
  return (
    <Page title="Teams" note={`${teams.filter((t) => t.checkIn === "confirmed").length} of ${teams.length} teams are checked in${out > 0 ? `, and ${out} ${out === 1 ? "has" : "have"} checked out` : ""}.`}>
      <CheckInLists organizer={false} timeZone={timeZone} />
      <Section title="All teams">
        <div className="flex py-3"><Search value={search} onChange={setSearch} /></div>
        {shown.length === 0 && <Empty>{teams.length === 0 ? "No teams are accepted yet. Ask an organizer." : "No teams match. Clear the search."}</Empty>}
        <Rows>
          {shown.map((t) => (
            <Row key={t.number}>
              <TeamLink number={t.number} name={t.name} />
              <div className="basis-64 text-sm text-muted-foreground">{presence(t)} · {matchesPlayed(t.played)} · {t.pit ? `Pit ${t.pit}` : "No pit yet"}</div>
            </Row>
          ))}
        </Rows>
      </Section>
    </Page>
  );
}

export default function TeamsPage() {
  const me = useMe();
  const event = useQuery(api.invEvent.publicInfo, {});
  if (me === undefined || event === undefined) return <Loading />;
  const timeZone = event?.timeZone ?? DEFAULT_ZONE;
  return isOrganizer(me) ? <OrganizerTeams timeZone={timeZone} most={event?.mostPeople ?? null} /> : <StaffTeams timeZone={timeZone} />;
}
