import { Context } from 'hydrooj';
import { buildAssetRanking } from '../model/asset-ranking';

// Replace the core OJ rating table with the OI33 asset ranking while keeping
// the /ranking route, permission check and pager. Running after the core
// handler is intentional: it preserves the route's own access checks and
// domain resolution, then swaps only the rendered payload.
export function apply(ctx: Context) {
    ctx.on('handler/after/DomainRank', async (h: any) => {
        if (h.response?.template !== 'ranking.html') return;
        try {
            const page = Math.max(1, Math.floor(Number(h.args?.page) || 1));
            h.response.body = await buildAssetRanking(
                String(h.args?.domainId || 'system'), page, Number(h.user?._id) || undefined,
            );
            h.response.template = 'ranking.html';
        } catch (e) {
            console.error('[oi33] asset ranking failed:', e);
        }
    });
}
