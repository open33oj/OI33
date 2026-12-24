import { auctionColl } from './auction';
import { blindboxColl } from './blindbox';
import { assetLevel } from './asset-rules';
import { ensureCurrentCatCanPrice } from './cat/can';
import { medalColl, userMedalColl } from './medal/definition';
import { medalCategoryOf } from './medal/rules';
import { userColl } from './user';

export interface AssetValuation {
    buyPrice: number;
    sellPrice: number;
    /** Can-value of one copy of each medal (auction price, blind-box price, or 0). */
    medalCanValue: Map<string, number>;
    /** Medal category; a missing entry means the medal definition no longer exists. */
    medalCategory: Map<string, string>;
}

export interface AssetBalance {
    cat_food: number;
    cat_can: number;
}

export interface AssetStats {
    medalCount: number;
    medalAsset: number;
    totalAsset: number;
    level: number;
}

const VALUATION_TTL_MS = 60 * 1000;
let cachedValuation: { at: number; value: AssetValuation } | null = null;

function number(value: unknown) {
    return Math.max(0, Math.floor(Number(value) || 0));
}

/**
 * Current prices used by the asset ranking: cat cans are valued at the current
 * buy price, campaign medals at the best current auction price (or latest
 * settled price), and blind-box-only medals at the cheapest open box price.
 * The price/auction data changes slowly, so the whole valuation is cached
 * briefly; this keeps the LV shown on every page identical to the ranking page
 * without issuing the same four queries on every request.
 */
export async function getAssetValuation(): Promise<AssetValuation> {
    if (cachedValuation && Date.now() - cachedValuation.at < VALUATION_TTL_MS) {
        return cachedValuation.value;
    }
    let buyPrice = 0;
    let sellPrice = 0;
    try {
        const price = await ensureCurrentCatCanPrice();
        buyPrice = number(price?.buyPrice);
        sellPrice = number(price?.sellPrice);
    } catch (e) {
        console.error('[oi33] asset valuation: failed to load current cat-can price:', e);
    }
    let medals: any[] = [];
    let auctions: any[] = [];
    let pools: any[] = [];
    try {
        [medals, auctions, pools] = await Promise.all([
            medalColl.find({}).toArray(),
            auctionColl.find({}).toArray(),
            blindboxColl.find({}).toArray(),
        ]);
    } catch (e) {
        console.error('[oi33] asset valuation: failed to load medal prices:', e);
    }

    const medalCategory = new Map<string, string>();
    for (const medal of medals) {
        medalCategory.set(String(medal._id), medalCategoryOf(medal));
    }

    const activePrice = new Map<string, number>();
    const settledPrice = new Map<string, number>();
    const settledAt = new Map<string, number>();
    for (const auction of auctions) {
        const medalId = String(auction.medalId);
        if (auction.status === 'active') {
            const price = number(auction.highestBid ?? auction.startPrice);
            if (price > (activePrice.get(medalId) || 0)) activePrice.set(medalId, price);
        } else if (auction.status === 'settled' && auction.winner != null) {
            const at = new Date(auction.settledAt || auction.createdAt).getTime();
            if (at > (settledAt.get(medalId) || 0)) {
                settledAt.set(medalId, at);
                settledPrice.set(medalId, number(auction.settlePrice ?? auction.highestBid));
            }
        }
    }
    const auctionPrice = new Map<string, number>();
    for (const medalId of new Set([...activePrice.keys(), ...settledPrice.keys()])) {
        auctionPrice.set(medalId, activePrice.get(medalId) ?? settledPrice.get(medalId) ?? 0);
    }

    const blindboxPrice = new Map<string, number>();
    const blindboxFallback = new Map<string, number>();
    const now = Date.now();
    for (const pool of pools) {
        const price = number(pool.price);
        if (!price) continue;
        const open = pool.openAt ? new Date(pool.openAt).getTime() <= now : true;
        const current = pool.enabled !== false && open;
        for (const item of (pool.items || [])) {
            const medalId = String(item?.medalId || '');
            if (!medalId) continue;
            if (current) {
                const old = blindboxPrice.get(medalId);
                if (!old || price < old) blindboxPrice.set(medalId, price);
            }
            const oldFallback = blindboxFallback.get(medalId);
            if (!oldFallback || price < oldFallback) blindboxFallback.set(medalId, price);
        }
    }

    const medalCanValue = new Map<string, number>();
    const medalIds = new Set<string>([
        ...medalCategory.keys(),
        ...auctionPrice.keys(),
        ...blindboxPrice.keys(),
        ...blindboxFallback.keys(),
    ]);
    for (const medalId of medalIds) {
        medalCanValue.set(
            medalId,
            auctionPrice.get(medalId)
                ?? blindboxPrice.get(medalId)
                ?? blindboxFallback.get(medalId)
                ?? 0,
        );
    }

    const value: AssetValuation = {
        buyPrice,
        sellPrice,
        medalCanValue,
        medalCategory,
    };
    cachedValuation = { at: Date.now(), value };
    return value;
}

/**
 * Compute the exact asset totals used by the ranking page for a batch of users.
 * Balances are passed in by callers that already loaded `oi33_user`; medals are
 * loaded in one query for the whole batch.
 */
export async function computeAssetStats(
    uids: number[],
    balances: Record<number, AssetBalance>,
    valuation?: AssetValuation,
): Promise<Map<number, AssetStats>> {
    const ids = [...new Set(uids.map(Number)
        .filter((uid) => Number.isSafeInteger(uid) && uid > 0))];
    const stats = new Map<number, AssetStats>();
    for (const uid of ids) {
        stats.set(uid, {
            medalCount: 0, medalAsset: 0, totalAsset: 0, level: 0,
        });
    }
    if (!ids.length) return stats;
    const val = valuation || await getAssetValuation();
    let grants: any[] = [];
    try {
        grants = await userMedalColl.find(
            { uid: { $in: ids } },
            { projection: { uid: 1, medalId: 1, count: 1 } },
        ).toArray();
    } catch (e) {
        console.error('[oi33] asset valuation: failed to load user medals:', e);
    }
    for (const grant of grants) {
        const uid = Number(grant.uid);
        const stat = stats.get(uid);
        if (!stat) continue;
        const medalId = String(grant.medalId);
        const category = val.medalCategory.get(medalId);
        // Match the ranking: grants for definitions that were removed do not
        // contribute to the asset total.
        if (!category) continue;
        const copies = category === 'manual' ? Math.max(1, number(grant.count) || 1) : 1;
        const cans = val.medalCanValue.get(medalId) ?? 0;
        stat.medalCount += copies;
        stat.medalAsset += copies * cans * val.buyPrice;
    }
    for (const uid of ids) {
        const stat = stats.get(uid);
        if (!stat) continue;
        const balance = balances[uid] || { cat_food: 0, cat_can: 0 };
        stat.totalAsset = number(balance.cat_food)
            + number(balance.cat_can) * val.buyPrice
            + stat.medalAsset;
        stat.level = assetLevel(stat.totalAsset);
    }
    return stats;
}

export async function getAssetLevels(
    uids: number[],
    balances: Record<number, AssetBalance>,
): Promise<Record<number, number>> {
    const stats = await computeAssetStats(uids, balances);
    const levels: Record<number, number> = {};
    for (const [uid, stat] of stats) levels[uid] = stat.level;
    return levels;
}

/** Load balances for callers that only have uids. */
export async function getAssetBalances(uids: number[]): Promise<Record<number, AssetBalance>> {
    const ids = [...new Set(uids.map(Number)
        .filter((uid) => Number.isSafeInteger(uid) && uid > 0))];
    if (!ids.length) return {};
    const balances: Record<number, AssetBalance> = {};
    for (const uid of ids) balances[uid] = { cat_food: 0, cat_can: 0 };
    try {
        const rows = await userColl.find(
            { _id: { $in: ids } },
            { projection: { cat_food: 1, cat_can: 1 } },
        ).toArray();
        for (const row of rows) {
            const uid = Number((row as any)._id);
            balances[uid] = {
                cat_food: number((row as any).cat_food),
                cat_can: number((row as any).cat_can),
            };
        }
    } catch (e) {
        console.error('[oi33] asset valuation: failed to load balances:', e);
    }
    return balances;
}
