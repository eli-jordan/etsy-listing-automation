import { describe, expect, it } from "vitest";
import { listingSummary } from "../../test/listings";
import { candidateNames } from "./batchDeployPresentation";

describe("candidateNames", () => {
  it("lists each listing under the change the server says a deploy would make", () => {
    const summaries = [
      listingSummary({ name: "draft", deploy: "add" }),
      listingSummary({ name: "dirty", deploy: "edit" }),
      listingSummary({ name: "published", deploy: null }),
      listingSummary({ name: "retire", deploy: "edit" }),
      listingSummary({ name: "remove", deploy: "remove" }),
    ];

    expect(candidateNames(summaries)).toEqual({
      add: ["draft"],
      edit: ["dirty", "retire"],
      remove: ["remove"],
    });
  });
});
