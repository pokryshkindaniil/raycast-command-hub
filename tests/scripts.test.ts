import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  discoverScriptCommands,
  discoverScriptCommandsInRoots,
  inspectScriptCommand,
  parseScriptMetadata,
} from "../src/discovery/scripts";
import { configuredScriptRoots } from "../src/discovery/paths";

const temporaryDirectories: string[] = [];

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "command-hub-scripts-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const ZEN_SCRIPT = `#!/bin/bash
# @raycast.schemaVersion 1
# @raycast.title Zen Personal
# @raycast.mode compact
# @raycast.packageName Zen
# @raycast.icon 🧭
# @raycast.description Open a personal Zen workspace.

echo "hello"
`;

async function writeScript(path: string, content = ZEN_SCRIPT, mode = 0o755): Promise<void> {
  await writeFile(path, content);
  await chmod(path, mode);
}

describe("script metadata parsing", () => {
  it("parses Raycast script metadata", () => {
    const result = parseScriptMetadata(ZEN_SCRIPT);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.metadata).toMatchObject({
      schemaVersion: "1",
      title: "Zen Personal",
      mode: "compact",
      packageName: "Zen",
      icon: "🧭",
      description: "Open a personal Zen workspace.",
    });
  });

  it("accepts language comment prefixes", () => {
    const result = parseScriptMetadata(
      ["// @raycast.schemaVersion 1", "// @raycast.title TypeScript Task", "// @raycast.mode silent"].join("\n"),
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.metadata.title).toBe("TypeScript Task");
  });

  it("requires schema version, title and a valid mode", () => {
    expect(parseScriptMetadata("#!/bin/bash\necho hi").ok).toBe(false);
    expect(parseScriptMetadata("# @raycast.schemaVersion 2\n# @raycast.title X\n# @raycast.mode silent").ok).toBe(
      false,
    );
    expect(parseScriptMetadata("# @raycast.schemaVersion 1\n# @raycast.mode silent").ok).toBe(false);
    expect(parseScriptMetadata("# @raycast.schemaVersion 1\n# @raycast.title X\n# @raycast.mode loud").ok).toBe(false);
    expect(parseScriptMetadata("# @raycast.schemaVersion 1\n# @raycast.title X\n# @raycast.mode inline").ok).toBe(true);
  });
});

describe("script inspection", () => {
  it("accepts an executable script and derives a command slug", async () => {
    const root = await temporaryDirectory();
    const path = join(root, "zen-personal.sh");
    await writeScript(path);
    const result = await inspectScriptCommand(path);
    expect(result.ok).toBe(true);
    expect(result.script).toMatchObject({
      title: "Zen Personal",
      commandSlug: "zen-personal",
      mode: "compact",
      packageName: "Zen",
      duplicateSlug: false,
    });
  });

  it("rejects missing, non-executable and unsupported files", async () => {
    const root = await temporaryDirectory();
    const path = join(root, "script.sh");
    await writeScript(path, ZEN_SCRIPT, 0o644);
    expect((await inspectScriptCommand(path)).ok).toBe(false);
    expect((await inspectScriptCommand(join(root, "missing.sh"))).ok).toBe(false);

    const unsupported = join(root, "readme.txt");
    await writeScript(unsupported);
    const unsupportedResult = await inspectScriptCommand(unsupported);
    expect(unsupportedResult.ok).toBe(false);
    if (!unsupportedResult.ok) expect(unsupportedResult.error).toContain("not supported");
  });

  it("rejects symlinks", async () => {
    const root = await temporaryDirectory();
    const target = join(root, "target.sh");
    const link = join(root, "link.sh");
    await writeScript(target);
    const { symlink } = await import("node:fs/promises");
    await symlink(target, link);
    const result = await inspectScriptCommand(link);
    expect(result.ok).toBe(false);
  });
});

describe("script discovery", () => {
  it("accepts absolute and ~/ roots, deduplicates them, and retains the legacy default", () => {
    expect(configuredScriptRoots("~/Scripts, /tmp/scripts\n~/Scripts")).toEqual([
      join(homedir(), "Scripts"),
      "/tmp/scripts",
    ]);
    expect(configuredScriptRoots()).toEqual([join(homedir(), ".config", "raycast", "scripts")]);
  });

  it("scans nested executable scripts and flags duplicate slugs", async () => {
    const root = await temporaryDirectory();
    await mkdir(join(root, "zen"));
    await writeScript(join(root, "zen", "zen-personal.sh"));
    await writeScript(join(root, "duplicate-one.sh"), ZEN_SCRIPT.replace("Zen Personal", "Same Title"));
    await writeScript(join(root, "duplicate-two.sh"), ZEN_SCRIPT.replace("Zen Personal", "Same Title"));
    await writeScript(join(root, "not-executable.sh"), ZEN_SCRIPT, 0o644);
    await writeFile(join(root, "notes.txt"), "not a script");

    const result = await discoverScriptCommands(root);
    expect(result.scripts).toHaveLength(3);
    expect(result.scripts.filter((script) => script.duplicateSlug)).toHaveLength(2);
    expect(result.warnings.some((warning) => warning.includes("share a title slug"))).toBe(true);
    expect(result.scripts.some((script) => script.path.endsWith("not-executable.sh"))).toBe(false);
    expect(result.scripts.some((script) => script.path.endsWith("notes.txt"))).toBe(false);
  });

  it("respects depth and file limits and handles a missing root", async () => {
    const root = await temporaryDirectory();
    await mkdir(join(root, "one", "two", "three"), { recursive: true });
    await writeScript(join(root, "one", "two", "three", "deep.sh"));
    const shallow = await discoverScriptCommands(root, { maxDepth: 1 });
    expect(shallow.scripts).toHaveLength(0);

    const missing = await discoverScriptCommands(join(root, "missing"));
    expect(missing.scripts).toEqual([]);
    expect(missing.warnings[0]).toContain("Script directory is unavailable");
  });

  it("scans several roots, removes overlap duplicates and flags cross-root slug conflicts", async () => {
    const root = await temporaryDirectory();
    const nested = join(root, "nested");
    await mkdir(nested);
    const shared = join(nested, "shared.sh");
    await writeScript(shared);
    await writeScript(join(root, "other.sh"), ZEN_SCRIPT.replace("Zen Personal", "Same Title"));
    await writeScript(join(nested, "same.sh"), ZEN_SCRIPT.replace("Zen Personal", "Same Title"));

    const result = await discoverScriptCommandsInRoots([root, nested]);
    const sharedRealPath = await realpath(shared);
    expect(result.scripts.filter((script) => script.path === sharedRealPath)).toHaveLength(1);
    expect(result.scripts).toHaveLength(3);
    expect(result.scripts.filter((script) => script.duplicateSlug)).toHaveLength(2);
    expect(result.warnings.some((warning) => warning.includes("ambiguous"))).toBe(true);
  });

  it("discovers root-level and nested files in separate configured directories", async () => {
    const first = await temporaryDirectory();
    const second = await temporaryDirectory();
    await mkdir(join(second, "nested"));
    await writeScript(join(first, "root.sh"));
    await writeScript(join(second, "nested", "nested.sh"), ZEN_SCRIPT.replace("Zen Personal", "Nested Task"));
    const result = await discoverScriptCommandsInRoots([first, second]);
    expect(result.scripts.map((script) => script.commandSlug).sort()).toEqual(["nested-task", "zen-personal"]);
  });
});
