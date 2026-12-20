import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { CloudArrowUpIcon } from "@phosphor-icons/react/dist/csr/CloudArrowUp";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { latestRun } from "../../api/runs";
import type { RunSummary } from "../../types";
import type { Settled } from "../../hooks/writeLoop";
import { useData } from "../../shell/query";
import { useIsPhone } from "../../phone/usePhone";
import { PIN_ACCENT, PIN_GLASS, ROUND_PIN } from "./phone/PinnedActions";

type PageHeadState = "deploy" | "progress" | "deployed" | "failed";

/** A phone's round pin for each state (plan P5): each opens the deploy screen. */
const PIN: Record<PageHeadState, { label: string; icon: ReactNode; fill: string }> = {
  deploy: {
    label: "Deploy changes",
    icon: <CloudArrowUpIcon weight="bold" aria-hidden="true" />,
    fill: PIN_ACCENT,
  },
  progress: {
    label: "Deploying, view progress",
    icon: <CircleNotchIcon weight="bold" aria-hidden="true" />,
    fill: PIN_GLASS,
  },
  deployed: {
    label: "Deployed, view result",
    icon: <CheckIcon weight="bold" aria-hidden="true" />,
    fill: PIN_GLASS,
  },
  failed: {
    label: "Deploy failed, view",
    icon: <WarningIcon weight="bold" aria-hidden="true" />,
    fill: "glass-clear text-danger-700",
  },
};

function pageHeadState(run: RunSummary | null): PageHeadState {
  if (run === null || run.seen || run.phase === "cancelled") return "deploy";
  if (run.kind === "apply" && run.phase === "applied") return "deployed";
  if (run.kind === "apply" && (run.phase === "failed" || run.phase === "stale")) return "failed";
  return "progress";
}

export function DeployControl({ name, flush }: { name: string; flush: () => Promise<Settled> }) {
  const navigate = useNavigate();
  const run =
    useData({
      queryKey: ["current-run", name],
      queryFn: () => latestRun({ listing: name }).catch(() => null),
    }).data ?? null;
  const phone = useIsPhone();

  const deployUrl = `/listings/${encodeURIComponent(name)}/deploy`;

  async function startDeploy() {
    const settled = await flush();
    if (settled.written) navigate(deployUrl);
  }

  const state = pageHeadState(run);
  if (phone) {
    const { label, icon, fill } = PIN[state];
    return (
      <button
        type="button"
        className={`${ROUND_PIN} ${fill}`}
        aria-label={label}
        aria-busy={state === "progress" || undefined}
        onClick={() => (state === "deploy" ? void startDeploy() : navigate(deployUrl))}
      >
        {icon}
      </button>
    );
  }

  switch (state) {
    case "progress":
      return (
        <button type="button" className="btn btn-secondary" onClick={() => navigate(deployUrl)}>
          Deploying&hellip; View progress &rarr;
        </button>
      );
    case "deployed":
      return (
        <button type="button" className="btn btn-secondary" onClick={() => navigate(deployUrl)}>
          Deployed &#10003; View result &rarr;
        </button>
      );
    case "failed":
      return (
        <button type="button" className="btn btn-danger" onClick={() => navigate(deployUrl)}>
          Deploy failed &mdash; view
        </button>
      );
    case "deploy":
      return (
        <button type="button" className="btn btn-primary" onClick={() => void startDeploy()}>
          Deploy changes &rarr;
        </button>
      );
  }
}
