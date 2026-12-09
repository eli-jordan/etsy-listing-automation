import { CurrencyCircleDollarIcon } from "@phosphor-icons/react/dist/csr/CurrencyCircleDollar";
import { LinkSimpleIcon } from "@phosphor-icons/react/dist/csr/LinkSimple";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/csr/LockSimple";
import { PrinterIcon } from "@phosphor-icons/react/dist/csr/Printer";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { WarningOctagonIcon } from "@phosphor-icons/react/dist/csr/WarningOctagon";
import type { ReactNode, Ref } from "react";
import type { ConnectionRow, ShopConnections, ShopSettings } from "../../api/shop";
import { Info, type InfoState } from "./Info";
import { signInEnding } from "./signIn";
import { MONO, Panel } from "./Panel";

export function ConnectedShops({
  shop,
  connections,
  connectionsError,
  info,
  locked,
  currencyButton,
  onChangeCurrency,
}: {
  shop: ShopSettings | null;
  connections: ShopConnections | null;
  connectionsError: string | null;
  info: InfoState;
  locked: boolean;
  currencyButton: Ref<HTMLButtonElement>;
  onChangeCurrency: () => void;
}) {
  const currencyName =
    shop?.supported_currencies.find((c) => c.code === shop.currency)?.name ?? null;
  return (
    <Panel
      id="sp-conn"
      title="Connected shops"
      lede="Listings are created in Printify and published to Etsy. Both shops come from the accounts you signed in with, so they can't be changed here."
    >
      {connectionsError !== null && (
        <p className="text-[12.5px] text-danger" role="alert">
          {connectionsError}
        </p>
      )}
      {connections && <SignInWarning etsy={connections.etsy} />}
      <div className="rounded-md border border-divider bg-bg">
        <Row
          testId="connection-etsy"
          icon={<StorefrontIcon size={18} />}
          label="Etsy shop"
          field="etsyShop"
          info={info}
          row={connections?.etsy ?? null}
          connected={etsySubLine}
          missing="Sign in, then configure this workspace."
        />
        <Row
          testId="connection-printify"
          icon={<PrinterIcon size={18} />}
          label="Printify shop"
          field="printifyShop"
          info={info}
          row={connections?.printify ?? null}
          connected={(row) =>
            row.sales_channel === "etsy" ? (
              <>
                <LinkSimpleIcon size={12} weight="bold" /> Connected to Etsy
              </>
            ) : (
              "Not connected to a sales channel"
            )
          }
          missing="Connect, then configure this workspace."
        />
      </div>

      <div className="mt-6">
        <h3 className="m-0 mb-2 flex items-center gap-2 text-[17px] text-danger-700">
          <WarningOctagonIcon size={18} weight="bold" /> Danger zone
        </h3>
        <div className="rounded-md border border-[color-mix(in_srgb,var(--color-danger)_55%,transparent)] bg-bg">
          <div className="grid grid-cols-[minmax(0,1fr)_190px] items-center gap-4 px-4 py-[13px] phone:grid-cols-[minmax(0,1fr)] phone:gap-3">
            <div>
              <p className="m-0 mb-[2px] flex items-center gap-[6px] text-[14px] font-bold">
                <CurrencyCircleDollarIcon size={16} /> Currency:{" "}
                {currencyLabel(shop?.currency, currencyName)}
                <Info field="currency" info={info} />
              </p>
              <p className="m-0 text-[13px] leading-[1.45] text-ink-66">
                Every price in this workspace is written in this currency. Changing it converts
                nothing: saved prices keep their currency, and listings already on Etsy keep theirs.
              </p>
            </div>
            <button
              ref={currencyButton}
              type="button"
              className="btn w-full [justify-self:end] text-danger-700 [background:var(--color-bg)] [border:1px_solid_color-mix(in_srgb,var(--color-danger)_50%,transparent)] enabled:hover:text-bg enabled:hover:[background:var(--color-danger)]"
              disabled={!shop || locked}
              onClick={onChangeCurrency}
            >
              Change currency…
            </button>
          </div>
        </div>
      </div>
    </Panel>
  );
}

function etsySubLine(row: ConnectionRow): string | null {
  if (signInEnding(row)) return `Sign-in ends ${day(row.sign_in_ends_at)}`;
  return row.signed_in_user_id !== null ? `Signed in as Etsy user #${row.signed_in_user_id}` : null;
}

function daysLeft(days: number): string {
  if (days === 0) return "today";
  return days === 1 ? "in 1 day" : `in ${days} days`;
}

function day(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric" });
}

function SignInWarning({ etsy }: { etsy: ConnectionRow }) {
  if (!signInEnding(etsy)) return null;
  return (
    <div className="adm-warn" role="alert">
      <WarningIcon size={16} weight="fill" aria-hidden="true" />
      <span>
        Your Etsy sign-in ends on {day(etsy.sign_in_ends_at)},{" "}
        {daysLeft(etsy.sign_in_ending_in_days)}. Orders stop syncing after that. Sign in again on
        the computer with <code>etsy-listings auth</code>.
      </span>
    </div>
  );
}

function Row({
  testId,
  icon,
  label,
  field,
  info,
  row,
  connected,
  missing,
}: {
  testId: string;
  icon: ReactNode;
  label: string;
  field: string;
  info: InfoState;
  row: ConnectionRow | null;
  connected: (row: ConnectionRow) => ReactNode;
  missing: string;
}) {
  return (
    <div
      className="relative grid grid-cols-[22px_150px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-[11px] text-[14px] not-first:border-t not-first:border-t-divider phone:grid-cols-[22px_minmax(0,1fr)_auto] phone:gap-y-1 phone:px-3"
      data-testid={testId}
    >
      {icon}
      <span className="flex items-center gap-[4px] font-semibold">
        {label} <Info field={field} info={info} />
      </span>
      <span className="phone:col-[2/-1] phone:row-2 phone:min-w-0 phone:[overflow-wrap:anywhere]">
        <RowValue row={row} connected={connected} missing={missing} />
      </span>
      <span className="inline-flex items-center gap-[4px] rounded-pill bg-surface px-[8px] py-[2px] text-[12px] font-semibold text-ink-62">
        <LockSimpleIcon size={12} /> Read-only
      </span>
    </div>
  );
}

function currencyLabel(currency: string | undefined, name: string | undefined | null): string {
  if (currency === undefined) return "…";
  return name ? `${currency} · ${name}` : currency;
}

function notConnectedHint(commands: string[], missing: string): string {
  if (!commands.includes("etsy-listings setup")) return "Sign in again to use this shop.";
  return commands.length > 1 ? missing : "Configure this workspace.";
}

function RowValue({
  row,
  connected,
  missing,
}: {
  row: ConnectionRow | null;
  connected: (row: ConnectionRow) => ReactNode;
  missing: string;
}) {
  if (row === null) return <span className="text-ink-62">Checking…</span>;
  if (row.state === "not_connected")
    return (
      <>
        <strong className="font-semibold">Not connected</strong>
        <span className="mt-[2px] block items-center gap-[4px] text-[12.5px] leading-[1.7] text-ink-60">
          {notConnectedHint(row.commands, missing)}
          {row.commands.map((command) => (
            <code key={command} className="block text-[11px] whitespace-nowrap">
              {command}
            </code>
          ))}
        </span>
      </>
    );
  return (
    <>
      <strong className="font-semibold">{row.shop_name ?? "Unnamed shop"}</strong>{" "}
      {row.shop_id !== null && <span className={`${MONO} text-ink-62`}>#{row.shop_id}</span>}
      {row.state === "lookup_failed" ? (
        <span className="mt-[2px] flex items-center gap-[4px] text-[12px] text-danger-700">
          <WarningIcon size={12} weight="bold" /> {row.problem}
        </span>
      ) : (
        <span className="mt-[2px] flex items-center gap-[4px] text-[12.5px] text-ink-60">
          {connected(row)}
        </span>
      )}
    </>
  );
}
