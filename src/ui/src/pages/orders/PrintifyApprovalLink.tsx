import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { useIsPhone } from "../../phone/usePhone";
import { printifyOrderLink } from "./nextPress";

export function PrintifyApprovalLink({
  url,
  receipt,
  label = "Approve in Printify",
}: {
  url: string | null | undefined;
  receipt: number;
  label?: string;
}) {
  const { href, newTab, browser } = printifyOrderLink(url, receipt, useIsPhone());
  return (
    <>
      <a
        className="btn btn-primary"
        href={href}
        target={newTab ? "_blank" : undefined}
        rel="noreferrer"
      >
        <ArrowSquareOutIcon aria-hidden="true" /> {label}
      </a>
      {browser && (
        <a className="btn btn-secondary" href={browser} target="_blank" rel="noreferrer">
          Open in browser
        </a>
      )}
    </>
  );
}
