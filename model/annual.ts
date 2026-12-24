import {
    ContestModel, DocumentModel, ObjectId, ProblemModel, RecordModel, STATUS, SettingModel, db,
} from 'hydrooj';

export const ANNUAL_REPORT_YEAR = 2026;
export const ANNUAL_WINDOW_START = Date.parse('2025-12-21T00:00:00+08:00');
export const ANNUAL_WINDOW_END = Date.parse('2026-12-22T00:00:00+08:00');
export const ANNUAL_RELEASE_AT = Date.parse('2026-12-22T04:50:00+08:00');

const DAY = 86400000;
const TZ_OFFSET = 8 * 3600 * 1000;
const SPECIAL_RECORD_CONTESTS = [RecordModel.RECORD_PRETEST, RecordModel.RECORD_GENERATE];

type AnyRecord = Record<string, any>;

function dateAt(ms: number) {
    return new Date(ms + TZ_OFFSET).toISOString().slice(0, 10);
}

function dateTimeAt(ms: number) {
    return new Date(ms + TZ_OFFSET).toISOString().slice(0, 16).replace('T', ' ');
}

function dateOf(value: Date | string | number | undefined) {
    const ms = value instanceof Date ? value.getTime() : Date.parse(String(value || ''));
    return Number.isFinite(ms) ? dateAt(ms) : '—';
}

function oidAt(ms: number) {
    return ObjectId.createFromTime(Math.max(0, Math.floor(ms / 1000)));
}

function listWindowDates() {
    const dates: string[] = [];
    for (let t = ANNUAL_WINDOW_START; t < ANNUAL_WINDOW_END; t += DAY) dates.push(dateAt(t));
    return dates;
}

function shanghaiDayNumber(date: string) {
    const [y, m, d] = date.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / DAY);
}

function maxConsecutive(dates: string[]) {
    let best = 0;
    let current = 0;
    let previous = null as number | null;
    for (const date of [...dates].sort()) {
        const day = shanghaiDayNumber(date);
        if (previous !== null && day === previous + 1) current += 1;
        else if (previous !== null && day === previous) continue;
        else current = 1;
        best = Math.max(best, current);
        previous = day;
    }
    return best;
}

function findMostTried(records: AnyRecord[]) {
    const byPid = new Map<number, AnyRecord[]>();
    for (const record of records) {
        const pid = Number(record.pid);
        const list = byPid.get(pid) || [];
        list.push(record);
        byPid.set(pid, list);
    }
    const candidates = [...byPid.entries()].map(([pid, list]) => {
        const firstAcIndex = list.findIndex((record) => record.status === STATUS.STATUS_ACCEPTED);
        return {
            pid,
            count: list.length,
            accepted: firstAcIndex >= 0,
            attempts: firstAcIndex >= 0 ? firstAcIndex + 1 : list.length,
            record: firstAcIndex >= 0 ? list[firstAcIndex] : list[list.length - 1],
            firstAt: list[0]._id.getTimestamp().getTime(),
        };
    });
    return candidates.sort((a, b) => b.attempts - a.attempts || b.count - a.count || a.firstAt - b.firstAt)[0];
}

function hashString(value: string) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < value.length; i++) {
        hash ^= value.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
}

const LANGUAGE_FAMILIES: Record<string, string> = {
    cc: 'C++',
    c: 'C',
    py: 'Python',
    pas: 'Pascal',
    java: 'Java',
    kt: 'Kotlin',
    node: 'JavaScript',
    js: 'JavaScript',
    go: 'Go',
    rust: 'Rust',
    rs: 'Rust',
    php: 'PHP',
    rb: 'Ruby',
    cs: 'C#',
    vb: 'VB',
    swift: 'Swift',
    lua: 'Lua',
    hs: 'Haskell',
    ocaml: 'OCaml',
    scala: 'Scala',
    sh: 'Shell',
    bash: 'Shell',
};

function languageName(lang: string) {
    const base = String(lang || '').split('.')[0];
    const configured = (SettingModel as any).langs?.[lang]?.display;
    return LANGUAGE_FAMILIES[base] || configured || lang || '未知语言';
}

async function getProblemInfo(domainId: string, pids: number[]) {
    if (!pids.length) return {} as Record<number, AnyRecord>;
    try {
        // 年报需要显示用户自己提交过的隐藏题目标题，不能按公开可见性过滤。
        return await ProblemModel.getList(domainId, pids, true, false, ProblemModel.PROJECTION_LIST) as unknown as Record<number, AnyRecord>;
    } catch (error) {
        return {} as Record<number, AnyRecord>;
    }
}

async function getCohort(domainId: string, startOid: ObjectId, endOid: ObjectId, uid: number, solved: number) {
    const base = {
        domainId,
        uid: { $gt: 0 },
        pretest: { $ne: true },
        contest: { $nin: SPECIAL_RECORD_CONTESTS },
        _id: { $gte: startOid, $lt: endOid },
    };
    const [activeUidsRaw, solvedRows] = await Promise.all([
        RecordModel.coll.distinct('uid', base) as Promise<number[]>,
        RecordModel.coll.aggregate([
            { $match: { ...base, status: STATUS.STATUS_ACCEPTED } },
            { $group: { _id: '$uid', pids: { $addToSet: '$pid' } } },
            { $project: { _id: 0, uid: '$_id', solved: { $size: '$pids' } } },
        ]).toArray(),
    ]);
    const activeUids = activeUidsRaw.map(Number).filter((value) => Number.isFinite(value) && value > 0);
    const activeSet = new Set(activeUids);
    const solvedByUid = new Map<number, number>();
    for (const row of solvedRows as AnyRecord[]) solvedByUid.set(Number(row.uid), Number(row.solved) || 0);
    const activeUsers = activeUids.length;
    if (!activeUsers) return { activeUsers: 0, percentile: 100, beatPercent: 0 };
    let ahead = 0;
    let same = 0;
    for (const other of activeSet) {
        const otherSolved = solvedByUid.get(other) || 0;
        if (otherSolved > solved) ahead += 1;
        else if (otherSolved === solved) same += 1;
    }
    const isActive = activeSet.has(uid);
    const percentile = Math.min(100, Math.max(0, isActive ? ((ahead + 1) / activeUsers) * 100 : 100));
    const below = Math.max(0, activeUsers - ahead - same);
    const beatPercent = isActive ? (below / activeUsers) * 100 : 0;
    return { activeUsers, percentile, beatPercent };
}

async function buildCommunity(domainId: string, uid: number, startMs: number, asOfMs: number) {
    const start = new Date(startMs);
    const end = new Date(asOfMs);
    const startOid = oidAt(startMs);
    const endOid = oidAt(asOfMs);

    const [checkinRows, solutions, discussions, meowPosts] = await Promise.all([
        db.collection('oi33_log').aggregate([
            { $match: { type: 'checkin', action: 'checkin', userId: uid, createdAt: { $gte: start, $lt: end } } },
            {
                $group: {
                    _id: {
                        $dateToString: {
                            format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Shanghai',
                        },
                    },
                },
            },
        ]).toArray(),
        db.collection('document').countDocuments({
            domainId,
            docType: DocumentModel.TYPE_PROBLEM_SOLUTION,
            owner: uid,
            hidden: { $ne: true },
            _id: { $gte: startOid, $lt: endOid },
        }),
        db.collection('document').countDocuments({
            domainId,
            docType: { $in: [DocumentModel.TYPE_DISCUSSION, DocumentModel.TYPE_DISCUSSION_REPLY] },
            owner: uid,
            hidden: { $ne: true },
            _id: { $gte: startOid, $lt: endOid },
        }),
        db.collection('oi33_meow_post').find({ uid }).project({ _id: 1 }).toArray(),
    ]);

    const checkinDates = checkinRows.map((row: AnyRecord) => String(row._id)).filter(Boolean);
    let likes = 0;
    if (meowPosts.length) {
        likes = await db.collection('oi33_meow_like').countDocuments({
            uid: { $ne: uid },
            postId: { $in: meowPosts.map((post: AnyRecord) => post._id) },
            createdAt: { $gte: start, $lt: end },
        });
    }

    return {
        checkin: checkinDates.length,
        checkinStreak: maxConsecutive(checkinDates),
        solutions,
        discussions,
        likes,
        quote: solutions > 0
            ? '有人从你的题解里，少 WA 了一次。'
            : (checkinDates.length > 0 ? '这一岁的每一次打卡，都算数。' : '下一场，再见。'),
    };
}

async function buildContests(domainId: string, uid: number, startMs: number, asOfMs: number) {
    const start = new Date(startMs);
    const end = new Date(asOfMs);
    const statuses = await ContestModel.getMultiStatus(domainId, { uid }).toArray() as AnyRecord[];
    const attended = statuses.filter((status) => status.attend);
    const statusByContest = new Map<string, AnyRecord>();
    for (const status of attended) statusByContest.set(String(status.docId), status);
    const ids = [...statusByContest.keys()].map((id) => {
        try {
            return new ObjectId(id);
        } catch (error) {
            return null;
        }
    }).filter((id): id is ObjectId => !!id);
    const tdocs = ids.length
        ? await DocumentModel.coll.find({
            domainId,
            docType: DocumentModel.TYPE_CONTEST,
            docId: { $in: ids },
        }).toArray() as AnyRecord[]
        : [];
    const inWindow = tdocs.filter((tdoc) => {
        if (tdoc.rule === 'homework') return false;
        const beginAt = new Date(tdoc.beginAt).getTime();
        return Number.isFinite(beginAt) && beginAt >= startMs && beginAt < asOfMs;
    });
    const rows: AnyRecord[] = [];
    let best = 0;
    let ak = 0;
    for (const tdoc of inWindow) {
        const status = statusByContest.get(String(tdoc.docId));
        if (!status) continue;
        const acceptedCount = Object.values(status.detail || {}).filter((entry: AnyRecord) => entry.status === STATUS.STATUS_ACCEPTED).length;
        const totalProblems = Array.isArray(tdoc.pids) ? tdoc.pids.length : 0;
        const isAk = totalProblems > 0 && acceptedCount >= totalProblems;
        if (isAk) ak += 1;
        let rank = 0;
        let total = 0;
        try {
            const rule = (ContestModel as any).RULES?.[tdoc.rule];
            if (rule?.ranked && rule?.statusSort) {
                const cursor = ContestModel.getMultiStatus(domainId, { docId: tdoc.docId }).sort(rule.statusSort);
                const ranked = await rule.ranked(tdoc, cursor);
                const index = ranked.findIndex(([, entry]: [number, AnyRecord]) => Number(entry.uid) === uid);
                if (index >= 0) {
                    rank = Number(ranked[index][0]) || 0;
                    total = ranked.length;
                }
            }
        } catch (error) {
            /* 某场比赛榜单不可见/数据不完整时，只影响该场名次。 */
        }
        if (rank > 0) best = best ? Math.min(best, rank) : rank;
        rows.push({
            date: dateOf(tdoc.beginAt),
            name: tdoc.title || '未命名比赛',
            rank,
            total,
            solved: `${acceptedCount}/${totalProblems}`,
        });
    }
    rows.sort((a, b) => a.date.localeCompare(b.date));

    const [medals, mastery] = await Promise.all([
        db.collection('oi33_user_medal').countDocuments({
            uid,
            earnedAt: { $gte: start, $lt: end },
        }),
        db.collection('oi33_user_algorithm').countDocuments({
            uid,
            level: 3,
            updatedAt: { $gte: start, $lt: end },
        }),
    ]);

    return {
        count: inWindow.length,
        best,
        ak,
        medals,
        mastery,
        rows: rows.slice(-8),
    };
}

async function buildHighlights(records: AnyRecord[], problemInfo: Record<number, AnyRecord>, longDoc: AnyRecord | undefined, charsDoc: AnyRecord | undefined) {
    if (!records.length) return [];
    const accepted = records.filter((record) => record.status === STATUS.STATUS_ACCEPTED);
    const firstAccepted = accepted[0];
    const lastAccepted = accepted[accepted.length - 1];

    const mostTried = findMostTried(records);

    const pidOf = (pid: number) => String(problemInfo[pid]?.pid || `P${pid}`);
    const titleOf = (pid: number) => String(problemInfo[pid]?.title || `题目 ${pid}`);
    const item = (kind: string, record: AnyRecord, detail: string) => ({
        kind,
        date: dateTimeAt(record._id.getTimestamp().getTime()),
        pid: pidOf(Number(record.pid)),
        title: titleOf(Number(record.pid)),
        detail,
    });

    const highlights: AnyRecord[] = [];
    if (firstAccepted) highlights.push(item('first', firstAccepted, '年度第一道 AC'));
    if (mostTried) {
        const detail = mostTried.accepted
            ? (mostTried.attempts === 1 ? '首次提交即通过' : `第 ${mostTried.attempts} 次提交终于 AC`)
            : `累计提交 ${mostTried.count} 次`;
        highlights.push(item('most', mostTried.record, detail));
    }
    if (charsDoc) {
        highlights.push(item('chars', charsDoc, `${Number(charsDoc.charCount) || 0} 字符`));
    }
    if (longDoc) {
        highlights.push(item('long', longDoc, `${Number(longDoc.codeLines) || 0} 行 · ${Number(longDoc.status) === STATUS.STATUS_ACCEPTED ? '通过' : '未通过'}`));
    }
    if (lastAccepted) highlights.push(item('last', lastAccepted, '年度最后一道 AC'));
    return highlights;
}

export async function buildAnnualReport({
    uid, uname, regat, domainId, domainName, asOfMs,
}: {
    uid: number;
    uname: string;
    regat: Date | string;
    domainId: string;
    domainName: string;
    asOfMs: number;
}) {
    const effectiveEnd = Math.max(ANNUAL_WINDOW_START, Math.min(asOfMs, ANNUAL_WINDOW_END));
    const startOid = oidAt(ANNUAL_WINDOW_START);
    const endOid = oidAt(effectiveEnd);
    const windowDates = listWindowDates();
    const recordFilter = {
        domainId,
        uid,
        pretest: { $ne: true },
        contest: { $nin: SPECIAL_RECORD_CONTESTS },
        _id: { $gte: startOid, $lt: endOid },
    };

    const [recordsRaw, statsRows, community, contests] = await Promise.all([
        RecordModel.coll.find(recordFilter)
            .sort({ _id: 1 })
            .project({ _id: 1, status: 1, pid: 1, lang: 1, time: 1, memory: 1 })
            .toArray(),
        RecordModel.coll.aggregate([
            { $match: recordFilter },
            {
                $project: {
                    pid: 1,
                    status: 1,
                    charCount: { $strLenCP: { $ifNull: ['$code', ''] } },
                    codeLines: {
                        $cond: [
                            { $eq: [{ $ifNull: ['$code', ''] }, ''] },
                            0,
                            {
                                $add: [
                                    { $size: { $split: [{ $ifNull: ['$code', ''] }, '\n'] } },
                                    {
                                        $cond: [
                                            { $regexMatch: { input: { $ifNull: ['$code', ''] }, regex: /\n$/ } },
                                            -1,
                                            0,
                                        ],
                                    },
                                ],
                            },
                        ],
                    },
                },
            },
            {
                $facet: {
                    totals: [{
                        $group: {
                            _id: null,
                            chars: { $sum: '$charCount' },
                            lines: { $sum: '$codeLines' },
                        },
                    }],
                    longestLines: [{ $sort: { codeLines: -1, _id: -1 } }, { $limit: 1 }],
                    mostChars: [{ $sort: { charCount: -1, _id: -1 } }, { $limit: 1 }],
                },
            },
        ]).toArray(),
        buildCommunity(domainId, uid, ANNUAL_WINDOW_START, effectiveEnd),
        buildContests(domainId, uid, ANNUAL_WINDOW_START, effectiveEnd),
    ]);
    const records = recordsRaw as AnyRecord[];
    const stats = (statsRows[0] as AnyRecord) || {};
    const totalChars = Number(stats.totals?.[0]?.chars) || 0;
    const totalLines = Number(stats.totals?.[0]?.lines) || 0;
    const longDoc = (stats.longestLines?.[0] as AnyRecord) || undefined;
    const charsDoc = (stats.mostChars?.[0] as AnyRecord) || undefined;
    const accepted = records.filter((record) => record.status === STATUS.STATUS_ACCEPTED);
    const solvedPids = [...new Set(accepted.map((record) => Number(record.pid)))];

    const mostTried = findMostTried(records);
    const neededPids = new Set<number>(solvedPids);
    if (mostTried) neededPids.add(mostTried.pid);
    if (longDoc) neededPids.add(Number(longDoc.pid));
    if (charsDoc) neededPids.add(Number(charsDoc.pid));
    const firstAccepted = accepted[0];
    const lastAccepted = accepted[accepted.length - 1];
    const latest = records[records.length - 1];
    for (const record of [firstAccepted, lastAccepted, latest]) if (record) neededPids.add(Number(record.pid));
    const problemInfo = await getProblemInfo(domainId, [...neededPids]);
    const solvedProblemInfo = await getProblemInfo(domainId, solvedPids);
    const topTags = (() => {
        const tagCounts = new Map<string, number>();
        for (const pid of solvedPids) {
            const tags = solvedProblemInfo[pid]?.tag;
            if (!Array.isArray(tags)) continue;
            for (const tag of tags) {
                const text = String(tag).trim();
                if (text) tagCounts.set(text, (tagCounts.get(text) || 0) + 1);
            }
        }
        return [...tagCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    })();

    const dailyCount = new Map<string, { count: number; accepted: number }>();
    const hourly = Array.from({ length: 24 }, () => 0);
    const languageCounts = new Map<string, number>();
    for (const record of records) {
        const ms = record._id.getTimestamp().getTime();
        const date = dateAt(ms);
        const day = dailyCount.get(date) || { count: 0, accepted: 0 };
        day.count += 1;
        if (record.status === STATUS.STATUS_ACCEPTED) day.accepted += 1;
        dailyCount.set(date, day);
        hourly[new Date(ms + TZ_OFFSET).getUTCHours()] += 1;
        const lang = languageName(record.lang);
        languageCounts.set(lang, (languageCounts.get(lang) || 0) + 1);
    }
    const daily = windowDates.map((date) => ({ date, ...(dailyCount.get(date) || { count: 0, accepted: 0 }) }));
    const activeDays = daily.filter((day) => day.count > 0).length;
    let maxStreak = 0;
    let currentStreak = 0;
    for (const day of daily) {
        if (day.count > 0) currentStreak += 1;
        else currentStreak = 0;
        maxStreak = Math.max(maxStreak, currentStreak);
    }
    const submissions = records.length;
    const acceptedCount = accepted.length;
    const peakHour = hourly.indexOf(Math.max(...hourly));
    const languages = [...languageCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([name, count]) => ({ name, count, pct: submissions ? count / submissions * 100 : 0 }));
    const cohort = await getCohort(domainId, startOid, endOid, uid, solvedPids.length);

    const reportId = `33OJ/${ANNUAL_REPORT_YEAR}/${domainId}`;
    const checksum = hashString([
        reportId, uname, submissions, acceptedCount, solvedPids.length, maxStreak,
    ].join('|'));
    const platformDays = Number.isFinite(Date.parse(String(regat)))
        ? Math.max(0, Math.round((effectiveEnd - Date.parse(String(regat))) / DAY))
        : 0;

    return {
        slug: domainId,
        name: domainName || domainId,
        user: uname,
        regat: dateOf(regat),
        reportId,
        checksum,
        windowDays: windowDates.length,
        platformDays,
        submissions,
        accepted: acceptedCount,
        acRate: submissions ? acceptedCount / submissions : 0,
        activeDays,
        maxStreak,
        solved: solvedPids.length,
        percentile: cohort.percentile,
        beatPercent: cohort.beatPercent,
        activeUsers: cohort.activeUsers,
        latestSubmit: latest ? dateTimeAt(latest._id.getTimestamp().getTime()) : '—',
        longestCode: Number(longDoc?.codeLines) || 0,
        totalChars,
        totalLines,
        hourly,
        peakHour,
        peakHourLabel: `${String(peakHour).padStart(2, '0')}:00–${String((peakHour + 1) % 24).padStart(2, '0')}:00`,
        daily,
        languages,
        topTags,
        contests,
        highlights: await buildHighlights(records, problemInfo, longDoc, charsDoc),
        community,
        motto: '把这一岁，折成一页年报。',
        endnote: '愿你新的一岁：AC 不断，WA 不长。',
    };
}
