import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";

/** The one spinner: the accent notch turning (`.spinner` in index.css). It is decorative, so say
 * what is happening in the text beside it. */
export function Spinner({ size = 14, className = "" }: { size?: number; className?: string }) {
  return (
    <CircleNotchIcon
      size={size}
      weight="bold"
      className={className === "" ? "spinner" : `spinner ${className}`}
      aria-hidden="true"
    />
  );
}
