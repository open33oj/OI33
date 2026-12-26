import { ObjectId } from 'hydrooj';

export type Oi33RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type Oi33RequestKind = 'birthday' | 'realname' | 'badge' | 'atcoder' | 'codeforces';

export interface Oi33RequestPayload {
    birthday_date?: string;
    realname_flag?: number;
    realname_name?: string;
    badge_text?: string;
    badge_color?: string;
    badge_textColor?: string;
    atcoder?: string;
    codeforces?: string;
}

export interface Oi33Request extends Oi33RequestPayload {
    _id: ObjectId;
    uid: number;
    kind: Oi33RequestKind;
    requester: number;
    status: Oi33RequestStatus;
    createdAt: Date;
    handledAt?: Date;
    handler?: number;
}

export interface Oi33User {
    _id: number;
    coin_now?: number;
    coin_all?: number;
    birthday_date?: string;
    birthday_monthDay?: string;
    badge_text?: string;
    badge_color?: string;
    badge_textColor?: string;
    realname_flag?: number;
    realname_name?: string;
    checkin_time?: string;
    checkin_luck?: number;
    checkin_cnt_now?: number;
    checkin_cnt_all?: number;
    cat_food?: number;
    cat_food_backfill_version?: number;
    cat_food_backfilled_at?: Date;
    cat_can?: number;
    cat_can_trade_available_at?: Date;
    // Monthly cell-reward idempotency markers. Each completed period is added
    // once; the convenience fields below describe the latest award.
    cell_reward_keys?: string[];
    cell_reward_period?: string;
    cell_reward_at?: Date;
    cell_reward_cells?: number;
    cell_reward_cans?: number;
    atcoder?: string;
    codeforces?: string;
    atcoder_rating?: number;
    codeforces_rating?: number;
    atcoder_updated_at?: string;
    codeforces_updated_at?: string;
    school_cat?: number;
    school_cat_food?: number;
    school_cat_month?: string;
    school_cat_feed_at?: Date;
    // Idempotency marker for the most recent weekly big-cat reward applied to
    // this account. A user can only belong to one current big cat per period.
    school_cat_reward_period?: string;
    school_cat_reward_amount?: number;
    school_cat_reward_school_id?: number;
    school_cat_reward_at?: Date;
    // Stable run keys make weekly settlement/re-settlement idempotent even
    // after a newer week has replaced the convenience fields above.
    school_cat_reward_keys?: string[];
    school_cat_reward_rollback_keys?: string[];
    school_cat_reward_revision?: number;
    // Short-lived cross-process lock used to serialize meow submissions.
    meow_post_lock?: ObjectId;
    meow_post_lock_at?: Date;
    // 192×96 medal wall (6×3 uniform 32px medals): each placement is a medal id plus the top-left
    // corner in canvas pixels. Legacy rows are the old 4×4 slot arrays
    // (id/null per slot) and are converted on read.
    medal_showcase?: Array<{ id: string; x: number; y: number }> | Array<string | null>;
    // Bio AI moderation: status of the bio version identified by bio_hash.
    // Only approved + hash-matching bios are displayed; edits re-review.
    bio_status?: 'pending' | 'approved' | 'rejected';
    bio_hash?: string;
    bio_edited_at?: Date; // last actual bio change, drives the 2h edit cooldown
    // Algorithm mastery: the Asia/Shanghai month ('YYYY-MM') a student already
    // spent their once-per-month self-assessment submit on, plus when. Cleared
    // by the admin "reset this student's month" action. Teachers are exempt.
    algorithm_self_month?: string;
    algorithm_self_at?: Date;
    // Per-user shell theme. All optional: empty means "use the site defaults".
    // Colors are normalized '#rrggbb' and stored per scheme
    // (`theme_light_*` / `theme_dark_*`); the old single-scheme `theme_*`
    // fields are a light-mode fallback for pre-existing rows. theme_links is
    // the top-bar textarea format (`名称|URL` per line); theme_nav_groups only
    // stores the middle sidebar groups (the first/last groups stay
    // site-controlled).
    theme_topbar_bg?: string;
    theme_topbar_fg?: string;
    theme_sidebar_bg?: string;
    theme_sidebar_fg?: string;
    theme_accent?: string;
    theme_light_css?: string;
    theme_light_page_bg?: string;
    theme_light_page_fg?: string;
    theme_light_topbar_bg?: string;
    theme_light_topbar_fg?: string;
    theme_light_sidebar_bg?: string;
    theme_light_sidebar_fg?: string;
    theme_light_accent?: string;
    theme_light_card_bg?: string;
    theme_light_card_fg?: string;
    theme_dark_css?: string;
    theme_dark_page_bg?: string;
    theme_dark_page_fg?: string;
    theme_dark_topbar_bg?: string;
    theme_dark_topbar_fg?: string;
    theme_dark_sidebar_bg?: string;
    theme_dark_sidebar_fg?: string;
    theme_dark_accent?: string;
    theme_dark_card_bg?: string;
    theme_dark_card_fg?: string;
    theme_links?: string;
    theme_nav_groups?: import('./nav-rules').NavGroupConfig[];
    theme_updated_at?: Date;
}

export interface Oi33CatCanBill {
    _id: ObjectId;
    uid: number;
    action: 'buy' | 'sell' | 'expire' | 'reverse';
    originalAction?: 'buy' | 'sell';
    originalBillId?: ObjectId;
    quantity: number;
    unitPrice: number;
    tradeAmount?: number;
    fee?: number;
    catFoodDelta: number;
    expiresAt?: Date;
    balanceAfter?: number;
    inventoryAfter?: number;
    reversedAt?: Date;
    reversedBy?: number;
    reversalReason?: string;
    reversalBillId?: ObjectId;
    createdAt: Date;
}

export interface Oi33CatFoodBatchPreview {
    _id: ObjectId;
    operator: number;
    items: Array<{ uid: number; amount: number; reason: string }>;
    status: 'pending' | 'processing' | 'completed' | 'failed';
    createdAt: Date;
    expiresAt: Date;
    confirmedAt?: Date;
    completedAt?: Date;
    failedAt?: Date;
    total?: number;
    error?: string;
}

export interface Oi33CatCanPool {
    _id: 'main';
    reserveFood: number;
    virtualCanSupply: number;
    // Anchor captured on creation (and locked on first calibration): the
    // supply that existed before any admin grants / weekly rewards / their
    // rollbacks. Calibration recomputes virtualCanSupply as
    // baseVirtualSupply + minted - burned from the ledger.
    baseVirtualSupply?: number;
    feesBurned: number;
    userFoodTotal: number;
    circulatingCans: number;
    balanceCounterVersion: number;
    // The weekly reward pool update is applied once per Shanghai week. The
    // matching reward plan remains the source of the per-user breakdown.
    schoolCatRewardPeriod?: string;
    schoolCatRewardCans?: number;
    schoolCatRewardAt?: Date;
    schoolCatRewardRevision?: number;
    schoolCatRewardKeys?: string[];
    schoolCatRewardRollbackKeys?: string[];
    // The monthly cell-reward pool update is applied once per Shanghai month.
    // The reward period document holds the per-user allocation snapshot.
    cellRewardPeriod?: string;
    cellRewardCans?: number;
    cellRewardAt?: Date;
    cellRewardKeys?: string[];
    createdAt: Date;
    updatedAt: Date;
}

export interface Oi33CatCanPrice {
    _id: Date;
    sellPrice: number;
    buyPrice: number;
    userFood?: number;
    userCans?: number;
    reserveFood?: number;
    virtualCanSupply?: number;
    poolCans?: number;
    feesBurned?: number;
    createdAt: Date;
}

export interface Oi33CatMapPlayer {
    _id: number;
    x: number;
    y: number;
    stackable?: boolean;
    createdAt: Date;
    joinedAt?: Date;
    updatedAt: Date;
    movedAt?: Date;
    availableAt?: Date;
    freeColorAvailable?: boolean;
    movementLock?: ObjectId;
    movementLockAt?: Date;
    // 野猫模式：每个偶数整点检查一次，能移动就扣粮/冷却并抢占地盘。
    wildcat?: boolean;
    wildcatNextAt?: Date;
    wildcatVisited?: string[];
}

export interface Oi33CatMapCell {
    _id: string;
    x: number;
    y: number;
    color: number;
    // 0 = no big cat; otherwise OIerDB school id + 1 (school #0 stays usable).
    catId: number;
    updatedBy: number;
    updatedAt: Date;
}

// One planned step = move to the adjacent cell (x, y) and then paint it.
export interface Oi33CatMapPlanStep {
    x: number;
    y: number;
    color: number;
}

// Planned route of one user. _id is the uid, so a user can only ever have one
// plan; finished/stopped documents stay around to show their stop reason and
// are overwritten by the next plan.
export interface Oi33CatMapPlan {
    _id: number;
    steps: Oi33CatMapPlanStep[];
    // Index of the next step to execute; steps before it are already done.
    cursor: number;
    status: 'active' | 'done' | 'stopped';
    // Cell the cat stood on when the plan was (re)built: the continuity base of
    // cursor 0 (later steps are anchored on steps[cursor - 1]).
    originX: number;
    originY: number;
    // Earliest time the next step may run (= the player's availableAt).
    nextAt: Date;
    // Consecutive retryable failures (concurrent movement lock contention).
    attempts?: number;
    failReason?: string;
    // Execution lease, same idea as the weekly school-cat reward lock.
    lockOwner?: ObjectId;
    lockUntil?: Date;
    createdAt: Date;
    updatedAt: Date;
    startedAt?: Date;
    finishedAt?: Date;
}

export interface Oi33CatMapConfig {
    _id: string;
    // Maximum number of steps in one cat map plan (clamped on write).
    planMaxSteps: number;
    updatedAt: Date;
}

export interface Oi33School {
    _id: number;
    prov: string;
    abbr: string;
}

export interface Oi33SchoolCat {
    // Negative ids are special big cats: custom-named admin cats that live
    // only in this collection and never collide with OIerDB schools.
    _id: number;
    // 主动贡献已退役：新记录不再写体重；旧记录可能残留这两个字段，
    // 只用于历史快照/清理，业务代码不要读写。
    currentWeight?: number;
    historyWeight?: number;
    territoryColor: number;
    territoryCount: number;
    // Only special big cats (negative _id) carry a custom display name.
    name?: string;
    spawnedAt: Date;
    updatedAt: Date;
}

export interface Oi33SchoolFeedHistory {
    _id: ObjectId;
    uid: number;
    schoolId: number;
    amount: number;
    createdAt: Date;
}

export interface Oi33SchoolCatRewardAllocation {
    uid: number;
    schoolId: number;
    contribution: number;
    weight: number;
    amount: number;
    isAdminCat: boolean;
}

export interface Oi33SchoolCatRewardSummary {
    schoolId: number;
    isAdminCat: boolean;
    territoryCount: number;
    feederCount: number;
    baseCans: number;
    multiplier: number;
    plannedCans: number;
    // Big-cat weight in grams at snapshot time. Absent in snapshots planned
    // before the weight-based multiplier rule; treat as unknown.
    weightGrams?: number;
}

export interface Oi33SchoolCatReward {
    _id: string; // Asia/Shanghai Monday date: YYYY-MM-DD
    status: 'planned' | 'processing' | 'completed' | 'failed'
        | 'rolling_back' | 'rollback_failed' | 'rolled_back';
    revision: number;
    cats: Oi33SchoolCatRewardSummary[];
    allocations: Oi33SchoolCatRewardAllocation[];
    plannedUsers: number;
    plannedCans: number;
    issuedUsers?: number;
    issuedCans?: number;
    // Set once the 5% weekly food decay has been applied for this batch.
    // Absent on batches settled before the decay rule existed.
    foodDecayed?: boolean;
    operator: number; // 0 = automatic scheduler
    createdAt: Date;
    startedAt?: Date;
    completedAt?: Date;
    failedAt?: Date;
    lastError?: string;
    rollbackStartedAt?: Date;
    rolledBackAt?: Date;
    rolledBackBy?: number;
    rollbackReason?: string;
    history?: Array<{
        revision: number;
        status: string;
        plannedUsers: number;
        plannedCans: number;
        issuedUsers?: number;
        issuedCans?: number;
        createdAt: Date;
        completedAt?: Date;
        rolledBackAt?: Date;
        rolledBackBy?: number;
        rollbackReason?: string;
        cats: Oi33SchoolCatRewardSummary[];
    }>;
    lockOwner?: ObjectId;
    lockUntil?: Date;
}

export interface Oi33CoinBill {
    _id: string;
    userId: number;
    rootId: number;
    amount: number;
    text: string;
}

export interface Oi33Paste {
    _id: string;
    updateAt: Date;
    title: string;
    owner: number;
    content: string;
    isprivate: boolean;
}

export interface Oi33WikiRoadmap {
    version: string;
    stages: string[];
    stageIndexes: number[];
    chapters: string[];
    points: string[];
    pointStages: string[];
    categories: string[];
    gesp: string[];
    difficulties: string[];
    prerequisites: string[];
    lessonCounts: number[];
}

export interface Oi33Wiki {
    _id: string;
    title: string;
    content: string;
    category: string;
    order: number;
    createdAt: Date;
    updatedAt: Date;
    /** Search/filter metadata derived from roadmap.33dai.cn. */
    pageType?: string;
    audience?: string;
    keywords?: string[];
    roadmap?: Oi33WikiRoadmap;
}

export interface Oi33WikiCategoryDoc {
    _id: string;
    name: string;
    order: number;
}

export type Oi33TokenScope = 'read' | 'daily:write';

export interface Oi33Token {
    _id: string;
    tokenHash: string;
    tokenPrefix: string;
    uid: number;
    name: string;
    domains: string[];
    /** Missing on legacy tokens, which are read-only. */
    scopes?: Oi33TokenScope[];
    createdAt: Date;
    lastUsedAt: Date;
    expiresAt?: Date;
    isActive: boolean;
}

// --- Daily task / daily 33 problems ---

export interface Oi33DailyProblem {
    docId: number;
    pid: string;
    title: string;
    difficulty?: number;
    note?: string;
}

export interface Oi33DailyTask {
    _id: ObjectId;
    uid: number;
    date: string; // YYYY-MM-DD in Asia/Shanghai
    domainId: string;
    title?: string;
    note?: string;
    problems: Oi33DailyProblem[];
    source: 'api' | 'admin' | 'import';
    createdBy: number;
    createdAt: Date;
    updatedAt: Date;
    // Progress/reward state is maintained by the judge hook and by page views.
    solvedPids?: number[];
    solvedCount?: number;
    rewardTier?: number; // 0..3, cumulative
    rewardAmount?: number;
    rewardAt?: Date;
    rewardError?: string;
}

export interface Oi33DailyPlanSection {
    title: string;
    problems: Oi33DailyProblem[];
}

export interface Oi33DailyPlan {
    _id: ObjectId;
    uid: number;
    date: string;
    domainId: string;
    title?: string;
    note?: string;
    sections: Oi33DailyPlanSection[];
    source: 'api' | 'admin' | 'import';
    createdBy: number;
    createdAt: Date;
    updatedAt: Date;
}

export type Oi33OAuthScope = 'profile';

export interface Oi33OAuthClient {
    _id: string;
    name: string;
    description?: string;
    secretHash?: string;
    secretPrefix?: string;
    redirectUris: string[];
    scopes: Oi33OAuthScope[];
    isPublic: boolean;
    accessTokenTtl: number;
    refreshTokenTtl: number;
    createdAt: Date;
    createdBy: number;
    isActive: boolean;
}

export interface Oi33OAuthCode {
    _id: string;
    clientId: string;
    uid: number;
    redirectUri: string;
    scopes: Oi33OAuthScope[];
    codeChallenge?: string;
    codeChallengeMethod?: 'S256' | 'plain';
    expiresAt: Date;
    consumed: boolean;
}

export interface Oi33OAuthToken {
    _id: string;
    tokenHash: string;
    tokenPrefix: string;
    clientId: string;
    uid: number;
    scopes: Oi33OAuthScope[];
    expiresAt: Date;
    createdAt: Date;
    lastUsedAt: Date;
    isActive: boolean;
}

export interface Oi33OAuthRefreshToken {
    _id: string;
    tokenHash: string;
    clientId: string;
    uid: number;
    scopes: Oi33OAuthScope[];
    expiresAt: Date;
    createdAt: Date;
    isActive: boolean;
}

export interface Oi33Log {
    _id: ObjectId;
    createdAt: Date;
    type: 'coin' | 'birthday' | 'badge' | 'realname' | 'checkin' | 'cat_account' | 'cat_map' | 'paste' | 'request' | 'wiki' | 'oauth' | 'school_cat' | 'meow' | 'medal' | 'auction' | 'contract' | 'algorithm' | 'admin' | 'solution' | 'user';
    sender?: number;
    operator?: number;
    receiver?: number;
    amount?: number;
    canAmount?: number;
    reason?: string;
    userId?: number;
    birthdayDate?: string;
    badgeText?: string;
    badgeColor?: string;
    badgeTextColor?: string;
    realnameName?: string;
    owner?: number;
    title?: string;
    pasteId?: string;
    wikiId?: string;
    postId?: string;
    action?: string;
    rejectReason?: string;
    requester?: number;
    reqId?: string;
    status?: Oi33RequestStatus;
    kind?: Oi33RequestKind;
    uid?: number;
    batchId?: ObjectId;
    batchIndex?: number;
    oauthClientId?: string;
    oauthAction?: 'authorize' | 'deny' | 'token' | 'refresh' | 'revoke' | 'client_create' | 'client_delete';
    oauthScopes?: string[];
    x?: number;
    y?: number;
    fromX?: number;
    fromY?: number;
    targetUid?: number;
    color?: number;
    catId?: number;
    foodCost?: number;
    stepCount?: number;
    addedCount?: number;
    auto?: boolean;
    psid?: string;
    // Cat-food map moves write this marker when their cost has already been
    // included in the mover's current big-cat contribution. Legacy logs lack it.
    schoolCatContributionCounted?: boolean;
    schoolCatContributionBatch?: ObjectId;
    schoolCatRewardPeriod?: string;
    schoolCatRewardRevision?: number;
    rowStart?: number;
    columnStart?: number;
    rowEnd?: number;
    columnEnd?: number;
    medalId?: string;
    // Certification medals (奖项认证奖章) log the rung that was granted or
    // moved to, so the admin timeline can show the ladder movement.
    level?: number;
    levelName?: string;
    auctionId?: string;
    contractId?: string;
    // Cell-reward ledger rows keep the settled month and cell count.
    cellRewardMonth?: string;
    cellCount?: number;
    // Legacy manual-feed refund bookkeeping: the original negative log is
    // marked refunded, and one aggregated refund ledger row is added.
    feedRefunded?: boolean;
    feedRefundedAt?: Date;
    feedRefundBatchAt?: Date;
    feedRefundFeeds?: number;
    feedRefundBackfill?: boolean;
    // Daily-task cat-food ledger rows keep the task date and the tier just paid.
    dailyTaskDate?: string;
    dailyTaskTier?: number;
}

// --- Medals ---

export type Oi33MedalImageSize = 8 | 16 | 24 | 32;
export type Oi33MedalRuleType =
    | 'manual'
    | 'accepted_problems'
    | 'checkin_streak'
    | 'checkin_total'
    | 'cat_food_balance'
    | 'cat_can_balance'
    // Number of special medals held (一般 / 可售卖 / 奖项认证; OJ 系列 excluded).
    | 'special_medals'
    | 'certification';

// The rule types a rule evaluator may dispatch on. Certification medals are
// never automatic (an administrator hands them out and upgrades them) and
// `manual` definitions only exist to be granted by hand.
export type Oi33MedalAutomaticRuleType = Exclude<Oi33MedalRuleType, 'manual' | 'certification'>;

// The four public medal families. `category` is never stored: it is derived
// from `ruleType` + `saleable` by `medalCategoryOf()` so the definition stays
// the single source of truth.
//   oj            OJ 成就奖章     — one upgradable level series per indicator,
//                                   upgraded automatically by a rule evaluator
//   saleable      可售卖奖章     — auctioned / traded between users
//   manual        一般奖章       — granted by hand by an administrator
//   certification 奖项认证奖章   — one series per contest, upgradable by level
export type Oi33MedalCategory = 'oj' | 'saleable' | 'manual' | 'certification';

// One rung of an upgradable series. `level` is 1-based and ascending: the
// higher the number, the better the award. Certification series (奖项认证奖章)
// use it to record the best contest award; OJ 成就奖章 series use `threshold`
// to record the metric value at which the rung is reached.
export interface Oi33MedalLevel {
    level: number;
    name: string;
    description?: string;
    imageData: string;
    imageSize: Oi33MedalImageSize;
    // OJ 成就奖章 only: the indicator value required to reach this rung. The
    // rule evaluator grants the highest rung whose threshold is met.
    threshold?: number;
}

// Definitions are deliberately data-driven. `rule` is a stable, human-readable
// condition for now; future automatic evaluators can dispatch by `_id` while all
// awards continue to flow through the same idempotent grant function.
export interface Oi33Medal {
    _id: string;
    name: string;
    description: string;
    rule: string;
    ruleType: Oi33MedalRuleType;
    threshold?: number;
    imageData: string;
    imageSize: Oi33MedalImageSize;
    // Upgradable series only (奖项认证奖章 / OJ 成就奖章): the ordered level
    // ladder. The base `imageData`/`imageSize` stay as the series icon used in
    // admin lists. For OJ series every rung carries its own `threshold`.
    levels?: Oi33MedalLevel[];
    order: number;
    // When true, a user who won this medal at auction may resell it
    // through a direct trade contract.
    saleable?: boolean;
    createdAt: Date;
    updatedAt: Date;
    createdBy: number;
}

// Definition plus its derived category, as returned by every model list/get
// helper so templates never have to re-derive the classification.
export type Oi33MedalView = Oi33Medal & { category: Oi33MedalCategory };

export interface Oi33UserMedal {
    _id: ObjectId;
    uid: number;
    medalId: string;
    earnedAt: Date;
    grantedBy: number;
    source: string;
    // Upgradable series only (奖项认证奖章 / OJ 成就奖章): the currently held
    // rung. Absent on every other family, where the medal is held or not held
    // at all.
    level?: number;
    // 一般奖章 only: how many copies the user has collected. Absent means one.
    // The star level is derived (floor(log2(count))) and never stored.
    count?: number;
    announcementPostId?: ObjectId;
}

// --- Medal auctions ---

// --- 盲盒奖章 (medal blind box) ---

export interface Oi33BlindboxItem {
    medalId: string;
    // Integer weight; every pool's items sum to 100.
    probability: number;
}

export interface Oi33MedalBlindbox {
    _id: ObjectId;
    name: string;
    // Purchases are refused before this moment.
    openAt: Date;
    // Price in cat cans.
    price: number;
    items: Oi33BlindboxItem[];
    enabled: boolean;
    createdAt: Date;
    createdBy: number;
    updatedAt: Date;
    updatedBy: number;
}

export interface Oi33BlindboxLog {
    _id: ObjectId;
    uid: number;
    poolId: ObjectId;
    poolName: string;
    medalId: string;
    price: number;
    createdAt: Date;
}

// --- 题解加精 (featured problem solutions) ---

export interface Oi33SolutionConfig {
    _id: string; // 'main'
    // Reward handed to a non-admin solution author when the solution is
    // featured. 'none' disables the reward.
    featureRewardType: 'none' | 'can' | 'food';
    featureRewardAmount: number;
    // AI 评审设置：留空 = 使用内置默认（模型跟随 teacher_model，提示词内置，
    // 通过分数 70）。后台 /oi33/solutions/featured 可改。
    featureModel: string;
    featurePrompt: string;
    featurePassScore: number;
    updatedAt: Date;
    updatedBy?: number;
}

// 用户申请题解加精的审核记录。`_id` 是 `${uid}:${YYYY-MM-DD}`（Asia/Shanghai），
// 唯一索引天然保证「每人每天一篇」的额度；AI 服务异常时转人工审核（status='manual'），
// 额度不再退回，由管理员在后台通过/驳回。
export interface Oi33SolutionFeatureApply {
    _id: string;
    uid: number;
    domainId: string;
    psid: ObjectId;
    pid: number;
    status: 'pending' | 'featured' | 'rejected' | 'error' | 'manual';
    score?: number;
    reason?: string;
    suggestions?: string[];
    model?: string;
    cost?: number;
    // AI 失败转人工时记录失败原因，管理员在后台做最终裁决。
    manualReason?: string;
    aiError?: string;
    manualAt?: Date;
    createdAt: Date;
    decidedAt?: Date;
}

export interface Oi33Auction {
    _id: ObjectId;
    medalId: string;
    startPrice: number;
    startAt: Date;
    // The administrator-selected deadline. `endAt` is the effective deadline
    // and may be extended so every accepted bid remains contestable for 1 min.
    scheduledEndAt?: Date;
    endAt: Date;
    lastBidAt?: Date;
    createdBy: number;
    createdAt: Date;
    // User-initiated auction: the seller's tradeable award was escrowed at
    // creation and is granted to the winner at settlement (or returned to the
    // seller on cancel / no bids). Absent on administrator auctions, which mint
    // the medal from the definition pool.
    seller?: number;
    sellerAwardSource?: string;
    // Listing-rule generation. New auctions carry the current version; the
    // one-time upgrade cleanup uses its absence to delist only pre-upgrade
    // auctions that never received a bid.
    rulesVersion?: number;
    // User auctions: 5% (ceiled) of the starting price, escrowed in cans when
    // the auction goes live. Refunded in full on a sale; forfeited back to the
    // market reserve when nobody bids. Absent on administrator auctions and on
    // listings created before the deposit existed.
    listingDeposit?: number;
    depositForfeited?: boolean;
    status: 'active' | 'settled' | 'cancelled';
    highestBid: number | null;
    highestBidder: number | null;
    bidCount: number;
    winner?: number;
    settlePrice?: number;
    // User auctions: the 5% (ceiled) sale fee and the net seller proceeds; the
    // fee is burned from circulation at settlement. Independent of the
    // listing deposit, which is refunded in full on a sale.
    fee?: number;
    sellerProceeds?: number;
    // Reserve food burned at settlement (= settlePrice cans × sell price at
    // settle time, clamped to the reserve). Administrator auctions only.
    foodBurn?: number;
    settledAt?: Date;
    cancelledAt?: Date;
    cancelledBy?: number;
    // Set when the upgrade cleanup cancels an old auction that never got a bid.
    cancelReason?: string;
}

export interface Oi33AuctionBid {
    _id: ObjectId;
    auctionId: ObjectId;
    uid: number;
    amount: number;
    createdAt: Date;
}

// --- Medal trade contracts ---

export interface Oi33Contract {
    _id: ObjectId;
    medalId: string;
    seller: number;
    buyer: number;
    // Cat food price in grams.
    price: number;
    // Intermediary fee in grams (5% of price, ceiled), deducted from the
    // seller's proceeds and burned on accept. Absent on legacy contracts.
    fee?: number;
    status: 'pending' | 'accepted' | 'declined' | 'cancelled';
    createdAt: Date;
    resolvedAt?: Date;
}

// --- Algorithm mastery (算法掌握程度) ---

// One item of the algorithm syllabus (算法项目). The default set is imported
// from the bundled NOI 2025 outline; administrators may add, edit, disable or
// re-order items. `_id` is the stable outline id (normalized, e.g. `1.1.12` for
// the raw `2.1.1-12`; see `normalizeOutlineId`) for imported
// items and a generated `custom-*` id for hand-made ones.
export interface Oi33AlgorithmItem {
    _id: string;
    text: string;
    // Optional administrator note shown as a hint on the mastery panel.
    note?: string;
    // Level (级) / section (板块) / subsection (子板块) the item belongs to.
    // Level and section ids come from the outline for imported items and are
    // derived from the names (`c:<name>`) for custom ones.
    levelId: string;
    levelName: string;
    sectionId: string;
    sectionName: string;
    // `null` (not undefined) is persisted for items that hang directly off a
    // section, matching the outline importer.
    subsectionId?: string | null;
    subsectionName?: string | null;
    // NOI difficulty coefficient 1-10 (0 = unlabelled).
    difficulty: number;
    // Global display order; the outline index for imported items.
    order: number;
    // Disabled items stay in the admin list but disappear from user panels.
    enabled: boolean;
    source: 'noi2025' | 'custom';
    // Id-format version. 2 = normalized (`1.1.12`). Absent/1 means the row was
    // written before normalization, so /oi33/migrate rewrites it exactly once
    // (the transform is not safely re-appliable: `2.1.12` is a valid new-format
    // id that would lose another `2.`).
    idVersion?: number;
    createdAt: Date;
    updatedAt: Date;
    createdBy: number;
}

// One user's mastery rating for one item. The 4-level scale is shared by both
// the student's self-assessment and the teacher's assessment; `source` records
// who wrote the current value purely for display (the teacher badge), not as a
// permission — a student may overwrite a teacher-set value (once per month),
// and doing so flips `source` back to 'self'.
export interface Oi33UserAlgorithm {
    _id: ObjectId;
    uid: number;
    itemId: string;
    // 0 没学 / 1 不会 / 2 不熟 / 3 熟练
    level: number;
    source: 'self' | 'teacher';
    updatedBy: number;
    createdAt: Date;
    updatedAt: Date;
}

export interface Oi33AlgorithmConfig {
    _id: string; // 'main'
    // When false, students may not edit their own ratings (teachers still can).
    selfEdit: boolean;
    // Bookkeeping for the bundled outline import.
    outlineVersion?: string;
    lastImportAt?: Date;
    updatedAt: Date;
    updatedBy?: number;
}

// --- Homepage side card (今日运势 / 倒计时 / 猫罐头行情 / 拍卖) ---
// Configured on /oi33/admin/home instead of the `hydrooj.homepage` system
// setting; the YAML is only used once to seed this document on upgrade.

export interface Oi33HomeLuckType {
    text: string;
    color: string; // #rrggbb
}

export interface Oi33HomeCountdownDate {
    name: string;
    date: string; // YYYY-MM-DD
}

export interface Oi33HomeConfig {
    _id: string; // 'main'
    enabled: boolean;
    // Which homepage column the card is injected into when the `hydrooj.homepage`
    // YAML does not place the legacy `checkin` / `countdown` sections itself.
    column: 'sidebar' | 'main';
    // 7 luck levels, index = checkin_luck (0-6).
    luck_type: Oi33HomeLuckType[];
    // UIDs that always draw 大吉.
    luck_vip: number[];
    countdown: {
        title: string;
        max_dates: number;
        dates: Oi33HomeCountdownDate[];
    };
    updatedAt: Date;
    updatedBy?: number;
}

export interface Oi33AiAnalysis {
    _id: string;
    rid: string;
    userId: number;
    problem: string;
    results: string;
    code: string;
    language: string;
    suggestion: string;
    createdAt: Date;
}

export interface Oi33AiConfig {
    _id: string;
    // Model names resolved against ai33_provider entries.
    student_model: string;
    teacher_model: string;
    summary_model: string;
    // Optional system-prompt overrides; empty/missing → built-in defaults.
    student_prompt?: string;
    teacher_prompt?: string;
    summary_prompt?: string;
    difficulty_prompt?: string;
    // Per-role DeepSeek thinking-mode effort: low / high / max (empty = high).
    student_effort?: string;
    teacher_effort?: string;
    summary_effort?: string;
    // Legacy global effort, kept as a fallback for analyses.
    analysis_effort?: string;
    // Discussion moderation: '1' = on, anything else = off.
    moderation_enabled?: string;
    moderation_model?: string;
    // System-prompt override; empty → built-in default.
    moderation_prompt?: string;
    // 题解内容审核专用 Prompt（kind = solution / solution_edit）；空 → 复用
    // moderation_prompt。喵喵、讨论、简介继续用 moderation_prompt。
    moderation_prompt_solution?: string;
    // Newline-separated blocked words (rule layer, matched after normalization).
    moderation_words?: string;
    // Newline-separated words that go to the human review queue instead of
    // being hard-blocked (e.g. political leader names).
    moderation_review_words?: string;
    // Link review policy: 'all' (any link), 'external' (only links leaving the
    // site, default) or 'off' (AI decides). Empty/missing → 'external'.
    moderation_link_review?: string;
    // Newline-separated hosts treated as internal/trusted; subdomains match.
    // The site host from server.url is always trusted.
    moderation_link_allow?: string;
    // Daily AI cost cap for moderation in CNY; 0/empty = unlimited.
    moderation_daily_budget?: number;
    // Per-user moderated posts per day; 0/empty = default (50).
    moderation_rate_limit?: number;
}

export type Oi33ModerationKind = 'topic' | 'reply' | 'tailreply' | 'topic_edit' | 'reply_edit' | 'tailreply_edit'
    | 'solution' | 'solution_edit' | 'solution_reply' | 'solution_reply_edit' | 'bio';
export type Oi33ModerationVerdict = 'pass' | 'block' | 'review';
export type Oi33ModerationSource = 'rules' | 'ai' | 'cache' | 'fuse' | 'ratelimit' | 'error';
// 'stale' = closed without a decision because the entry can never be applied
// any more (the reviewed version of the bio is gone, or the record was
// superseded by a newer edit). Without it those records stayed 'pending'
// forever and every click on them failed, clogging the queue.
export type Oi33ModerationStatus = 'done' | 'pending' | 'approved' | 'rejected' | 'stale';

// Where a moderation entry points to; used to hide / unhide / delete the content.
export interface Oi33ModerationTarget {
    domainId: string;
    did?: ObjectId;
    drid?: ObjectId;
    drrid?: ObjectId;
    // 题解（core TYPE_PROBLEM_SOLUTION）与其下的评论：psid = 题解文档，
    // psrid = 评论子文档。它们和讨论共用同一套审核流程。
    psid?: ObjectId;
    psrid?: ObjectId;
}

// --- 喵喵 (犇犇-style short blog) ---

export type Oi33MeowStatus = 'pending' | 'approved' | 'rejected';

// One short post. `status` is the single source of truth for visibility
// (only 'approved' posts ever appear in feeds). Rules/AI verdict fields are
// filled in by the background moderation pass (same engine as discussions).
// A forward (转发) references another post via `ref` (its author cached in
// `refUid`), forming a chain rendered as `内容 || @user : 内容 || ...`.
export interface Oi33MeowPost {
    _id: ObjectId;
    uid: number;
    content: string;
    // Asia/Shanghai 'YYYY-MM-DD' of submission, for the admin "今日" stats.
    dateKey: string;
    status: Oi33MeowStatus;
    likeCount: number;
    verdict?: Oi33ModerationVerdict;
    verdictSource?: Oi33ModerationSource;
    category?: string;
    aiReason?: string;
    model?: string;
    cost?: number;
    createdAt: Date;
    handledAt?: Date;
    handler?: number;
    // Forward chain: this post forwards `ref` (author cached as `refUid`).
    ref?: ObjectId;
    refUid?: number;
    // User submissions consume the daily free slot or one can. Medal
    // announcements are system posts and affect neither balance nor cooldown.
    canCost?: number;
    dailyFree?: boolean;
    source?: 'medal';
    medalId?: string;
}

// One-way follow relationship (Twitter-style): `follower` follows `following`.
export interface Oi33MeowFollow {
    _id: ObjectId;
    follower: number;
    following: number;
    createdAt: Date;
}

export interface Oi33MeowLike {
    _id: ObjectId;
    uid: number;
    postId: ObjectId;
    createdAt: Date;
}

export interface Oi33AiModeration {
    _id: ObjectId;
    uid: number;
    kind: Oi33ModerationKind;
    contentHash: string;
    preview: string; // first ~120 chars of the normalized content
    content: string; // full content; needed to execute a pending entry on approve
    target?: Oi33ModerationTarget;
    verdict: Oi33ModerationVerdict;
    source: Oi33ModerationSource;
    category: string;
    // AI's free-text reason; admin-only, never shown to the poster.
    aiReason?: string;
    model?: string;
    cost?: number;
    status: Oi33ModerationStatus;
    createdAt: Date;
    handledAt?: Date;
    handler?: number;
}

export interface Oi33AiProblemSummary {
    _id: string; // `${domainId}:${pid}`
    domainId: string;
    pid: number;
    content: string;
    model: string;
    // AI-judged difficulty on the Luogu 0-8 scale (1-8); shown as a reference
    // badge and applied to the problem only when it has no rating yet.
    difficulty?: number;
    difficultyModel?: string;
    createdAt: Date;
}

export interface Oi33AiBatchStatus {
    _id: string; // 'current' = summary batch, 'bio_review' = bio moderation batch
    running: boolean;
    domainId?: string; // target domain, default system
    start?: string; // sort range endpoints, e.g. "1000" or "ABC123A"
    end?: string;
    total: number;
    done: number;
    generated: number; // summaries newly generated / bios approved
    difficulties: number; // AI difficulties newly judged
    applied: number; // problems whose difficulty was set / bios rejected
    skipped: number;
    failed: number;
    currentSort?: string;
    startedAt: Date;
    finishedAt?: Date;
    lastError?: string;
}

export interface Oi33AiProviderModel {
    name: string;
    input: number; // price per 1M tokens (cache miss)
    inputCached: number; // price per 1M tokens (cache hit)
    output: number; // price per 1M tokens
}

export interface Oi33AiProvider {
    _id: string; // provider name
    baseUrl: string;
    apiKey: string;
    models: Oi33AiProviderModel[];
}

export interface Oi33AiAccess {
    _id: number; // uid
    balance: number;
    granted?: number; // total quota ever granted; balance = granted - used
    unlimited: boolean;
    createdAt: Date;
}

// --- 评测机监控 (judge monitor) ---

// Config and state share a single document. It used to live in the core
// `system` settings collection, but every `SystemModel.set` broadcasts
// `system/setting`, which makes @hydrooj/ui-default rebuild the whole frontend
// bundle — far too expensive for a check that runs every 5 minutes. Keeping it
// in an `oi33_*` collection also keeps the monitor working across workers
// without any cross-process event.
export interface Oi33JudgeMonitorConfig {
    enabled: boolean;
    includeServer: boolean;
    webhook: string;
}

export type Oi33JudgeMonitorNotifyKind = '' | 'offline' | 'recovery' | 'delta';

export interface Oi33JudgeMonitorDoc extends Oi33JudgeMonitorConfig {
    _id: string; // 'main'
    // null = never checked yet; [] = the last check found every machine
    // offline. The two must stay distinguishable, otherwise "all offline"
    // would be re-treated as a first run on every tick.
    lastOnlineMids: string[] | null;
    lastCheckAt: Date | null;
    lastCheckTotal: number | null;
    lastCheckOnline: number | null;
    lastNotifyAt: Date | null;
    lastNotifyKind: Oi33JudgeMonitorNotifyKind;
    updatedAt: Date;
    updatedBy?: number;
}

export interface Oi33AiUsage {
    _id: ObjectId;
    uid: number; // 0 = system (e.g. summary generation)
    type: 'analysis' | 'summary' | 'moderation';
    rid?: string;
    domainId?: string;
    pid?: number;
    provider: string;
    model: string;
    promptTokens: number;
    completionTokens: number;
    cacheHitTokens: number;
    cost: number;
    deducted: boolean; // whether cost was charged to a user balance
    createdAt: Date;
}


// 占格周奖励：按用户当前占领的格子数发罐头（见 model/cat/cell-reward.ts）。
export interface Oi33CatCellRewardAllocation {
    uid: number;
    cells: number;
    cans: number;
}

export interface Oi33CatCellReward {
    _id: string;
    status: 'pending' | 'processing' | 'completed' | 'failed';
    users?: number;
    cans?: number;
    cells?: number;
    allocations?: Oi33CatCellRewardAllocation[];
    // The allocation snapshot is written before the first credit so retries
    // resume from the same map snapshot instead of re-reading the live map.
    allocationsAt?: Date;
    plannedUsers?: number;
    plannedCans?: number;
    plannedCells?: number;
    issuedUsers?: number;
    issuedCans?: number;
    operator?: number;
    startedAt?: Date;
    completedAt?: Date;
    failedAt?: Date;
    lastError?: string;
    lockOwner?: string;
    lockUntil?: Date;
    createdAt?: Date;
}
