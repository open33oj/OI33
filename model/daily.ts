import {
    ContestModel, ObjectId, ProblemModel, RecordModel, STATUS, UserModel, ValidationError, db,
} from 'hydrooj';
import { addLog } from './log';
import { userColl } from './user';
import { grantCatFood } from './cat/account';
import {
    DAILY_TASK_SIZE, buildMonthGrid, dayEndMs, dayStartMs, isValidDateString,
    planSectionSizes, rewardDeltaForTier, rewardTierForSolved, sectionTitle,
    shanghaiDate, monthEnd, monthStart,
} from './daily-rules';
import type {
    Oi33DailyPlan, Oi33DailyPlanSection, Oi33DailyProblem, Oi33DailyTask,
} from './types';

export const dailyTaskColl = db.collection('oi33_daily_task');
export const dailyPlanColl = db.collection('oi33_daily_plan');

export async function ensureDailyIndexes() {
    await Promise.all([
        dailyTaskColl.createIndex({ domainId: 1, uid: 1, date: 1 }, { unique: true }),
        dailyTaskColl.createIndex({ domainId: 1, date: 1, uid: 1 }),
        dailyPlanColl.createIndex({ domainId: 1, uid: 1, date: 1 }, { unique: true }),
        dailyPlanColl.createIndex({ domainId: 1, date: 1, uid: 1 }),
    ]);
}

function oidAt(ms: number) {
    return ObjectId.createFromTime(Math.max(0, Math.floor(ms / 1000)));
}

function recordQuery(
    domainId: string | { $in: string[] }, uid: number, startMs: number, endMs: number, pids?: number[],
) {
    const query: any = {
        domainId,
        uid,
        status: STATUS.STATUS_ACCEPTED,
        pretest: { $ne: true },
        _id: { $gte: oidAt(startMs), $lte: oidAt(endMs + 1000) },
    };
    if (pids?.length) query.pid = { $in: pids };
    return query;
}

async function findAcceptedRecords(
    domainId: string | { $in: string[] }, uid: number, startMs: number, endMs: number, pids?: number[],
) {
    return RecordModel.coll.find(recordQuery(domainId, uid, startMs, endMs, pids))
        .project<{ _id: ObjectId; pid: number; domainId: string }>({ pid: 1, domainId: 1 })
        .toArray();
}

function solvedPidsFromRecords(records: Array<{ _id: ObjectId; pid: number }>, date: string) {
    const solved = new Set<number>();
    for (const rdoc of records) {
        if (!rdoc?._id) continue;
        if (shanghaiDate(rdoc._id.getTimestamp()) !== date) continue;
        solved.add(Number(rdoc.pid));
    }
    return [...solved];
}

export async function getDailyTask(domainId: string, uid: number, date: string): Promise<Oi33DailyTask | null> {
    return await dailyTaskColl.findOne({ domainId, uid, date }) as Oi33DailyTask | null;
}

export async function getDailyPlan(domainId: string, uid: number, date: string): Promise<Oi33DailyPlan | null> {
    return await dailyPlanColl.findOne({ domainId, uid, date }) as Oi33DailyPlan | null;
}

export async function getEffectiveDailyPlan(domainId: string, uid: number, date: string): Promise<{ plan: Oi33DailyPlan; fallback: boolean } | null> {
    const exact = await getDailyPlan(domainId, uid, date);
    if (exact) return { plan: exact, fallback: false };
    const previous = await dailyPlanColl.find({ domainId, uid, date: { $lt: date } })
        .sort({ date: -1 }).limit(1).next() as Oi33DailyPlan | null;
    return previous ? { plan: previous, fallback: true } : null;
}

export async function getDailyTasksInMonth(domainId: string, uid: number, month: string): Promise<Oi33DailyTask[]> {
    return await dailyTaskColl.find({ domainId, uid, date: { $gte: monthStart(month), $lte: monthEnd(month) } })
        .sort({ date: 1 }).toArray() as Oi33DailyTask[];
}

export async function getSolvedPidsForTask(task: Oi33DailyTask): Promise<number[]> {
    if (!task?.problems?.length) return [];
    const pids = task.problems.map((p) => p.docId);
    const records = await findAcceptedRecords(
        task.domainId || 'system', task.uid, dayStartMs(task.date), dayEndMs(task.date), pids,
    );
    return solvedPidsFromRecords(records, task.date);
}

export interface DailyTaskProgress {
    solvedPids: number[];
    solvedCount: number;
    rewardTier: number;
    rewardAmount: number;
}

export function taskProgressFromSolved(task: Oi33DailyTask, solvedPids: number[]): DailyTaskProgress {
    const valid = new Set(task.problems.map((p) => p.docId));
    const solved = solvedPids.filter((pid) => valid.has(pid));
    const rewardTier = rewardTierForSolved(solved.length, task.problems.length);
    let rewardAmount = 0;
    for (let tier = 1; tier <= rewardTier; tier += 1) rewardAmount += rewardDeltaForTier(tier);
    return {
        solvedPids: solved,
        solvedCount: solved.length,
        rewardTier,
        rewardAmount,
    };
}

/**
 * Recompute one user's daily-task progress and claim any missing reward tiers.
 * Idempotent: each tier is claimed with a conditional update before the cat-food
 * grant, so concurrent judge events can never pay the same tier twice.
 */
export async function syncDailyTaskReward(domainId: string, uid: number, date: string): Promise<Oi33DailyTask | null> {
    const task = await getDailyTask(domainId, uid, date);
    if (!task) return null;
    const solvedPids = await getSolvedPidsForTask(task);
    const progress = taskProgressFromSolved(task, solvedPids);
    const now = new Date();

    await dailyTaskColl.updateOne({ _id: task._id }, {
        $set: {
            solvedPids: progress.solvedPids,
            solvedCount: progress.solvedCount,
            updatedAt: now,
        },
    });

    let currentTier = Number(task.rewardTier) || 0;
    let rewardError = '';
    if (progress.rewardTier > currentTier) {
        const target = await userColl.findOne({ _id: uid }, { projection: { realname_flag: 1 } });
        if ((Number((target as any)?.realname_flag) || 0) < 1) {
            rewardError = '未认证用户暂不发放猫粮奖励';
        } else {
            for (let tier = currentTier + 1; tier <= progress.rewardTier; tier += 1) {
                const delta = rewardDeltaForTier(tier);
                // Claim the tier first; the conditional filter is the lock.
                const claimed = await dailyTaskColl.findOneAndUpdate(
                    { _id: task._id, rewardTier: tier - 1 },
                    {
                        $set: { rewardTier: tier, rewardAt: now },
                        $inc: { rewardAmount: delta },
                    },
                    { returnDocument: 'after' },
                );
                if (!claimed) {
                    // Another request advanced the tier; it also pays it.
                    currentTier = tier;
                    break;
                }
                try {
                    await grantCatFood(
                        uid, 0, delta,
                        `每日任务 ${date} 完成 ${tier} 题`,
                        'grant',
                        { dailyTaskDate: date, dailyTaskTier: tier },
                    );
                } catch (e: any) {
                    await dailyTaskColl.updateOne({ _id: task._id }, {
                        $inc: { rewardAmount: -delta },
                        $set: { rewardTier: tier - 1, rewardError: String(e?.message || e).slice(0, 200) },
                    });
                    rewardError = String(e?.message || e).slice(0, 200);
                    break;
                }
                currentTier = tier;
            }
        }
    }

    const updates: any = {
        solvedPids: progress.solvedPids,
        solvedCount: progress.solvedCount,
        updatedAt: now,
    };
    if (rewardError) updates.rewardError = rewardError;
    else if (currentTier >= progress.rewardTier) updates.rewardError = '';
    await dailyTaskColl.updateOne({ _id: task._id }, { $set: updates });
    return await getDailyTask(domainId, uid, date);
}

export interface ResolveProblemOptions {
    /** Max items accepted; callers pass 3 (task) or 33 (plan). */
    max?: number;
}

/** Resolve API problem references (pid / docId / {pid|docId, note}) into snapshots. */
export async function resolveProblemRefs(
    domainId: string, raw: unknown, options: ResolveProblemOptions = {},
): Promise<Oi33DailyProblem[]> {
    if (raw == null) return [];
    if (!Array.isArray(raw)) throw new ValidationError('problems', null, 'must be an array');
    const max = options.max ?? 33;
    if (raw.length > max) throw new ValidationError('problems', null, `at most ${max} items`);
    const out: Oi33DailyProblem[] = [];
    const seen = new Set<number>();
    for (let index = 0; index < raw.length; index += 1) {
        const item = raw[index];
        const object = item && typeof item === 'object' ? item as any : {};
        const key = typeof item === 'object' && item !== null ? (object.docId ?? object.pid) : item;
        if (key === undefined || key === null || key === '') throw new ValidationError(`problems[${index}]`, null, 'missing pid/docId');
        let pdoc: any = null;
        try {
            pdoc = await ProblemModel.get(domainId, key as any);
        } catch (e) {
            pdoc = null;
        }
        if (!pdoc) throw new ValidationError(`problems[${index}]`, null, String(key));
        if (pdoc.hidden) throw new ValidationError(`problems[${index}]`, null, 'hidden problem');
        if (seen.has(pdoc.docId)) throw new ValidationError(`problems[${index}]`, null, 'duplicate problem');
        seen.add(pdoc.docId);
        const note = typeof object.note === 'string' ? object.note.trim().slice(0, 200) : '';
        out.push({
            docId: pdoc.docId,
            pid: pdoc.pid || String(pdoc.docId),
            title: String(pdoc.title || `P${pdoc.docId}`).slice(0, 200),
            difficulty: Number(pdoc.difficulty) || 0,
            ...(note ? { note } : {}),
        });
    }
    return out;
}

export async function resolveTargetUid(domainId: string, value: unknown): Promise<number> {
    if (value === undefined || value === null || value === '') return 0;
    const text = String(value).trim();
    let udoc: any = null;
    if (/^\d+$/.test(text)) udoc = await UserModel.getById(domainId, Number(text));
    else udoc = await UserModel.getByUname(domainId, text);
    if (!udoc) throw new ValidationError('uid', null, text);
    return Number(udoc._id);
}

export interface SetDailyTaskInput {
    uid: number;
    date: string;
    domainId: string;
    note?: string;
    problems: Oi33DailyProblem[];
    source?: 'api' | 'admin' | 'import';
    createdBy: number;
    force?: boolean;
}

export async function setDailyTask(input: SetDailyTaskInput): Promise<Oi33DailyTask | null> {
    if (!isValidDateString(input.date)) throw new ValidationError('date', null, input.date);
    if (input.problems.length > DAILY_TASK_SIZE) throw new ValidationError('problems', null, `at most ${DAILY_TASK_SIZE} items`);
    const existing = await getDailyTask(input.domainId, input.uid, input.date);
    if (!input.problems.length) {
        if (existing && (Number(existing.rewardTier) || 0) > 0 && !input.force) {
            throw new ValidationError('date', null, '该日期已发放奖励，不能直接清空');
        }
        if (existing) await dailyTaskColl.deleteOne({ _id: existing._id });
        return null;
    }
    if (existing && (Number(existing.rewardTier) || 0) > 0 && !input.force) {
        throw new ValidationError('date', null, '该日期已发放奖励，不能覆盖；如需修正请先处理奖励');
    }
    const now = new Date();
    const $set: any = {
        uid: input.uid,
        date: input.date,
        domainId: input.domainId,
        title: '每日任务',
        note: String(input.note || '').slice(0, 500),
        problems: input.problems,
        source: input.source || 'api',
        createdBy: input.createdBy,
        updatedAt: now,
        solvedPids: [],
        solvedCount: 0,
        rewardError: '',
    };
    // A forced correction of an already rewarded day keeps the paid tier: the
    // progress is recomputed against the new problems, but previous cat food is
    // never rolled back or paid again.
    if (!(existing && (Number(existing.rewardTier) || 0) > 0)) {
        $set.rewardTier = 0;
        $set.rewardAmount = 0;
    }
    const update: any = { $set, $setOnInsert: { createdAt: now } };
    await dailyTaskColl.updateOne({ domainId: input.domainId, uid: input.uid, date: input.date }, update, { upsert: true });
    return await getDailyTask(input.domainId, input.uid, input.date);
}

export interface SetDailyPlanInput {
    uid: number;
    date: string;
    domainId: string;
    note?: string;
    sections: Oi33DailyPlanSection[];
    source?: 'api' | 'admin' | 'import';
    createdBy: number;
}

export async function setDailyPlan(input: SetDailyPlanInput): Promise<Oi33DailyPlan | null> {
    if (!isValidDateString(input.date)) throw new ValidationError('date', null, input.date);
    const sections = input.sections
        .map((section, index) => ({
            title: sectionTitle(section?.title, index),
            problems: Array.isArray(section?.problems) ? section.problems : [],
        }))
        .filter((section) => section.problems.length)
        .slice(0, 3);
    if (sections.some((section) => section.problems.length > 11)) {
        throw new ValidationError('sections', null, 'each section allows at most 11 problems');
    }
    if (!sections.length) {
        await dailyPlanColl.deleteOne({ domainId: input.domainId, uid: input.uid, date: input.date });
        return null;
    }
    const now = new Date();
    await dailyPlanColl.updateOne({ domainId: input.domainId, uid: input.uid, date: input.date }, {
        $set: {
            uid: input.uid,
            date: input.date,
            domainId: input.domainId,
            title: '每日 33 题',
            note: String(input.note || '').slice(0, 500),
            sections,
            source: input.source || 'api',
            createdBy: input.createdBy,
            updatedAt: now,
        },
        $setOnInsert: { createdAt: now },
    }, { upsert: true });
    return await getDailyPlan(input.domainId, input.uid, input.date);
}

/** Build the flat 3x11 plan from a flat list (API shorthand). */
export function sectionsFromFlatProblems(problems: Oi33DailyProblem[], rawSections?: unknown): Oi33DailyPlanSection[] {
    if (Array.isArray(rawSections) && rawSections.length) {
        return rawSections.slice(0, 3).map((section: any, index) => ({
            title: sectionTitle(section?.title, index),
            problems: Array.isArray(section?.problems) ? section.problems : [],
        }));
    }
    const sizes = planSectionSizes(problems.length);
    const sections: Oi33DailyPlanSection[] = [];
    let offset = 0;
    for (let i = 0; i < sizes.length; i += 1) {
        if (!sizes[i]) continue;
        sections.push({
            title: sectionTitle(undefined, i),
            problems: problems.slice(offset, offset + sizes[i]),
        });
        offset += sizes[i];
    }
    return sections;
}

export interface DailyMonthDay {
    task: Oi33DailyTask;
    solvedPids: number[];
    solvedCount: number;
    rewardTier: number;
    /** Computed amount for the solved count (what the user has earned). */
    rewardAmount: number;
    /** Actually granted amount (0 while unverified or before the grant). */
    paidAmount: number;
}

/**
 * Month view: one query for tasks + one for accepted records.
 * `visibleUntil` hides later tasks from the caller (non-admin viewers must not
 * see future assignments, otherwise they can pre-solve them).
 */
export async function getDailyMonthView(
    domainId: string, uid: number, month: string, options: { visibleUntil?: string } = {},
): Promise<{
    weeks: ReturnType<typeof buildMonthGrid>;
    days: Record<string, DailyMonthDay>;
}> {
    const weeks = buildMonthGrid(month);
    const { visibleUntil } = options;
    const tasks = (await getDailyTasksInMonth(domainId, uid, month))
        .filter((task) => !visibleUntil || task.date <= visibleUntil);
    const days: Record<string, DailyMonthDay> = {};
    if (!tasks.length) return { weeks, days };
    const start = dayStartMs(monthStart(month));
    const end = dayEndMs(monthEnd(month));
    const records = await findAcceptedRecords(domainId, uid, start, end);
    const solvedByDate = new Map<string, Set<number>>();
    for (const rdoc of records) {
        if (!rdoc?._id) continue;
        const date = shanghaiDate(rdoc._id.getTimestamp());
        if (!solvedByDate.has(date)) solvedByDate.set(date, new Set());
        solvedByDate.get(date)!.add(Number(rdoc.pid));
    }
    for (const task of tasks) {
        const solved = [...(solvedByDate.get(task.date) || [])];
        const progress = taskProgressFromSolved(task, solved);
        days[task.date] = { task, ...progress, paidAmount: Number(task.rewardAmount) || 0 };
    }
    return { weeks, days };
}

export interface DailyPlanProblemView extends Oi33DailyProblem {
    accepted?: boolean;
    attempted?: boolean;
    status?: number;
    tags?: string[];
}

export interface DailyPlanView {
    plan: Oi33DailyPlan;
    fallback: boolean;
    sections: Array<{ title: string; problems: DailyPlanProblemView[] }>;
    solvedCount: number;
    total: number;
}

export async function getDailyPlanView(domainId: string, uid: number, date: string): Promise<DailyPlanView | null> {
    const effective = await getEffectiveDailyPlan(domainId, uid, date);
    if (!effective) return null;
    const { plan, fallback } = effective;
    const docIds = plan.sections.flatMap((section) => section.problems.map((p) => p.docId));
    const planDomainId = plan.domainId || domainId;
    const [pdocs, psdict] = await Promise.all([
        ProblemModel.getList(planDomainId, docIds, true).catch(() => ({})),
        ProblemModel.getListStatus(planDomainId, uid, docIds).catch(() => ({})),
    ]);
    let solvedCount = 0;
    const sections = plan.sections.map((section) => ({
        title: section.title,
        problems: section.problems.map((item) => {
            const pdoc: any = (pdocs as any)[item.docId];
            const psdoc: any = (psdict as any)[item.docId];
            const accepted = psdoc?.status === STATUS.STATUS_ACCEPTED;
            const attempted = !!psdoc && (!!psdoc.rid || typeof psdoc.status === 'number');
            if (accepted) solvedCount += 1;
            return {
                ...item,
                title: pdoc?.title || item.title,
                pid: pdoc?.pid || item.pid,
                difficulty: pdoc?.difficulty ?? item.difficulty ?? 0,
                tags: Array.isArray(pdoc?.tag) ? pdoc.tag.slice(0, 6) : [],
                accepted,
                attempted,
                status: psdoc?.status,
            };
        }),
    }));
    return {
        plan, fallback, sections, solvedCount, total: docIds.length,
    };
}

function iso(value: any): string | null {
    return value ? new Date(value).toISOString() : null;
}

/** Aggregated read model for the external dispatch computer. */
export async function getDailyContext(domainId: string, uid: number, date: string) {
    const now = Date.now();
    const start2w = dayStartMs(shanghaiDate(now - 14 * 24 * 3600 * 1000));
    const start3m = dayStartMs(shanghaiDate(now - 90 * 24 * 3600 * 1000));
    const [udoc, task, effectivePlan] = await Promise.all([
        UserModel.getById(domainId, uid),
        getDailyTask(domainId, uid, date),
        getEffectiveDailyPlan(domainId, uid, date),
    ]);
    if (!udoc) throw new ValidationError('uid', null, String(uid));

    const [totalAccepted, accepted2w, accepted3m, submissions2w, submissions3m] = await Promise.all([
        RecordModel.coll.distinct('pid', {
            domainId, uid, status: STATUS.STATUS_ACCEPTED, pretest: { $ne: true },
        }),
        RecordModel.coll.distinct('pid', recordQuery(domainId, uid, start2w, now)),
        RecordModel.coll.distinct('pid', recordQuery(domainId, uid, start3m, now)),
        RecordModel.coll.countDocuments({
            domainId, uid, pretest: { $ne: true }, _id: { $gte: oidAt(start2w) },
        }),
        RecordModel.coll.countDocuments({
            domainId, uid, pretest: { $ne: true }, _id: { $gte: oidAt(start3m) },
        }),
    ]);

    const activeDayPipeline = (since: number) => [
        {
            $match: {
                domainId,
                uid,
                status: STATUS.STATUS_ACCEPTED,
                pretest: { $ne: true },
                _id: { $gte: oidAt(since) },
            },
        },
        {
            $group: {
                _id: { $dateToString: { format: '%Y-%m-%d', date: { $toDate: '$_id' }, timezone: 'Asia/Shanghai' } },
            },
        },
    ];
    const [recentRecords, active3mAgg, active2wAgg] = await Promise.all([
        RecordModel.coll.find(recordQuery(domainId, uid, start3m, now))
            .sort({ _id: -1 }).limit(5000)
            .project<{ _id: ObjectId; pid: number }>({ pid: 1 })
            .toArray(),
        RecordModel.coll.aggregate(activeDayPipeline(start3m)).toArray(),
        RecordModel.coll.aggregate(activeDayPipeline(start2w)).toArray(),
    ]);
    const latestByPid = new Map<number, Date>();
    for (const rdoc of recentRecords) {
        const at = rdoc._id.getTimestamp();
        if (!latestByPid.has(rdoc.pid)) latestByPid.set(rdoc.pid, at);
    }
    const acceptedPids = [...latestByPid.keys()];
    const pdocs = await ProblemModel.getList(domainId, acceptedPids, true).catch(() => ({}));
    const difficulty: Record<number, number> = {};
    const tags: Record<string, number> = {};
    const recentAccepted = acceptedPids.map((pid) => {
        const pdoc: any = (pdocs as any)[pid] || {};
        const level = Number(pdoc.difficulty) || 0;
        difficulty[level] = (difficulty[level] || 0) + 1;
        for (const tag of (Array.isArray(pdoc.tag) ? pdoc.tag : [])) {
            tags[tag] = (tags[tag] || 0) + 1;
        }
        return {
            docId: Number(pdoc.docId) || pid,
            pid: pdoc.pid || String(pid),
            title: pdoc.title || `P${pid}`,
            difficulty: level,
            tags: Array.isArray(pdoc.tag) ? pdoc.tag : [],
            acceptedAt: iso(latestByPid.get(pid)),
        };
    }).sort((a, b) => String(b.acceptedAt).localeCompare(String(a.acceptedAt)));

    const statuses = await ContestModel.getMultiStatus(domainId, { uid, attend: 1 })
        .sort({ _id: -1 }).limit(30).toArray();
    const tids = statuses.map((status: any) => status.docId);
    const tdocs = tids.length
        ? await ContestModel.getMulti(domainId, { _id: { $in: tids }, rule: 'homework' }).limit(10).toArray()
        : [];
    const homework = [];
    for (const tdoc of tdocs) {
        const pids = Array.isArray(tdoc.pids) ? tdoc.pids : [];
        const [pdict, psdict] = await Promise.all([
            ProblemModel.getList(domainId, pids, true).catch(() => ({})),
            ProblemModel.getListStatus(domainId, uid, pids).catch(() => ({})),
        ]);
        homework.push({
            tid: String(tdoc.docId),
            title: tdoc.title,
            beginAt: iso(tdoc.beginAt),
            endAt: iso(tdoc.endAt),
            problems: pids.map((pid: number) => {
                const pdoc: any = (pdict as any)[pid] || {};
                const psdoc: any = (psdict as any)[pid];
                return {
                    docId: pid,
                    pid: pdoc.pid || String(pid),
                    title: pdoc.title || `P${pid}`,
                    difficulty: Number(pdoc.difficulty) || 0,
                    solved: psdoc?.status === STATUS.STATUS_ACCEPTED,
                };
            }),
        });
    }

    return {
        uid,
        uname: udoc.uname,
        realname_flag: Number((udoc as any).realname_flag) || 0,
        domainId,
        date,
        stats: {
            totalAccepted: totalAccepted.length,
            accepted2w: accepted2w.length,
            accepted3m: accepted3m.length,
            submissions2w,
            submissions3m,
            activeDays2w: active2wAgg.length,
            activeDays3m: active3mAgg.length,
            difficulty,
            topTags: Object.entries(tags).sort((a, b) => b[1] - a[1]).slice(0, 20)
                .map(([name, count]) => ({ name, count })),
        },
        recentAccepted,
        homework,
        dailyTask: task ? {
            date: task.date,
            note: task.note || '',
            problems: task.problems,
            solvedPids: task.solvedPids || [],
            solvedCount: Number(task.solvedCount) || 0,
            rewardTier: Number(task.rewardTier) || 0,
            rewardAmount: Number(task.rewardAmount) || 0,
            rewardError: task.rewardError || '',
        } : null,
        dailyPlan: effectivePlan ? {
            date: effectivePlan.plan.date,
            fallback: effectivePlan.fallback,
            sections: effectivePlan.plan.sections,
        } : null,
    };
}

/** Daily tasks/plans API summary used by the page and the dispatch computer. */
export async function getDailyAssignments(domainId: string, uid: number, date: string) {
    const [task, effectivePlan] = await Promise.all([
        getDailyTask(domainId, uid, date),
        getEffectiveDailyPlan(domainId, uid, date),
    ]);
    return {
        uid,
        domainId,
        date,
        task: task ? {
            date: task.date,
            note: task.note || '',
            problems: task.problems,
            solvedPids: task.solvedPids || [],
            solvedCount: Number(task.solvedCount) || 0,
            rewardTier: Number(task.rewardTier) || 0,
            rewardAmount: Number(task.rewardAmount) || 0,
            rewardError: task.rewardError || '',
        } : null,
        plan: effectivePlan ? {
            date: effectivePlan.plan.date,
            fallback: effectivePlan.fallback,
            note: effectivePlan.plan.note || '',
            sections: effectivePlan.plan.sections,
        } : null,
    };
}

export async function logDailyAssignment(action: string, uid: number, operator: number, date: string, extra: any = {}) {
    await addLog({
        type: 'admin', action: `daily_${action}`, userId: uid, sender: operator, dailyTaskDate: date, ...extra,
    } as any);
}
