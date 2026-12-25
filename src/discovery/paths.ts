import { homedir } from "node:os";
import { join } from "node:path";
import { normalizeAbsolutePath } from "../utils/paths";

export function raycastConfigDirectory(): string {
  const raw = process.env.RAYCAST_SCHEME?.trim().toLocaleLowerCase() || "raycast";
  const safe = /^raycast(-[a-z0-9]+)?$/.test(raw) ? raw : "raycast";
  return join(homedir(), ".config", safe);
}

export function defaultExtensionsRoot(): string {
  return join(raycastConfigDirectory(), "extensions");
}

export function defaultScriptsRoot(): string {
  return join(raycastConfigDirectory(), "scripts");
}

/** Parses the user-controlled Command Hub setting; no Raycast internals are read. */
export function configuredScriptRoots(value?: string): string[] {
  const entries = value?.trim() ? value.split(/[\n,;]/) : [defaultScriptsRoot()];
  const roots: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const root = normalizeAbsolutePath(entry);
    if (!root || seen.has(root)) continue;
    seen.add(root);
    roots.push(root);
  }
  return roots.length > 0 ? roots : [defaultScriptsRoot()];
}
