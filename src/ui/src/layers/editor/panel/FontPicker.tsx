import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { useEffect, useRef, useState } from "react";
import { fontCatalogue } from "../../../api/layerAssets";
import { EmptyState, LoadingLine } from "../../../components/ui/EmptyState";
import { ErrorText } from "../../../components/ui/ErrorText";
import { useData } from "../../../shell/query";
import { Picker } from "./Picker";
import { usePicker } from "./usePicker";
import type { ValueProps } from "./ValueField";
import { useFonts } from "../assets";

const FEATURED = [
  "Gochi Hand",
  "Caveat",
  "Permanent Marker",
  "Pacifico",
  "Shadows Into Light",
  "Amatic SC",
  "Lobster",
  "Bebas Neue",
  "Anton",
  "Oswald",
  "Archivo Black",
  "Montserrat",
  "Poppins",
  "Playfair Display",
  "DM Serif Display",
  "Abril Fatface",
  "Righteous",
  "Bungee",
  "Fredoka",
  "Kalam",
  "Patrick Hand",
  "Rubik",
];

export function FontPicker({ label, value, onChange }: ValueProps) {
  const { root, anchor, position, close, toggle } = usePicker(400);
  return (
    <span ref={root} className="block min-w-0">
      <button
        type="button"
        ref={anchor}
        className="input flex w-full items-center justify-between gap-2 text-left"
        aria-label={`${label}: ${String(value)}`}
        aria-haspopup="dialog"
        aria-expanded={position !== null}
        onClick={toggle}
      >
        <span className="truncate" style={{ fontFamily: `'${String(value)}', sans-serif` }}>
          {String(value)}
        </span>
        <CaretDownIcon aria-hidden="true" />
      </button>
      {position && (
        <Picker label="Choose font" style={position} onClose={close}>
          <FontList
            value={value}
            onChange={(family) => {
              onChange(family);
              close();
            }}
          />
        </Picker>
      )}
    </span>
  );
}

function FontList({ value, onChange }: Omit<ValueProps, "label">) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(60);
  const read = useData({
    queryKey: ["font-catalogue"],
    queryFn: fontCatalogue,
    staleTime: Infinity,
  });
  const all = read.data ?? [];
  const featured = FEATURED.flatMap((name) => all.find((f) => f.f === name) ?? []);
  const matches = all.filter((f) => !featured.includes(f));
  const filtered = query
    ? all.filter((f) => f.f.toLowerCase().includes(query.toLowerCase().trim()))
    : matches;
  return (
    <>
      <input
        type="search"
        className="input mb-2 w-full flex-none"
        aria-label="Search fonts"
        placeholder="Search Google fonts"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setLimit(60);
        }}
      />
      {read.isPending && <LoadingLine>Loading fonts…</LoadingLine>}
      {read.error && <ErrorText>{read.error.message}</ErrorText>}
      <div
        className="min-h-0 overflow-y-auto"
        onScroll={(e) => {
          const t = e.currentTarget;
          if (t.scrollTop + t.clientHeight > t.scrollHeight - 200) setLimit((n) => n + 60);
        }}
      >
        {!query && featured.length > 0 && (
          <>
            <p className="eyebrow py-2">Featured</p>
            {featured.map((f) => (
              <FontRow
                key={f.f}
                family={f.f}
                category={f.c}
                selected={f.f === value}
                onPick={onChange}
              />
            ))}
            <p className="eyebrow py-2">All fonts</p>
          </>
        )}
        {filtered.slice(0, limit).map((f) => (
          <FontRow
            key={f.f}
            family={f.f}
            category={f.c}
            selected={f.f === value}
            onPick={onChange}
          />
        ))}
        {read.data && query && filtered.length === 0 && (
          <EmptyState>No font called “{query}”.</EmptyState>
        )}
      </div>
    </>
  );
}

function FontRow({
  family,
  category,
  selected,
  onPick,
}: {
  family: string;
  category: string;
  selected: boolean;
  onPick: (family: string) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  useFonts(visible ? [{ family, weight: 400 }] : []);
  useEffect(() => {
    if (!ref.current || !globalThis.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      setVisible(true);
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [family]);
  return (
    <button
      ref={ref}
      type="button"
      aria-label={family}
      aria-pressed={selected}
      onClick={() => onPick(family)}
      className="flex w-full items-center justify-between gap-2 rounded-sm px-2 py-2 text-left hover:bg-neutral-100 aria-pressed:bg-accent-100"
    >
      <span className="text-lg" style={{ fontFamily: `'${family}', sans-serif` }}>
        {family}
      </span>
      <span className="text-2xs text-ink-muted">{category}</span>
    </button>
  );
}
