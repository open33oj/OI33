import {
    Context, Handler, PRIV, STATUS, Types, query,
} from 'hydrooj';
import { oi33Model } from '../model';
import {
    isDailyDateOpen, isValidDateString, isValidMonthString, monthStart, shanghaiDate, shiftMonth,
    shanghaiToday,
} from '../model/daily-rules';
import { checkOi33Admin, checkUserFlag } from './utils';

function resolveTarget(handler: any, uid?: number) {
    return Number(uid) || Number(handler.user?._id) || 0;
}

async function ensureCanViewTarget(handler: any, target: number) {
    if (target === Number(handler.user?._id)) return;
    await checkOi33Admin(handler.user?._id);
}

/** OI33 admins may inspect future assignments (and so may the dispatch token). */
async function canViewFuture(handler: any): Promise<boolean> {
    return (await checkUserFlag(Number(handler.user?._id))) >= 2;
}

function monthLabel(month: string) {
    const [year, mon] = month.split('-');
    return `${year} 年 ${Number(mon)} 月`;
}

class DailyTaskPageHandler extends Handler {
    @query('uid', Types.PositiveInt, true)
    @query('month', Types.String, true)
    @query('date', Types.String, true)
    async get(domainId: string, uid?: number, month?: string, date?: string) {
        const target = resolveTarget(this, uid);
        await ensureCanViewTarget(this, target);
        const adminView = await canViewFuture(this);

        const today = shanghaiToday();
        const currentMonth = today.slice(0, 7);
        let futureLocked = false;

        let selectedMonth = isValidMonthString(month) ? month : currentMonth;
        // Future months are pointless for non-admins (no task can be shown);
        // clamp them so the page always lands on a viewable month.
        if (!adminView && selectedMonth > currentMonth) {
            selectedMonth = currentMonth;
            futureLocked = true;
        }
        let selectedDate = isValidDateString(date)
            ? date
            : (selectedMonth === currentMonth ? today : monthStart(selectedMonth));
        if (!adminView && !isDailyDateOpen(selectedDate, today)) {
            selectedDate = today;
            futureLocked = true;
        }
        if (selectedDate.slice(0, 7) !== selectedMonth) selectedMonth = selectedDate.slice(0, 7);

        // Catch up any reward that a missed judge event left behind for the day
        // the viewer is looking at. Month-wide cells stay read-only, and future
        // dates have nothing to settle.
        if (isDailyDateOpen(selectedDate, today)) {
            await oi33Model.syncDailyTaskReward(domainId, target, selectedDate).catch((e) => {
                console.error('[oi33] daily task reward sync failed:', e);
            });
        }

        const { weeks, days } = await oi33Model.getDailyMonthView(domainId, target, selectedMonth, {
            visibleUntil: adminView ? undefined : today,
        });
        const selected = (days as any)[selectedDate] || null;
        const monthTasks = Object.values(days) as any[];
        const completedDays = monthTasks.filter((day) => day.rewardTier >= day.task.problems.length).length;
        const rewarded = monthTasks.reduce((sum, day) => sum + (Number(day.paidAmount) || 0), 0);

        this.response.template = 'oi33_daily.html';
        this.response.body = {
            targetUid: target,
            isSelf: target === Number(this.user._id),
            adminView,
            futureLocked,
            canGoNextMonth: adminView || selectedMonth < currentMonth,
            today,
            month: selectedMonth,
            monthLabel: monthLabel(selectedMonth),
            prevMonth: shiftMonth(selectedMonth, -1),
            nextMonth: shiftMonth(selectedMonth, 1),
            weeks,
            days,
            selectedDate,
            selected,
            summary: {
                taskDays: monthTasks.length,
                completedDays,
                rewarded,
            },
            rewardTiers: [150, 250, 333],
        };
    }
}

class DailyPlanPageHandler extends Handler {
    @query('uid', Types.PositiveInt, true)
    @query('date', Types.String, true)
    async get(domainId: string, uid?: number, date?: string) {
        const target = resolveTarget(this, uid);
        await ensureCanViewTarget(this, target);
        const adminView = await canViewFuture(this);
        const today = shanghaiToday();
        let selectedDate = isValidDateString(date) ? date : today;
        let futureLocked = false;
        if (!adminView && !isDailyDateOpen(selectedDate, today)) {
            selectedDate = today;
            futureLocked = true;
        }
        const view = await oi33Model.getDailyPlanView(domainId, target, selectedDate);
        this.response.template = 'oi33_daily_33.html';
        this.response.body = {
            targetUid: target,
            isSelf: target === Number(this.user._id),
            adminView,
            futureLocked,
            today,
            selectedDate,
            view,
            sections: view?.sections || [],
        };
    }
}

export async function apply(ctx: Context) {
    ctx.Route('oi33_daily', '/oi33/daily', DailyTaskPageHandler, PRIV.PRIV_USER_PROFILE);
    ctx.Route('oi33_daily_33', '/oi33/daily-33', DailyPlanPageHandler, PRIV.PRIV_USER_PROFILE);
    // Accepted submissions are what earns daily-task cat food. The record's
    // ObjectId time (not the judge time) decides which day it belongs to, so a
    // submission sent before midnight but judged after it still counts for the
    // previous day.
    ctx.on('record/judge', async (rdoc: any) => {
        if (!rdoc || rdoc.status !== STATUS.STATUS_ACCEPTED || rdoc.pretest) return;
        if (!rdoc._id || !rdoc.uid) return;
        const date = shanghaiDate(rdoc._id.getTimestamp());
        await oi33Model.syncDailyTaskReward(rdoc.domainId, rdoc.uid, date).catch((e) => {
            console.error('[oi33] daily task reward sync failed:', e);
        });
    });
}
