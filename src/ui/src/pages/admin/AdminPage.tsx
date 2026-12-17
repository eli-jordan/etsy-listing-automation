import { PageHead } from "../../components/ui/PageHead";
import { ArchiveIcon } from "@phosphor-icons/react/dist/csr/Archive";
import { SlidersHorizontalIcon } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { type MouseEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  getShop,
  getShopConnections,
  saveShop,
  type ShopChanges,
  type ShopSettings,
} from "../../api/shop";
import { type SettingsFile, useSettingsFile } from "../../hooks/useSettingsFile";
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
import { type SaveStatus, SaveState } from "../../components/ui/SaveState";
import { Alert } from "../../components/ui/Alert";
import { usePageUsable } from "../../telemetry/usable";

const SHOP_FILE = {
  key: ["admin-shop"],
  // Resolved at call time, so a reload reads whatever `getShop` is then.
  load: () => getShop(),
  send: (revision: string, changes: ShopChanges) =>
    saveShop(revision, changes).then((outcome) =>
      outcome.kind === "saved" ? { kind: "saved" as const, file: outcome.shop } : outcome,
    ),
  readFailed: "could not read shop.yaml",
  saveFailed: "could not save shop.yaml",
  adoptSaved: true,
} satisfies SettingsFile<ShopSettings, ShopChanges>;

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
  const settings = useSettingsFile(SHOP_FILE);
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

  const { file: shop, save } = settings;
  usePageUsable(
    !isSettings(section) && shop !== null && (section !== "connected" || connections !== null),
  );
  const changeCurrency = async (code: string) => {
    const outcome = await save({ currency: code }, { retain: false });
    if (outcome?.kind === "refused") return outcome.fieldErrors.currency ?? outcome.message;
    if (outcome?.kind === "saved" || outcome?.kind === "stale") closeCurrency();
    return null;
  };

  return (
    <div className="adm-page phone:[&_.page-head]:mb-2" onClick={onRootClick}>
      <PageHead
        title="Admin"
        meta="Changes save when you leave a field"
        actions={
          !isSettings(section) &&
          !isPhone && <SaveState status={settings.status} onRetry={() => void settings.retry()} />
        }
      />
      {!isSettings(section) && settings.status.kind === "conflict" && (
        <Alert tone="warn" className="mb-4">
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
        </Alert>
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
            <Alert tone="warn">
              <span>{settings.loadError}</span>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void settings.reload()}
              >
                Check file again
              </button>
            </Alert>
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
              shown={isSettings(section)}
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
  let body: ReactNode = <SaveState status={status} onRetry={onRetry} />;
  if (quiet) body = <span role="status" />;
  else if (status.kind === "conflict")
    body = (
      <>
        <SaveState
          status={{ kind: "error", message: "shop.yaml changed on disk. Nothing was overwritten." }}
        />
        <button type="button" className="btn btn-secondary" onClick={onReload}>
          Reload shop.yaml
        </button>
      </>
    );
  return (
    <div
      className={`adm-save-toast fixed rounded-md right-3 bottom-[calc(var(--phone-tabbar-h)+var(--space-3))] left-3 z-40 flex items-center gap-3 [&_.adm-save]:flex-1 [&_.adm-save]:min-w-0 [&_.adm-save]:text-md [&_.adm-save]:whitespace-normal [&_.btn]:flex-none [&_.btn]:min-h-[44px] phone-landscape:left-[calc(var(--phone-rail-w)+var(--space-3))] phone-landscape:right-[max(var(--space-3),env(safe-area-inset-right,0px))] phone-landscape:max-w-[600px] ${quiet ? "min-h-0 p-0 [border:0] [background:none] [box-shadow:none] pointer-events-none" : "min-h-[48px] p-[var(--space-2)_var(--space-2)_var(--space-2)_var(--space-4)] border border-divider bg-surface [box-shadow:0_8px_24px_rgb(40_30_20/0.18)]"}`}
    >
      {body}
    </div>
  );
}

const sectionItem = (active: boolean) =>
  `flex items-center gap-2 rounded-md px-2 py-[8px] text-md font-semibold no-underline focus-visible:[outline:2px_solid_var(--color-accent)] focus-visible:outline-offset-1 ${active ? "bg-accent-100 text-accent-800" : "text-ink-muted hover:bg-ink-6"}`;
const sectionHint = (active: boolean) =>
  `text-sm font-medium ${active ? "text-accent-700" : "text-ink-soft"}`;
const SUBNAV = "flex flex-col gap-[1px] border-l-2 border-l-divider pl-[10px]";
const subnavItem = (active: boolean) =>
  `rounded-sm px-[8px] py-[6px] text-md font-semibold no-underline ${active ? "bg-accent-100 text-accent-700" : "text-ink-muted hover:bg-ink-5"}`;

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
          {!on && <span className="text-sm font-medium text-ink-soft">off</span>}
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
