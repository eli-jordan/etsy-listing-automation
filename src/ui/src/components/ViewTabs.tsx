export type View = "calibrate" | "preview";

export function ViewTabs({ value, onChange }: { value: View; onChange: (view: View) => void }) {
  return (
    <div className="seg phone:flex phone:flex-[1_1_100%]" role="tablist" aria-label="View">
      {(["calibrate", "preview"] as const).map((view) => (
        <button
          key={view}
          type="button"
          role="tab"
          aria-selected={value === view}
          className={`seg-opt phone:min-h-[44px] phone:flex-1 phone:text-base ${value === view ? "seg-opt--on" : ""}`}
          onClick={() => onChange(view)}
        >
          {view === "calibrate" ? "Calibrate" : "Preview"}
        </button>
      ))}
    </div>
  );
}
