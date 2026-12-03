/** LV = floor(log2(asset / 100)), never below 0. 100g is LV0, 200g LV1. */
export function assetLevel(totalAsset: number): number {
    const asset = Math.max(0, Number(totalAsset) || 0);
    if (asset < 100) return 0;
    return Math.max(0, Math.floor(Math.log2(asset / 100)));
}
