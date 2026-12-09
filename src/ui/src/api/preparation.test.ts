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
  it.each([
    {
      detail: {
        reason: "preparation_refused",
        message: "Select Marigold before preparing this template",
      },
      expected: "Select Marigold before preparing this template",
    },
    {
      detail: "Calibration changed; reload before preparing",
      expected: "Calibration changed; reload before preparing",
    },
  ])("preserves the server refusal: $expected", async ({ detail, expected }) => {
    const { taken } = answering(409, JSON.stringify({ detail }));

    await expect(prepareTemplate(request)).rejects.toThrow(expected);
    expectPosted(taken);
  });

  it.each([
    null,
    JSON.stringify({ detail: [{ msg: "invalid" }] }),
    JSON.stringify({ detail: { message: 5 } }),
  ])("handles an unrecognized error body: %s", async (body) => {
    const { taken } = answering(409, body);

    await expect(prepareTemplate(request)).rejects.toThrow(
      "Preparation could not start. Try again.",
    );
    expectPosted(taken);
  });
});
