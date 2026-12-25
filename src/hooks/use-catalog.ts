import { useCallback, useMemo } from "react";
import { useCachedPromise } from "@raycast/utils";
import { getPreferenceValues } from "@raycast/api";
import { discoverCatalog } from "../discovery/catalog";
import { emptyCatalog, type Catalog } from "../domain/catalog";
import { configuredScriptRoots } from "../discovery/paths";

function discoverCurrentCatalog() {
  const preferences = getPreferenceValues<{ scriptDirectories?: string }>();
  return discoverCatalog({ scriptsRoots: configuredScriptRoots(preferences.scriptDirectories) });
}

export interface UseCatalogResult {
  catalog: Catalog;
  isLoading: boolean;
  error?: Error;
  refresh: () => Promise<Catalog>;
}

export function useCatalog(): UseCatalogResult {
  const { data, isLoading, error, mutate } = useCachedPromise(discoverCurrentCatalog, [], {
    keepPreviousData: true,
  });
  const fallback = useMemo(() => emptyCatalog(), []);
  const catalog = data ?? fallback;

  const refresh = useCallback(async () => {
    return mutate(discoverCurrentCatalog(), { shouldRevalidateAfter: false });
  }, [mutate]);

  return {
    catalog,
    isLoading: isLoading && !data,
    error: error instanceof Error ? error : undefined,
    refresh,
  };
}
