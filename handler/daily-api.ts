import {
    Context, DomainModel, Handler, PRIV,
} from 'hydrooj';
import { oi33Model } from '../model';
import {
    isDailyDateOpen, isValidDateString, shanghaiToday,
} from '../model/daily-rules';
import { checkOi33Admin, checkUserFlag } from './utils';

function httpError(status: number, message: string) {
    const error: any = new Error(message);
    error.status = status;
    return error;
}

function tokenScopes(handler: any): string[] | null {
    const scopes = handler.user?.__oi33_token_scopes;
    return Array.isArray(scopes) ? scopes : null;
}

async function assertCanWrite(handler: any) {
    const scopes = tokenScopes(handler);
    if (scopes && !scopes.includes('daily:write')) throw httpError(403, 'Token 缺少 daily:write 权限');
    // Even with a write scope, the token owner must be an OI33 admin: otherwise
    // a student's own token could assign easy tasks to itself for cat food.
    await checkOi33Admin(handler.user?._id);
}

async function assertCanReadTarget(handler: any, target: number) {
    if (target === Number(handler.user?._id)) return;
    await checkOi33Admin(handler.user?._id);
}

/**
 * Reading a future date would reveal tomorrow's problems, so it needs an OI33
 * admin. The dispatch computer always uses an admin token, so it is unaffected.
 */
async function assertCanReadDate(handler: any, date: string) {
    if (isDailyDateOpen(date)) return;
    if ((await checkUserFlag(Number(handler.user?._id))) < 2) {
        throw httpError(403, '未来日期的每日任务/每日 33 题尚未开放');
    }
}

function parseDate(value: unknown): string {
    if (value === undefined || value === null || value === '') return shanghaiToday();
    if (!isValidDateString(value)) throw httpError(400, `日期格式必须是 YYYY-MM-DD：${String(value)}`);
    return value;
}

async function resolveUid(handler: any, domainId: string, uid: unknown, uname: unknown): Promise<number> {
    const value = uid ?? uname;
    if (value === undefined || value === null || value === '') return Number(handler.user._id);
    return await oi33Model.resolveTargetUid(domainId, value);
}

function assertTokenDomain(handler: any, domainId: string) {
    const allowed = handler.user?.__oi33_token_domains;
    if (Array.isArray(allowed) && !allowed.includes('*') && !allowed.includes(domainId)) {
        throw httpError(403, `Token 不允许访问域 ${domainId}`);
    }
}

/** GET: query.domainId, otherwise the current request domain. */
function readDomainFrom(handler: any, source: any): string {
    const domainId = String(source?.domainId || handler.args?.domainId || 'system');
    assertTokenDomain(handler, domainId);
    return domainId;
}

/** POST: publishing must name the target domain explicitly. */
async function writeDomainFrom(handler: any, body: any): Promise<string> {
    const raw = body?.domainId;
    if (typeof raw !== 'string' || !raw.trim()) throw httpError(400, '发布每日任务/题单必须指定 domainId');
    const domainId = raw.trim();
    assertTokenDomain(handler, domainId);
    const domain = await DomainModel.get(domainId);
    if (!domain) throw httpError(400, `域不存在：${domainId}`);
    return domainId;
}

async function respond(handler: any, fn: () => Promise<any>) {
    try {
        const body = await fn();
        handler.response.status = 200;
        handler.response.type = 'application/json';
        handler.response.body = body;
    } catch (e: any) {
        handler.response.status = Number(e?.status) || 400;
        handler.response.type = 'application/json';
        handler.response.body = { ok: false, error: String(e?.message || e) };
    }
}

class DailyTaskApiHandler extends Handler {
    async post() {
        await respond(this, async () => {
            await this.limitRate('oi33_daily_task_write', 60, 60);
            const body: any = this.request.body || {};
            const domainId = await writeDomainFrom(this, body);
            const uid = await resolveUid(this, domainId, body.uid, body.uname);
            await assertCanWrite(this);
            const date = parseDate(body.date);
            const raw = body.problems;
            if (!Array.isArray(raw) && body.clear !== true) {
                throw httpError(400, 'problems 必须是数组（清空请传 problems: [] 或 clear: true）');
            }
            const problems = Array.isArray(raw)
                ? await oi33Model.resolveProblemRefs(domainId, raw, { max: 3 })
                : [];
            const task = await oi33Model.setDailyTask({
                uid,
                date,
                domainId,
                note: body.note,
                problems,
                source: 'api',
                createdBy: Number(this.user._id),
                force: !!body.force,
            });
            await oi33Model.logDailyAssignment(problems.length ? 'task_set' : 'task_clear', uid, this.user._id, date, {
                count: problems.length,
            });
            return {
                ok: true,
                uid,
                domainId,
                date,
                cleared: !problems.length,
                task: task ? {
                    date: task.date,
                    note: task.note || '',
                    problems: task.problems,
                    rewardTiers: [150, 250, 333].slice(0, task.problems.length),
                } : null,
            };
        });
    }
}

class DailyPlanApiHandler extends Handler {
    async post() {
        await respond(this, async () => {
            await this.limitRate('oi33_daily_plan_write', 60, 60);
            const body: any = this.request.body || {};
            const domainId = await writeDomainFrom(this, body);
            const uid = await resolveUid(this, domainId, body.uid, body.uname);
            await assertCanWrite(this);
            const date = parseDate(body.date);
            let sections: any[] = [];
            if (Array.isArray(body.sections)) {
                if (body.sections.length > 3) throw httpError(400, 'sections 最多 3 个章节');
                let total = 0;
                const seen = new Set<number>();
                for (let index = 0; index < body.sections.length; index += 1) {
                    const section = body.sections[index] || {};
                    const problems = await oi33Model.resolveProblemRefs(domainId, section.problems || [], { max: 11 });
                    for (const problem of problems) {
                        if (seen.has(problem.docId)) throw httpError(400, `题目 ${problem.pid} 在题单中重复`);
                        seen.add(problem.docId);
                    }
                    total += problems.length;
                    if (total > 33) throw httpError(400, '每日 33 题最多 33 道题');
                    if (problems.length) sections.push({ title: section.title, problems });
                }
            } else if (Array.isArray(body.problems)) {
                const problems = await oi33Model.resolveProblemRefs(domainId, body.problems, { max: 33 });
                sections = oi33Model.sectionsFromFlatProblems(problems);
            } else if (body.clear !== true) {
                throw httpError(400, '需要提供 sections 或 problems 数组（清空请传 clear: true）');
            }
            const plan = await oi33Model.setDailyPlan({
                uid,
                date,
                domainId,
                note: body.note,
                sections,
                source: 'api',
                createdBy: Number(this.user._id),
            });
            await oi33Model.logDailyAssignment(sections.length ? 'plan_set' : 'plan_clear', uid, this.user._id, date, {
                count: sections.reduce((sum, section) => sum + section.problems.length, 0),
            });
            return {
                ok: true,
                uid,
                domainId,
                date,
                cleared: !sections.length,
                plan: plan ? {
                    date: plan.date,
                    sections: plan.sections.map((section) => ({
                        title: section.title,
                        problems: section.problems,
                    })),
                } : null,
            };
        });
    }
}

class DailyAssignmentsApiHandler extends Handler {
    async get() {
        await respond(this, async () => {
            const query: any = this.request.query || {};
            const domainId = readDomainFrom(this, query);
            const uid = await resolveUid(this, domainId, query.uid, query.uname);
            const date = parseDate(query.date);
            await assertCanReadTarget(this, uid);
            await assertCanReadDate(this, date);
            return { ok: true, ...(await oi33Model.getDailyAssignments(domainId, uid, date)) };
        });
    }
}

class DailyContextApiHandler extends Handler {
    async get() {
        await respond(this, async () => {
            await this.limitRate('oi33_daily_context', 60, 120);
            const query: any = this.request.query || {};
            const domainId = readDomainFrom(this, query);
            const uid = await resolveUid(this, domainId, query.uid, query.uname);
            const date = parseDate(query.date);
            await assertCanReadTarget(this, uid);
            await assertCanReadDate(this, date);
            return { ok: true, ...(await oi33Model.getDailyContext(domainId, uid, date)) };
        });
    }
}

export async function apply(ctx: Context) {
    ctx.Route('oi33_daily_api_task', '/oi33/api/daily/task', DailyTaskApiHandler, PRIV.PRIV_USER_PROFILE);
    ctx.Route('oi33_daily_api_plan', '/oi33/api/daily/plan', DailyPlanApiHandler, PRIV.PRIV_USER_PROFILE);
    ctx.Route('oi33_daily_api_assignments', '/oi33/api/daily/assignments', DailyAssignmentsApiHandler, PRIV.PRIV_USER_PROFILE);
    ctx.Route('oi33_daily_api_context', '/oi33/api/daily/context', DailyContextApiHandler, PRIV.PRIV_USER_PROFILE);
}
