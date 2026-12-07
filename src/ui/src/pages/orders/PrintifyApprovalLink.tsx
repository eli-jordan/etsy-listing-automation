import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { PRINTIFY_ORDERS_URL } from "./links";

export function PrintifyApprovalLink({
  url,
  phone,
  label = "Approve in Printify",
}: {
  url: string | null | undefined;
  phone: boolean;
  label?: string;
}) {
  const web = url ?? PRINTIFY_ORDERS_URL;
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
