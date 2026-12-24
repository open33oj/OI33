import {
    DomainModel, SystemModel, UserModel,
} from 'hydrooj';
import { computeAssetStats, getAssetValuation } from './asset-valuation';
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

function number(value: unknown) {
    return Math.max(0, Math.floor(Number(value) || 0));
}

/**
 * 资产排名：
 * - 猫粮 1g = 1；
 * - 猫罐头按当前市场买入价（g/个）折算；
 * - 可售卖奖章优先用当前拍卖价（无出价用起拍价），没有当前拍卖则用最近一次成交价；
 * - 盲盒奖章按当前盲盒售价（猫罐头数）折算，多个盲盒取最低价；
 * - 一般奖章有重复数量（count）时按份数计。
 * 所有罐头价格最终都按当次市场买入价换成猫粮。
 *
 * 具体的价格缓存与“每位用户的资产/等级”计算在 ./asset-valuation，用户列表上的
 * LV 与排名页共用同一套结果，避免两处口径不一致。
 */
export async function buildAssetRanking(domainId: string, page = 1, viewerUid?: number): Promise<AssetRankingResult> {
    const pageSize = Math.max(1, Math.floor(Number(SystemModel.get('pagination.ranking')) || 100));
    const currentPage = Math.max(1, Math.floor(Number(page) || 1));

    const valuation = await getAssetValuation();
    const sellPrice = valuation.sellPrice;
    const buyPrice = valuation.buyPrice;

    const dudocs = await DomainModel.getMultiUserInDomain(domainId, { uid: { $gt: 1 }, join: true })
        .project<{ uid: number }>({ uid: 1 })
        .toArray();
    const uids = [...new Set(dudocs.map((dudoc) => Number(dudoc.uid)).filter((uid) => uid > 1))];
    if (!uids.length) {
        return {
            rows: [], page: 1, pageSize, upcount: 1, total: 0, sellPrice, buyPrice, myRow: null,
        };
    }

    const balances = await userColl.find({ _id: { $in: uids } })
        .project<{ _id: number; cat_food: number; cat_can: number }>({ cat_food: 1, cat_can: 1 })
        .toArray();

    const balanceMap = new Map<number, { catFood: number; catCan: number }>();
    const balanceByUid: Record<number, { cat_food: number; cat_can: number }> = {};
    for (const row of balances) {
        const uid = Number(row._id);
        const catFood = number(row.cat_food);
        const catCan = number(row.cat_can);
        balanceMap.set(uid, { catFood, catCan });
        balanceByUid[uid] = { cat_food: catFood, cat_can: catCan };
    }

    const stats = await computeAssetStats(uids, balanceByUid, valuation);
    const rows: AssetRankingRow[] = uids.map((uid) => {
        const balance = balanceMap.get(uid) || { catFood: 0, catCan: 0 };
        const stat = stats.get(uid) || {
            medalCount: 0, medalAsset: 0, totalAsset: 0, level: 0,
        };
        return {
            uid,
            rank: 0,
            catFood: balance.catFood,
            catCan: balance.catCan,
            medalCount: stat.medalCount,
            medalAsset: stat.medalAsset,
            totalAsset: stat.totalAsset,
            level: stat.level,
        };
    });
    rows.sort((a, b) => b.totalAsset - a.totalAsset
        || b.catFood - a.catFood
        || b.catCan - a.catCan
        || a.uid - b.uid);
    rows.forEach((row, index) => {
        row.rank = index + 1;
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
