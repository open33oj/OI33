import {
    Context, Handler, PRIV, STATUS, Types, query,
} from 'hydrooj';
import { oi33Model } from '../model';
import {
    isValidDateString, isValidMonthString, monthStart, shanghaiDate, shiftMonth, shanghaiMonth, shanghaiToday,
} from '../model/daily-rules';
import { checkOi33Admin } from './utils';

function resolveTarget(handler: any, uid?: number) {
    return Number(uid) || Number(handler.user?._id) || 0;
}

async function ensureCanViewTarget(handler: any, target: number) {
    if (target === Number(handler.user?._id)) return;
    await checkOi33Admin(handler.user?._id);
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

        const today = shanghaiToday();
        let selectedMonth = isValidMonthString(month) ? month : shanghaiMonth();
        const selectedDate = isValidDateString(date)
            ? date
            : (selectedMonth === today.slice(0, 7) ? today : monthStart(selectedMonth));
        if (selectedDate.slice(0, 7) !== selectedMonth) selectedMonth = selectedDate.slice(0, 7);

        // Catch up any reward that a missed judge event left behind for the day
        // the viewer is looking at. Month-wide cells stay read-only.
        await oi33Model.syncDailyTaskReward(domainId, target, selectedDate).catch((e) => {
            console.error('[oi33] daily task reward sync failed:', e);
        });

        const { weeks, days } = await oi33Model.getDailyMonthView(domainId, target, selectedMonth);
        const selected = (days as any)[selectedDate] || null;
        const monthTasks = Object.values(days) as any[];
        const completedDays = monthTasks.filter((day) => day.rewardTier >= day.task.problems.length).length;
        const rewarded = monthTasks.reduce((sum, day) => sum + (Number(day.paidAmount) || 0), 0);

        this.response.template = 'oi33_daily.html';
        this.response.body = {
            targetUid: target,
            isSelf: target === Number(this.user._id),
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
        const selectedDate = isValidDateString(date) ? date : shanghaiToday();
        const view = await oi33Model.getDailyPlanView(domainId, target, selectedDate);
        this.response.template = 'oi33_daily_33.html';
        this.response.body = {
            targetUid: target,
            isSelf: target === Number(this.user._id),
            today: shanghaiToday(),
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
