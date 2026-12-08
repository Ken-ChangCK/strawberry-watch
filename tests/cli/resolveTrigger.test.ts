import { describe, expect, it } from "vitest";
import { resolveTrigger } from "src/cli/resolveTrigger.js";

describe("resolveTrigger", () => {
  it.each([
    [{ GITHUB_EVENT_NAME: "schedule" }, "schedule"],
    [{ GITHUB_EVENT_NAME: "workflow_dispatch", TRIGGER: "external" }, "external"],
    [{ GITHUB_EVENT_NAME: "workflow_dispatch", TRIGGER: "manual" }, "manual"],
    [{ GITHUB_EVENT_NAME: "workflow_dispatch" }, "manual"],
    [{ TRIGGER: "external" }, "manual"],
    [{}, "manual"],
  ])("%o → %s", (env, expected) => {
    expect(resolveTrigger(env)).toBe(expected);
  });
});
