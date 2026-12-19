// Runtime side of the configurable sidebar: read `oi33.nav_groups` /
// `oi33.nav_links` from SystemModel, parse the YAML once per value, resolve
// Hydro Nav nodes, handler routes and per-user visibility, and hand the nav
// partial a render-ready structure. Pure validation/defaults live in
// ./nav-rules.ts.

import { SystemModel, yaml } from 'hydrooj';
import {
    DEFAULT_NAV_GROUPS, DEFAULT_NAV_LINKS, navLinksToText,
    normalizeNavGroups, normalizeNavLinks,
} from './nav-rules';
import type { NavGroupConfig, NavItemConfig, NavLink } from './nav-rules';
import { mergeSidebarGroups } from './theme-rules';

export const DEFAULT_NAV_GROUPS_YAML = yaml.dump(DEFAULT_NAV_GROUPS, { noRefs: true, lineWidth: -1 });
export const DEFAULT_NAV_LINKS_TEXT = navLinksToText(DEFAULT_NAV_LINKS);

// Fallback icons for Hydro Nav nodes when the config does not set one.
const NODE_ICONS: Record<string, string> = {
    homepage: 'home',
    problem_main: 'book',
    training_main: 'cap',
    contest_main: 'trophy',
    homework_main: 'clipboard',
    discussion_main: 'chat',
    record_main: 'activity',
    ranking: 'chart',
    domain_dashboard: 'layers',
    manage_dashboard: 'settings',
};

export interface NavRenderItem {
    /** Hydro Nav node object (rendered by `core_nav` in the template). */
    nodeObj?: any;
    href?: string;
    label: string;
    icon: string;
    prefix: string;
    exact?: boolean;
    external?: boolean;
}

export interface NavRenderGroup {
    title: string;
    items: NavRenderItem[];
}

let groupsRaw: string | null | undefined;
let groupsCache: NavGroupConfig[] = DEFAULT_NAV_GROUPS;
let linksRaw: string | null | undefined;
let linksCache: NavLink[] = DEFAULT_NAV_LINKS;

export function getNavGroups(): NavGroupConfig[] {
    const raw = SystemModel.get('oi33.nav_groups') as string | undefined;
    if (raw === groupsRaw) return groupsCache;
    groupsRaw = raw;
    // An empty textarea means "not configured": use the built-in default. `[]`
    // in the YAML explicitly means "no sidebar entries".
    if (raw == null || !String(raw).trim()) return (groupsCache = DEFAULT_NAV_GROUPS);
    try {
        return (groupsCache = normalizeNavGroups(yaml.load(String(raw), { json: true })));
    } catch (e) {
        console.error('[oi33] invalid nav config, falling back to the default sidebar:', e);
        return (groupsCache = DEFAULT_NAV_GROUPS);
    }
}

export function getNavLinks(): NavLink[] {
    const raw = SystemModel.get('oi33.nav_links') as string | undefined;
    if (raw === linksRaw) return linksCache;
    linksRaw = raw;
    if (raw == null) return (linksCache = DEFAULT_NAV_LINKS);
    return (linksCache = normalizeNavLinks(String(raw)));
}

export function validateNavGroupsYaml(raw: unknown): boolean {
    if (typeof raw !== 'string' || !raw.trim()) return true;
    try {
        const parsed = yaml.load(raw, { json: true });
        if (Array.isArray(parsed)) return true;
        return !!parsed && typeof parsed === 'object' && Array.isArray((parsed as any).groups);
    } catch {
        return false;
    }
}

function resolveLink(handler: any, item: NavItemConfig): NavRenderItem | null {
    const user = handler?.user;
    if (item.login && !user?._id) return null;
    if (item.admin && (Number(user?.realname_flag) || 0) < 2) return null;
    let href = item.href || '';
    if (item.route) {
        try {
            href = handler.url(item.route);
        } catch {
            return null;
        }
    }
    if (!href) return null;
    return {
        href,
        label: item.label || href,
        icon: item.icon || 'dot',
        prefix: item.prefix || item.route || '',
        exact: !!item.exact,
        external: /^https?:\/\//i.test(href),
    };
}

/**
 * Build the per-request sidebar. Contest pages set `response.body.overrideNav`
 * (Hydro's contextual nav); when present that replaces the configured sidebar,
 * matching the old horizontal nav's behaviour. `customMiddle` is the user's
 * theme override for the middle groups (null = use the site's middle groups).
 */
export function buildNavGroups(
    handler: any,
    customMiddle: NavGroupConfig[] | null = null,
): NavRenderGroup[] {
    const override = handler?.response?.body?.overrideNav;
    if (Array.isArray(override) && override.length) {
        const items: NavRenderItem[] = [];
        for (const node of override) {
            if (!node) continue;
            if (typeof node.checker === 'function' && !node.checker(handler)) continue;
            items.push({
                nodeObj: node,
                label: node.displayName || node.name,
                icon: NODE_ICONS[node.name] || 'dot',
                prefix: '',
            });
        }
        return items.length ? [{ title: '', items }] : [];
    }

    const nodes = ((global as any).Hydro?.ui?.getNodes?.('Nav') || []) as any[];
    const result: NavRenderGroup[] = [];
    for (const group of mergeSidebarGroups(getNavGroups(), customMiddle)) {
        const items: NavRenderItem[] = [];
        for (const item of group.items) {
            if (item.node) {
                const node = nodes.find((entry) => entry.name === item.node);
                if (!node) continue;
                if (typeof node.checker === 'function' && !node.checker(handler)) continue;
                items.push({
                    nodeObj: node,
                    label: item.label || '',
                    icon: item.icon || NODE_ICONS[node.name] || 'dot',
                    prefix: '',
                });
            } else {
                const link = resolveLink(handler, item);
                // 每日 33 题 is reached from the daily-task page, never the rail.
                if (link && /(?:^|\/)oi33\/daily-33\/?(?:[?#]|$)/.test(link.href)) continue;
                if (link) items.push(link);
            }
        }
        if (items.length) result.push({ title: group.title || '', items });
    }
    return result;
}

const DAILY_NAV_ITEMS = [
    {
        label: '每日任务', href: '/oi33/daily', icon: 'calendar', prefix: 'oi33_daily', exact: true, login: true,
    },
];

/**
 * One-time migration helper for an explicitly configured sidebar: daily
 * entries belong in the FIRST group, not a separate "常用功能" group. Existing
 * entries are moved out of any other group, empty groups are dropped, and
 * missing entries are inserted before the records link in the first group.
 * Fresh installs already get this from DEFAULT_NAV_GROUPS; an explicit empty
 * `[]` (admin disabled the rail) is left untouched.
 */
export async function ensureDailyNavEntries(): Promise<boolean> {
    const raw = SystemModel.get('oi33.nav_groups') as string | undefined;
    if (raw == null || !String(raw).trim()) return false;
    let parsed: any;
    try {
        parsed = yaml.load(String(raw), { json: true });
    } catch {
        return false;
    }
    let groups = Array.isArray(parsed) ? parsed : parsed?.groups;
    if (!Array.isArray(groups) || !groups.length) return false;

    let changed = false;
    const dailyHrefs = new Set(DAILY_NAV_ITEMS.map((item) => item.href));
    // 每日 33 题 is now reached from the daily-task page, not the sidebar.
    const retiredHrefs = new Set(['/oi33/daily-33']);
    // Daily items belong to the first group only; strip retired links from all
    // groups and stray daily-task copies from the other groups.
    const first = groups[0];
    first.items = Array.isArray(first.items) ? first.items : [];
    for (let gi = 0; gi < groups.length; gi += 1) {
        const group = groups[gi];
        if (!Array.isArray(group?.items)) continue;
        const kept = group.items.filter((item: any) => {
            if (retiredHrefs.has(item?.href)) return false;
            return gi === 0 || !dailyHrefs.has(item?.href);
        });
        if (kept.length !== group.items.length) {
            group.items = kept;
            changed = true;
        }
    }
    const beforeLength = groups.length;
    groups = groups.filter((group: any, index: number) => index === 0
        || (Array.isArray(group?.items) && group.items.length > 0));
    if (groups.length !== beforeLength) changed = true;

    const present = new Map(first.items.map((item: any) => [item?.href, item]));
    const missing = DAILY_NAV_ITEMS.filter((item) => !present.has(item.href));
    if (missing.length) {
        const recordIndex = first.items.findIndex((item: any) => item?.node === 'record_main');
        first.items.splice(recordIndex >= 0 ? recordIndex : first.items.length, 0, ...missing);
        changed = true;
    }
    for (const item of DAILY_NAV_ITEMS) {
        const existing: any = present.get(item.href);
        if (existing && existing.icon !== item.icon) {
            existing.icon = item.icon;
            changed = true;
        }
    }
    if (!changed) return false;
    await SystemModel.set('oi33.nav_groups', yaml.dump(groups, { noRefs: true, lineWidth: -1 }));
    return true;
}
