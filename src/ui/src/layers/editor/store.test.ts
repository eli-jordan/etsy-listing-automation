import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import { AUTOSAVE_DEBOUNCE_MS } from "../../hooks/writeLoop";
import { deferred, type Deferred } from "../../test/helpers";
import { savedDocument } from "../../test/savedDocument";
import { ManualClock, turns } from "../../test/manualClock";
import type { Component, Layer } from "../core/types";
import type { EditorDocument } from "./savedDocument";
import { Clipboard, LayerEditor } from "./store";

const text = (id: string, extra: Partial<Layer> = {}): Layer =>
  ({ id, type: "text", text: id, x: 100, y: 100, ...extra }) as Layer;
const badge: Layer = { id: "inst_1", type: "component", component: "round-badge", x: 500, y: 500 };

/** An editor over a disk whose every save and read the test answers. */
function harness(layers: Layer[] = [badge, text("t1")]) {
  const clock = new ManualClock();
  const saves: { layers: Layer[]; answer: Deferred<undefined> }[] = [];
  const theirs: EditorDocument = { layers: [text("other")], fields: [], files: {} };
  const saved = savedDocument(
    { layers },
    {
      save: (next) => {
        const answer = deferred<undefined>();
        saves.push({ layers: next.layers, answer });
        return answer.promise;
      },
      rebase: vi.fn(async () => {}),
      reload: vi.fn(async () => theirs),
    },
  );
  let ids = 0;
  const editor = new LayerEditor(saved, {
    clock,
    newId: (prefix) => `${prefix}_new${++ids}`,
  });
  const state = () => editor.snapshot();
  const ids_ = () => state().layers.map((l) => l.id);
  const send = async (answer: (save: (typeof saves)[number]) => void) => {
    clock.advance(AUTOSAVE_DEBOUNCE_MS);
    await turns();
    const save = saves.at(-1);
    if (save) answer(save);
    await turns();
  };
  return {
    editor,
    clock,
    saves,
    saved,
    state,
    ids: ids_,
    /** Lets the debounce run out and answers the save it sends as written. */
    settle: () => send(({ answer }) => answer.resolve(undefined)),
    /** The same, but the save is refused. */
    refuse: (error: Error) => send(({ answer }) => answer.reject(error)),
  };
}

describe("editing", () => {
  it("moves a layer, and undo and redo walk the history while the editor is open", () => {
    const { editor, state } = harness();

    editor.change({ t1: { x: 300, y: 250 } });
    expect(state().layers[1]).toMatchObject({ x: 300, y: 250 });

    editor.undo();
    expect(state().layers[1]).toMatchObject({ x: 100, y: 100 });
    expect(state().canRedo).toBe(true);

    editor.redo();
    expect(state().layers[1]).toMatchObject({ x: 300, y: 250 });
    expect(state().canRedo).toBe(false);
  });

  it("deletes the selection and selects nothing", () => {
    const { editor, state, ids } = harness();
    editor.select(["t1"]);

    editor.remove();

    expect(ids()).toEqual(["inst_1"]);
    expect(state().selection).toEqual([]);
  });

  it("selects a whole group from one of its members", () => {
    const { editor, state } = harness([
      text("a", { groupId: "g" }),
      text("b", { groupId: "g" }),
      text("c"),
    ]);

    editor.select(["a"], { group: true });

    expect(state().selection).toEqual(["a", "b"]);
  });

  it("duplicates the selection above it and selects the copies", () => {
    const { editor, state, ids } = harness();
    editor.select(["t1"]);

    editor.duplicate();

    expect(ids()).toEqual(["inst_1", "t1", "text_new1"]);
    expect(state().layers[2]).toMatchObject({ x: 148, y: 148 });
    expect(state().selection).toEqual(["text_new1"]);
  });

  it("copies and pastes the selection, each paste offset again", () => {
    const { editor, ids, state } = harness();
    editor.select(["inst_1"]);

    editor.copy();
    editor.paste();
    editor.paste();

    expect(ids()).toEqual(["inst_1", "t1", "inst_new1", "inst_new2"]);
    expect(state().layers.slice(2)).toMatchObject([
      { x: 548, y: 548 },
      { x: 596, y: 596 },
    ]);
  });

  it("groups the selection and ungroups it", () => {
    const { editor, state } = harness();
    editor.select(["inst_1", "t1"]);

    editor.group();
    const groupId = state().layers[0]?.groupId;
    expect(groupId).toBe("group_new1");
    expect(state().layers[1]?.groupId).toBe(groupId);

    editor.ungroup();
    expect(state().layers.every((l) => l.groupId === undefined)).toBe(true);
  });

  it("doesn't record an edit that changes nothing", () => {
    const { editor, state } = harness();

    editor.change({ t1: { x: 100 } });

    expect(state().canUndo).toBe(false);
  });
});

describe("the side panel's and the add tools' edits", () => {
  const BADGE: Component = {
    id: "round-badge",
    name: "Round badge",
    size: [100, 100],
    variables: [{ name: "top", label: "Top line", kind: "text", default: "Made for" }],
    elements: [
      { id: "disc", type: "shape", shape: "ellipse", x: 50, y: 50, width: 100, height: 100 },
      { id: "top", type: "text", text: "{var.top}", x: 50, y: 50 },
    ],
  };

  it("hides and shows layers as one undoable edit each", () => {
    const { editor, state } = harness();

    editor.setVisible(["inst_1", "t1"], false);
    expect(state().layers.map((l) => l.visible)).toEqual([false, false]);

    editor.setVisible(["t1"], true);
    expect(state().layers[1]?.visible).toBeUndefined();
    editor.undo();
    expect(state().layers[1]?.visible).toBe(false);
  });

  it("deletes layers by id from the list's menu, and drops them from the selection", () => {
    const { editor, state, ids } = harness();
    editor.select(["inst_1", "t1"]);

    editor.removeLayers(["t1"]);

    expect(ids()).toEqual(["inst_1"]);
    expect(state().selection).toEqual(["inst_1"]);
  });

  it("adds a layer on top, selects it and goes back to the select tool", () => {
    const { editor, state, ids } = harness();
    editor.setTool("text");
    expect(state().tool).toBe("text");

    editor.add([text("t2")]);

    expect(ids()).toEqual(["inst_1", "t1", "t2"]);
    expect(state().selection).toEqual(["t2"]);
    expect(state().tool).toBe("select");
  });

  it("sets a copy's value and resets it to the component's default", () => {
    const { editor, state } = harness();

    editor.setValue("inst_1", "top", "Royal pet");
    expect(state().layers[0]).toMatchObject({ values: { top: "Royal pet" } });

    editor.setValue("inst_1", "top", undefined);
    expect(state().layers[0]).toMatchObject({ values: {} });
  });

  it("merges a run of typing in one field into one undo step", () => {
    const { editor, state } = harness();

    editor.change({ t1: { text: "H" } }, { merge: "t1.text" });
    editor.change({ t1: { text: "Hi" } }, { merge: "t1.text" });
    editor.change({ t1: { x: 5 } });
    editor.undo();
    expect(state().layers[1]).toMatchObject({ text: "Hi", x: 100 });

    editor.undo();
    expect(state().layers[1]).toMatchObject({ text: "t1" });
  });

  it("pastes on another image exactly where the layers were copied, then further on", () => {
    const clipboard = new Clipboard();
    const open = (image: string, layers: Layer[]) =>
      new LayerEditor(savedDocument({ layers }), { clipboard, image });
    const from = open("a", [text("t1")]);
    from.select(["t1"]);
    from.copy();
    from.paste();

    const to = open("b", [badge]);
    to.paste();
    to.paste();

    expect(to.snapshot().layers.slice(1)).toMatchObject([
      { text: "t1", x: 100, y: 100 },
      { text: "t1", x: 148, y: 148 },
    ]);
    const back = open("a", from.snapshot().layers);
    back.paste();
    expect(back.snapshot().layers[2]).toMatchObject({ x: 196, y: 196 });
  });

  it("undoes two changes to one setting apart when a second passed between them", () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(0);
    const { editor, state } = harness();

    editor.change({ t1: { x: 1 } }, { merge: "t1.x" });
    now.mockReturnValue(900);
    editor.change({ t1: { x: 10 } }, { merge: "t1.x" });
    now.mockReturnValue(1900);
    editor.change({ t1: { x: 20 } }, { merge: "t1.x" });

    editor.undo();
    expect(state().layers[1]).toMatchObject({ x: 10 });
    editor.undo();
    expect(state().layers[1]).toMatchObject({ x: 100 });
    now.mockRestore();
  });

  it("detaches a copy into its parts, grouped, and selects them", () => {
    const { editor, state } = harness();

    editor.detach("inst_1", BADGE, {});

    const parts = state().layers.slice(0, 2);
    expect(parts.map((p) => p.type)).toEqual(["shape", "text"]);
    expect(parts.map((p) => p.groupId)).toEqual(["group_new1", "group_new1"]);
    expect(parts[1]).toMatchObject({ text: "Made for" });
    expect(state().selection).toEqual(parts.map((p) => p.id));
  });

  it("brings the selection forward and sends it backward", () => {
    const { editor, ids } = harness();
    editor.select(["inst_1"]);

    editor.reorder("forward");
    expect(ids()).toEqual(["t1", "inst_1"]);

    editor.reorder("backward");
    expect(ids()).toEqual(["inst_1", "t1"]);
  });
});

describe("saving", () => {
  it("saves the edited layers once edits stop", async () => {
    const { editor, saves, clock, state, settle } = harness();

    editor.change({ t1: { x: 300 } });
    expect(state().status).toEqual({ kind: "pending", message: "Unsaved changes" });
    clock.advance(AUTOSAVE_DEBOUNCE_MS - 1);
    expect(saves).toHaveLength(0);

    await settle();

    expect(saves).toHaveLength(1);
    expect(saves[0]?.layers[1]).toMatchObject({ x: 300 });
    expect(state().status).toEqual({ kind: "saved" });
  });

  it("saves an undo too", async () => {
    const { editor, saves, settle } = harness();

    editor.change({ t1: { x: 300 } });
    await settle();
    editor.undo();
    await settle();

    expect(saves.at(-1)?.layers[1]).toMatchObject({ x: 100 });
  });

  it("shows a stale save as a conflict and keeps every edit", async () => {
    const { editor, saves, clock, state, refuse } = harness();

    editor.change({ t1: { x: 300 } });
    await refuse(new ApiError(412, "The layer file changed since it was read."));

    expect(state().status.kind).toBe("conflict");
    expect(state().layers[1]).toMatchObject({ x: 300 });
    editor.change({ t1: { x: 350 } });
    clock.advance(AUTOSAVE_DEBOUNCE_MS * 2);
    await turns();
    expect(saves).toHaveLength(1);
    expect(state().layers[1]).toMatchObject({ x: 350 });
  });

  it("keeps mine after a conflict: accepts what is on disk, then saves my layers", async () => {
    const { editor, saves, state, saved, refuse } = harness();
    editor.change({ t1: { x: 300 } });
    await refuse(new ApiError(412, "changed"));

    const kept = editor.keepMine();
    await turns();
    expect(saved.rebase).toHaveBeenCalledOnce();
    expect(state().status).toEqual({ kind: "saving" });
    saves[1]?.answer.resolve(undefined);
    await kept;

    expect(saves[1]?.layers[1]).toMatchObject({ x: 300 });
    expect(state().status).toEqual({ kind: "saved" });
  });

  it("takes theirs after a conflict: reads the file again and starts a new history", async () => {
    const { editor, saves, clock, state, ids, refuse } = harness();
    editor.change({ t1: { x: 300 } });
    await refuse(new ApiError(412, "changed"));

    await editor.takeTheirs();

    expect(ids()).toEqual(["other"]);
    expect(state().canUndo).toBe(false);
    expect(state().status).toEqual({ kind: "saved", note: "Loaded saved files" });
    editor.change({ other: { x: 1 } });
    clock.advance(AUTOSAVE_DEBOUNCE_MS);
    await turns();
    expect(saves[1]?.layers).toMatchObject([{ id: "other", x: 1 }]);
  });

  it.each([
    ["keepMine", "rebase"],
    ["takeTheirs", "reload"],
  ] as const)(
    "%s keeps the conflict and the edits when reading fails, says why, and can be tried again",
    async (choice, read) => {
      const { editor, saves, state, saved, refuse } = harness();
      editor.change({ t1: { x: 300 } });
      await refuse(new ApiError(412, "changed"));
      vi.mocked(saved[read]).mockRejectedValueOnce(new Error("offline"));

      await editor[choice]();

      expect(state().status).toEqual({
        kind: "conflict",
        message: expect.stringMatching(/Couldn't load the saved version: offline/),
      });
      expect(state().layers[1]).toMatchObject({ x: 300 });
      expect(saves).toHaveLength(1);

      const settled = editor[choice]();
      await turns();
      saves[1]?.answer.resolve(undefined);
      await settled;
      expect(state().status.kind).toBe("saved");
    },
  );

  it("shows any other failure as an error and tries again with the next edit", async () => {
    const { editor, saves, clock, state, refuse } = harness();

    editor.change({ t1: { x: 300 } });
    await refuse(new Error("offline"));
    expect(state().status).toEqual({ kind: "error", message: "offline" });

    editor.change({ t1: { x: 310 } });
    clock.advance(AUTOSAVE_DEBOUNCE_MS);
    await turns();
    expect(saves[1]?.layers[1]).toMatchObject({ x: 310 });
  });

  it("flushes a waiting edit at once, for closing", async () => {
    const { editor, saves } = harness();

    editor.change({ t1: { x: 300 } });
    void editor.flush();
    await turns();

    expect(saves).toHaveLength(1);
  });
});

describe("leaving", () => {
  async function failing() {
    const opened = harness();
    const { editor, saves } = opened;
    const fail = async (x: number) => {
      editor.change({ t1: { x } });
      const left = editor.leave();
      await turns();
      saves.at(-1)?.answer.reject(new Error("offline"));
      return left;
    };
    return { ...opened, fail };
  }

  it("saves what is waiting, then goes", async () => {
    const { editor, saves } = harness();
    editor.change({ t1: { x: 300 } });
    const left = editor.leave();
    await turns();
    saves[0]?.answer.resolve(undefined);
    expect(await left).toBe(true);
    expect(editor.unsaved).toBe(false);
  });

  it("is held once by a failed save, then gives the edits up", async () => {
    const { editor, saves, state, fail } = await failing();
    expect(await fail(300)).toBe(false);
    expect(state()).toMatchObject({ told: true, status: { kind: "error" } });

    const again = editor.leave();
    await turns();
    saves[1]?.answer.reject(new Error("offline"));
    expect(await again).toBe(true);
    await editor.flush();
    expect(saves).toHaveLength(2);
  });

  it("is held again by a failure after a save that worked", async () => {
    const { editor, saves, fail } = await failing();
    expect(await fail(300)).toBe(false);
    const retried = editor.flush();
    await turns();
    saves[1]?.answer.resolve(undefined);
    await retried;

    expect(await fail(310)).toBe(false);
  });

  it("is held again when more was edited since", async () => {
    const { fail } = await failing();
    expect(await fail(300)).toBe(false);
    expect(await fail(310)).toBe(false);
  });

  it("asked twice while one save runs, is held once for both", async () => {
    const { editor, saves } = harness();
    editor.change({ t1: { x: 300 } });
    const both = Promise.all([editor.leave(), editor.leave()]);
    await turns();
    saves[0]?.answer.reject(new Error("offline"));
    expect(await both).toEqual([false, false]);
  });

  it("is held by a conflict", async () => {
    const { editor, saves } = harness();
    editor.change({ t1: { x: 300 } });
    const left = editor.leave();
    await turns();
    saves[0]?.answer.reject(new ApiError(412, "changed"));
    expect(await left).toBe(false);
    expect(await editor.leave()).toBe(true);
  });
});

describe("a locked layer", () => {
  const held = () => harness([text("held", { locked: true }), text("free")]);

  it("stays where it is, and stays at all, while the others move and go", () => {
    const { editor, state } = held();
    editor.select(["held", "free"]);
    editor.nudge(10, 0);
    expect(state().layers).toMatchObject([{ x: 100 }, { x: 110 }]);
    editor.remove();
    expect(state().layers).toMatchObject([{ id: "held" }]);
    expect(state().selection).toEqual(["held"]);
  });

  it("is copied unlocked", () => {
    const { editor, state } = held();
    editor.select(["held"]);
    editor.duplicate();
    expect(state().layers.map((layer) => layer.locked)).toEqual([true, undefined, undefined]);
  });

  it("is locked and unlocked in one undoable step each, and says nothing once unlocked", () => {
    const { editor, state } = held();
    editor.setLocked(["held"], false);
    expect(state().layers[0]).not.toHaveProperty("locked");
    editor.setLocked(["held", "free"], true);
    expect(state().layers).toMatchObject([{ locked: true }, { locked: true }]);
    editor.undo();
    editor.undo();
    expect(state().layers[0]).toHaveProperty("locked", true);
    expect(state().layers[1]).not.toHaveProperty("locked");
  });
});
