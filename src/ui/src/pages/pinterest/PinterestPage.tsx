// The Pinterest page (interactions, *Page head and tabs*): the week under review, then This
// Year and Settings (plan, PR 8), and Pin stats, which PR 13 fills (plan, PR 6). A phone shows the week as
// a list with each pin's page over it (plan, PR 7).
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import type { ReactNode } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { EmptyState, LoadingLine } from "../../components/ui/EmptyState";
import { ErrorText } from "../../components/ui/ErrorText";
import { PageHead } from "../../components/ui/PageHead";
import { Tabs } from "../../components/ui/Tabs";
import { useIsPhone } from "../../phone/usePhone";
import { loadFailure, useData } from "../../shell/query";
import { DesktopWeek } from "./DesktopWeek";
import { PhoneWeek } from "./PhoneWeek";
import { SettingsTab } from "./Settings";
import { YearTab } from "./Year";
import {
  approvable,
  type PinWeek,
  useWeekActions,
  type WeekActions,
  weekMeta,
  weekQuery,
  weekTabLabel,
} from "./week";
import "./pinterest.css";

export type PinterestTab = "week" | "year" | "stats" | "settings";

const ADDRESS: Record<PinterestTab, string> = {
  week: "/pinterest",
  year: "/pinterest/year",
  stats: "/pinterest/stats",
  settings: "/pinterest/settings",
};

const STATS_LATER = "Pin stats arrive here once pins have posted.";

function PinterestTabs({ value, week }: { value: PinterestTab; week: PinWeek | null | undefined }) {
  const navigate = useNavigate();
  return (
    <Tabs<PinterestTab>
      label="Pinterest"
      className="pp-tabs"
      value={value}
      onChange={(tab) => navigate(ADDRESS[tab], { replace: true })}
      tabs={[
        { id: "week", label: weekTabLabel(week) },
        { id: "year", label: "This Year" },
        { id: "stats", label: "Pin stats" },
        { id: "settings", label: "Settings" },
      ]}
    />
  );
}

function WeekHead({
  week,
  tab,
  actions,
}: {
  week: PinWeek | null | undefined;
  tab: PinterestTab;
  actions?: ReactNode;
}) {
  return (
    <div className="pp-sticky-head">
      <PageHead
        title="Pinterest"
        meta={week && tab === "week" ? weekMeta(week) : undefined}
        actions={actions}
      />
      <PinterestTabs value={tab} week={week} />
    </div>
  );
}

/** Approve all N, while pins wait: every pin to review whose image is ready. */
function ApproveAll({ week, actions }: { week: PinWeek; actions: WeekActions }) {
  const count = approvable(week);
  if (count === 0) return null;
  return (
    <button type="button" className="btn btn-primary" onClick={() => void actions.approveAll()}>
      <CheckIcon weight="bold" aria-hidden="true" />
      Approve all {count}
    </button>
  );
}

/** The week's head and list share one set of writes, so a refused Approve all shows above
 * the list like any other refusal. */
function WeekView({ week }: { week: PinWeek }) {
  const actions = useWeekActions(week);
  const isPhone = useIsPhone();
  const { id, slot } = useParams();
  if (isPhone)
    return (
      <>
        <WeekHead week={week} tab="week" />
        <PhoneWeek week={week} actions={actions} pin={id} fill={slot} />
      </>
    );
  return (
    <>
      <WeekHead week={week} tab="week" actions={<ApproveAll week={week} actions={actions} />} />
      <DesktopWeek week={week} actions={actions} />
    </>
  );
}

function WeekBody({ read }: { read: ReturnType<typeof useData<PinWeek | null>> }) {
  if (read.isPending) return <LoadingLine>Loading the pin week…</LoadingLine>;
  const failed = loadFailure(read);
  if (failed) return <ErrorText>{failed}</ErrorText>;
  return (
    <EmptyState title="No pin week yet">
      The app prepares next week's pins on its schedule, and they show here to review.
    </EmptyState>
  );
}

const TAB_AT = Object.fromEntries(
  Object.entries(ADDRESS).map(([tab, path]) => [path, tab as PinterestTab]),
);

/** The tab is the address: `/pinterest`, `/pinterest/year`, `/pinterest/stats`,
 * `/pinterest/settings`; on a phone the week also has `/pinterest/pin/<id>` and
 * `/pinterest/fill/<slot>` (interactions, *Where it sits*). */
export function PinterestPage() {
  const tab = TAB_AT[useLocation().pathname.replace(/\/$/, "")] ?? "week";
  const read = useData(weekQuery);
  if (tab === "week" && read.data)
    return (
      <div className="pp-page">
        <WeekView week={read.data} />
      </div>
    );
  return (
    <div className="pp-page">
      <WeekHead week={read.data} tab={tab} />
      {tab === "week" && <WeekBody read={read} />}
      {tab === "year" && <YearTab />}
      {tab === "stats" && <EmptyState>{STATS_LATER}</EmptyState>}
      {tab === "settings" && <SettingsTab />}
    </div>
  );
}
