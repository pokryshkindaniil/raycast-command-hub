import { existsSync } from "node:fs";
import type { Catalog, DiscoveredApplication } from "./catalog";
import { findCommand, findScriptForItem } from "./catalog";
import type { HubItem } from "./types";

export type AvailabilityState = "available" | "installed" | "unverified" | "missing";

export interface ItemAvailability {
  state: AvailabilityState;
  label: string;
  message?: string;
}

export type PathExists = (path: string) => boolean;

function findApplication(
  item: Extract<HubItem, { type: "application" }>,
  catalog: Catalog,
): DiscoveredApplication | undefined {
  const bundleId = item.target.bundleId?.toLocaleLowerCase();
  return catalog.applications.find(
    (app) => (bundleId && app.bundleId?.toLocaleLowerCase() === bundleId) || app.path === item.target.path,
  );
}

export function getItemAvailability(
  item: HubItem,
  catalog: Catalog,
  exists: PathExists = existsSync,
): ItemAvailability {
  switch (item.type) {
    case "application": {
      const catalogApp = findApplication(item, catalog);
      if (catalogApp && exists(catalogApp.path)) {
        return { state: "available", label: "Application" };
      }
      if (exists(item.target.path)) {
        return { state: "available", label: "Application" };
      }
      return {
        state: "missing",
        label: "App not found",
        message: `The app is no longer at ${item.target.path}.`,
      };
    }
    case "raycast-command": {
      const { ownerOrAuthor, extensionName, commandName, deeplink } = item.target;
      if (ownerOrAuthor && extensionName && commandName) {
        const command = findCommand(catalog, ownerOrAuthor, extensionName, commandName);
        if (command) {
          return {
            state: "installed",
            label: "Installed",
            message:
              "The command was found in the installed extension's manifest. Raycast does not expose whether the extension or command is disabled.",
          };
        }
        if (deeplink) {
          return {
            state: "unverified",
            label: "Unverified deeplink",
            message: "The command is not in the current catalog. Raycast will attempt the saved deeplink.",
          };
        }
        return {
          state: "missing",
          label: "Command not installed",
          message: `No manifest entry was found for ${ownerOrAuthor}/${extensionName}/${commandName}.`,
        };
      }
      if (deeplink) {
        return {
          state: "unverified",
          label: "Unverified deeplink",
          message: "This command was added from a copied deeplink and cannot be checked against a manifest.",
        };
      }
      return { state: "missing", label: "No target", message: "This command has no deeplink or source information." };
    }
    case "script-command": {
      const discovered = findScriptForItem(item, catalog);
      if (discovered) {
        if (discovered.duplicateSlug) {
          return {
            state: "unverified",
            label: "Ambiguous Script Command",
            message: `Multiple local scripts use the “${discovered.commandSlug}” Raycast slug. Rename one @raycast.title before launching.`,
          };
        }
        return {
          state: "unverified",
          label:
            discovered.path === item.target.path
              ? "Local script · Raycast unverified"
              : "Moved script · Raycast unverified",
          message:
            "Command Hub found this script locally. Raycast does not expose registered Script Directories or command availability, so launchability cannot be confirmed here.",
        };
      }
      if (item.target.deeplink && exists(item.target.path) === false) {
        return {
          state: "unverified",
          label: "Saved Script Command link",
          message:
            "The saved script path is missing. Raycast may still have the command registered; refresh the catalog or verify it in Raycast.",
        };
      }
      if (exists(item.target.path)) {
        return {
          state: "unverified",
          label: "Local file · Raycast unverified",
          message: "The file exists, but Command Hub could not confirm valid Raycast metadata or registration.",
        };
      }
      return {
        state: "missing",
        label: "Script not found",
        message: `The script file is no longer at ${item.target.path}.`,
      };
    }
    case "url":
      return { state: "available", label: "URL" };
    case "file": {
      if (exists(item.target.path)) {
        return { state: "available", label: item.target.isDirectory ? "Folder" : "File" };
      }
      return {
        state: "missing",
        label: "File not found",
        message: `The file is no longer at ${item.target.path}.`,
      };
    }
  }
}

export function isLaunchable(availability: ItemAvailability): boolean {
  return availability.state !== "missing";
}
