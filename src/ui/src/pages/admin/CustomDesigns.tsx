import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { client, dataOf } from "../../api/client";
import type { T3ProjectStatus } from "../../types";
import type { WorkspaceSettings } from "../../api/workspaceSettings";
import { useData } from "../../shell/query";
import { AgentTab, type T3State } from "./CustomDesignsAgent";
import { OrdersTab } from "./CustomDesignsOrders";
import { type Tone, ToneIcon } from "./customDesignsParts";
import { kittlUnderReserve, type ProviderChoice, providerChoiceOf } from "./customDesignsPolicy";
import { errorMessage } from "../../errors";

// The Admin page's Custom designs section (technical design, *Shop-wide settings*): Orders
// holds the order policy, Design agent the T3 project, the image providers and each run's
// limits. Each field saves on leaving it, only what changed. Buyer messages live on each
// custom listing.

type CustomDesigns = WorkspaceSettings["custom_designs"];
type Changes = Record<string, unknown>;
type Tab = "orders" | "agent";

/** The providers' balances, or `null` when they can't be read. */
const loadBalances = () =>
  dataOf(client.GET("/api/admin/settings/provider-balances")).catch(() => null);

function useT3Project() {
  const [state, setState] = useState<T3State>({ kind: "checking" });
  const shown = useCallback((work: Promise<T3ProjectStatus>) => {
    void work.then(
      (status) => setState({ kind: "shown", status, busy: false }),
      (error: unknown) =>
        setState({
          kind: "failed",
          message: errorMessage(error, "Could not check the T3 project"),
        }),
    );
  }, []);
  useEffect(() => shown(dataOf(client.GET("/api/admin/settings/t3-project"))), [shown]);
  const setUp = () => {
    setState((now) => (now.kind === "shown" ? { ...now, busy: true } : now));
    shown(dataOf(client.POST("/api/admin/settings/t3-project/set-up")));
  };
  return { state, setUp };
}

export function CustomDesignsSettings({
  settings,
  processing,
  fieldErrors,
  onSave,
}: {
  settings: CustomDesigns;
  processing: WorkspaceSettings["custom_processing"];
  fieldErrors: Record<string, string>;
  onSave: (changes: Changes) => void;
}) {
  const [tab, setTab] = useState<Tab>("orders");
  const t3 = useT3Project();
  const balances = useData({ queryKey: ["provider-balances"], queryFn: loadBalances }).data ?? null;
  const [choice, setChoice] = useState<ProviderChoice>(() => providerChoiceOf(settings));
  const [now] = useState(() => Date.now());

  const agentTone = agentToneOf(t3.state, kittlUnderReserve(choice, balances, now));

  const tabList = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = tabList.current;
    const on = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (list && on && list.scrollWidth > list.clientWidth)
      list.scrollLeft = on.offsetLeft - list.offsetLeft - 12;
  }, [tab]);

  const errors = Object.entries(fieldErrors).filter(([key]) => key.startsWith("custom_designs"));
  return (
    <section className="max-w-[1240px] min-w-0" aria-labelledby="settings-custom-designs">
      <div className="mb-4">
        <h2
          className="m-0 mb-[4px] text-[25px] text-balance phone:text-[22px]"
          id="settings-custom-designs"
        >
          Custom designs
        </h2>
        <p className="m-0 max-w-[62ch] text-[14px] text-ink-68">
          How custom orders run. A change applies from the next proof. Buyer messages are set on
          each custom listing.
        </p>
      </div>
      <div className="line-tabs" role="tablist" aria-label="Custom designs" ref={tabList}>
        <TabButton id="orders" tab={tab} onPick={setTab}>
          Orders
        </TabButton>
        <TabButton id="agent" tab={tab} onPick={setTab}>
          Design agent
          {agentTone && (
            <span className="inline-flex" aria-label={tabToneText(agentTone)} role="img">
              <ToneIcon tone={agentTone} size={15} />
            </span>
          )}
        </TabButton>
      </div>
      <div
        role="tabpanel"
        id="cds-panel-orders"
        aria-labelledby="cds-tab-orders"
        hidden={tab !== "orders"}
      >
        <OrdersTab settings={settings} processing={processing} onSave={onSave} />
      </div>
      <div
        role="tabpanel"
        id="cds-panel-agent"
        aria-labelledby="cds-tab-agent"
        hidden={tab !== "agent"}
      >
        <AgentTab
          settings={settings}
          t3={t3.state}
          onSetUp={t3.setUp}
          balances={balances}
          now={now}
          choice={choice}
          onChoice={setChoice}
          onSave={onSave}
        />
      </div>
      {errors.map(([key, message]) => (
        <p className="text-[12.5px] text-danger" role="alert" key={key}>
          {message}
        </p>
      ))}
    </section>
  );
}

/** Red when design runs can't start, amber when Kittl is under the reserve. */
function agentToneOf(t3: T3State, kittlLow: boolean): Tone | null {
  if (t3.kind === "failed" || (t3.kind === "shown" && !t3.status.ready)) return "bad";
  return kittlLow ? "warn" : null;
}

function tabToneText(tone: Tone): string {
  return tone === "bad" ? "Design runs can't start" : "Kittl is under the credits you keep";
}

function TabButton({
  id,
  tab,
  onPick,
  children,
}: {
  id: Tab;
  tab: Tab;
  onPick: (tab: Tab) => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      id={`cds-tab-${id}`}
      aria-controls={`cds-panel-${id}`}
      aria-selected={id === tab}
      className="line-tab"
      onClick={() => onPick(id)}
    >
      {children}
    </button>
  );
}
