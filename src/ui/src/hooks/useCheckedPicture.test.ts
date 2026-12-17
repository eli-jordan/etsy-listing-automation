import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { listingScenePreviewUrl, scenePreviewChanged } from "../api/listings";
import { fakeApi, refusal, type Taken } from "../test/api";
import { useCheckedPicture } from "./useCheckedPicture";

/** A scene the server found under remembered pixel digests is checked behind
 * the picture: shown at once, and asked for again only if it was stale. */

const CHECK = "/api/listings/{name}/scene-preview/check";

/** The check answers `changed`; `check` hears each request it was asked. */
function answer(changed: boolean | Response) {
  const check = vi.fn<(asked: Taken) => boolean | Response>(() => changed);
  fakeApi().on("GET", CHECK, (asked) => {
    const out = check(asked);
    return out instanceof Response ? out : { changed: out };
  });
  return { check, sent: () => check.mock.calls.map(([asked]) => asked) };
}

const SCENE = listingScenePreviewUrl("take-a-hike", "flat-lay-01", "black", "v1");

describe("scenePreviewChanged", () => {
  it("asks the check endpoint for the scene the URL names", async () => {
    const { sent } = answer(true);

    await expect(scenePreviewChanged(SCENE)).resolves.toBe(true);
    expect(sent().map(({ path, query }) => [path, Object.fromEntries(query)])).toEqual([
      [
        "/api/listings/take-a-hike/scene-preview/check",
        { template: "flat-lay-01", colour: "black" },
      ],
    ]);
  });

  it("leaves out the colour of a scene that has none", async () => {
    const { sent } = answer(false);

    await scenePreviewChanged(listingScenePreviewUrl("take-a-hike", "chart", null, "v1"));

    expect(sent().map(({ query }) => Object.fromEntries(query))).toEqual([{ template: "chart" }]);
  });

  it("reads a check that fails as unchanged", async () => {
    answer(refusal(500, "boom"));

    await expect(scenePreviewChanged(SCENE)).resolves.toBe(false);
  });

  it("asks nothing about a picture that is not a listing scene", async () => {
    const { check } = answer(true);

    await expect(scenePreviewChanged("/api/common-media/sizing.png")).resolves.toBe(false);
    expect(check).not.toHaveBeenCalled();
  });
});

describe("useCheckedPicture", () => {
  it("keeps the picture when the check finds it unchanged", async () => {
    const { check } = answer(false);

    const { result } = renderHook(() => useCheckedPicture(SCENE));

    await waitFor(() => expect(check).toHaveBeenCalled());
    expect(result.current).toBe(SCENE);
  });

  it("asks for the picture again when the check finds it stale", async () => {
    answer(true);

    const { result } = renderHook(() => useCheckedPicture(SCENE));

    await waitFor(() => expect(result.current).not.toBe(SCENE));
    expect(result.current.startsWith(SCENE)).toBe(true);
  });

  it("skips the check while disabled and runs it once enabled", async () => {
    const { check } = answer(false);

    const { rerender } = renderHook(({ enabled }) => useCheckedPicture(SCENE, enabled), {
      initialProps: { enabled: false },
    });
    expect(check).not.toHaveBeenCalled();

    rerender({ enabled: true });
    await waitFor(() => expect(check).toHaveBeenCalledTimes(1));
  });
});
