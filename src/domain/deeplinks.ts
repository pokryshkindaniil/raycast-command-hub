import type { HubItem } from "./types";

const DEFAULT_SCHEME = "raycast";

export interface DeeplinkOptions {
  raycastVersion?: string;
  scheme?: string;
}

function schemePrefix(scheme?: string): string {
  const value = (scheme || process.env.RAYCAST_SCHEME || DEFAULT_SCHEME).replace(/:\/\/$/, "").replace(/:$/, "");
  return `${value}://`;
}

export function raycastMajorVersion(version?: string): number {
  const major = Number.parseInt((version || "").split(".")[0] || "", 10);
  return Number.isFinite(major) && major > 0 ? major : 1;
}

export function buildExtensionDeeplink(
  ownerOrAuthor: string,
  extensionName: string,
  commandName: string,
  scheme?: string,
): string {
  return `${schemePrefix(scheme)}extensions/${encodeURIComponent(ownerOrAuthor)}/${encodeURIComponent(
    extensionName,
  )}/${encodeURIComponent(commandName)}`;
}

export function buildScriptCommandDeeplink(commandSlug: string, options: DeeplinkOptions = {}): string {
  const prefix = schemePrefix(options.scheme);
  const slug = encodeURIComponent(commandSlug);
  return `${prefix}script-commands/${slug}`;
}

/** Rebuilds legacy/stale script links for the current Raycast while retaining same-command arguments. */
export function resolveScriptCommandDeeplink(
  commandSlug: string,
  savedDeeplink: string | undefined,
  options: DeeplinkOptions = {},
): string {
  const canonical = buildScriptCommandDeeplink(commandSlug, options);
  if (!savedDeeplink?.trim()) return canonical;
  try {
    const saved = new URL(savedDeeplink.trim());
    const savedSlug = decodeURIComponent(saved.pathname.split("/").filter(Boolean).at(-1) ?? "");
    if (isScriptCommandDeeplink(saved.toString()) && savedSlug === commandSlug) {
      if (!options.raycastVersion && !options.scheme) return saved.toString();
      const refreshed = new URL(canonical);
      refreshed.search = saved.search;
      refreshed.hash = saved.hash;
      return refreshed.toString();
    }
  } catch {
    // Invalid or unrelated saved links are replaced by the command's current canonical link.
  }
  return canonical;
}

function hasCommandArguments(canonical: string, candidate: string | undefined): boolean {
  if (!candidate?.trim()) return false;
  try {
    const expected = new URL(canonical);
    const saved = new URL(candidate.trim());
    return (
      saved.protocol === expected.protocol &&
      saved.hostname === expected.hostname &&
      saved.pathname === expected.pathname &&
      (saved.search.length > 0 || saved.hash.length > 0)
    );
  } catch {
    return false;
  }
}

export function isRaycastDeeplink(value: string): boolean {
  try {
    const url = new URL(value.trim());
    if (!/^raycast(-[a-z0-9]+)?:$/i.test(url.protocol)) return false;
    return (
      (url.hostname === "extensions" && url.pathname.split("/").filter(Boolean).length >= 3) ||
      (url.hostname === "script-commands" && url.pathname.split("/").filter(Boolean).length >= 1) ||
      (url.hostname === "extensions" &&
        url.pathname.startsWith("/raycast/script-commands/") &&
        url.pathname.split("/").filter(Boolean).length >= 3)
    );
  } catch {
    return false;
  }
}

export function isRaycastCommandDeeplink(value: string): boolean {
  try {
    const url = new URL(value.trim());
    if (!/^raycast(-[a-z0-9]+)?:$/i.test(url.protocol)) return false;
    return (
      url.hostname === "extensions" &&
      !url.pathname.startsWith("/raycast/script-commands/") &&
      url.pathname.split("/").filter(Boolean).length >= 3
    );
  } catch {
    return false;
  }
}

export function isScriptCommandDeeplink(value: string): boolean {
  try {
    const url = new URL(value.trim());
    if (!/^raycast(-[a-z0-9]+)?:$/i.test(url.protocol)) return false;
    if (url.hostname === "script-commands") return url.pathname.split("/").filter(Boolean).length >= 1;
    return (
      url.hostname === "extensions" &&
      url.pathname.startsWith("/raycast/script-commands/") &&
      url.pathname.split("/").filter(Boolean).length >= 3
    );
  } catch {
    return false;
  }
}

export function isSafeExternalUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    if (!/^[a-z][a-z0-9+.-]*:$/i.test(url.protocol)) return false;
    return !["file:", "javascript:", "data:", "vbscript:"].includes(url.protocol.toLocaleLowerCase());
  } catch {
    return false;
  }
}

/** Resolves the exact URL/deeplink that should be handed to Raycast's open(). */
export function resolveItemTarget(item: HubItem, options: DeeplinkOptions = {}): string {
  switch (item.type) {
    case "application":
      return item.target.path;
    case "url":
      return item.target.url;
    case "file":
      return item.target.path;
    case "script-command": {
      return resolveScriptCommandDeeplink(item.target.commandSlug, item.target.deeplink, options);
    }
    case "raycast-command": {
      const { ownerOrAuthor, extensionName, commandName, deeplink } = item.target;
      if (ownerOrAuthor && extensionName && commandName) {
        const canonical = buildExtensionDeeplink(ownerOrAuthor, extensionName, commandName, options.scheme);
        if (hasCommandArguments(canonical, deeplink)) return deeplink!.trim();
        return buildExtensionDeeplink(ownerOrAuthor, extensionName, commandName, options.scheme);
      }
      if (deeplink?.trim()) return deeplink.trim();
      throw new Error("This Raycast command has no launch target.");
    }
  }
}
