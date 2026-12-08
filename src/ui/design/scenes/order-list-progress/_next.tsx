// The list's inline Next card (the app's NextCell, condensed `fu-mini`), mocked per fixture row.
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { SmileyIcon } from "@phosphor-icons/react/dist/csr/Smiley";
import { SmileySadIcon } from "@phosphor-icons/react/dist/csr/SmileySad";
import type { ReactNode } from "react";
import type { ProgressRow } from "./_fixtures";

function Mini({ title, body, quote = false, children }: { title: string; body?: string; quote?: boolean; children?: ReactNode }) {
  return (
    <span className="fu-mini">
      <span className="fu-mini__title">{title}</span>
      {body && <span className={quote ? "fu-mini__body fu-mini__body--quote" : "fu-mini__body"}>{body}</span>}
      {children && <span className="fu-mini__actions">{children}</span>}
    </span>
  );
}

function SendActions() {
  return (
    <>
      <button type="button" className="btn btn-primary btn-sm">
        <PaperPlaneTiltIcon aria-hidden="true" />
        Send on Etsy
      </button>
      <button type="button" className="btn btn-secondary btn-sm">
        <CopyIcon aria-hidden="true" />
        Copy
      </button>
      <button type="button" className="btn btn-ghost btn-sm">
        Mark as sent
      </button>
    </>
  );
}

export function NextMini({ row }: { row: ProgressRow }) {
  switch (row.receipt) {
    case 4238047463:
      return (
        <Mini title="Send Meagan the shipped note" body="Hi Meagan! Your Accountant Christmas Shirt is on its way with UPS…">
          <SendActions />
        </Mini>
      );
    case 4270998812:
      return (
        <Mini title="Send Luis the shipped note" body="Hi Luis! Your custom Metal Pet Portrait Tee shipped today with USPS…">
          <SendActions />
        </Mini>
      );
    case 4271000002:
      return (
        <Mini title="Check in with Priya" body="Hi Priya, your shirt arrived yesterday - how does it fit?…">
          <SendActions />
        </Mini>
      );
    case 4271093384:
      return (
        <Mini title="Pick a proof" body="Three designs ready for Hannah's French bulldog.">
          <button type="button" className="btn btn-primary btn-sm">Pick a proof</button>
        </Mini>
      );
    case 4271000004:
      return (
        <Mini title="Is Ana happy?" body={row.next} quote>
          <button type="button" className="btn btn-primary btn-sm">
            <SmileyIcon aria-hidden="true" />
            They're happy
          </button>
          <button type="button" className="btn btn-secondary btn-sm">
            <SmileySadIcon aria-hidden="true" />
            Not happy
          </button>
        </Mini>
      );
    case 4271000003:
      return (
        <Mini title={row.next}>
          <button type="button" className="btn btn-secondary btn-sm">Prepare review request</button>
        </Mini>
      );
    case 4271090551:
      return (
        <Mini title="Waiting for Chloe to approve" body="Proof sent Dec 4. A reminder goes out tomorrow.">
          <button type="button" className="btn btn-secondary btn-sm">Open on Etsy</button>
        </Mini>
      );
    case 4270990012:
      return (
        <Mini title="Printify is making the shirt" body="Ships by Dec 7.">
          <button type="button" className="btn btn-secondary btn-sm">Open in Printify</button>
        </Mini>
      );
    default:
      return <Mini title={row.next} />;
  }
}
