import { beforeAll, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchItem, openCatalogEntry, revealItem, type LaunchApi } from "../src/launch/open-item";
import { makeApplicationItem, makeUrlItem } from "./helpers";
import type { Catalog } from "../src/domain/catalog";

let appPath = "";
const catalog: Catalog = {
  applications: [],
  commands: [],
  scripts: [],
  warnings: [],
  scannedAt: "now",
};
const api = (): LaunchApi => ({
  closeMainWindow: vi.fn(async () => undefined),
  open: vi.fn(async () => undefined),
  showInFinder: vi.fn(async () => undefined),
  launchCommand: vi.fn(async () => undefined),
});

describe("launch adapters", () => {
  beforeAll(async () => {
    appPath = join(await mkdtemp(join(tmpdir(), "command-hub-launch-")), "Test App.app");
    await mkdir(appPath);
    catalog.applications.push({ name: "Test App", path: appPath, bundleId: "com.example.test" });
  });

  it.each([
    ["url", makeUrlItem({ target: { url: "https://example.com" } })],
    ["application", makeApplicationItem({ target: { path: appPath, bundleId: "com.example.test" } })],
  ])("launches a %s through Raycast open", async (_type, item) => {
    const mocked = api();
    await launchItem(item, catalog, mocked);
    expect(mocked.open).toHaveBeenCalledTimes(1);
    expect(mocked.closeMainWindow).toHaveBeenCalledWith({ clearRootSearch: true });
  });

  it("propagates open failures", async () => {
    const mocked = api();
    mocked.open = vi.fn(async () => {
      throw new Error("open failed");
    });
    await expect(launchItem(makeUrlItem(), catalog, mocked)).rejects.toThrow("open failed");
  });

  it("launches installed Raycast commands through launchCommand", async () => {
    catalog.commands.push({
      id: "acme/tools/run",
      ownerOrAuthor: "acme",
      extensionName: "tools",
      extensionTitle: "Tools",
      commandName: "run",
      commandTitle: "Run",
      description: "",
      extensionDescription: "",
      categories: [],
      manifestPath: "/tmp/tools/manifest.json",
    });
    const mocked = api();
    await launchItem(
      {
        ...makeUrlItem(),
        type: "raycast-command",
        target: { ownerOrAuthor: "acme", extensionName: "tools", commandName: "run" },
      } as never,
      catalog,
      mocked,
    );
    expect(mocked.launchCommand).toHaveBeenCalledWith({
      name: "run",
      type: "userInitiated",
      extensionName: "tools",
      ownerOrAuthorName: "acme",
    });
    expect(mocked.open).not.toHaveBeenCalled();
  });

  it("launches catalog Raycast commands as user initiated commands", async () => {
    const command = {
      id: "raycast/github/my-pull-requests",
      ownerOrAuthor: "raycast",
      extensionName: "github",
      extensionTitle: "GitHub",
      commandName: "my-pull-requests",
      commandTitle: "My Pull Requests",
      description: "",
      extensionDescription: "",
      categories: [],
      manifestPath: "/tmp/github/manifest.json",
    };
    const mocked = api();
    await openCatalogEntry(command, mocked);
    expect(mocked.launchCommand).toHaveBeenCalledWith({
      name: command.commandName,
      type: "userInitiated",
      extensionName: command.extensionName,
      ownerOrAuthorName: command.ownerOrAuthor,
    });
    expect(mocked.open).not.toHaveBeenCalled();
  });

  it("uses Raycast's official script deeplink helper for catalog scripts", async () => {
    const mocked = api();
    await openCatalogEntry(
      {
        id: "/scripts/zen-personal.sh",
        path: "/scripts/zen-personal.sh",
        title: "Zen Personal",
        description: "",
        mode: "silent",
        commandSlug: "zen-personal",
        duplicateSlug: false,
      },
      mocked,
    );
    expect(mocked.open).toHaveBeenCalledWith("raycast://script-commands/zen-personal");
  });

  it("keeps copied deeplinks with saved arguments", async () => {
    const mocked = api();
    const customLink = "raycast://extensions/acme/tools/run?argument1=value";
    const item = {
      ...makeUrlItem(),
      type: "raycast-command",
      target: {
        ownerOrAuthor: "acme",
        extensionName: "tools",
        commandName: "run",
        deeplink: customLink,
      },
    } as never;
    await launchItem(item, catalog, mocked);
    expect(mocked.open).toHaveBeenCalledWith(customLink);
    expect(mocked.launchCommand).not.toHaveBeenCalled();
  });

  it("updates a moved script path by its unique Raycast slug and launches the current deeplink", async () => {
    const moved = {
      id: "/scripts/new/zen.sh",
      path: "/scripts/new/zen.sh",
      title: "Zen Personal",
      description: "",
      mode: "silent",
      commandSlug: "zen-personal",
      duplicateSlug: false,
    };
    const localCatalog = { ...catalog, scripts: [moved] };
    const item = {
      ...makeUrlItem(),
      type: "script-command",
      target: {
        path: "/scripts/old/zen.sh",
        commandSlug: "zen-personal",
        deeplink: "raycast://script-commands/zen-personal",
      },
    } as never;
    const mocked = api();
    await launchItem(item, localCatalog, mocked);
    expect(mocked.open).toHaveBeenCalledWith("raycast://script-commands/zen-personal");
  });

  it("reports conflicting command slugs instead of launching an ambiguous script", async () => {
    const mocked = api();
    await expect(
      openCatalogEntry(
        {
          id: "/scripts/a.sh",
          path: "/scripts/a.sh",
          title: "Same Title",
          description: "",
          mode: "silent",
          commandSlug: "same-title",
          duplicateSlug: true,
        },
        mocked,
      ),
    ).rejects.toThrow("more than one discovered script");
    expect(mocked.open).not.toHaveBeenCalled();
  });

  it("falls back to a saved deeplink when the command is not in the catalog", async () => {
    const mocked = api();
    const link = "raycast://extensions/acme/tools/run";
    const item = {
      ...makeUrlItem(),
      type: "raycast-command",
      target: { ownerOrAuthor: "acme", extensionName: "tools", commandName: "run", deeplink: link },
    } as never;
    await launchItem(item, { ...catalog, commands: [] }, mocked);
    expect(mocked.open).toHaveBeenCalledWith(link);
    expect(mocked.launchCommand).not.toHaveBeenCalled();
  });

  it("reveals local targets and propagates Finder failures", async () => {
    const mocked = api();
    const item = makeApplicationItem({ target: { path: appPath, bundleId: "com.example.test" } });
    await revealItem(item, catalog, mocked);
    expect(mocked.showInFinder).toHaveBeenCalledWith(item.target.path);
    mocked.showInFinder = vi.fn(async () => {
      throw new Error("finder failed");
    });
    await expect(revealItem(item, catalog, mocked)).rejects.toThrow("finder failed");
  });
});
