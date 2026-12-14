import { queryClient, useData } from "../../shell/query";

const KEY = ["layer-asset-version"];

export function assetsChanged(): void {
  queryClient.setQueryData<number>(KEY, (version = 0) => version + 1);
}

export function useAssetVersion(): number {
  return (
    useData({ queryKey: KEY, queryFn: async () => 0, initialData: 0, staleTime: Infinity }).data ??
    0
  );
}
