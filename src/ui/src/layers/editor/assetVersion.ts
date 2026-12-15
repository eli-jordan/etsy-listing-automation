import { queryClient, useData } from "../../shell/query";

const ASSETS = ["layer-asset-version"];
const COMPONENTS = ["graphic-component-version"];

const bump = (key: string[]) => queryClient.setQueryData<number>(key, (version = 0) => version + 1);

function useVersion(queryKey: string[]): number {
  return (
    useData({ queryKey, queryFn: async () => 0, initialData: 0, staleTime: Infinity }).data ?? 0
  );
}

/** A picture's bytes were replaced under the same reference. */
export function assetsChanged(): void {
  bump(ASSETS);
}

export function useAssetVersion(): number {
  return useVersion(ASSETS);
}

/** A graphic component changed, so did every rendered image with a copy of it. */
export function componentsChanged(): void {
  bump(COMPONENTS);
}

/** What a rendered layered image's URL carries beside its own file's version. */
export function useRenderVersion(): number {
  return useVersion(ASSETS) + useVersion(COMPONENTS);
}
