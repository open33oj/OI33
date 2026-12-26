// Sonic problem search + indexing, and the two OI33 search re-index scripts.
//
// The official @hydrooj/sonic provider does not pass the Chinese language hint
// and does not support paging beyond the first Sonic result page. OI33 talks to
// sonic-channel directly, passes LANG(cmn), and falls back to Hydros default
// MongoDB search whenever Sonic is disabled or unavailable.

import {
    Context,
    ProblemDoc,
    ProblemModel,
    ProblemSearchOptions,
    ProblemSearchResponse,
    Schema,
    SystemModel,
    iterateAllProblem,
    iterateAllProblemInDomain,
} from 'hydrooj';
import { oi33Model } from '../model';
import { getProblemStatementText } from './ai/problem-text';

const SONIC_PROBLEM_LIMIT = 100;

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function searchLimit(options?: ProblemSearchOptions): number {
    const limit = Number(options?.limit || SystemModel.get('pagination.problem') || 20);
    return Math.max(1, Math.min(SONIC_PROBLEM_LIMIT, Math.floor(limit)));
}

function searchSkip(options?: ProblemSearchOptions): number {
    return Math.max(0, Math.floor(Number(options?.skip || 0)));
}

async function directProblemHit(domainId: string, query: string): Promise<string | null> {
    let pdoc = await ProblemModel.get(
        domainId,
        Number.isSafeInteger(+query) ? +query : query,
        ProblemModel.PROJECTION_LIST,
    );
    if (!pdoc && /^P\d+$/.test(query)) {
        pdoc = await ProblemModel.get(domainId, +query.substring(1), ProblemModel.PROJECTION_LIST);
    }
    return pdoc ? `${pdoc.domainId}/${pdoc.docId}` : null;
}

async function fallbackProblemSearch(
    domainId: string,
    query: string,
    options?: ProblemSearchOptions,
): Promise<ProblemSearchResponse> {
    const limit = searchLimit(options);
    const skip = searchSkip(options);
    const escaped = escapeRegExp(query.toLowerCase());
    const regex = new RegExp(query.length >= 2 ? escaped : `^${escaped}`, 'i');
    const filter = {
        $or: [
            { pid: { $regex: regex } },
            { title: { $regex: regex } },
            { tag: query },
        ],
    };
    const projection: (keyof ProblemDoc)[] = ['domainId', 'docId', 'pid'];
    const pdocs = await ProblemModel.getMulti(domainId, filter, projection)
        .skip(skip).limit(limit).toArray();
    if (!skip) {
        const direct = await directProblemHit(domainId, query);
        if (direct && !pdocs.some((pdoc) => `${pdoc.domainId}/${pdoc.docId}` === direct)) {
            const directDoc = await ProblemModel.get(domainId, +direct.split('/')[1], projection);
            if (directDoc) pdocs.unshift(directDoc);
        }
    }
    const hits = Array.from(new Set(pdocs.map((pdoc) => `${pdoc.domainId}/${pdoc.docId}`))).slice(0, limit);
    const total = Math.max(hits.length, await ProblemModel.count(domainId, filter));
    return { hits, total, countRelation: 'eq' };
}

async function sonicProblemSearch(
    domainId: string,
    query: string,
    options?: ProblemSearchOptions,
): Promise<ProblemSearchResponse> {
    const limit = searchLimit(options);
    const skip = searchSkip(options);
    const variants = oi33Model.sonicQueryVariants(query);
    const queryBucket = async (bucket: string) => {
        const results = await Promise.all(variants.map((term) => oi33Model.sonicQuery(
            'problem', bucket, term, { limit: SONIC_PROBLEM_LIMIT, lang: oi33Model.sonicLanguage(term) },
        )));
        return results.flat();
    };
    const [titleHits, contentHits] = await Promise.all([
        queryBucket(`${domainId}@title`),
        queryBucket(`${domainId}@content`),
    ]);
    const direct = await directProblemHit(domainId, query);
    const all = Array.from(new Set([
        ...(direct ? [direct] : []),
        ...titleHits,
        ...contentHits,
    ]));
    if (!all.length) return await fallbackProblemSearch(domainId, query, options);
    return {
        hits: all.slice(skip, skip + limit),
        total: all.length,
        countRelation: all.length >= SONIC_PROBLEM_LIMIT ? 'gte' : 'eq',
    };
}

async function problemSearch(
    domainId: string,
    query: string,
    options?: ProblemSearchOptions,
): Promise<ProblemSearchResponse> {
    if (!query.trim() || !oi33Model.sonicEnabled()) {
        return await fallbackProblemSearch(domainId, query, options);
    }
    try {
        return await sonicProblemSearch(domainId, query, options);
    } catch (e) {
        console.warn('[oi33] Sonic problem search failed; falling back to MongoDB:', (e as Error).message || e);
        return await fallbackProblemSearch(domainId, query, options);
    }
}

function problemTitleText(pdoc: ProblemDoc): string {
    return [
        pdoc.pid || '',
        pdoc.title || '',
        ...(pdoc.tag || []),
    ].filter(Boolean).join(' ');
}

async function indexProblem(pdoc: ProblemDoc): Promise<void> {
    if (!oi33Model.sonicEnabled()) return;
    const domainId = pdoc.domainId;
    const id = `${domainId}/${pdoc.docId}`;
    const content = await getProblemStatementText(pdoc);
    await Promise.all([
        oi33Model.sonicPush('problem', `${domainId}@title`, id, problemTitleText(pdoc), {
            lang: oi33Model.SONIC_INDEX_LANG,
        }),
        (async () => {
            await oi33Model.sonicFlushObject('problem', `${domainId}@content`, id);
            if (content) {
                await oi33Model.sonicPush('problem', `${domainId}@content`, id, content, {
                    lang: oi33Model.SONIC_INDEX_LANG,
                });
            }
        })(),
    ]);
}

function safeIndexProblem(pdoc: ProblemDoc) {
    void indexProblem(pdoc).catch((e) => {
        console.warn(`[oi33] problem search indexing failed for ${pdoc.domainId}/${pdoc.docId}:`, (e as Error).message || e);
    });
}

export async function apply(ctx: Context) {
    // The provider is the only one in this deployment. The unique id avoids a
    // duplicate-module crash if someone later installs @hydrooj/sonic.
    ctx.provideModule('problemSearch', 'oi33-sonic', problemSearch);

    ctx.effect(() => () => {
        void oi33Model.closeSonicBridge().catch(() => {});
    });

    ctx.on('problem/add', (doc, docId) => {
        safeIndexProblem({ ...(doc as ProblemDoc), docId } as ProblemDoc);
    });
    ctx.on('problem/edit', (pdoc) => {
        safeIndexProblem(pdoc as ProblemDoc);
    });
    (ctx as any).on('problem/setStatements', async (domainId: string, docId: number) => {
        try {
            const pdoc = await ProblemModel.get(domainId, docId);
            if (pdoc) safeIndexProblem(pdoc);
        } catch (e) {
            console.warn(`[oi33] problem statement index failed for ${domainId}/${docId}:`, (e as Error).message || e);
        }
    });
    ctx.on('problem/delete', async (domainId, docId) => {
        if (!oi33Model.sonicEnabled()) return;
        const id = `${domainId}/${docId}`;
        try {
            await Promise.all([
                oi33Model.sonicFlushObject('problem', `${domainId}@title`, id),
                oi33Model.sonicFlushObject('problem', `${domainId}@content`, id),
            ]);
        } catch (e) {
            console.warn(`[oi33] problem search delete failed for ${domainId}/${docId}:`, (e as Error).message || e);
        }
    });

    ctx.addScript(
        'ensureSonicProblemIndex',
        'Rebuild OI33 Sonic problem index',
        Schema.object({
            domainId: Schema.string().default(''),
        }),
        async ({ domainId }, report) => {
            if (!oi33Model.sonicEnabled()) {
                report({ message: 'Sonic is disabled' });
                return false;
            }
            if (domainId) {
                await oi33Model.sonicFlushBucket('problem', `${domainId}@title`);
                await oi33Model.sonicFlushBucket('problem', `${domainId}@content`);
            } else {
                await oi33Model.sonicFlushCollection('problem');
            }
            let count = 0;
            const cb = async (pdoc: ProblemDoc) => {
                count++;
                if (count % 500 === 0) report({ message: `${count} problems indexed` });
                try {
                    await indexProblem(pdoc);
                } catch (e) {
                    console.warn(`[oi33] problem search reindex failed for ${pdoc.domainId}/${pdoc.docId}:`, (e as Error).message || e);
                }
            };
            const fields: (keyof ProblemDoc)[] = ['title', 'content', 'html', 'tag', 'reference'];
            if (domainId) await iterateAllProblemInDomain(domainId, fields, cb);
            else await iterateAllProblem(fields, cb);
            report({ message: `${count} problems indexed` });
            return true;
        },
    );

    ctx.addScript(
        'ensureSonicWikiIndex',
        'Rebuild OI33 Sonic wiki index',
        Schema.object({}),
        async (_, report) => {
            if (!oi33Model.sonicEnabled()) {
                report({ message: 'Sonic is disabled' });
                return false;
            }
            const result = await oi33Model.wikiSearchReindex(report);
            report({ message: `wiki index rebuilt: ${result.indexed}/${result.total}, ${result.failed} failed` });
            return true;
        },
    );

    (ctx as any).i18n?.load('zh', {
        'Rebuild OI33 Sonic problem index': '重建题目搜索索引（Sonic）',
        'Rebuild OI33 Sonic wiki index': '重建百科搜索索引（Sonic）',
    });
}
