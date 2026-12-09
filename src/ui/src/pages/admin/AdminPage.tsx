import { ArchiveIcon } from "@phosphor-icons/react/dist/csr/Archive";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { SlidersHorizontalIcon } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { type MouseEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { getShopConnections } from "../../api/shop";
import { errorMessage } from "../../errors";
import { useBackupStatus } from "../../shell/backupStatus";
import { useData } from "../../shell/query";
import type { BackupPage } from "./backup/BackupSection";
import { ConnectedShops } from "./ConnectedShops";
import { CurrencyDialog } from "./CurrencyDialog";
import type { InfoState } from "./Info";
import { ListingDefaults } from "./ListingDefaults";
import { SettingsPanel } from "./SettingsPanel";
import {
  address,
  BACKUP_PAGES,
  isSettings,
  type Section,
  SECTION_LABELS,
  SECTIONS,
} from "./adminSections";
import { PhoneSections } from "./PhoneSections";
import { signInWarns } from "./signIn";
import { usePager } from "../../phone/usePager";
import { useIsPhone } from "../../phone/usePhone";
import { useShopLookups } from "./useShopLookups";
import { type SaveStatus, useShopSettings } from "./useShopSettings";
import "./admin.css";

export function AdminPage() {
  const [params, setParams] = useSearchParams();
  const named = params.get("section") as Section | null;
  const section: Section = named && SECTIONS.includes(named) ? named : "connected";
  const backupPage: BackupPage = params.get("page") === "setup" ? "setup" : "status";
  const pick = (next: Section, page?: BackupPage) =>
    setParams(new URLSearchParams(address(next, page)));
  const [openInfo, setOpenInfo] = useState<string | null>(null);
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const shops = useData({ queryKey: ["shop-connections"], queryFn: getShopConnections });
  const connections = shops.data ?? null;
  const connectionsError = shops.error
    ? errorMessage(shops.error, "could not read the shops")
    : null;
  const currencyButton = useRef<HTMLButtonElement>(null);
  const settings = useShopSettings();
  const lookups = useShopLookups();
  const isPhone = useIsPhone();
  const content = useRef<HTMLDivElement>(null);
  usePager(content, {
    items: SECTIONS,
    current: section,
    onPick: (next) => {
      pick(next);
      window.scrollTo({ top: 0 });
    },
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenInfo(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const info: InfoState = {
    open: openInfo,
    toggle: (field) => setOpenInfo((current) => (current === field ? null : field)),
  };

  const onRootClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    if (!target.closest(".s-info-btn") && !target.closest(".s-info")) setOpenInfo(null);
  };

  const closeCurrency = useCallback(() => setCurrencyOpen(false), [setCurrencyOpen]);
  const currencyWasOpen = useRef(false);
  useEffect(() => {
    if (currencyWasOpen.current && !currencyOpen) currencyButton.current?.focus();
    currencyWasOpen.current = currencyOpen;
  }, [currencyOpen]);

  const { shop, save } = settings;
  const changeCurrency = async (code: string) => {
    const outcome = await save({ currency: code }, { retain: false });
    if (outcome?.kind === "refused") return outcome.fieldErrors.currency ?? outcome.message;
    if (outcome?.kind === "saved" || outcome?.kind === "stale") closeCurrency();
    return null;
  };

  return (
    <div className="adm-page" onClick={onRootClick}>
      <div className="page-head">
        <h1 className="page-head__title">Admin</h1>
        <span className="page-head__meta">Changes save when you leave a field</span>
        <div className="page-head__actions">
          {!isSettings(section) && !isPhone && (
            <SaveIndicator status={settings.status} onRetry={() => void settings.retry()} />
          )}
        </div>
      </div>
      {!isSettings(section) && settings.status.kind === "conflict" && (
        <div className="adm-warn mb-4" role="alert">
          <WarningIcon size={18} />
          <span>
            shop.yaml changed on disk since this page loaded it. Nothing was overwritten. Reload it,
            then make your change again.
          </span>
          <button
            type="button"
            className="btn btn-secondary ml-auto"
            onClick={() => void settings.reload()}
          >
            Reload shop.yaml
          </button>
        </div>
      )}
      <div className="adm-body grid grid-cols-[200px_minmax(0,1fr)] [align-items:start] gap-8 phone:grid-cols-[minmax(0,1fr)] phone:gap-3">
        {isPhone ? (
          <PhoneSections
            section={section}
            backupPage={backupPage}
            signInWarns={signInWarns(connections)}
            onPick={pick}
          />
        ) : (
          <Nav section={section} backupPage={backupPage} onPick={pick} />
        )}
        <div ref={content}>
          {!isSettings(section) && settings.loadError !== null && (
            <div className="adm-warn" role="alert">
              <WarningIcon size={18} />
              <span>{settings.loadError}</span>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void settings.reload()}
              >
                Check file again
              </button>
            </div>
          )}
          <div hidden={section !== "connected"}>
            <ConnectedShops
              shop={shop}
              connections={connections}
              connectionsError={connectionsError}
              info={info}
              locked={settings.locked}
              currencyButton={currencyButton}
              onChangeCurrency={() => setCurrencyOpen(true)}
            />
          </div>
          <div hidden={section !== "defaults"}>
            {shop && (
              <ListingDefaults
                key={settings.loadedVersion}
                shop={shop}
                pending={settings.pending}
                save={save}
                discard={settings.discard}
                refusal={settings.refusal}
                fieldErrors={settings.fieldErrors}
                locked={settings.locked}
                lookups={lookups}
                info={info}
              />
            )}
          </div>
          <div hidden={!isSettings(section)}>
            <SettingsPanel
              section={isSettings(section) ? section : "ai"}
              backupPage={backupPage}
              onBackupPage={(page) => pick("backup", page)}
            />
          </div>
        </div>
      </div>
      {isPhone && !isSettings(section) && (
        <PhoneSaveToast
          status={settings.status}
          onRetry={() => void settings.retry()}
          onReload={() => void settings.reload()}
        />
      )}
      {currencyOpen && shop && (
        <CurrencyDialog
          current={shop.currency}
          currencies={shop.supported_currencies}
          etsyShopCurrency={connections?.etsy.shop_currency ?? null}
          onCancel={closeCurrency}
          onConfirm={changeCurrency}
        />
      )}
    </div>
  );
}

function SaveIndicator({ status, onRetry }: { status: SaveStatus; onRetry: () => void }) {
  if (status.kind === "saving")
    return (
      <span className="adm-save adm-save--saving" role="status">
        <CircleNotchIcon size={14} className="adm-spin" /> Saving…
      </span>
    );
  if (status.kind === "saved")
    return (
      <span className="adm-save adm-save--ok" role="status">
        <CheckCircleIcon size={14} /> Saved
      </span>
    );
  if (status.kind === "error")
    return (
      <>
        <span className="adm-save adm-save--error" role="status">
          <WarningIcon size={14} /> {status.message}
        </span>
        <button type="button" className="btn btn-secondary" onClick={onRetry}>
          Retry save
        </button>
      </>
    );
  return <span role="status" />;
}

const SAVED_TOAST_MS = 2500;

function PhoneSaveToast({
  status,
  onRetry,
  onReload,
}: {
  status: SaveStatus;
  onRetry: () => void;
  onReload: () => void;
}) {
  const [settledSaved, setSettledSaved] = useState<SaveStatus | null>(null);
  useEffect(() => {
    if (status.kind !== "saved") return;
    const timer = window.setTimeout(() => setSettledSaved(status), SAVED_TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [status]);
  const quiet = status.kind === "idle" || settledSaved === status;
  let body: ReactNode = <SaveIndicator status={status} onRetry={onRetry} />;
  if (quiet) body = <span role="status" />;
  else if (status.kind === "conflict")
    body = (
      <>
        <span className="adm-save adm-save--error" role="status">
          <WarningIcon size={14} /> shop.yaml changed on disk. Nothing was overwritten.
        </span>
        <button type="button" className="btn btn-secondary" onClick={onReload}>
          Reload shop.yaml
        </button>
      </>
    );
  return (
    <div className={quiet ? "adm-save-toast adm-save-toast--quiet" : "adm-save-toast"}>{body}</div>
  );
}

const sectionItem = (active: boolean) =>
  `flex items-center gap-2 rounded-md px-2 py-[8px] text-[14px] font-semibold no-underline focus-visible:[outline:2px_solid_var(--color-accent)] focus-visible:outline-offset-1 ${active ? "bg-accent-100 text-accent-800" : "text-ink-75 hover:bg-ink-6"}`;
const sectionHint = (active: boolean) =>
  `text-[12px] font-medium ${active ? "text-accent-700" : "text-ink-55"}`;
const SUBNAV = "flex flex-col gap-[1px] border-l-2 border-l-divider pl-[10px]";
const subnavItem = (active: boolean) =>
  `rounded-sm px-[8px] py-[6px] text-[13.5px] font-semibold no-underline ${active ? "bg-accent-100 text-accent-700" : "text-ink-68 hover:bg-ink-5"}`;

const SHOP_SECTIONS = SECTIONS.filter((id) => !isSettings(id));
/** Backup has its own entry below these. */
const SETTINGS_SECTIONS = SECTIONS.filter((id) => isSettings(id) && id !== "backup");

function Nav({
  section,
  backupPage,
  onPick,
}: {
  section: Section;
  backupPage: BackupPage;
  onPick: (s: Section, page?: BackupPage) => void;
}) {
  const { view } = useBackupStatus();
  const on = view.state === "on";
  const warn = view.banner !== null;
  const inBackup = section === "backup";
  return (
    <nav
      className="adm-sections sticky top-6 flex flex-col gap-[2px] phone:static"
      aria-label="Admin sections"
    >
      <a
        href={address("connected")}
        className={sectionItem(!isSettings(section))}
        onClick={(e) => {
          e.preventDefault();
          onPick("connected");
        }}
      >
        <span className="inline-flex">
          <StorefrontIcon size={18} />
        </span>
        <span className="flex flex-col gap-[1px]">
          <span>Shop</span>
          <span className={sectionHint(!isSettings(section))}>shop.yaml</span>
        </span>
      </a>
      <SubNav
        items={SHOP_SECTIONS}
        section={section}
        afterActive={!isSettings(section)}
        onPick={onPick}
      />
      <a
        href={address("ai")}
        className={sectionItem(isSettings(section))}
        onClick={(event) => {
          event.preventDefault();
          onPick("ai");
        }}
      >
        <span className="inline-flex">
          <SlidersHorizontalIcon size={18} />
        </span>
        <span className="flex flex-col gap-[1px]">
          <span>Settings</span>
          <span className={sectionHint(isSettings(section))}>settings.yaml</span>
        </span>
      </a>
      <SubNav
        items={SETTINGS_SECTIONS}
        section={section}
        afterActive={isSettings(section)}
        onPick={onPick}
      >
        <a
          href={address("backup")}
          className={`${subnavItem(inBackup && !on)} flex items-center gap-[6px]`}
          aria-current={inBackup && !on ? "page" : undefined}
          onClick={(event) => {
            event.preventDefault();
            onPick("backup");
          }}
        >
          <ArchiveIcon size={15} /> Backup
          {!on && <span className="text-[12px] font-medium text-ink-55">off</span>}
          {warn && (
            <span
              className="ml-auto inline-flex text-warning-ink"
              role="img"
              aria-label="Needs attention"
            >
              <WarningIcon size={15} weight="fill" />
            </span>
          )}
        </a>
        {on && (
          <div className={`${SUBNAV} mt-[2px] mb-[4px] ml-[14px]`}>
            {BACKUP_PAGES.map(([page, label]) => {
              const current = inBackup && backupPage === page;
              return (
                <a
                  key={page}
                  href={address("backup", page)}
                  className={subnavItem(current)}
                  aria-current={current ? "page" : undefined}
                  onClick={(event) => {
                    event.preventDefault();
                    onPick("backup", page);
                  }}
                >
                  {label}
                </a>
              );
            })}
          </div>
        )}
      </SubNav>
    </nav>
  );
}

function SubNav({
  items,
  section,
  afterActive,
  onPick,
  children,
}: {
  items: readonly Section[];
  section: Section;
  afterActive: boolean;
  onPick: (s: Section) => void;
  children?: ReactNode;
}) {
  return (
    <div className={`${SUBNAV} mr-0 mb-[6px] ml-[26px] ${afterActive ? "mt-[4px]" : "mt-[2px]"}`}>
      {items.map((id) => (
        <a
          key={id}
          href={address(id)}
          className={subnavItem(id === section)}
          aria-current={id === section ? "page" : undefined}
          onClick={(e) => {
            e.preventDefault();
            onPick(id);
          }}
        >
          {SECTION_LABELS[id]}
        </a>
      ))}
      {children}
    </div>
  );
}
