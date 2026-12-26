// The Pinterest page (interactions, *Page head and tabs*): the weeks under way, then This Year,
// Pin stats and Settings. A phone shows the weeks as lists with each pin's page over them.
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { EmptyState, LoadingLine } from "../../components/ui/EmptyState";
import { ErrorText } from "../../components/ui/ErrorText";
import { PageHead } from "../../components/ui/PageHead";
import { Tabs } from "../../components/ui/Tabs";
import { useIsPhone } from "../../phone/usePhone";
import { loadFailure, useData } from "../../shell/query";
import { DesktopWeeks } from "./DesktopWeek";
import { PhoneWeeks } from "./PhoneWeek";
import { PinStatsTab } from "./PinStats";
import { SettingsTab } from "./Settings";
import { YearTab } from "./Year";
import { type PinWeek, weeksQuery } from "./week";
import { useShownWeeks } from "./weekActions";
import "./pinterest.css";

export type PinterestTab = "week" | "year" | "stats" | "settings";

const ADDRESS: Record<PinterestTab, string> = {
  week: "/pinterest",
  year: "/pinterest/year",
  stats: "/pinterest/stats",
  settings: "/pinterest/settings",
};

function PinterestTabs({ value }: { value: PinterestTab }) {
  const navigate = useNavigate();
  return (
    <Tabs<PinterestTab>
      label="Pinterest"
      className="pp-tabs"
      value={value}
      onChange={(tab) => navigate(ADDRESS[tab], { replace: true })}
      tabs={[
        { id: "week", label: "Pins" },
        { id: "year", label: "This Year" },
        { id: "stats", label: "Pin stats" },
        { id: "settings", label: "Settings" },
      ]}
    />
  );
}

/** Every week under way, the earliest first: this week's last pins stay on show over next
 * week's. Pins are approved one at a time. */
function Weeks({ weeks }: { weeks: PinWeek[] }) {
  const shown = useShownWeeks(weeks);
  const isPhone = useIsPhone();
  const { id, week, slot } = useParams();
  if (!isPhone) return <DesktopWeeks shown={shown} />;
  const fill = week === undefined ? undefined : { week, slot: Number(slot) };
  return <PhoneWeeks shown={shown} pin={id} fill={fill} />;
}

function PinsTab() {
  const read = useData(weeksQuery);
  if (read.data && read.data.length > 0) return <Weeks weeks={read.data} />;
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
 * `/pinterest/settings`; on a phone the weeks also have `/pinterest/pin/<id>` and
 * `/pinterest/fill/<week>/<slot>` (interactions, *Where it sits*). */
export function PinterestPage() {
  const tab = TAB_AT[useLocation().pathname.replace(/\/$/, "")] ?? "week";
  return (
    <div className="pp-page">
      <div className="pp-sticky-head">
        <PageHead title="Pinterest" />
        <PinterestTabs value={tab} />
      </div>
      {tab === "week" && <PinsTab />}
      {tab === "year" && <YearTab />}
      {tab === "stats" && <PinStatsTab />}
      {tab === "settings" && <SettingsTab />}
    </div>
  );
}
