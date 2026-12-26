// Wiki search/indexing via Sonic. The index is intentionally separate from the
// CRUD model so every write path can re-index a single page without touching
// search code. All searches fall back to MongoDB when Sonic is disabled or
// unavailable, so wiki browsing never depends on the search service.

import { Oi33Wiki } from './types';
import { wikiCatGetAll, wikiColl } from './wiki';
import {
    SONIC_INDEX_LANG,
    sonicEnabled,
    sonicFlushCollection,
    sonicFlushObject,
    sonicLanguage,
    sonicPush,
    sonicQuery,
    sonicQueryVariants,
} from './sonic';

const SEARCH_LIMIT = 100;
const CJK_RUN_RE = /[\u3400-\u9fff]+/g;

export interface WikiSearchOptions {
    category?: string;
    stage?: number;
    page?: number;
    pageSize?: number;
}

export interface WikiSearchResult {
    docs: Oi33Wiki[];
    total: number;
    upcount: number;
}

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function pageSlice(docs: Oi33Wiki[], options: WikiSearchOptions) {
    const page = Math.max(1, Math.floor(options.page || 1));
    const pageSize = Math.max(1, Math.floor(options.pageSize || 20));
    const total = docs.length;
    return {
        total,
        upcount: Math.ceil(total / pageSize),
        docs: docs.slice((page - 1) * pageSize, page * pageSize),
    };
}

function cjkGrams(text: string): string[] {
    const grams = new Set<string>();
    for (const run of text.match(CJK_RUN_RE) || []) {
        for (let len = 1; len <= 4; len++) {
            for (let i = 0; i + len <= run.length; i++) {
                grams.add(run.slice(i, i + len));
            }
        }
    }
    return Array.from(grams);
}

function wikiTitleText(doc: Oi33Wiki): string {
    const roadmap = doc.roadmap;
    return [
        doc.title,
        ...(doc.keywords || []),
        ...(roadmap?.stages || []),
        ...(roadmap?.chapters || []),
        ...(roadmap?.points || []),
        ...(roadmap?.categories || []),
        ...(roadmap?.gesp || []),
        ...(roadmap?.difficulties || []),
        doc.pageType || '',
    ].filter(Boolean).join(' ');
}

function wikiKeywordText(doc: Oi33Wiki): string {
    const title = wikiTitleText(doc);
    return [title, ...cjkGrams(title)].join(' ');
}

async function pushWikiPage(doc: Oi33Wiki): Promise<void> {
    const id = doc._id;
    await Promise.all([
        sonicPush('wiki', 'wiki@title', id, wikiTitleText(doc), { lang: SONIC_INDEX_LANG }),
        sonicPush('wiki', 'wiki@keywords', id, wikiKeywordText(doc), { lang: SONIC_INDEX_LANG }),
        sonicPush('wiki', 'wiki@content', id, doc.content || '', { lang: SONIC_INDEX_LANG }),
    ]);
}

export async function wikiSearchIndexPage(doc: Oi33Wiki): Promise<boolean> {
    if (!sonicEnabled()) return false;
    try {
        await pushWikiPage(doc);
        return true;
    } catch (e) {
        console.warn(`[oi33] wiki search index skipped for ${doc._id}:`, (e as Error).message || e);
        return false;
    }
}

export async function wikiSearchIndexById(id: string): Promise<boolean> {
    const doc = await wikiColl.findOne({ _id: id });
    if (!doc) return false;
    return await wikiSearchIndexPage(doc);
}

export async function wikiSearchDeleteIndex(id: string): Promise<void> {
    if (!sonicEnabled()) return;
    try {
        await Promise.all([
            sonicFlushObject('wiki', 'wiki@title', id),
            sonicFlushObject('wiki', 'wiki@keywords', id),
            sonicFlushObject('wiki', 'wiki@content', id),
        ]);
    } catch (e) {
        console.warn(`[oi33] wiki search index delete skipped for ${id}:`, (e as Error).message || e);
    }
}

export async function wikiSearchReindex(report?: (payload: { message: string }) => void): Promise<{ total: number; indexed: number; failed: number }> {
    if (!sonicEnabled()) throw new Error('Sonic is disabled');
    await sonicFlushCollection('wiki');
    const docs = await wikiColl.find({}).toArray();
    let indexed = 0;
    let failed = 0;
    for (const doc of docs) {
        try {
            await pushWikiPage(doc);
            indexed++;
        } catch (e) {
            failed++;
            console.warn(`[oi33] wiki search reindex failed for ${doc._id}:`, (e as Error).message || e);
        }
        if (report && (indexed + failed) % 20 === 0) report({ message: `${indexed + failed}/${docs.length} pages indexed` });
    }
    report?.({ message: `${docs.length} pages indexed, ${failed} failed` });
    return { total: docs.length, indexed, failed };
}

function fallbackFilter(terms: string, options: WikiSearchOptions) {
    const regex = new RegExp(escapeRegExp(terms), 'i');
    const filter: Record<string, any> = {
        $or: [
            { title: regex },
            { content: regex },
            { keywords: regex },
            { 'roadmap.points': regex },
            { 'roadmap.chapters': regex },
            { 'roadmap.stages': regex },
            { 'roadmap.categories': regex },
            { 'roadmap.gesp': regex },
        ],
    };
    if (options.category) filter.category = options.category;
    if (options.stage) filter['roadmap.stageIndexes'] = options.stage;
    return filter;
}

async function fallbackSearch(terms: string, options: WikiSearchOptions): Promise<WikiSearchResult> {
    const filter = fallbackFilter(terms, options);
    const docs = await wikiColl.find(filter).sort({ title: 1 }).toArray();
    return pageSlice(docs, { ...options, page: options.page || 1 });
}

async function fallbackByStage(options: WikiSearchOptions): Promise<WikiSearchResult> {
    if (!options.stage) return pageSlice([], options);
    const filter: Record<string, any> = { 'roadmap.stageIndexes': options.stage };
    if (options.category) filter.category = options.category;
    const docs = await wikiColl.find(filter).toArray();
    const categories = await wikiCatGetAll();
    const catOrder = new Map(categories.map((c) => [c._id, c.order]));
    docs.sort((a, b) => (
        (catOrder.get(a.category) ?? 999) - (catOrder.get(b.category) ?? 999)
        || a.order - b.order
        || a.title.localeCompare(b.title, 'zh-CN')
    ));
    return pageSlice(docs, options);
}

export async function wikiSearchQuery(terms: string, options: WikiSearchOptions = {}): Promise<WikiSearchResult> {
    const query = String(terms || '').trim().slice(0, 200);
    if (!query) {
        if (options.stage) return await fallbackByStage(options);
        return await fallbackSearch('', options);
    }
    if (!sonicEnabled()) return await fallbackSearch(query, options);
    try {
        const variants = sonicQueryVariants(query);
        const queryBucket = async (bucket: string) => {
            const results = await Promise.all(variants.map((term) => sonicQuery(
                'wiki', bucket, term, { limit: SEARCH_LIMIT, lang: sonicLanguage(term) },
            )));
            return results.flat();
        };
        const [titleHits, keywordHits, contentHits] = await Promise.all([
            queryBucket('wiki@title'),
            queryBucket('wiki@keywords'),
            queryBucket('wiki@content'),
        ]);
        const scores = new Map<string, number>();
        const add = (ids: string[], score: number) => {
            for (const id of ids) scores.set(id, Math.max(scores.get(id) || 0, score));
        };
        add(titleHits, 3);
        add(keywordHits, 2);
        add(contentHits, 1);
        if (!scores.size) return await fallbackSearch(query, options);
        const filter: Record<string, any> = { _id: { $in: Array.from(scores.keys()) } };
        if (options.category) filter.category = options.category;
        if (options.stage) filter['roadmap.stageIndexes'] = options.stage;
        const docs = await wikiColl.find(filter).toArray();
        if (!docs.length) return await fallbackSearch(query, options);
        docs.sort((a, b) => (
            (scores.get(b._id) || 0) - (scores.get(a._id) || 0)
            || a.title.localeCompare(b.title, 'zh-CN')
        ));
        return pageSlice(docs, options);
    } catch (e) {
        console.warn('[oi33] Sonic wiki search failed; falling back to MongoDB:', (e as Error).message || e);
        return await fallbackSearch(query, options);
    }
}

export async function wikiSearchByStage(options: WikiSearchOptions): Promise<WikiSearchResult> {
    return await fallbackByStage(options);
}

export async function wikiSearchStageOptions(): Promise<Array<{ index: number; name: string }>> {
    const docs = await wikiColl.find(
        { 'roadmap.stageIndexes': { $exists: true } },
        { projection: { roadmap: 1 } },
    ).toArray();
    const stages = new Map<number, string>();
    for (const doc of docs) {
        const roadmap = doc.roadmap;
        if (!roadmap?.stageIndexes) continue;
        roadmap.stageIndexes.forEach((index, i) => {
            if (!stages.has(index)) stages.set(index, roadmap.stages?.[i] || `阶段 ${index}`);
        });
    }
    return Array.from(stages.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([index, name]) => ({ index, name }));
}

