import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { useEffect, useRef, useState } from "react";
import type { ShopSettings } from "../../api/shop";
import { AlarmDialog, DIALOG_BODY, DIALOG_BUTTON, DIALOG_FACTS, DIALOG_FOOT } from "./AlarmDialog";
import { SELECT } from "./Panel";
import type { SubmitFailure } from "./backup/backupText";
import { errorMessage } from "../../errors";

export function CurrencyDialog({
  current,
  currencies,
  etsyShopCurrency,
  onCancel,
  onConfirm,
}: {
  current: string;
  currencies: ShopSettings["supported_currencies"];
  etsyShopCurrency: string | null;
  onCancel: () => void;
  onConfirm: (code: string) => Promise<SubmitFailure>;
}) {
  const offered = currencies.filter((c) => c.code !== current);
  const [next, setNext] = useState(offered[0]?.code ?? current);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const select = useRef<HTMLSelectElement>(null);

  useEffect(() => select.current?.focus(), []);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    const failure = await onConfirm(next).catch((reason: unknown) =>
      errorMessage(reason, "could not save shop.yaml"),
    );
    if (failure !== null) {
      setError(failure);
      setBusy(false);
    }
  };

  return (
    <AlarmDialog
      titleId="sp-cur-title"
      title="Changing currency converts nothing"
      lede="Read this before you change it. It can't be undone automatically."
      onCancel={onCancel}
    >
      <div className={DIALOG_BODY}>
        <ul className={DIALOG_FACTS}>
          <li>
            <strong>No conversion.</strong> Prices saved in listing files keep the currency written
            beside them. Re-price them in {next} yourself; a listing still priced in {current} may
            not deploy until you do.
          </li>
          <li>
            <strong>Existing listings stay as they are.</strong> Listings already on Etsy keep their
            prices, and Etsy's own shop currency does not change.
          </li>
          {etsyShopCurrency !== null && next !== etsyShopCurrency && (
            <li>
              <strong>Your Etsy shop sells in {etsyShopCurrency}.</strong> A different currency here
              no longer matches it.
            </li>
          )}
        </ul>
        <label className="mb-[4px] block font-semibold" htmlFor="sp-cur">
          New currency
        </label>
        <select
          ref={select}
          id="sp-cur"
          className={SELECT}
          value={next}
          onChange={(e) => setNext(e.target.value)}
        >
          {offered.map((c) => (
            <option key={c.code} value={c.code}>
              {c.code} · {c.name}
            </option>
          ))}
        </select>
        <label className="relative mt-4 flex cursor-pointer items-center gap-[8px] font-semibold">
          <input
            className="peer absolute m-0 h-[16px] w-[16px] opacity-0"
            type="checkbox"
            checked={ack}
            onChange={(e) => setAck(e.target.checked)}
          />
          <span
            className={`inline-grid h-[16px] w-[16px] flex-none place-items-center rounded-[3px] border-[1.5px] peer-focus-visible:[outline:2px_solid_var(--color-accent)] ${ack ? "border-danger bg-danger text-[#fff]" : "border-neutral-600 bg-bg"}`}
            aria-hidden="true"
          >
            {ack && <CheckIcon size={12} weight="bold" />}
          </span>
          I understand prices won't be converted
        </label>
        {error !== null && (
          <p className="text-[12.5px] text-danger" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className={DIALOG_FOOT}>
        <button type="button" className={`btn btn-ghost ${DIALOG_BUTTON}`} onClick={onCancel}>
          Keep {current}
        </button>
        <button
          type="button"
          className={`btn btn-danger ${DIALOG_BUTTON}`}
          disabled={!ack || busy}
          onClick={() => void confirm()}
        >
          Change to {next}
        </button>
      </div>
    </AlarmDialog>
  );
}
