import { describe, expect, it } from "vitest";
import { applyConfigMutation } from "../src/storage/config-mutation";
import { makeConfig, makeSection } from "./helpers";

describe("configuration mutations", () => {
  it("rejects ordinary updates until a configuration has loaded", () => {
    const replacement = makeConfig([makeSection()], []);
    expect(() => applyConfigMutation(undefined, replacement)).toThrow("The configuration is not loaded");
  });

  it("applies functional changes to the current snapshot", () => {
    const current = makeConfig([makeSection()], []);
    const updated = applyConfigMutation(current, (latest) => ({ ...latest, updatedAt: "later" }));
    expect(updated.updatedAt).toBe("later");
    expect(current.updatedAt).not.toBe("later");
  });
});
