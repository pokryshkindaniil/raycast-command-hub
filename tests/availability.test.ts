import { describe, expect, it } from "vitest";
import { getItemAvailability, isLaunchable } from "../src/domain/availability";
import { emptyCatalog, type Catalog } from "../src/domain/catalog";
import type { HubItem } from "../src/domain/types";
import { makeApplicationItem, makeUrlItem } from "./helpers";

const catalog: Catalog = {
  ...emptyCatalog(),
  applications: [
    {
      name: "Test App",
      path: "/Applications/Test App.app",
      bundleId: "com.example.test",
    },
  ],
  commands: [
    {
      id: "raycast/github/my-pull-requests",
      ownerOrAuthor: "raycast",
      extensionName: "github",
      extensionTitle: "GitHub",
      commandName: "my-pull-requests",
      commandTitle: "My Pull Requests",
      description: "",
      extensionDescription: "",
      categories: [],
      manifestPath: "/extensions/github/package.json",
    },
  ],
};

const exists = (path: string) => path.startsWith("/Applications/Test App.app") || path === "/Users/test/file.txt";

describe("item availability", () => {
  it("finds applications by bundle id and path", () => {
    expect(getItemAvailability(makeApplicationItem(), catalog, exists).state).toBe("available");
    const moved = makeApplicationItem({
      target: { path: "/Applications/Old.app", bundleId: "com.example.test" },
    });
    expect(getItemAvailability(moved, catalog, exists).state).toBe("available");
  });

  it("reports missing applications", () => {
    const missing = makeApplicationItem({
      target: { path: "/Applications/Gone.app", bundleId: "com.example.gone" },
    });
    const availability = getItemAvailability(missing, catalog, exists);
    expect(availability.state).toBe("missing");
    expect(isLaunchable(availability)).toBe(false);
  });

  it("distinguishes installed Raycast commands from missing and unverified ones", () => {
    const installed: HubItem = {
      ...makeUrlItem({ id: "installed" }),
      type: "raycast-command",
      target: {
        ownerOrAuthor: "raycast",
        extensionName: "github",
        commandName: "my-pull-requests",
      },
    } as HubItem;
    expect(getItemAvailability(installed, catalog, exists).state).toBe("installed");

    const missing: HubItem = {
      ...makeUrlItem({ id: "missing" }),
      type: "raycast-command",
      target: {
        ownerOrAuthor: "raycast",
        extensionName: "github",
        commandName: "not-there",
      },
    } as HubItem;
    expect(getItemAvailability(missing, catalog, exists).state).toBe("missing");

    const unverified: HubItem = {
      ...makeUrlItem({ id: "unverified" }),
      type: "raycast-command",
      target: { deeplink: "raycast://extensions/acme/tool/run" },
    } as HubItem;
    expect(getItemAvailability(unverified, catalog, exists).state).toBe("unverified");
    expect(isLaunchable(getItemAvailability(unverified, catalog, exists))).toBe(true);
  });

  it("checks script and file paths, and always treats URLs as available", () => {
    const script: HubItem = {
      ...makeUrlItem({ id: "script" }),
      type: "script-command",
      target: { path: "/Users/test/file.txt", commandSlug: "test" },
    } as HubItem;
    expect(getItemAvailability(script, catalog, exists).state).toBe("unverified");

    const file: HubItem = {
      ...makeUrlItem({ id: "file" }),
      type: "file",
      target: { path: "/Users/test/file.txt" },
    } as HubItem;
    expect(getItemAvailability(file, catalog, exists).state).toBe("available");

    expect(getItemAvailability(makeUrlItem(), catalog, exists).state).toBe("available");
  });

  it("recognizes a moved script by unique slug without claiming Raycast registration", () => {
    const script: HubItem = {
      ...makeUrlItem({ id: "script" }),
      type: "script-command",
      target: { path: "/old/zen.sh", commandSlug: "zen-personal" },
    };
    const movedCatalog: Catalog = {
      ...emptyCatalog(),
      scripts: [
        {
          id: "/new/zen.sh",
          path: "/new/zen.sh",
          title: "Zen Personal",
          description: "",
          mode: "silent",
          commandSlug: "zen-personal",
          duplicateSlug: false,
        },
      ],
    };
    const availability = getItemAvailability(script, movedCatalog, () => false);
    expect(availability.state).toBe("unverified");
    expect(availability.label).toContain("Moved script");
    expect(availability.message).toContain("cannot be confirmed");
  });

  it("marks a deleted script without a saved deeplink as missing", () => {
    const script: HubItem = {
      ...makeUrlItem({ id: "script" }),
      type: "script-command",
      target: { path: "/gone.sh", commandSlug: "gone" },
    };
    expect(getItemAvailability(script, catalog, () => false).state).toBe("missing");
  });
});
