import { beforeEach, describe, expect, it } from "vitest";
import { LocalStorage } from "@raycast/api";
import { __setLocalStorageFailure } from "./stubs/raycast-api";
import {
  CONFIG_STORAGE_KEY,
  ConfigConflictError,
  loadConfig,
  saveConfig,
  saveConfigIfCurrent,
  saveRecoveredConfig,
} from "../src/storage/config-storage";
import { makeConfig, makeUrlItem, makeSection } from "./helpers";
import { buildDefaultConfig } from "../src/domain/defaults";
import { emptyCatalog } from "../src/domain/catalog";
import type { HubConfig } from "../src/domain/types";
import { parseConfigJson } from "../src/domain/schema";

describe("shared configuration storage", () => {
  beforeEach(() => {
    __setLocalStorageFailure(undefined);
    return LocalStorage.removeItem(CONFIG_STORAGE_KEY);
  });

  it("reloads a replaced configuration", async () => {
    const first = makeConfig([makeSection()], [makeUrlItem()]);
    const second = { ...first, updatedAt: "2026-01-03T00:00:00.000Z", items: [] };
    await saveConfig(first);
    await saveConfigIfCurrent(second, first.updatedAt);
    const loaded = await loadConfig();
    expect(loaded.status).toBe("ok");
    expect(loaded.config?.items).toHaveLength(0);
  });

  it("rejects a stale independent instance instead of overwriting newer changes", async () => {
    const base = makeConfig([makeSection()], [makeUrlItem()]);
    const newer = { ...base, updatedAt: "2026-01-03T00:00:00.000Z" };
    const stale = { ...base, updatedAt: "2026-01-04T00:00:00.000Z", items: [] };
    await saveConfig(base);
    await saveConfigIfCurrent(newer, base.updatedAt);
    await expect(saveConfigIfCurrent(stale, base.updatedAt)).rejects.toBeInstanceOf(ConfigConflictError);
    const loaded = await loadConfig();
    expect(loaded.config?.updatedAt).toBe(newer.updatedAt);
  });

  it("returns a readable error when LocalStorage fails", async () => {
    __setLocalStorageFailure(new Error("storage unavailable"));
    await expect(loadConfig()).resolves.toMatchObject({ status: "error", error: expect.stringContaining("storage unavailable") });
  });

  it("restores a validated backup over damaged JSON", async () => {
    const damaged = "{invalid json";
    await LocalStorage.setItem(CONFIG_STORAGE_KEY, damaged);
    const loaded = await loadConfig();
    expect(loaded.status).toBe("error");
    expect(loaded.recoveryToken).toBe(damaged);

    const backup = makeConfig([makeSection()], [makeUrlItem()]);
    const validated = parseConfigJson(JSON.stringify(backup));
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;
    await saveRecoveredConfig(validated.config, loaded.recoveryToken!);
    expect((await loadConfig()).config?.items).toHaveLength(1);
  });

  it("resets damaged JSON to validated defaults", async () => {
    const damaged = "{invalid json";
    await LocalStorage.setItem(CONFIG_STORAGE_KEY, damaged);
    const loaded = await loadConfig();
    const defaults = buildDefaultConfig(emptyCatalog());
    await saveRecoveredConfig(defaults, loaded.recoveryToken!);
    expect((await loadConfig()).status).toBe("ok");
  });

  it("does not write an invalid replacement", async () => {
    const damaged = "{invalid json";
    await LocalStorage.setItem(CONFIG_STORAGE_KEY, damaged);
    const loaded = await loadConfig();
    const invalid = { ...makeConfig([makeSection()], []), version: 99 } as unknown as HubConfig;
    await expect(saveRecoveredConfig(invalid, loaded.recoveryToken!)).rejects.toThrow("invalid");
    await expect(LocalStorage.getItem(CONFIG_STORAGE_KEY)).resolves.toBe(damaged);
  });

  it("rejects recovery when storage changed after confirmation", async () => {
    const damaged = "{invalid json";
    await LocalStorage.setItem(CONFIG_STORAGE_KEY, damaged);
    const loaded = await loadConfig();
    const concurrent = makeConfig([makeSection()], []);
    await saveConfig(concurrent);

    await expect(saveRecoveredConfig(makeConfig([makeSection()], []), loaded.recoveryToken!)).rejects.toBeInstanceOf(
      ConfigConflictError,
    );
    expect((await loadConfig()).config?.updatedAt).toBe(concurrent.updatedAt);
  });

  it("rejects ordinary stale writes after the config was removed", async () => {
    const base = makeConfig([makeSection()], []);
    await saveConfig(base);
    await LocalStorage.removeItem(CONFIG_STORAGE_KEY);
    await expect(saveConfigIfCurrent(base, base.updatedAt)).rejects.toBeInstanceOf(ConfigConflictError);
  });
});
