import {
    DomainModel, SystemModel, UserModel,
} from 'hydrooj';
import { auctionColl } from './auction';
import { blindboxColl } from './blindbox';
import { assetLevel } from './asset-rules';
import { ensureCurrentCatCanPrice } from './cat/can';
import { medalColl, userMedalColl } from './medal/definition';
import { medalCategoryOf } from './medal/rules';
import { userColl } from './user';

export interface AssetRankingRow {
    uid: number;
    rank: number;
    level: number;
    catFood: number;
    catCan: number;
    medalCount: number;
    medalAsset: number;
    totalAsset: number;
    udoc?: any;
}

export interface AssetRankingResult {
    rows: AssetRankingRow[];
    page: number;
    pageSize: number;
    upcount: number;
    total: number;
    sellPrice: number;
    buyPrice: number;
    myRow: AssetRankingRow | null;
}

function number(value: unknown): number {
    return Math.max(0, Math.floor(Number(value) || 0));
}

/**
 * 资产排名：
 * - 猫粮 1g = 1；
 * - 猫罐头按当前市场卖出价（g/个）折算；
 * - 可售卖奖章优先用当前拍卖价（无出价用起拍价），没有当前拍卖则用最近一次成交价；
 * - 盲盒奖章按当前盲盒售价（猫罐头数）折算，多个盲盒取最低价；
 * - 一般奖章有重复数量（count）时按份数计。
 * 所有罐头价格最终都按当次市场卖出价换成猫粮。
 */
export async function buildAssetRanking(domainId: string, page = 1, viewerUid?: number): Promise<AssetRankingResult> {
    const pageSize = Math.max(1, Math.floor(Number(SystemModel.get('pagination.ranking')) || 100));
    const currentPage = Math.max(1, Math.floor(Number(page) || 1));

    let sellPrice = 0;
    let buyPrice = 0;
    try {
        const price = await ensureCurrentCatCanPrice();
        sellPrice = number(price?.sellPrice);
        buyPrice = number(price?.buyPrice);
    } catch (e) {
        console.error('[oi33] asset ranking: failed to load current cat-can price:', e);
    }

    const dudocs = await DomainModel.getMultiUserInDomain(domainId, { uid: { $gt: 1 }, join: true })
        .project<{ uid: number }>({ uid: 1 })
        .toArray();
    const uids = [...new Set(dudocs.map((dudoc) => Number(dudoc.uid)).filter((uid) => uid > 1))];
    if (!uids.length) {
        return {
            rows: [], page: 1, pageSize, upcount: 1, total: 0, sellPrice, buyPrice, myRow: null,
        };
    }

    const [balances, grants, medalDefs, auctions, pools] = await Promise.all([
        userColl.find({ _id: { $in: uids } })
            .project<{ _id: number; cat_food: number; cat_can: number }>({ cat_food: 1, cat_can: 1 })
            .toArray(),
        userMedalColl.find({ uid: { $in: uids } }).toArray(),
        medalColl.find({}).toArray(),
        auctionColl.find({}).toArray(),
        blindboxColl.find({}).toArray(),
    ]);

    const balanceMap = new Map<number, { catFood: number; catCan: number }>();
    for (const row of balances) {
        balanceMap.set(Number(row._id), {
            catFood: number(row.cat_food),
            catCan: number(row.cat_can),
        });
    }

    const medalMap = new Map<string, any>(medalDefs.map((medal) => [String(medal._id), medal]));
    const now = Date.now();

    // Current auction price per medal: highest active price wins; otherwise the
    // latest settled hammer price is the fallback.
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

    // Blind-box can price per medal. Current (enabled and already open) pools
    // take precedence; the cheapest pool is the conservative valuation.
    const blindboxPrice = new Map<string, number>();
    const blindboxFallback = new Map<string, number>();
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

    const medalStats = new Map<number, { count: number; value: number }>();
    for (const grant of grants) {
        const uid = Number(grant.uid);
        const medal = medalMap.get(String(grant.medalId));
        if (!medal) continue;
        const copies = medalCategoryOf(medal) === 'manual' ? Math.max(1, number(grant.count) || 1) : 1;
        const cans = auctionPrice.get(String(grant.medalId))
            ?? blindboxPrice.get(String(grant.medalId))
            ?? blindboxFallback.get(String(grant.medalId))
            ?? 0;
        const stat = medalStats.get(uid) || { count: 0, value: 0 };
        stat.count += copies;
        stat.value += copies * cans * buyPrice;
        medalStats.set(uid, stat);
    }

    const rows: AssetRankingRow[] = uids.map((uid) => {
        const balance = balanceMap.get(uid) || { catFood: 0, catCan: 0 };
        const medals = medalStats.get(uid) || { count: 0, value: 0 };
        return {
            uid,
            rank: 0,
            catFood: balance.catFood,
            catCan: balance.catCan,
            medalCount: medals.count,
            medalAsset: medals.value,
            totalAsset: balance.catFood + balance.catCan * buyPrice + medals.value,
            level: 0,
        };
    });
    rows.sort((a, b) => b.totalAsset - a.totalAsset
        || b.catFood - a.catFood
        || b.catCan - a.catCan
        || a.uid - b.uid);
    rows.forEach((row, index) => {
        row.rank = index + 1;
        row.level = assetLevel(row.totalAsset);
    });

    const upcount = Math.max(1, Math.ceil(rows.length / pageSize));
    const current = Math.min(upcount, currentPage);
    const pageRows = rows.slice((current - 1) * pageSize, current * pageSize);
    const udict = pageRows.length ? await UserModel.getList(domainId, pageRows.map((row) => row.uid)) : {};
    const rendered = pageRows
        .map((row) => {
            const udoc = (udict as any)[row.uid];
            if (udoc) udoc.oi33_asset_level = row.level;
            return { ...row, udoc };
        })
        .filter((row) => row.udoc);

    const myRow = viewerUid ? rows.find((row) => row.uid === Number(viewerUid)) || null : null;
    return {
        rows: rendered,
        page: current,
        pageSize,
        upcount,
        total: rows.length,
        sellPrice,
        buyPrice,
        myRow,
    };
}
