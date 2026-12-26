import {
    Handler, PRIV, Types, param, query, NotFoundError, ForbiddenError, Context,
} from 'hydrooj';
import { oi33Model } from '../model';
import { checkOi33Admin } from './utils';

const WIKI_CATEGORY_META: Record<string, { icon: string; summary: string }> = {
    start: { icon: '新', summary: '语法1、语法2 课堂笔记和入口' },
    syntax: { icon: '语', summary: '输入输出、变量、判断、循环、数组、函数' },
    advanced: { icon: '进', summary: '类型、字符、字符串、位运算、文件 IO、结构体、递归' },
    ds: { icon: 'DS', summary: 'vector、栈、队列、集合、映射与基础数据结构' },
    algorithm: { icon: '算', summary: '排序、二分、前缀和、离散化与基础算法' },
    search: { icon: '搜', summary: '深度/广度优先搜索与图上搜索' },
    graph: { icon: '图', summary: '存储、最短路、最小生成树与 LCA' },
    dp: { icon: 'DP', summary: '线性、区间、背包与树上动态规划' },
    math: { icon: '数', summary: '数论、组合、线性代数与计算几何' },
    template: { icon: '模', summary: '排序、高精度、矩阵快速幂与 LCA 模板' },
    contest: { icon: '竞', summary: 'CSP 初赛、赛前手册、语法周赛与三三月赛' },
    share: { icon: '资', summary: '常用工具、网站与经验资料' },
    about: { icon: '站', summary: '编写规范、教学约定、评测机与站务' },
};

// --- Wiki public pages ---

class WikiMainHandler extends Handler {
    async get(domainId: string) {
        const { docs: allDocs, total } = await oi33Model.wikiGetApproved(undefined, 1, 9999);
        const categories = (await oi33Model.wikiCatGetAll())
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
            .map((c) => ({
                ...c,
                icon: WIKI_CATEGORY_META[c._id]?.icon || c.name.slice(0, 1),
                summary: WIKI_CATEGORY_META[c._id]?.summary || '',
            }));
        const bulletinDoc = await oi33Model.wikiGetOrCreateIndex();
        this.UiContext.extraTitleContent = bulletinDoc.title;

        const catDict: Record<string, string> = {};
        const categoryCounts: Record<string, number> = {};
        for (const c of categories) {
            catDict[c._id] = c.name;
            categoryCounts[c._id] = 0;
        }
        for (const d of allDocs) {
            if (Object.prototype.hasOwnProperty.call(categoryCounts, d.category)) {
                categoryCounts[d.category] += 1;
            }
        }

        const recentDocs = allDocs.filter((d) => d._id !== 'catalog').slice(0, 5);
        const stages = new Set<string>();
        for (const d of allDocs) {
            for (const stage of d.roadmap?.stages || []) stages.add(stage);
        }

        const bulletinBody = (bulletinDoc.content || '')
            .replace(/^\s*#\s+[^\n]*\n/, '')
            .trimStart();
        const bulletinIntro = bulletinBody.split(/\n##\s/)[0].trim();

        this.response.template = 'oi33_wiki_main.html';
        this.response.body = {
            docs: allDocs.slice(0, 20),
            total,
            docCount: total,
            categories,
            categoryCounts,
            catDict,
            recentDocs,
            bulletin: bulletinDoc,
            bulletinBody,
            bulletinIntro,
            stageCount: stages.size,
        };
    }
}

class WikiPagesHandler extends Handler {
    @query('category', Types.String, true)
    @query('q', Types.String, true)
    @query('stage', Types.PositiveInt, true)
    @query('page', Types.PositiveInt, true)
    async get(domainId: string, category?: string, q = '', stage?: number, page = 1) {
        const keyword = (q || '').trim();
        const categories = (await oi33Model.wikiCatGetAll())
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        const stageOptions = await oi33Model.wikiSearchStageOptions();
        const { docs: allDocs } = await oi33Model.wikiGetApproved(undefined, 1, 9999);

        // A document index is ordered, not "recently changed": category view
        // follows page order, all pages follow category order then page order.
        let result: { docs: any[]; total: number; upcount: number };
        if (keyword) {
            result = await oi33Model.wikiSearchQuery(keyword, { category, stage, page, pageSize: 20 });
        } else if (stage) {
            result = await oi33Model.wikiSearchByStage({ category, stage, page, pageSize: 20 });
        } else {
            const catOrder = new Map(categories.map((c) => [c._id, c.order ?? 0]));
            const ordered = allDocs
                .filter((d) => !category || d.category === category)
                .sort((a, b) => (
                    (category ? 0 : (catOrder.get(a.category) ?? 999) - (catOrder.get(b.category) ?? 999))
                    || (a.order ?? 0) - (b.order ?? 0)
                    || a.title.localeCompare(b.title, 'zh-CN')
                ));
            const total = ordered.length;
            result = {
                docs: ordered.slice((page - 1) * 20, page * 20),
                total,
                upcount: Math.ceil(total / 20),
            };
        }

        const categoryCounts: Record<string, number> = {};
        for (const c of categories) categoryCounts[c._id] = 0;
        for (const d of allDocs) {
            if (Object.prototype.hasOwnProperty.call(categoryCounts, d.category)) {
                categoryCounts[d.category] += 1;
            }
        }

        this.response.template = 'oi33_wiki_pages.html';
        this.response.body = {
            docs: result.docs,
            total: result.total,
            upcount: result.upcount,
            page,
            categories,
            categoryCounts,
            allCount: allDocs.length,
            category,
            keyword,
            stage,
            stageOptions,
            searching: Boolean(keyword),
        };
    }
}

class WikiShowHandler extends Handler {
    @param('id', Types.String)
    async get(domainId: string, id: string) {
        const doc = await oi33Model.wikiGet(id);
        if (!doc) throw new NotFoundError(id);
        this.UiContext.extraTitleContent = doc.title;
        const categories = await oi33Model.wikiCatGetAll();
        const catDict: Record<string, string> = {};
        for (const c of categories) catDict[c._id] = c.name;
        this.response.template = 'oi33_wiki_show.html';
        this.response.body = { doc, catDict, categories };
    }
}

// --- Wiki editing ---

class WikiEditHandler extends Handler {
    @param('id', Types.String, true)
    async get(domainId: string, id?: string) {
        await checkOi33Admin(this.user._id);
        const categories = await oi33Model.wikiCatGetAll();
        let doc: any = null;
        if (id) {
            doc = await oi33Model.wikiGet(id);
            if (!doc) throw new NotFoundError(id);
        }
        this.response.template = 'oi33_wiki_edit.html';
        this.response.body = { doc, categories };
    }

    @param('id', Types.String, true)
    @param('title', Types.Title)
    @param('content', Types.Content)
    @param('category', Types.String)
    async post(domainId: string, id: string | undefined, title: string, content: string, category: string) {
        await checkOi33Admin(this.user._id);
        if (id) {
            const doc = await oi33Model.wikiGet(id);
            if (!doc) throw new NotFoundError(id);
            await oi33Model.wikiEdit(id, this.user._id, title, content, category);
            void oi33Model.wikiSearchIndexById(id).catch(() => {});
            this.response.redirect = this.url('oi33_wiki_show', { id });
        } else {
            const newId = await oi33Model.wikiAdd(this.user._id, title, content, category);
            void oi33Model.wikiSearchIndexById(newId).catch(() => {});
            this.response.redirect = this.url('oi33_wiki_show', { id: newId });
        }
    }
}

// --- Export/Import ---

class WikiExportHandler extends Handler {
    @param('id', Types.String)
    async get(domainId: string, id: string) {
        const doc = await oi33Model.wikiGet(id);
        if (!doc) throw new NotFoundError(id);
        const data = JSON.stringify({
            _id: doc._id,
            title: doc.title,
            content: doc.content,
            category: doc.category,
            pageType: doc.pageType,
            audience: doc.audience,
            keywords: doc.keywords,
            roadmap: doc.roadmap,
        }, null, 2);
        this.binary(data, `${doc.title.replace(/[^a-zA-Z0-9\u4e00-\u9fff]/g, '_')}.json`);
    }
}

class WikiBulkExportHandler extends Handler {
    @query('category', Types.String, true)
    async get(domainId: string, category?: string) {
        const { docs } = await oi33Model.wikiGetApproved(category, 1, 9999);
        const data = JSON.stringify(docs.map((d: any) => ({
            _id: d._id,
            title: d.title,
            content: d.content,
            category: d.category,
            pageType: d.pageType,
            audience: d.audience,
            keywords: d.keywords,
            roadmap: d.roadmap,
        })), null, 2);
        this.binary(data, `wiki_export${category ? '_' + category : ''}.json`);
    }
}

class WikiImportHandler extends Handler {
    async post() {
        await checkOi33Admin(this.user._id);
        let pages: {
            _id?: string;
            title: string;
            content: string;
            category: string;
            pageType?: string;
            audience?: string;
            keywords?: string[];
            roadmap?: any;
        }[];

        // Support direct JSON body (avoids textarea copy-paste backslash loss)
        const contentType = (this.request.headers as any)?.['content-type'] || '';
        if (contentType.includes('application/json')) {
            pages = (this.request.body as any);
            if (!Array.isArray(pages)) pages = [pages];
        } else {
            const raw = (this.request.body as any).__raw_body;
            if (raw) {
                try {
                    pages = JSON.parse(raw);
                    if (!Array.isArray(pages)) pages = [pages];
                } catch (e: any) {
                    throw new Error(`Invalid JSON in textarea: ${e.message}. Paste JSON or upload a .json file.`);
                }
            }
            // Try file upload
            const files = (this.request as any).files || {};
            const file = files.file;
            if (!pages && file && file.filepath) {
                try {
                    const fs = require('fs');
                    const raw2 = fs.readFileSync(file.filepath, 'utf-8');
                    pages = JSON.parse(raw2);
                    if (!Array.isArray(pages)) pages = [pages];
                } catch (e: any) {
                    throw new Error(`Invalid JSON in uploaded file: ${e.message}`);
                }
            }
            if (!pages) {
                throw new Error('Invalid JSON. Paste JSON or upload a .json file.');
            }
        }
        const existingCats = await oi33Model.wikiCatGetAll();
        const existingSlugs = new Set(existingCats.map((c) => c._id));
        const newCats = [...new Set(pages.map((p) => p.category || 'other'))]
            .filter((s) => !existingSlugs.has(s));
        for (const slug of newCats) {
            await oi33Model.wikiCatAdd(slug, slug, 0);
        }
        const importedIds: string[] = [];
        for (const p of pages) {
            if (!p.title || !p.content) continue;
            const cat = p.category || 'other';
            const meta: any = {};
            if (p.pageType !== undefined) meta.pageType = p.pageType;
            if (p.audience !== undefined) meta.audience = p.audience;
            if (p.keywords !== undefined) meta.keywords = p.keywords;
            if (p.roadmap !== undefined) meta.roadmap = p.roadmap;
            let pageId: string;
            if (p._id) {
                pageId = await oi33Model.wikiImport(this.user._id, p._id, p.title, p.content, cat, meta);
            } else {
                pageId = await oi33Model.wikiAdd(this.user._id, p.title, p.content, cat, meta);
            }
            importedIds.push(pageId);
        }
        if (importedIds.length) {
            await Promise.all(importedIds.map((id) => oi33Model.wikiSearchIndexById(id).catch(() => false)));
        }
        this.response.redirect = this.url('oi33_wiki_main');
    }
}

class WikiBulkImportHandler extends Handler {
    async get() {
        await checkOi33Admin(this.user._id);
        this.response.template = 'oi33_wiki_import.html';
    }
}

class WikiCategoriesHandler extends Handler {
    async get() {
        await checkOi33Admin(this.user._id);
        const categories = await oi33Model.wikiCatGetAll();
        this.response.template = 'oi33_wiki_categories.html';
        this.response.body = { categories };
    }

    @param('action', Types.String)
    @param('slug', Types.String, true)
    @param('name', Types.String, true)
    @param('order', Types.Int, true)
    async post(domainId: string, action: string, slug?: string, name?: string, order?: number) {
        await checkOi33Admin(this.user._id);
        if (action === 'add' && name) {
            const s = slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
            await oi33Model.wikiCatAdd(s, name, order || 0);
        } else if (action === 'edit' && slug && name) {
            await oi33Model.wikiCatEdit(slug, name, order || 0);
        } else if (action === 'delete' && slug) {
            const r = await oi33Model.wikiCatDelete(slug);
            if (!r.ok) throw new ForbiddenError(`Cannot delete: ${r.count} page(s) use this category.`);
        }
        this.response.redirect = this.url('oi33_wiki_categories');
    }
}

class WikiDeleteHandler extends Handler {
    @param('id', Types.String)
    async post(domainId: string, id: string) {
        await checkOi33Admin(this.user._id);
        if (id === 'index') throw new ForbiddenError('Cannot delete the wiki index page.');
        const ok = await oi33Model.wikiDelete(id, this.user._id);
        if (!ok) throw new NotFoundError(id);
        void oi33Model.wikiSearchDeleteIndex(id).catch(() => {});
        this.response.redirect = this.url('oi33_wiki_main');
    }
}

export async function apply(ctx: Context) {
    ctx.Route('oi33_wiki_main', '/oi33/wiki', WikiMainHandler);
    ctx.Route('oi33_wiki_pages', '/oi33/wiki/pages', WikiPagesHandler);
    ctx.Route('oi33_wiki_create', '/oi33/wiki/create', WikiEditHandler, PRIV.PRIV_USER_PROFILE);
    ctx.Route('oi33_wiki_bulk_export', '/oi33/wiki/export', WikiBulkExportHandler);
    ctx.Route('oi33_wiki_bulk_import', '/oi33/wiki/import', WikiBulkImportHandler, PRIV.PRIV_USER_PROFILE);
    ctx.Route('oi33_wiki_import_submit', '/oi33/wiki/import/submit', WikiImportHandler, PRIV.PRIV_USER_PROFILE);
    ctx.Route('oi33_wiki_categories', '/oi33/wiki/categories', WikiCategoriesHandler, PRIV.PRIV_USER_PROFILE);
    ctx.Route('oi33_wiki_show', '/oi33/wiki/:id', WikiShowHandler);
    ctx.Route('oi33_wiki_edit', '/oi33/wiki/:id/edit', WikiEditHandler, PRIV.PRIV_USER_PROFILE);
    ctx.Route('oi33_wiki_export_single', '/oi33/wiki/:id/export', WikiExportHandler);
    ctx.Route('oi33_wiki_delete', '/oi33/wiki/:id/delete', WikiDeleteHandler, PRIV.PRIV_USER_PROFILE);
}
