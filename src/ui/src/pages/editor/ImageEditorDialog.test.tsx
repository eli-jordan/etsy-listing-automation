import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useAutosave } from "../../hooks/useAutosave";
import type { Layer } from "../../layers/core/types";
import type { LayerEditor } from "../../layers/editor/store";
import { queryClient } from "../../shell/query";
import { fakeApi, refusal } from "../../test/api";
import { deferred } from "../../test/helpers";
import { fakeListings, listingDetail } from "../../test/listings";
import { renderAt } from "../../test/router";
import type { ListingDetail } from "../../types";
import { layersKey } from "./entryLayers";
// Loaded up front: the route loads it lazily, which under a busy suite outlasts findBy's wait.
import "./ImageEditorDialog";
import { useImageEditorRoute } from "./useImageEditorRoute";

/** The image editor's ways out, over a fake server that checks versions: no edit is lost
 * without the seller being told. The stand-in canvas shows the text and can change it. */

const { loadPicture, drawn } = vi.hoisted(() => {
  const drawn = {
    loaded: [] as string[],
    canvas: null as {
      background: string | undefined;
      size: { width: number; height: number };
    } | null,
  };
  return {
    drawn,
    loadPicture: async (src: string) => {
      drawn.loaded.push(src);
      return { width: 100, height: 100 };
    },
  };
});
vi.mock("../../layers/editor/Canvas", () => ({
  Canvas: ({
    editor,
    background,
    size,
  }: {
    editor: LayerEditor;
    background?: string;
    size: { width: number; height: number };
  }) => {
    drawn.canvas = { background, size };
    const { layers } = useSyncExternalStore(editor.subscribe, editor.snapshot);
    return (
      <textarea
        aria-label="Canvas text"
        defaultValue={layers[0]?.type === "text" ? String(layers[0].text) : ""}
        key={JSON.stringify(layers)}
        onBlur={(event) => editor.change({ words: { text: event.target.value } as Partial<Layer> })}
      />
    );
  },
}));
vi.mock("../../layers/editor/assets", async (original) => ({
  ...(await original<object>()),
  usePictureLoader: () => loadPicture,
}));

const words = (text: string): Layer[] => [{ id: "words", type: "text", text }];
const PAGE = "/listings/take-a-hike";
const AT = `${PAGE}/images/one`;

function Page({ initial }: { initial: ListingDetail }) {
  const autosave = useAutosave(initial.name, initial);
  const { detail, update, flush } = autosave;
  const { dialog } = useImageEditorRoute({
    detail,
    update,
    flush,
    samples: undefined,
    autosave,
    showImages: () => undefined,
  });
  return <>{dialog || <p>The listing</p>}</>;
}

async function openEditor(context: object = {}) {
  const entry = (id: string, colour: string) => ({
    id,
    template: "flat-lay-01",
    colour,
    layers: `./layers/${id}.yaml`,
  });
  const detail = listingDetail({
    media: [entry("one", "black"), entry("two", "moss")],
  } as Partial<ListingDetail>);
  const disk = {
    files: { one: words("Hello"), two: words("Other") } as Record<string, Layer[]>,
    version: 1,
    refuse: null as Response | null,
    unreadable: null as Response | null,
    reading: Promise.resolve() as Promise<unknown>,
  };
  const answer = (id: string) => ({ layers: disk.files[id], version: `${disk.version}` });
  const componentReads: (string | null)[] = [];
  fakeListings().getListing.mockResolvedValue(detail);
  fakeApi()
    .on("GET", "/api/graphic-components", ({ query }) => {
      componentReads.push(query.get("include_usage"));
      return [];
    })
    .on("GET", "/api/listings/{name}/layers/{entry}", async ({ params }) => {
      await disk.reading;
      return disk.unreadable ? disk.unreadable.clone() : answer(params.entry ?? "");
    })
    .on("PUT", "/api/listings/{name}/layers/{entry}", ({ params, body }) => {
      if (disk.refuse) return disk.refuse.clone();
      const sent = body as { layers: Layer[]; version: string };
      if (sent.version !== `${disk.version}`) return refusal(412, "stale");
      disk.files[params.entry ?? ""] = sent.layers;
      disk.version += 1;
      return answer(params.entry ?? "");
    })
    .on("GET", "/api/listings/{name}/layers/{entry}/context", () => ({ context }));
  const page = <Page initial={detail} />;
  const { router } = renderAt(PAGE, {
    "/listings/:name": page,
    "/listings/:name/images/:entryId": page,
  });
  const show = async () => {
    await act(() => router.navigate(AT));
    await screen.findByRole("textbox", { name: "Canvas text" });
  };
  return { componentReads, disk, router, show };
}
const canvas = () => screen.getByRole("textbox", { name: "Canvas text" });
/** Types and leaves the box focused, as a seller still writing does. */
function type(text: string) {
  canvas().focus();
  fireEvent.change(canvas(), { target: { value: text } });
}
const dialog = () => within(screen.getByRole("dialog", { name: "Image editor" }));

afterEach(() => {
  vi.restoreAllMocks();
  drawn.loaded = [];
  drawn.canvas = null;
});

type Router = Awaited<ReturnType<typeof openEditor>>["router"];
const WAYS_OUT: [string, (router: Router) => void, string][] = [
  ["Close", () => fireEvent.click(dialog().getByRole("button", { name: "Close" })), PAGE],
  [
    "another image in the strip",
    () => fireEvent.click(dialog().getByRole("button", { name: "flat-lay-01 · moss" })),
    `${PAGE}/images/two`,
  ],
  ["the browser's Back", (router) => void router.navigate(-1), PAGE],
];

it.each(WAYS_OUT)("%s saves first, then goes", async (_way, leave, lands) => {
  const { disk, router, show } = await openEditor();
  await show();
  type("Mine");
  leave(router);

  await waitFor(() => expect(router.state.location.pathname).toBe(lands));
  expect(disk.files.one).toEqual(words("Mine"));
});

it.each(WAYS_OUT)(
  "%s is held by a failed save, says why, and discards when repeated",
  async (_way, leave, lands) => {
    const { disk, router, show } = await openEditor();
    await show();
    disk.refuse = refusal(500, "The disk is full");
    type("Mine");
    leave(router);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The disk is full");
    await waitFor(() => expect(alert).toHaveTextContent("Leave again to discard them"));
    expect(router.state.location.pathname).toBe(AT);
    expect(canvas()).toHaveValue("Mine");

    leave(router);
    await waitFor(() => expect(router.state.location.pathname).toBe(lands));
    expect(disk.files.one).toEqual(words("Hello"));
  },
);

it.each(WAYS_OUT)("%s is held by a conflict", async (_way, leave) => {
  const { disk, router, show } = await openEditor();
  await show();
  disk.files.one = words("Theirs");
  disk.version = 7;
  type("Mine");
  leave(router);

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("changed somewhere else");
  await waitFor(() => expect(alert).toHaveTextContent("Leave again to discard them"));
  expect(router.state.location.pathname).toBe(AT);

  fireEvent.click(screen.getByRole("button", { name: "Keep mine" }));
  await waitFor(() => expect(disk.files.one).toEqual(words("Mine")));
});

it("keeps the conflict and the edits when the saved version can't be read, and says so", async () => {
  const { disk, show } = await openEditor();
  await show();
  disk.version = 7;
  type("Mine");
  fireEvent.blur(canvas());
  await screen.findByRole("button", { name: "Use theirs" }, { timeout: 2000 });

  disk.unreadable = refusal(500, "The disk went away");
  fireEvent.click(screen.getByRole("button", { name: "Use theirs" }));

  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("The disk went away"));
  expect(canvas()).toHaveValue("Mine");
  disk.unreadable = null;
  fireEvent.click(screen.getByRole("button", { name: "Use theirs" }));
  await waitFor(() => expect(canvas()).toHaveValue("Hello"));
});

it("starts from the file as it is now, not from a cached read", async () => {
  const { disk, show } = await openEditor();
  queryClient.setQueryData(layersKey("take-a-hike", "one"), { layers: words("Old"), version: "0" });
  disk.files.one = words("From the phone");
  const read = deferred<undefined>();
  disk.reading = read.promise;
  const shown = show();
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(screen.queryByRole("textbox", { name: "Canvas text" })).not.toBeInTheDocument();
  read.resolve(undefined);
  await shown;

  expect(canvas()).toHaveValue("From the phone");
});

it("reads the components without counting their users", async () => {
  const { componentReads, show } = await openEditor();
  await show();
  expect(componentReads).toEqual(["false"]);
});

it("is the image a component previews on next", async () => {
  const { show } = await openEditor();
  await show();
  expect(localStorage.getItem("component-editor-preview")).toBe("take-a-hike/one");
});

it("asks before the page is closed or reloaded on unsaved edits", async () => {
  const { disk, show } = await openEditor();
  await show();
  const unload = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(unload()).toBe(false);
  disk.refuse = refusal(500, "no");
  type("Mine");
  expect(unload()).toBe(true);
});

/** A scene preview's size: the server's default, `full`, when the address leaves it out. */
const scaleOf = (url: string | null | undefined) =>
  new URLSearchParams(String(url).split("?")[1]).get("scale") ?? "full";

it("paints a small copy of the scene over the full-size coordinates the context gives", async () => {
  const { show } = await openEditor({ image: { width: 4000, height: 3000 } });
  await show();

  expect(scaleOf(drawn.canvas?.background)).toBe("editor");
  expect(drawn.loaded).toContain(drawn.canvas?.background);
  expect(drawn.canvas?.size).toEqual({ width: 4000, height: 3000 });
});

it("loads the full-size scene to learn its size when the context doesn't say", async () => {
  const { show } = await openEditor({ image: { width: 4000 } });
  await show();

  expect(scaleOf(drawn.canvas?.background)).toBe("full");
  expect(drawn.canvas?.size).toEqual({ width: 100, height: 100 });
});

it("shows the strip's images as tiles, decoded off the main thread once near the screen", async () => {
  const { show } = await openEditor();
  await show();

  const strip = screen.getByRole("navigation", { name: "Images" });
  const tiles = strip.querySelectorAll("img");
  expect(tiles).toHaveLength(2);
  for (const tile of tiles) {
    expect(scaleOf(tile.getAttribute("src"))).toBe("tile");
    expect(tile).toHaveAttribute("loading", "lazy");
    expect(tile).toHaveAttribute("decoding", "async");
  }
});
