import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { PRINTIFY_ORDERS_URL } from "./links";

export function PrintifyApprovalLink({
  url,
  receipt,
  phone,
  label = "Approve in Printify",
}: {
  url: string | null | undefined;
  receipt: number;
  phone: boolean;
  label?: string;
}) {
  const web = url ?? PRINTIFY_ORDERS_URL;
  const ios = phone && /\b(?:iPhone|iPad|iPod)\b/.test(navigator.userAgent);
  if (ios) {
    const query = new URLSearchParams({
      name: "OpenPrintifyOrder",
      input: "text",
      text: String(receipt),
    });
    return (
      <>
        <a className="btn btn-primary" href={`shortcuts://run-shortcut?${query}`}>
          <ArrowSquareOutIcon aria-hidden="true" /> {label}
        </a>
        <a className="btn btn-secondary" href={web} target="_blank" rel="noreferrer">
          Open in browser
        </a>
      </>
    );
  }
  const android =
    phone && /\bAndroid\b/.test(navigator.userAgent) && web.startsWith("https://printify.com/");
  // Chrome follows the browser fallback if no installed Printify activity handles the order URL.
  const href = android
    ? `intent://${web.slice("https://".length)}#Intent;scheme=https;package=com.printify.printify;S.browser_fallback_url=${encodeURIComponent(web)};end`
    : web;
  return (
    <a
      className="btn btn-primary"
      href={href}
      target={android ? undefined : "_blank"}
      rel="noreferrer"
    >
      <ArrowSquareOutIcon aria-hidden="true" /> {label}
    </a>
  );
}
