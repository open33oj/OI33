import {
    Context, DomainModel, Handler, PRIV, Types, UserModel, ValidationError, param, query,
} from 'hydrooj';
import { oi33Model } from '../model';
import { isValidDateString, shanghaiToday } from '../model/daily-rules';
import { checkOi33Admin } from './utils';

const MAX_IMPORT_ENTRIES = 100;

function requireText(value: unknown, name: string): string {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text) throw new ValidationError(name, null, 'required');
    return text;
}

async function requireDomain(domainId: string): Promise<string> {
    const domain = await DomainModel.get(domainId);
    if (!domain) throw new ValidationError('domainId', null, domainId);
    return domainId;
}

function requireDate(value: unknown): string {
    if (value === undefined || value === null || value === '') return shanghaiToday();
    if (!isValidDateString(value)) throw new ValidationError('date', null, String(value));
    return value;
}

function splitProblemText(text: unknown): string[] {
    return String(text || '')
        .split(/[\s,，]+/)
        .map((item) => item.trim())
        .filter(Boolean);
}

function entryList(raw: any): any[] {
    const list = Array.isArray(raw) ? raw : [raw];
    if (!list.length) throw new ValidationError('json', null, 'empty');
    if (list.length > MAX_IMPORT_ENTRIES) throw new ValidationError('json', null, `at most ${MAX_IMPORT_ENTRIES} entries`);
    return list;
}

interface ImportEntry {
    domainId: string;
    uid: number;
    date: string;
    uname: string;
    hasTask: boolean;
    taskProblems: any[];
    taskNote: string;
    taskForce: boolean;
    hasPlan: boolean;
    planSections: any[];
    planNote: string;
}

async function normalizeImportEntry(raw: any, index: number): Promise<ImportEntry> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new ValidationError(`entries[${index}]`, null, 'must be an object');
    }
    const domainId = requireText(raw.domainId, `entries[${index}].domainId`);
    await requireDomain(domainId);
    const identity = raw.uid ?? raw.uname;
    if (identity === undefined || identity === null || identity === '') {
        throw new ValidationError(`entries[${index}].uid`, null, 'required');
    }
    const uid = await oi33Model.resolveTargetUid(domainId, identity);
    const udoc = await UserModel.getById(domainId, uid);
    const date = requireDate(raw.date);
    const hasTask = Object.hasOwn(raw, 'task');
    const hasPlan = Object.hasOwn(raw, 'plan');
    if (!hasTask && !hasPlan) throw new ValidationError(`entries[${index}]`, null, 'task or plan is required');

    let taskProblems: any[] = [];
    let taskNote = '';
    let taskForce = false;
    if (hasTask && raw.task != null) {
        if (typeof raw.task !== 'object' || Array.isArray(raw.task)) {
            throw new ValidationError(`entries[${index}].task`, null, 'must be an object or null');
        }
        if (!Array.isArray(raw.task.problems)) {
            throw new ValidationError(`entries[${index}].task.problems`, null, 'must be an array');
        }
        taskProblems = await oi33Model.resolveProblemRefs(domainId, raw.task.problems, { max: 3 });
        taskNote = String(raw.task.note || '').slice(0, 500);
        taskForce = !!raw.task.force;
        const existing = await oi33Model.getDailyTask(domainId, uid, date);
        if (existing && (Number(existing.rewardTier) || 0) > 0 && !taskForce) {
            throw new ValidationError(
                `entries[${index}].task`, null,
                `${date} 已发放每日任务奖励，修改请在该条 task 里加 "force": true`,
            );
        }
    }

    let planSections: any[] = [];
    let planNote = '';
    if (hasPlan && raw.plan != null) {
        if (typeof raw.plan !== 'object' || Array.isArray(raw.plan)) {
            throw new ValidationError(`entries[${index}].plan`, null, 'must be an object or null');
        }
        planNote = String(raw.plan.note || '').slice(0, 500);
        if (Array.isArray(raw.plan.sections)) {
            if (raw.plan.sections.length > 3) throw new ValidationError(`entries[${index}].plan.sections`, null, 'at most 3');
            const seen = new Set<number>();
            for (let s = 0; s < raw.plan.sections.length; s += 1) {
                const section = raw.plan.sections[s] || {};
                const problems = await oi33Model.resolveProblemRefs(domainId, section.problems || [], { max: 11 });
                for (const problem of problems) {
                    if (seen.has(problem.docId)) throw new ValidationError(`entries[${index}].plan`, null, `duplicate ${problem.pid}`);
                    seen.add(problem.docId);
                }
                if (problems.length) planSections.push({ title: section.title, problems });
                if (seen.size > 33) throw new ValidationError(`entries[${index}].plan`, null, 'at most 33 problems');
            }
        } else if (Array.isArray(raw.plan.problems)) {
            const problems = await oi33Model.resolveProblemRefs(domainId, raw.plan.problems, { max: 33 });
            planSections = oi33Model.sectionsFromFlatProblems(problems);
        } else {
            throw new ValidationError(`entries[${index}].plan`, null, 'sections or problems is required');
        }
    }

    return {
        domainId,
        uid,
        date,
        uname: (udoc as any)?.uname || String(uid),
        hasTask,
        taskProblems,
        taskNote,
        taskForce,
        hasPlan,
        planSections,
        planNote,
    };
}

async function renderManage(
    handler: any, domainId: string, uidText: string, domainText: string, dateText: string,
    error = '', notification = '',
) {
    const targetDomain = await requireDomain(domainText || domainId);
    const date = requireDate(dateText);
    const body: any = {
        targetDomain, date, uidText, domainText: targetDomain, dateText: date, error, notification,
        udoc: null, task: null, plan: null, taskProblemsText: '', planSections: [], isRewarded: false,
    };
    if (!String(uidText || '').trim()) return body;
    const uid = await oi33Model.resolveTargetUid(targetDomain, uidText);
    const [udoc, task, plan] = await Promise.all([
        UserModel.getById(targetDomain, uid),
        oi33Model.getDailyTask(targetDomain, uid, date),
        oi33Model.getDailyPlan(targetDomain, uid, date),
    ]);
    body.uid = uid;
    body.udoc = udoc;
    body.task = task;
    body.plan = plan;
    body.taskProblemsText = task?.problems?.map((item: any) => item.pid).join('\n') || '';
    body.planSections = plan?.sections || [];
    body.isRewarded = (Number(task?.rewardTier) || 0) > 0;
    return body;
}

class DailyManageHandler extends Handler {
    @query('uid', Types.String, true)
    @query('domain', Types.String, true)
    @query('date', Types.String, true)
    @query('notification', Types.String, true)
    async get(domainId: string, uid = '', domain = '', date = '', notification = '') {
        await checkOi33Admin(this.user._id);
        this.response.template = 'oi33_daily_manage.html';
        this.response.body = await renderManage(this, domainId, uid, domain, date, '', notification);
    }

    @param('uid', Types.String)
    @param('domain', Types.String, true)
    @param('date', Types.String, true)
    @param('note', Types.String, true)
    @param('problems', Types.String, true)
    @param('mode', Types.String, true)
    @param('force', Types.Boolean)
    async post(
        domainId: string, uidText: string, domain = '', date = '', note = '',
        problemsText = '', mode = 'save', force = false,
    ) {
        await checkOi33Admin(this.user._id);
        if (!String(uidText || '').trim()) throw new ValidationError('uid', null, 'required');
        const targetDomain = await requireDomain(domain || domainId);
        const dateValue = requireDate(date);
        try {
            const uid = await oi33Model.resolveTargetUid(targetDomain, uidText);
            let problems: any[] = [];
            if (mode !== 'clear') {
                const tokens = splitProblemText(problemsText);
                if (tokens.length > 3) throw new ValidationError('problems', null, '最多 3 道题');
                problems = await oi33Model.resolveProblemRefs(targetDomain, tokens, { max: 3 });
            }
            await oi33Model.setDailyTask({
                uid,
                domainId: targetDomain,
                date: dateValue,
                note,
                problems,
                source: 'admin',
                createdBy: Number(this.user._id),
                force: !!force || mode === 'clear',
            });
            await oi33Model.logDailyAssignment(
                mode === 'clear' ? 'admin_task_clear' : 'admin_task_set',
                uid, Number(this.user._id), dateValue, { domainId: targetDomain, count: problems.length },
            );
            this.response.redirect = this.url('oi33_daily_manage', {
                query: {
                    uid: String(uid),
                    domain: targetDomain,
                    date: dateValue,
                    notification: mode === 'clear' ? '已清空该日任务' : '已保存每日任务',
                },
            });
        } catch (e: any) {
            this.response.template = 'oi33_daily_manage.html';
            this.response.body = await renderManage(
                this, domainId, uidText, targetDomain, dateValue,
                String(e?.message || e).slice(0, 300),
            );
            this.response.status = 400;
        }
    }
}

class DailyImportHandler extends Handler {
    async get() {
        await checkOi33Admin(this.user._id);
        this.response.template = 'oi33_daily_import.html';
        this.response.body = {};
    }

    @param('jsonText', Types.String)
    async post(domainId: string, jsonText: string) {
        await checkOi33Admin(this.user._id);
        let parsed: any;
        try {
            parsed = JSON.parse(jsonText);
        } catch (e: any) {
            throw new ValidationError('json', null, `JSON 解析失败：${e.message}`);
        }
        const entries = entryList(parsed);
        const errors: string[] = [];
        const normalized: ImportEntry[] = [];
        for (let index = 0; index < entries.length; index += 1) {
            try {
                 
                normalized.push(await normalizeImportEntry(entries[index], index));
            } catch (e: any) {
                errors.push(`第 ${index + 1} 条：${e?.message || e}`);
            }
        }
        if (errors.length) {
            this.response.status = 400;
            this.response.template = 'oi33_daily_import.html';
            this.response.body = { jsonText, errors };
            return;
        }
        const results: any[] = [];
        for (const entry of normalized) {
            const row: any = {
                uid: entry.uid,
                uname: entry.uname,
                domainId: entry.domainId,
                date: entry.date,
                taskCount: entry.hasTask ? entry.taskProblems.length : null,
                planCount: entry.hasPlan ? entry.planSections.reduce((sum: number, s: any) => sum + s.problems.length, 0) : null,
                ok: true,
            };
            try {
                if (entry.hasTask) {
                     
                    await oi33Model.setDailyTask({
                        uid: entry.uid,
                        domainId: entry.domainId,
                        date: entry.date,
                        note: entry.taskNote,
                        problems: entry.taskProblems,
                        source: 'admin',
                        createdBy: Number(this.user._id),
                        force: entry.taskForce,
                    });
                }
                if (entry.hasPlan) {
                     
                    await oi33Model.setDailyPlan({
                        uid: entry.uid,
                        domainId: entry.domainId,
                        date: entry.date,
                        note: entry.planNote,
                        sections: entry.planSections,
                        source: 'admin',
                        createdBy: Number(this.user._id),
                    });
                }
                 
                await oi33Model.logDailyAssignment('admin_import', entry.uid, Number(this.user._id), entry.date, {
                    domainId: entry.domainId,
                    task: entry.hasTask ? entry.taskProblems.length : undefined,
                    plan: entry.hasPlan ? row.planCount : undefined,
                });
            } catch (e: any) {
                row.ok = false;
                row.error = String(e?.message || e).slice(0, 300);
            }
            results.push(row);
        }
        this.response.template = 'oi33_daily_import.html';
        this.response.body = { jsonText, results };
    }
}

export async function apply(ctx: Context) {
    ctx.Route('oi33_daily_manage', '/oi33/daily/manage', DailyManageHandler, PRIV.PRIV_USER_PROFILE);
    ctx.Route('oi33_daily_import', '/oi33/daily/import', DailyImportHandler, PRIV.PRIV_USER_PROFILE);
}
