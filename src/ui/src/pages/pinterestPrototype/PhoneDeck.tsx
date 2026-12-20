// PROTOTYPE (throwaway): direction B on a phone. One pin at a time: swipe right or tap the
// check to approve, left or tap the cross to skip, tap the card for the edit sheet.
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { PageHead } from "../../components/ui/PageHead";
import { PhoneSheet } from "../../phone/PhoneSheet";
import { usePager } from "../../phone/usePager";
import { useSwipeDeck } from "../../phone/useSwipeDeck";
import {
  DayChips,
  EditText,
  PinFacts,
  PinImage,
  PinTools,
  ReasonTag,
  StripToggle,
  TypeTag,
  WeekDots,
} from "./pieces";
import { counts, longDay, proto, type ProtoPin, useProto } from "./store";

/** Where Back goes: the dashboard card and the push both say where they came from. */
export function useBackCrumb() {
  const from = (useLocation().state as { from?: string } | null)?.from;
  return from === "dashboard"
    ? { label: "Dashboard", to: "/" }
    : { label: "Pinterest", to: "/pinterest" };
}

function dotClass(i: number, shown: number, pick: number): string {
  if (i === shown) return "is-on";
  return i === pick ? "is-use" : "";
}

function Wordings({ pin }: { pin: ProtoPin }) {
  const [shown, setShown] = useState(pin.pick);
  const zone = useRef<HTMLDivElement>(null);
  const items = useMemo(() => pin.titles.map((_, i) => i), [pin.titles]);
  const { previous, next } = usePager(zone, { items, current: shown, onPick: setShown });
  const inUse = shown === pin.pick;
  return (
    <div>
      <p className="pp-label">
        Wording · {shown + 1} of {pin.titles.length}, swipe for others
      </p>
      <div ref={zone} className={inUse ? "pb-version is-on" : "pb-version"}>
        <span className="pb-version__n">{inUse ? "In use" : `Version ${shown + 1}`}</span>
        <span className="pb-version__title">{pin.titles[shown]}</span>
        <span className="pb-version__desc">{pin.descriptions[shown]}</span>
      </div>
      <div className="pb-version-nav">
        <button
          type="button"
          className="btn btn-icon"
          aria-label="Previous wording"
          disabled={previous === null}
          onClick={() => previous !== null && setShown(previous)}
        >
          <CaretLeftIcon aria-hidden="true" />
        </button>
        <span className="pb-version-dots" aria-hidden="true">
          {items.map((i) => (
            <span key={i} className={dotClass(i, shown, pin.pick)} />
          ))}
        </span>
        <button
          type="button"
          className="btn btn-icon"
          aria-label="Next wording"
          disabled={next === null}
          onClick={() => next !== null && setShown(next)}
        >
          <CaretRightIcon aria-hidden="true" />
        </button>
      </div>
      {!inUse && (
        <button
          type="button"
          className="btn btn-primary w-full"
          onClick={() => proto.pick(pin.id, shown)}
        >
          Use this wording
        </button>
      )}
    </div>
  );
}

function EditSheet({ pin, onClose }: { pin: ProtoPin; onClose: () => void }) {
  const [mode, setMode] = useState<"main" | "text" | "move">("main");
  return (
    <PhoneSheet title={`${longDay(pin.day)}'s pin`} onClose={onClose} className="pb-sheet">
      <div className="pb-sheet__body">
        <div className="pb-sheet__pin">
          <PinImage pin={pin} />
          <PinFacts pin={pin} compact />
        </div>
        {mode === "text" ? (
          <EditText key={`${pin.id}-${pin.pick}`} pin={pin} onDone={() => setMode("main")} />
        ) : (
          <Wordings key={pin.id} pin={pin} />
        )}
        <PinTools
          pin={pin}
          className="pb-tools"
          onEdit={() => setMode("text")}
          onMove={() => setMode(mode === "move" ? "main" : "move")}
        />
        {mode === "move" && <DayChips pin={pin} />}
        <StripToggle pin={pin} />
      </div>
    </PhoneSheet>
  );
}

export function PhoneDeck() {
  const { pins, phase } = useProto();
  const navigate = useNavigate();
  const back = useBackCrumb();
  const [editing, setEditing] = useState(false);
  const card = useRef<HTMLElement>(null);
  const pin = pins.find((p) => p.status === "pending");
  const c = counts(pins);
  const { fling } = useSwipeDeck(card, {
    enabled: !editing && pin !== undefined,
    onDecide: (decision) => {
      if (!pin) return;
      if (decision === "approve") proto.approve(pin.id);
      else proto.skip(pin.id);
    },
  });
  const done = phase === "week" || pin === undefined;
  useEffect(() => {
    if (done)
      navigate("/pinterest/done", {
        replace: true,
        state: { from: back.to === "/" ? "dashboard" : undefined },
      });
  }, [done, navigate, back.to]);
  if (!pin) return null;
  const at = pins.indexOf(pin);
  const next = pins.slice(at + 1).find((p) => p.status === "pending");

  return (
    <div className="pb-deck">
      <PageHead
        className="pp-headless"
        crumbs={[back]}
        title={<h1 className="sr-only">Review next week's pins</h1>}
      />
      <p className="pb-count">
        <b>
          {at + 1} of {pins.length}
        </b>
        <span className="pp-note">
          {longDay(pin.day)} {pin.date}, 8 pm ET
        </span>
      </p>
      <WeekDots pins={pins} current={pin.id} />
      <span className="pb-hint pb-hint--l" aria-hidden="true">
        SWIPE TO SKIP
      </span>
      <span className="pb-hint pb-hint--r" aria-hidden="true">
        SWIPE TO APPROVE
      </span>
      <div className="pb-stack">
        {next ? (
          <div className="pb-behind" aria-hidden="true">
            <PinImage pin={next} badge={false} />
          </div>
        ) : null}
        <article
          ref={card}
          className="pb-card"
          role="button"
          tabIndex={0}
          aria-label={`${longDay(pin.day)} pin, tap to edit`}
          onClick={() => setEditing(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter") setEditing(true);
            if (e.key === "ArrowRight") fling("approve");
            if (e.key === "ArrowLeft") fling("skip");
          }}
        >
          <span className="pb-stamp pb-stamp--ok" aria-hidden="true">
            Approve
          </span>
          <span className="pb-stamp pb-stamp--skip" aria-hidden="true">
            Skip
          </span>
          <PinImage pin={pin} />
          <div className="pb-card__body">
            <div className="pb-card__tags">
              <TypeTag type={pin.type} />
              <ReasonTag pin={pin} />
            </div>
            <p className="pb-card__title">{pin.titles[pin.pick]}</p>
            <p className="pb-card__meta">
              {pin.listing} · {pin.board}
            </p>
          </div>
        </article>
      </div>
      <div className="pb-round-row">
        <button type="button" className="pb-round pb-round--skip" onClick={() => fling("skip")}>
          <span className="pb-round__face">
            <XIcon weight="bold" aria-hidden="true" />
          </span>
          Skip
        </button>
        <button type="button" className="pb-round pb-round--edit" onClick={() => setEditing(true)}>
          <span className="pb-round__face">
            <PencilSimpleIcon aria-hidden="true" />
          </span>
          Edit
        </button>
        <button type="button" className="pb-round pb-round--ok" onClick={() => fling("approve")}>
          <span className="pb-round__face">
            <CheckIcon weight="bold" aria-hidden="true" />
          </span>
          Approve
        </button>
      </div>
      <button type="button" className="btn btn-ghost pb-all" onClick={() => proto.approveRest()}>
        Approve all {c.pending} left without looking
      </button>
      {editing && <EditSheet pin={pin} onClose={() => setEditing(false)} />}
    </div>
  );
}
