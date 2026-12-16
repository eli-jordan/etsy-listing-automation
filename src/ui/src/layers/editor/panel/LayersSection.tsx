import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { EyeIcon } from "@phosphor-icons/react/dist/csr/Eye";
import { EyeSlashIcon } from "@phosphor-icons/react/dist/csr/EyeSlash";
import { ImageIcon } from "@phosphor-icons/react/dist/csr/Image";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/csr/LockSimple";
import { LockSimpleOpenIcon } from "@phosphor-icons/react/dist/csr/LockSimpleOpen";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import { TextTIcon } from "@phosphor-icons/react/dist/csr/TextT";
import { BracketsCurlyIcon } from "@phosphor-icons/react/dist/csr/BracketsCurly";
import { ShapesIcon } from "@phosphor-icons/react/dist/csr/Shapes";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { SmileyIcon } from "@phosphor-icons/react/dist/csr/Smiley";
import {
  type MouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Chip } from "../../../components/ui/Chip";
import { IconButton } from "../../../components/ui/IconButton";
import { Menu, MenuItem } from "../../../components/ui/Menu";
import { useMenuDismiss } from "../../../hooks/useMenuDismiss";
import { useModal } from "../../../hooks/useModal";
import { isRef } from "../../core/refs";
import type { Component, Context, Issue, Layer } from "../../core/types";
import { issuesFor } from "../../core/resolve";
import { layerName, layerRows } from "../layerList";
import type { LayerEditor } from "../store";
import { Section } from "./controls";

interface Props {
  editor: LayerEditor;
  components: Component[];
  context: Context;
  background?: string;
}
type OpenMenu = { layers: Layer[]; label: string; x: number; y: number; trigger: HTMLElement };

export function LayersSection({ editor, components, context, background }: Props) {
  const state = useSyncExternalStore(editor.subscribe, editor.snapshot);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const open = (layers: Layer[], label: string, event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    setMenu({
      layers,
      label,
      x: event.type === "contextmenu" ? event.clientX : bounds.right,
      y: event.type === "contextmenu" ? event.clientY : bounds.bottom,
      trigger: event.currentTarget,
    });
  };
  const row = (layers: Layer[], label: string, group = false) => (
    <LayerRow
      layers={layers}
      label={label}
      group={group}
      editor={editor}
      selected={layers.every((layer) => state.selection.includes(layer.id))}
      issues={issuesFor(
        layers,
        components,
        context,
        state.component ? { draft: state.component } : {},
      )}
      onMenu={(event) => open(layers, label, event)}
    />
  );
  const one = (layer: Layer) =>
    row([layer], layerName(layer, components, context, state.component?.variables));
  return (
    <Section
      title="Layers"
      aside={<span className="text-xs text-ink-soft">{state.layers.length}</span>}
    >
      <ul className="m-0 list-none p-0" aria-label="Layers">
        {layerRows(state.layers).map((item) =>
          "layer" in item ? (
            <li key={item.layer.id}>{one(item.layer)}</li>
          ) : (
            <li key={item.group}>
              {row(item.members, "Group", true)}
              <ul className="m-0 list-none p-0 pl-5" aria-label="Group members">
                {item.members.map((layer) => (
                  <li key={layer.id}>{one(layer)}</li>
                ))}
              </ul>
            </li>
          ),
        )}
        {!state.component && (
          <li
            className={`mt-1 flex items-center gap-2 rounded-md px-2 py-2 text-sm text-ink-soft ${state.selection.length === 0 ? "bg-accent-100" : "hover:bg-neutral-100"}`}
          >
            <img src={background} alt="" className="size-6 rounded-sm object-cover" />
            <span className="flex-1">Mockup</span>
            <LockSimpleIcon aria-label="Locked" />
          </li>
        )}
      </ul>
      {state.layers.length === 0 && (
        <p className="hint">Add text, pictures, stickers or shapes from the dock.</p>
      )}
      {menu && <LayerMenu menu={menu} editor={editor} onClose={() => setMenu(null)} />}
    </Section>
  );
}

function LayerRow({
  layers,
  label,
  group,
  editor,
  selected,
  issues,
  onMenu,
}: {
  layers: Layer[];
  label: string;
  group: boolean;
  editor: LayerEditor;
  selected: boolean;
  issues: Issue[];
  onMenu: (event: MouseEvent<HTMLElement>) => void;
}) {
  const first = layers[0];
  const hidden = layers.every((layer) => layer.visible === false);
  const icons = {
    component: StackIcon,
    text: TextTIcon,
    image: ImageIcon,
    art: SmileyIcon,
    shape: ShapesIcon,
  };
  const Icon = group ? StackIcon : icons[first?.type ?? "image"];
  const locked = layers.every((layer) => layer.locked);
  const bound = layers.some((layer) => isRef(layer.visible));
  const ids = layers.map((layer) => layer.id);
  const actions =
    selected || hidden || bound || locked
      ? ""
      : "opacity-0 group-hover/layer:opacity-100 group-focus-within/layer:opacity-100";
  return (
    <div
      className={`editor-layer-row group/layer flex items-center rounded-md px-1 ${selected ? "bg-accent-100" : "hover:bg-neutral-100"} ${hidden ? "text-ink-faint opacity-50" : ""}`}
      onContextMenu={onMenu}
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left font-body text-sm font-normal"
        aria-current={selected || undefined}
        aria-label={label}
        onClick={() => editor.select(ids)}
      >
        <Icon aria-hidden="true" className="shrink-0 text-ink-soft" />
        <span className="truncate">{label}</span>
        {issues.length > 0 && (
          <span title={issues.map((issue) => issue.message).join(". ")}>
            <WarningCircleIcon
              aria-label={`Issues in ${label}`}
              className={
                issues.some((issue) => issue.level === "error") ? "text-danger" : "text-warning"
              }
            />
          </span>
        )}
        {first?.type === "component" && !group && <Chip>Linked</Chip>}
      </button>
      <span className={`inline-flex ${actions}`}>
        {bound ? (
          <span
            title={`Shown when ${String(layers.find((layer) => isRef(layer.visible))?.visible)} is on`}
          >
            <BracketsCurlyIcon className="mx-2" aria-label="Bound visibility" />
          </span>
        ) : (
          <IconButton
            label={`${hidden ? "Show" : "Hide"} ${label}`}
            aria-pressed={hidden}
            onClick={() => editor.setVisible(ids, hidden)}
          >
            {hidden ? <EyeSlashIcon aria-hidden="true" /> : <EyeIcon aria-hidden="true" />}
          </IconButton>
        )}
        <LockButton label={label} locked={locked} onToggle={() => editor.setLocked(ids, !locked)} />
        <IconButton label={`More for ${label}`} aria-haspopup="menu" onClick={onMenu}>
          <DotsThreeIcon aria-hidden="true" />
        </IconButton>
      </span>
    </div>
  );
}

function LockButton({
  label,
  locked,
  onToggle,
}: {
  label: string;
  locked: boolean;
  onToggle: () => void;
}) {
  const Icon = locked ? LockSimpleIcon : LockSimpleOpenIcon;
  return (
    <IconButton
      label={`${locked ? "Unlock" : "Lock"} ${label}`}
      aria-pressed={locked}
      onClick={onToggle}
    >
      <Icon aria-hidden="true" />
    </IconButton>
  );
}

function LayerMenu({
  menu,
  editor,
  onClose,
}: {
  menu: OpenMenu;
  editor: LayerEditor;
  onClose: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const ids = menu.layers.map((layer) => layer.id);
  const locked = menu.layers.every((layer) => layer.locked);
  const close = useCallback(() => {
    onClose();
    menu.trigger.focus();
  }, [onClose, menu.trigger]);
  useMenuDismiss(true, root, close);
  useModal(root, close);
  useEffect(() => {
    root.current?.querySelector("button")?.focus();
  }, []);
  return (
    <div
      ref={root}
      className="layer-editor-chrome fixed z-10 w-[210px]"
      style={{
        left: Math.max(8, Math.min(menu.x - 210, window.innerWidth - 226)),
        top: Math.max(8, Math.min(menu.y + 4, window.innerHeight - 136)),
      }}
    >
      <Menu>
        <div className="truncate px-3 py-2 text-xs text-ink-soft">{menu.label}</div>
        <MenuItem
          onClick={() => {
            editor.setLocked(ids, !locked);
            close();
          }}
        >
          {locked ? "Unlock" : "Lock"}
        </MenuItem>
        <MenuItem
          danger
          disabled={locked}
          onClick={() => {
            editor.removeLayers(ids);
            onClose();
          }}
        >
          Delete
        </MenuItem>
      </Menu>
    </div>
  );
}
