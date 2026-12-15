import { queryClient, useData } from "../../shell/query";

const ASSETS = ["layer-asset-version"];

/** A picture's bytes were replaced under the same reference. */
export function assetsChanged(): void {
  queryClient.setQueryData<number>(ASSETS, (version = 0) => version + 1);
}

export function useAssetVersion(): number {
  return (
    useData({
      queryKey: ASSETS,
      queryFn: async () => 0,
      initialData: 0,
      staleTime: Infinity,
    }).data ?? 0
  );
}
