import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router";
import { TeamDoor } from "./accounts/TeamDoor";
import { ConnectionNote } from "./shared/ConnectionNote";
import { PageProblem } from "./shared/PageProblem";
import { StaffLayout, RequireRole } from "./StaffLayout";
import { Loading, Page } from "./shared/ui";

const SetupPage = lazy(() => import("./accounts/SetupPage"));
const SignInPage = lazy(() => import("./accounts/SignInPage"));
const JoinPage = lazy(() => import("./accounts/JoinPage"));
const StaffPage = lazy(() => import("./accounts/StaffPage"));
const SettingsPage = lazy(() => import("./accounts/SettingsPage"));
const HistoryPage = lazy(() => import("./accounts/HistoryPage"));
const AccountPage = lazy(() => import("./accounts/AccountPage"));
const QueuePage = lazy(() => import("./queue/QueuePage"));
const MatchesPage = lazy(() => import("./queue/MatchesPage"));
const TvsPage = lazy(() => import("./tv/TvsPage"));
const TeamsPage = lazy(() => import("./teams/TeamsPage"));
const TeamPage = lazy(() => import("./teams/TeamPage"));
const CheckInCodePage = lazy(() => import("./teams/CheckInCodePage"));
const HomePage = lazy(() => import("./eventday/HomePage"));
const SchedulePage = lazy(() => import("./eventday/SchedulePage"));
const IssuesPage = lazy(() => import("./eventday/IssuesPage"));
const AnnouncementsPage = lazy(() => import("./eventday/AnnouncementsPage"));
const AiPage = lazy(() => import("./eventday/AiPage"));
const VolunteersPage = lazy(() => import("./eventday/VolunteersPage"));

/** The team's app. The server checks every call as well: this only decides what to draw. */
export function InvitationalRoutes() {
  return (
    <PageProblem><Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/" element={<Navigate to="/app" replace />} />
        <Route element={<TeamDoor />}>
          <Route path="/setup" element={<SetupPage />} />
          <Route path="/signin" element={<SignInPage />} />
          <Route path="/join" element={<JoinPage />} />
        </Route>
        <Route path="/app" element={<StaffLayout />}>
          <Route index element={<Navigate to="today" replace />} />
          <Route path="today" element={<HomePage />} />
          <Route path="queue" element={<QueuePage />} />
          <Route path="matches" element={<RequireRole role="organizer"><MatchesPage /></RequireRole>} />
          <Route path="schedule" element={<SchedulePage />} />
          <Route path="teams" element={<TeamsPage />} />
          <Route path="teams/:number" element={<TeamPage />} />
          <Route path="check-in-code" element={<RequireRole role="organizer"><CheckInCodePage /></RequireRole>} />
          <Route path="issues" element={<IssuesPage />} />
          <Route path="announcements" element={<AnnouncementsPage />} />
          <Route path="volunteers" element={<VolunteersPage />} />
          <Route path="tvs" element={<RequireRole role="organizer"><TvsPage /></RequireRole>} />
          <Route path="staff" element={<RequireRole role="organizer"><StaffPage /></RequireRole>} />
          <Route path="settings" element={<RequireRole role="organizer"><SettingsPage /></RequireRole>} />
          <Route path="history" element={<RequireRole role="organizer"><HistoryPage /></RequireRole>} />
          <Route path="ai" element={<RequireRole role="organizer"><AiPage /></RequireRole>} />
          <Route path="account" element={<AccountPage />} />
        </Route>
        <Route path="*" element={<Page title="Page not found"><a className="underline" href={import.meta.env.BASE_URL}>Go to the start page</a></Page>} />
      </Routes>
      <ConnectionNote except="/app/queue" />
    </Suspense></PageProblem>
  );
}
