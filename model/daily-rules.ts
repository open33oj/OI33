// Pure rules for the daily task / daily 33 problems feature. No hydrooj, DB
// or DOM imports here: the model/handler layer resolves problems and stores
// documents, this file only does date math, reward tiers and shape checks.
// Asia/Shanghai has been a fixed UTC+8 offset since 1991, so plain UTC math is
// exact and keeps the unit tests independent from moment-timezone.

export const DAILY_TASK_SIZE = 3;
export const DAILY_PLAN_SECTIONS = 3;
export const DAILY_PLAN_SECTION_SIZE = 11;
export const DAILY_PLAN_SIZE = DAILY_PLAN_SECTIONS * DAILY_PLAN_SECTION_SIZE;

/** Cumulative cat-food reward for 1 / 2 / 3 solved problems. */
export const DAILY_REWARD_TIERS = [150, 250, 333] as const;

const DAY_MS = 24 * 3600 * 1000;
const SHANGHAI_OFFSET_MS = 8 * 3600 * 1000;
// A "daily" day runs 04:00 → next 04:00 Asia/Shanghai. Records submitted at
// 01:30 belong to the previous logical day.
export const DAY_BOUNDARY_HOUR = 4;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

function pad2(value: number) {
    return String(value).padStart(2, '0');
}

function dateString(year: number, month: number, day: number) {
    return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function isValidDateString(value: unknown): value is string {
    if (typeof value !== 'string') return false;
    const match = DATE_RE.exec(value);
    if (!match) return false;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year
        && date.getUTCMonth() === month - 1
        && date.getUTCDate() === day;
}

export function isValidMonthString(value: unknown): value is string {
    if (typeof value !== 'string') return false;
    const match = MONTH_RE.exec(value);
    if (!match) return false;
    const month = Number(match[2]);
    return month >= 1 && month <= 12;
}

/** Today's logical date in Asia/Shanghai (the day starts at 04:00). */
export function shanghaiToday(now = Date.now()): string {
    return new Date(now + SHANGHAI_OFFSET_MS - DAY_BOUNDARY_HOUR * 3600 * 1000).toISOString().slice(0, 10);
}

/** Current month (YYYY-MM) in Asia/Shanghai. */
export function shanghaiMonth(now = Date.now()): string {
    return shanghaiToday(now).slice(0, 7);
}

/**
 * Whether a logical date may be shown to a non-admin viewer: today or earlier.
 * Assignments for future dates stay hidden until 04:00 of their own day, so
 * students cannot read (and pre-solve) tomorrow's tasks in advance.
 */
export function isDailyDateOpen(date: string, today = shanghaiToday()): boolean {
    return date <= today;
}

/** UTC epoch milliseconds of 04:00 Asia/Shanghai on `date`. */
export function dayStartMs(date: string): number {
    const match = DATE_RE.exec(date);
    if (!match) throw new Error(`Invalid date: ${date}`);
    return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
        - SHANGHAI_OFFSET_MS + DAY_BOUNDARY_HOUR * 3600 * 1000;
}

export function dayEndMs(date: string): number {
    return dayStartMs(date) + DAY_MS;
}

/** Logical local date of a UTC instant (04:00 boundary), e.g. a record's ObjectId time. */
export function shanghaiDate(instant: Date | number): string {
    const ms = typeof instant === 'number' ? instant : instant.getTime();
    return new Date(ms + SHANGHAI_OFFSET_MS - DAY_BOUNDARY_HOUR * 3600 * 1000).toISOString().slice(0, 10);
}

export function monthStart(date: string): string {
    return `${date.slice(0, 7)}-01`;
}

export function monthEnd(month: string): string {
    const [year, mon] = month.split('-').map(Number);
    const lastDay = new Date(Date.UTC(year, mon, 0)).getUTCDate();
    return dateString(year, mon, lastDay);
}

export function shiftMonth(month: string, delta: number): string {
    const [year, mon] = month.split('-').map(Number);
    const date = new Date(Date.UTC(year, mon - 1 + delta, 1));
    return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}`;
}

export interface MonthCell {
    date: string;
    day: number;
    inMonth: boolean;
}

/**
 * 6 weeks x 7 days, Monday first, covering `month` plus the adjacent days.
 * The grid is intentionally fixed at 42 cells so the page height never jumps
 * between months.
 */
export function buildMonthGrid(month: string): MonthCell[][] {
    if (!isValidMonthString(month)) throw new Error(`Invalid month: ${month}`);
    const [year, mon] = month.split('-').map(Number);
    const firstWeekday = (new Date(Date.UTC(year, mon - 1, 1)).getUTCDay() + 6) % 7; // Monday = 0
    const gridStart = Date.UTC(year, mon - 1, 1 - firstWeekday);
    const weeks: MonthCell[][] = [];
    for (let week = 0; week < 6; week += 1) {
        const days: MonthCell[] = [];
        for (let weekday = 0; weekday < 7; weekday += 1) {
            const date = new Date(gridStart + (week * 7 + weekday) * DAY_MS);
            const y = date.getUTCFullYear();
            const m = date.getUTCMonth() + 1;
            const d = date.getUTCDate();
            days.push({
                date: dateString(y, m, d),
                day: d,
                inMonth: y === year && m === mon,
            });
        }
        weeks.push(days);
    }
    return weeks;
}

/** 0 for unsolved, otherwise 1..min(3, taskSize). */
export function rewardTierForSolved(solved: number, taskSize = DAILY_TASK_SIZE): number {
    const count = Math.max(0, Math.min(Number(solved) || 0, Number(taskSize) || 0));
    return Math.min(count, DAILY_REWARD_TIERS.length);
}

/** Cumulative amount already earned at `tier`. */
export function rewardTotalForTier(tier: number): number {
    const index = Math.floor(Number(tier) || 0);
    if (index <= 0) return 0;
    return DAILY_REWARD_TIERS[Math.min(index, DAILY_REWARD_TIERS.length) - 1];
}

/** Amount to grant when moving from `tier - 1` to `tier`. */
export function rewardDeltaForTier(tier: number): number {
    return rewardTotalForTier(tier) - rewardTotalForTier(tier - 1);
}

/** Split a flat daily-33 list into at most three 11-problem sections. */
export function planSectionSizes(count: number): number[] {
    const total = Math.max(0, Math.min(Number(count) || 0, DAILY_PLAN_SIZE));
    const sizes = [0, 0, 0];
    let left = total;
    for (let i = 0; i < sizes.length && left > 0; i += 1) {
        sizes[i] = Math.min(DAILY_PLAN_SECTION_SIZE, left);
        left -= sizes[i];
    }
    return sizes;
}

/** Trim and deduplicate a section title, falling back to 第一章/第二章/第三章. */
export function sectionTitle(value: unknown, index: number): string {
    const text = typeof value === 'string' ? value.trim() : '';
    if (text) return text.slice(0, 40);
    return `第${['一', '二', '三'][index] || index + 1}章`;
}
