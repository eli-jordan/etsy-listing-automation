import type Konva from "konva";
import { useLayoutEffect, useRef, useState } from "react";
import { useModal } from "../../hooks/useModal";
import { ErrorText } from "../../components/ui/ErrorText";
import { numberOf } from "../core/model";
import type { Element } from "../core/types";

export function InlineText({
  target,
  element,
  initial,
  onDone,
}: {
  target: () => Konva.Node | undefined;
  element: Element;
  initial: string;
  onDone: (value: string) => string | undefined;
}) {
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const ended = useRef(false);
  const [error, setError] = useState("");
  const done = () => {
    if (ended.current) return;
    const failure = onDone(input.current?.value ?? initial);
    if (failure) {
      setError(failure);
      input.current?.focus();
    } else ended.current = true;
  };
  useModal(box, done);
  const fit = () => {
    const textarea = input.current;
    if (!textarea) return;
    textarea.style.height = "0px";
    textarea.style.height = `${textarea.scrollHeight}px`;
  };
  useLayoutEffect(() => {
    const node = target();
    if (!node || !box.current) return;
    const transform = node.getAbsoluteTransform();
    const at = transform.point({ x: node.offsetX(), y: node.offsetY() });
    const absolute = transform.decompose();
    Object.assign(box.current.style, {
      visibility: "visible",
      position: "absolute",
      left: `${at.x}px`,
      top: `${at.y}px`,
      width: `${Math.max(40, (node.width() || numberOf(element, "width")) * absolute.scaleX)}px`,
      transform: `translate(-50%, -50%) rotate(${absolute.rotation}deg)`,
      fontFamily: `'${String(element.fontFamily)}', sans-serif`,
      fontWeight: Number(element.fontWeight) >= 600 ? 700 : 400,
      fontSize: `${numberOf(element, "fontSize") * absolute.scaleX}px`,
      lineHeight: String(numberOf(element, "lineHeight", 1.15)),
      letterSpacing: `${numberOf(element, "letterSpacing") * absolute.scaleX}px`,
      textAlign: String(element.align),
      color: String(element.fill),
    });
    fit();
  }, [target, element]);
  useLayoutEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  useLayoutEffect(fit);
  useLayoutEffect(() => {
    const away = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) done();
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  });
  return (
    <div ref={box} style={{ visibility: "hidden" }}>
      <textarea
        ref={input}
        aria-label="Canvas text"
        defaultValue={initial}
        spellCheck={false}
        className="m-0 block w-full resize-none overflow-hidden border-0 bg-transparent p-0 outline-1 outline-accent [font:inherit] [color:inherit] [text-align:inherit]"
        onInput={fit}
        onBlur={done}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            done();
          }
        }}
      />
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}
