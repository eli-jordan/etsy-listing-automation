import type { InputHTMLAttributes } from "react";
import "./range.css";

export const SLIDER = "max-w-[520px] phone:max-w-none";
export const SLIDER_VALUE = "mb-2 block text-[14px]";
export const SLIDER_STRONG = "text-[22px]";
export const SLIDER_TICKS = "flex justify-between px-[3px] pt-[4px] text-[12px] text-ink-55";

/** A range input whose track fills to `fill` percent (range.css draws the track and thumb). */
export function Range({
  fill,
  ...input
}: { fill: number } & Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "style">) {
  return (
    <input
      {...input}
      type="range"
      className="range m-0 h-[24px] w-full cursor-pointer appearance-none [background:transparent] focus-visible:rounded-[4px] focus-visible:[outline:2px_solid_var(--color-accent)] focus-visible:outline-offset-4 phone:h-[36px]"
      style={{ ["--sp-fill" as string]: `${fill}%` }}
    />
  );
}
