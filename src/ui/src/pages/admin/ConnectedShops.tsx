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
    <section className="b-panel" aria-labelledby="sp-conn">
      <div className="b-panel__head">
        <div>
          <h2 className="b-panel__title" id="sp-conn">
            Connected shops
          </h2>
          <p className="b-panel__lede">
            Listings are created in Printify and published to Etsy. Both shops come from the
            accounts you signed in with, so they can't be changed here.
          </p>
        </div>
      </div>
      {connectionsError !== null && (
        <p className="adm-error-text" role="alert">
          {connectionsError}
        </p>
      )}
      {connections && <SignInWarning etsy={connections.etsy} />}
      <div className="sa-table">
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

      <div className="sp-danger-zone">
        <h3 className="sa-danger__title">
          <WarningOctagonIcon size={18} weight="bold" /> Danger zone
        </h3>
        <div className="sa-danger">
          <div className="sa-danger__row">
            <div>
              <p className="sa-danger__name sp-danger-name">
                <CurrencyCircleDollarIcon size={16} /> Currency:{" "}
                {currencyLabel(shop?.currency, currencyName)}
                <Info field="currency" info={info} />
              </p>
              <p className="sa-danger__desc">
                Every price in this workspace is written in this currency. Changing it converts
                nothing: saved prices keep their currency, and listings already on Etsy keep theirs.
              </p>
            </div>
            <button
              ref={currencyButton}
              type="button"
              className="btn btn-danger-outline"
              disabled={!shop || locked}
              onClick={onChangeCurrency}
            >
              Change currency…
            </button>
          </div>
        </div>
      </div>
    </section>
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
    <div className="sa-row" data-testid={testId}>
      {icon}
      <span className="sa-row__label">
        {label} <Info field={field} info={info} />
      </span>
      <span className="sa-row__value">
        <RowValue row={row} connected={connected} missing={missing} />
      </span>
      <span className="sd-readonly">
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
  if (row === null) return <span className="s-muted">Checking…</span>;
  if (row.state === "not_connected")
    return (
      <>
        <strong>Not connected</strong>
        <span className="sd-sub sp-connect-command">
          {notConnectedHint(row.commands, missing)}
          {row.commands.map((command) => (
            <code key={command}>{command}</code>
          ))}
        </span>
      </>
    );
  return (
    <>
      <strong>{row.shop_name ?? "Unnamed shop"}</strong>{" "}
      {row.shop_id !== null && <span className="s-muted s-mono">#{row.shop_id}</span>}
      {row.state === "lookup_failed" ? (
        <span className="sd-sub sp-lookup-problem">
          <WarningIcon size={12} weight="bold" /> {row.problem}
        </span>
      ) : (
        <span className="sd-sub">{connected(row)}</span>
      )}
    </>
  );
}
