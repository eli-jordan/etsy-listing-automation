export function ColourPicker({
  colour,
  colours,
  onChange,
}: {
  colour: string;
  colours: string[];
  onChange: (colour: string) => void;
}) {
  if (colours.length < 2) return null;
  return (
    <label className="app__bar-field inline-flex items-center gap-2 text-xs phone:min-w-0 phone:flex-[1_1_100%]">
      <span className="eyebrow phone:w-[56px] phone:flex-none">Colour</span>
      <select
        className="min-h-[30px] px-[12px] py-[3px] text-sm phone:min-h-[44px] phone:w-auto phone:min-w-0 phone:flex-1 phone:px-[8px] phone:py-[4px] phone:text-ellipsis"
        value={colour}
        onChange={(e) => onChange(e.target.value)}
      >
        {colours.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </label>
  );
}
