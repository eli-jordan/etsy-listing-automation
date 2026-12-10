import { describe, expect, it } from "vitest";
import { fakeApi, type Taken } from "../test/api";
import { must } from "../test/helpers";
import { prepareTemplate } from "./preparation";

/** Every request answered with `body` as it is. */
function answering(status: number, body: string | null) {
  return fakeApi().otherwise(
    () => new Response(body, { status, headers: { "Content-Type": "application/json" } }),
  );
}

const request = {
  template: "tee",
  config_revision: "revision",
  request_id: "prepare",
  action: "prepare",
  reset_masks_for_photo: false,
} as const;

function expectPosted(taken: Taken[]) {
  expect(taken).toHaveLength(1);
  expect(must(taken[0])).toMatchObject({
    method: "POST",
    path: "/api/preparation/jobs",
    body: request,
  });
}

describe("prepareTemplate", () => {
  it("throws the server's refusal", async () => {
    const { taken } = answering(
      409,
      JSON.stringify({ detail: "Calibration changed; reload before preparing" }),
    );

    await expect(prepareTemplate(request)).rejects.toThrow(
      "Calibration changed; reload before preparing",
    );
    expectPosted(taken);
  });

  it.each([null, JSON.stringify({ detail: [{ msg: "invalid" }] })])(
    "names the status for an unrecognized error body: %s",
    async (body) => {
      const { taken } = answering(409, body);

      await expect(prepareTemplate(request)).rejects.toThrow("The server could not do that (409).");
      expectPosted(taken);
    },
  );
});
