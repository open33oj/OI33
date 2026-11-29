# OI33 / Hydro API Reference for MCP / Agent

本文档供 MCP Server 开发者、AI Agent 集成者参考，说明如何通过 **Bearer Token** 程序化访问 33OJ 的全部数据。

> **默认只读**：令牌默认只能执行 `GET` / `HEAD` / `OPTIONS`。只有创建时勾选「允许布置每日任务」
> （scope `daily:write`）的令牌，才可以额外 `POST` `/oi33/api/daily/task` 与
> `/oi33/api/daily/plan`；其余 `POST` / `PUT` / `DELETE` / `PATCH` 仍会在 `handler/create`
> 阶段被拦截，抛出 `Read-only token cannot perform write operations`。

---

## 认证方式

在 HTTP Header 中携带：

```
Authorization: Bearer 33tok_xxxxxxxx...
```

所有示例均以此方式发送请求。

---

## Hydro v5 通用约定

Hydro v5 移除了 GraphQL，改为 **RESTful 路由 + `?noTemplate=1`** 模式：

- 在任意 Hydro 路由后加 `?noTemplate=1`，框架会将 `response.body` 序列化为 JSON 返回
- 不加则返回渲染后的 HTML 页面
- `?download=1` 用于触发资源的直接下载（如提交代码、题目数据）

### 响应格式

加 `?noTemplate=1` 时，返回 `Content-Type: application/json; charset=utf-8`：

```json
{
  "udoc": { "_id": 2, "uname": "...", "mail": "...", "priv": -1 },
  "rdoc": { "_id": "...", "status": 6, "uid": 2, "code": "", "lang": "..." },
  "pdoc": { "_id": "...", "title": "...", "pid": "..." }
}
```

> `udoc` 是提交者/所有者信息，`rdoc` / `pdoc` 等视具体页面而定。

---

## 一、Hydro 核心 API

### 1.1 提交记录（Record）

| 端点 | 说明 |
|------|------|
| `GET /record?all=true&noTemplate=1` | 提交记录列表 |
| `GET /record?uidOrName=<uid>&noTemplate=1` | 某用户的提交记录 |
| `GET /record/:rid?noTemplate=1` | 单条记录详情 |
| `GET /record/:rid?download=1` | **下载提交代码**（纯文本） |
| `GET /record/:rid/data?noTemplate=1` | 原始提交数据 |

```bash
# 获取提交记录列表
curl -H "Authorization: Bearer 33tok_xxx" \
     "https://oj-domain/record?all=true&noTemplate=1"

# 获取单条记录详情
curl -H "Authorization: Bearer 33tok_xxx" \
     "https://oj-domain/record/6a0b367330bb99ea64b46e07?noTemplate=1"

# 下载提交代码（返回纯文本，Content-Disposition: attachment）
curl -H "Authorization: Bearer 33tok_xxx" \
     "https://oj-domain/record/6a0b367330bb99ea64b46e07?download=1"
```

> **代码查看规则**：`download=1` 能否拿到代码取决于 Hydro 内部逻辑。如果 token 所属用户是提交者本人（`rdoc.uid === this.user._id`），则一定能拿到；否则需要 `PRIV_READ_RECORD_CODE` 权限。

### 1.2 题目（Problem）

| 端点 | 说明 |
|------|------|
| `GET /p?noTemplate=1` | 题目列表（`page`、`q`、`limit` 可选） |
| `GET /p?q=<关键词>&noTemplate=1` | 搜索题目（支持 Hydro 查询语法） |
| `GET /p/<pid>?noTemplate=1` | 题目详情页 |
| `GET /p/<pid>/data?noTemplate=1` | 题目测试数据信息 |
| `GET /p/<pid>/solution?noTemplate=1` | 题解 |

> 注意：题目列表路由是 `/p`，不是 `/problem`——后者不存在，会返回 404 `NotFoundError`。

```bash
# 题目列表
curl -H "Authorization: Bearer 33tok_xxx" \
     "https://oj-domain/p?noTemplate=1"

# 题目详情（pid 为展示编号，如 D0672）
curl -H "Authorization: Bearer 33tok_xxx" \
     "https://oj-domain/p/D0672?noTemplate=1"
```

### 1.3 比赛 / 作业（Contest / Homework）

| 端点 | 说明 |
|------|------|
| `GET /contest?all=true&noTemplate=1` | 比赛列表 |
| `GET /contest/:tid?noTemplate=1` | 比赛详情 |
| `GET /contest/:tid/rank?noTemplate=1` | 比赛排行榜 |
| `GET /homework?all=true&noTemplate=1` | 作业列表 |
| `GET /homework/:tid?noTemplate=1` | 作业详情 |

```bash
curl -H "Authorization: Bearer 33tok_xxx" \
     "https://oj-domain/contest?all=true&noTemplate=1"
```

### 1.4 用户（User）

| 端点 | 说明 |
|------|------|
| `GET /user/:uid?noTemplate=1` | 用户个人页 |
| `GET /user/:uid/status?noTemplate=1` | 用户做题统计 |
| `GET /ranking?noTemplate=1` | 全站排名 |
| `GET /ranking?day=<n>&noTemplate=1` | 近 n 天活跃排名 |

```bash
curl -H "Authorization: Bearer 33tok_xxx" \
     "https://oj-domain/user/2?noTemplate=1"
```

> **udoc 中的 OI33 字段**：用户对象的 JSON 序列化已扩展，除 Hydro 标准字段外还包含 OI33 插件字段：`oi33_profile_hidden`、`coin_now`、`coin_all`、`cat_food`、`cat_can`、`birthday_date`、`realname_flag`、`realname_name`、`badge`、`atcoder`、`atcoder_rating`、`codeforces`、`codeforces_rating` 等。`oi33_profile_hidden` 为 `true` 的用户（未认证）会以 `UID <id>` 匿名化显示，实名相关字段为空。
>
> **`realname_name` 鉴权**：与页面模板同一规则——仅当**查看者**（token 所属用户）的 OI33 身份 ≥ 2（管理员/行政管理员）时才会出现在 JSON 中，其他查看者一律不返回该字段。

### 1.5 讨论（Discussion）

| 端点 | 说明 |
|------|------|
| `GET /discuss?noTemplate=1` | 讨论节点列表 |
| `GET /discuss/:did?noTemplate=1` | 某节点下的帖子 |
| `GET /discuss/:did/:drid?noTemplate=1` | 单条帖子详情 |

### 1.6 训练（Training）

| 端点 | 说明 |
|------|------|
| `GET /training?noTemplate=1` | 训练列表 |
| `GET /training/:tid?noTemplate=1` | 训练详情 |

---

## 二、OI33 插件 API

所有 OI33 路由在 Hydro 路由体系内运行，同样支持 `?noTemplate=1`。

### 2.1 硬币系统

| 端点 | 说明 | 权限 |
|------|------|------|
| `GET /oi33/coin/show?noTemplate=1` | 重定向到 `/oi33/users` | 登录用户 |
| `GET /oi33/coin/bill/:uid?noTemplate=1` | 某用户的硬币账单 | 自己 / 管理员 |
| `GET /oi33/users?noTemplate=1` | 全部用户数据（含硬币、生日、实名等） | 管理员 |

```bash
# 查看全部 OI33 用户数据（需管理员 token）
curl -H "Authorization: Bearer 33tok_xxx" \
     "https://oj-domain/oi33/users?noTemplate=1"

# 查看某用户硬币账单
curl -H "Authorization: Bearer 33tok_xxx" \
     "https://oj-domain/oi33/coin/bill/2?noTemplate=1"
```

### 2.2 生日系统

| 端点 | 说明 | 权限 |
|------|------|------|
| `GET /oi33/birthday?noTemplate=1` | 今日寿星 | 公开 |
| `GET /oi33/birthday/all?noTemplate=1` | 全部生日列表 | 登录用户 |

### 2.3 徽章系统

| 端点 | 说明 | 权限 |
|------|------|------|
| `GET /oi33/badge?noTemplate=1` | 查看所有徽章 | 登录用户 |
| `GET /oi33/badge/manage?noTemplate=1` | 徽章管理页 | 管理员 |

### 2.4 签到系统

| 端点 | 说明 | 权限 |
|------|------|------|
| `POST /oi33/checkin` | 签到（会写入数据库） | 登录用户 |
| `GET /oi33/cat-food/bill/:uid?noTemplate=1` | 猫粮奖励明细 | 自己 / 管理员 |

> ⚠️ `/oi33/checkin` **不在 Token 白名单中**，猫粮明细路由为只读接口，可以通过 Token 访问。

### 2.5 剪贴板（Pastebin）

| 端点 | 说明 | 权限 |
|------|------|------|
| `GET /oi33/paste/show/:id?noTemplate=1` | 查看剪贴板内容 | 公开（私有需权限） |
| `GET /oi33/paste/manage?noTemplate=1` | 我的剪贴板列表 | 登录用户 |
| `GET /oi33/paste/all?noTemplate=1` | 全部剪贴板（含私有） | 管理员 |

```bash
# 查看公开剪贴板
curl -H "Authorization: Bearer 33tok_xxx" \
     "https://oj-domain/oi33/paste/show/abc123?noTemplate=1"
```

### 2.6 Rating 排名

| 端点 | 说明 | 权限 |
|------|------|------|
| `GET /oi33/at-cf-rating?noTemplate=1` | AT/CF Rating 排名 | 公开 |
| `GET /oi33/at-cf-rating?sort=codeforces&noTemplate=1` | 按 Codeforces 排序 | 公开 |

```bash
curl -H "Authorization: Bearer 33tok_xxx" \
     "https://oj-domain/oi33/at-cf-rating?sort=atcoder&noTemplate=1"
```

### 2.7 审批系统

| 端点 | 说明 | 权限 |
|------|------|------|
| `GET /oi33/requests?noTemplate=1` | 待审批申请列表 | OI33 管理员/行政管理员 |

### 2.8 管理仪表盘

| 端点 | 说明 | 权限 |
|------|------|------|
| `GET /oi33/admin?noTemplate=1` | 最近动态时间线 | 管理员 |

### 2.9 奖章（Medal）

| 端点 | 说明 | 权限 |
|------|------|------|
| `GET /oi33/medals/catalogue?noTemplate=1` | 公开奖章目录：四个系列全部奖章，OJ 成就奖章与认证系列列出完整等级阶梯（OJ 系列含各级阈值）与各级持有者人数，可售卖奖章显示持有者/拍卖状态 | 公开 |
| `GET /oi33/medals/user/:uid?noTemplate=1` | 某用户的全部奖章（可升级系列显示当前持有的等级） | 公开 |

```bash
# 公开奖章目录
curl -H "Authorization: Bearer 33tok_xxx" \
     "https://oj-domain/oi33/medals/catalogue?noTemplate=1"

# 某用户的奖章
curl -H "Authorization: Bearer 33tok_xxx" \
     "https://oj-domain/oi33/medals/user/2?noTemplate=1"
```

> 奖章目录与用户奖章展示页均为只读视图，已加入 Token 白名单：`/oi33/medals/catalogue` 与 `/oi33/medals/user/:uid` 都按精确路径匹配（`/oi33/medals/user/:uid/manage` 是管理页，不在白名单，见 §4.3）。奖章的管理路由（`/oi33/medals/grant`、`/oi33/medals/revoke`、`/oi33/medals/level`、`/oi33/medals/save`、`/oi33/medals/:id/delete`、`/oi33/medals/scan`、`/oi33/medals/config`、`/oi33/medals/export`、`/oi33/medals/import`）**不可**通过 Token 访问。

### 2.10 算法掌握（Algorithm）

| 端点 | 说明 | 权限 |
|------|------|------|
| `GET /oi33/algorithm/user/:uid?noTemplate=1` | 某用户的算法掌握面板：`panel` 含总体统计、按级别 / 难度系数进度，以及「级别 → 板块 → 子板块」分组与每个知识点的掌握档位；另有 `udoc` / `uid` / `viewerFlag` | 只读视图；仅**本人**或 **OI33 身份 ≥ 2 的老师**的令牌能看到数据，其他令牌返回 403 |

```bash
# 自己的算法掌握面板（Token 所属用户）
curl -H "Authorization: Bearer 33tok_xxx" \
     "https://oj-domain/oi33/algorithm/user/2?noTemplate=1"
```

> `/oi33/algorithm/user/:uid` 已加入 Token 白名单（精确一层，见 §4.3）；评定页 `/oi33/algorithm/user/:uid/edit` 与写接口 `/oi33/algorithm/set`、`/oi33/algorithm/manage*` **不可**通过 Token 访问。数据权限仍由页面自己判断：只有本人或 flag≥2 老师可见自身/他人面板。

---

### 2.11 每日任务 / 每日 33 题

> 需要 `daily:write` scope（创建令牌时勾选「允许布置每日任务」，且令牌所属用户需为 OI33 管理员 flag ≥ 2）。普通只读令牌只能调用
> `GET assignments` / `GET context`。完整说明见 [docs/features/daily.md](docs/features/daily.md)。
>
> 读取**未来日期**（`date` 晚于逻辑今天）要求令牌所属用户为 OI33 管理员（flag ≥ 2），否则返回 403；
> 普通用户只能读取当天及以前，防止提前看到题目。发任务电脑的管理员令牌不受影响。

| 端点 | 方法 | 说明 |
|------|------|------|
| `/oi33/api/daily/assignments` | `GET` | 读取某天任务与生效题单（含 fallback 标记） |
| `/oi33/api/daily/context` | `GET` | AI 聚合上下文：做题统计、近三个月通过题、最近作业、当前任务/题单 |
| `/oi33/api/daily/task` | `POST` | 布置 / 覆盖 / 清空每日任务（最多 3 题） |
| `/oi33/api/daily/plan` | `POST` | 布置 / 覆盖 / 清空每日 33 题（最多 3 章 × 11 题） |

查询参数：`uid`（或 `uname`）、`date`（`YYYY-MM-DD`，默认 Asia/Shanghai 逻辑日今天）、`domainId`（GET 可选，默认当前请求域；POST 必填）。
`date` 晚于今天时，GET 仅允许 OI33 管理员（flag ≥ 2）；普通用户会收到 `403 未来日期的每日任务/每日 33 题尚未开放`。

```bash
# 布置每日任务（domainId 必填）
curl -X POST "https://oj-domain/oi33/api/daily/task" \
  -H "Authorization: Bearer 33tok_xxx" -H "Content-Type: application/json" \
  -d '{"uid":7,"domainId":"system","date":"2026-11-29","problems":["P1000",1001,{"pid":"D0711","note":"注意边界"}]}'

# 布置每日 33 题（domainId 必填；扁平数组会自动按 11/11/11 切三章）
curl -X POST "https://oj-domain/oi33/api/daily/plan" \
  -H "Authorization: Bearer 33tok_xxx" -H "Content-Type: application/json" \
  -d '{"uid":7,"domainId":"system","date":"2026-11-29","problems":["P1000","P1001","P1002"]}'

# 读取任务/题单 + AI 上下文
curl -H "Authorization: Bearer 33tok_xxx" \
  "https://oj-domain/oi33/api/daily/assignments?uid=7&date=2026-11-29"
curl -H "Authorization: Bearer 33tok_xxx" \
  "https://oj-domain/oi33/api/daily/context?uid=7&date=2026-11-29"
```

- **POST 必须指定 `domainId`**（目标域）；GET 不传时默认当前请求域。
- `date` 可提前布置未来日期；不传默认今天。清空任务/题单传 `problems: []` / `sections: []` 或 `clear: true`。
- 已完成奖励的日期默认拒绝覆盖；确需修正传 `"force": true`（不会回滚已发猫粮）。
- 每日任务按当天 **04:00–次日 04:00**（Asia/Shanghai）内的通过记录计算，完成 1 / 2 / 3 题累计发
  150 / 250 / 333 猫粮（分档、幂等）。每日 33 题不发奖励、不记完成历史；当天没布置时自动沿用
  最近一次（日期 ≤ 当天）的题单，`assignments.plan.fallback` 为 `true`。
- 返回均为 JSON；失败时形如 `{"ok":false,"error":"..."}`，HTTP 400/403。
- OI33 管理员也可以不用 API，直接在后台 `/oi33/daily/import` 粘贴同结构的 JSON 数组批量布置，或在 `/oi33/daily/manage` 输入 UID 手工修改某天任务。

## 三、Token 管理 API

Token 本身的路由也需要认证：

| 端点 | 方法 | 说明 | 权限 |
|------|------|------|------|
| `/oi33/tokens` | `GET` | 查看令牌列表 | 登录用户（OI33 管理员看全部） |
| `/oi33/tokens/create` | `POST` | 创建新令牌（可勾选 `daily:write`） | 行政管理员（flag = 3） |
| `/oi33/tokens/:id/delete` | `POST` | 删除令牌 | 行政管理员（flag = 3） |

> Token 管理页面是 HTML 表单，不适合直接 API 调用。建议在浏览器中访问 `/oi33/tokens` 进行创建；
> 创建/删除令牌要求 **行政管理员（flag = 3）**；勾选「允许布置每日任务」会写入 `scopes: ["read","daily:write"]`（令牌所属用户仍需 OI33 flag ≥ 2），不勾选则只有 `read`。

---

## 四、默认只读与每日任务写入白名单

### 4.1 双重拦截机制

Token 认证在 Hydro v5 handler 生命周期的 **`handler/create` 事件钩子** 中执行（早于 `handler/create/http` 的 `PERM_VIEW` 闸门、路由级 `checkPriv`/`checkPerm` 以及 `prepare()`），采用 **方法限制 + 路由白名单** 双重拦截：

```
init → handler/create → [TOKEN CHECK: 注入 token 用户 + 方法/白名单检查]
     → handler/create/http (PERM_VIEW 闸门) → 路由 checker → prepare
     → handler/before → get()/post() → after → finish
```

> 早期版本在 `handler/before` 才注入 token 用户，导致请求先以游客身份撞上 `PERM_VIEW` 闸门——在游客无查看权限的域里会被直接重定向到登录页。现已修复为 `handler/create` 注入。

### 4.2 第一层：HTTP 方法限制

```typescript
const READONLY_METHODS = new Set(['get', 'head', 'options']);
const DAILY_WRITE_ROUTES = /^\/oi33\/api\/daily\/(task|plan)(\/|$)/;

const canWriteDaily = scopes.includes('daily:write') && DAILY_WRITE_ROUTES.test(h.request.path);
if (!READONLY_METHODS.has(h.request.method) && !canWriteDaily) {
    throw new Error('Read-only token cannot perform write operations');
}
```

- `h.request.method` 已被框架归一化为小写
- `POST` / `PUT` / `DELETE` / `PATCH` 在 **handler 方法体执行前** 就被拦截

### 4.3 第二层：路由白名单

```typescript
const READONLY_ROUTE_PATTERNS = [
    /^\/record(\/|$)/,
    /^\/p(\/|$)/,
    /^\/contest(\/|$)/,
    /^\/homework(\/|$)/,
    /^\/user\//,
    /^\/ranking(\/|$)/,
    /^\/discuss(\/|$)/,
    /^\/training(\/|$)/,
    /^\/oi33\/users(\/|$)/,
    /^\/oi33\/birthday(\/|$)/,
    /^\/oi33\/badge$/,
    /^\/oi33\/badge\/manage$/,
    /^\/oi33\/at-cf-rating(\/|$)/,
    /^\/oi33\/paste\/show\//,
    /^\/oi33\/paste\/manage(\/|$)/,
    /^\/oi33\/paste\/all(\/|$)/,
    /^\/oi33\/coin\/bill\//,
    /^\/oi33\/cat-food\/bill\//,
    // 奖章目录 / 用户奖章展示页为只读视图；单用户管理页 /manage 不在白名单
    /^\/oi33\/medals\/catalogue$/,
    /^\/oi33\/medals\/user\/[^/]+$/,
    // 算法掌握展示页为只读视图（仅本人或 flag≥2 老师的令牌可见）
    /^\/oi33\/algorithm\/user\/[^/]+$/,
    /^\/oi33\/admin(\/|$)/,
    /^\/oi33\/requests(\/|$)/,
    /^\/oi33\/tokens(\/|$)/,
    /^\/oi33\/api\/daily(\/|$)/,
];

if (!READONLY_ROUTE_PATTERNS.some((re) => re.test(h.request.path))) {
    throw new Error('This route is not available via token');
}
```

白名单的设计原则：
- **精确匹配**：如 `/oi33/badge` 和 `/oi33/badge/manage` 是分开的正则，防止 `/oi33/badge/manage/2/del` 被误放行
- **前缀匹配**：如 `/record/` 匹配所有以 `/record` 开头的路径
- **显式排除**：已知的 GET 写操作路由（如 `/oi33/checkin`）不在白名单中

### 4.4 白名单覆盖范围

| 分类 | 状态 | 说明 |
|------|------|------|
| `/record/*` | ✅ 允许 | 提交记录查询、代码下载 |
| `/p`, `/p/*` | ✅ 允许 | 题目列表与详情 |
| `/contest/*`, `/homework/*` | ✅ 允许 | 比赛、作业 |
| `/user/*`, `/ranking` | ✅ 允许 | 用户信息、排行榜 |
| `/discuss/*`, `/training/*` | ✅ 允许 | 讨论、训练 |
| `/oi33/users`, `/oi33/birthday` | ✅ 允许 | OI33 数据展示 |
| `/oi33/badge` | ✅ 允许 | 徽章展示（精确匹配） |
| `/oi33/badge/manage` | ✅ 允许 | 徽章管理页（精确匹配） |
| `/oi33/paste/show/*` | ✅ 允许 | 剪贴板查看 |
| `/oi33/at-cf-rating` | ✅ 允许 | Rating 排名 |
| `/oi33/cat-food/bill/*` | ✅ 允许 | 猫粮奖励明细（自己或管理员） |
| `/oi33/medals/catalogue` | ✅ 允许 | 公开奖章目录（精确匹配） |
| `/oi33/medals/user/:uid` | ✅ 允许 | 某用户的奖章展示页（精确到该路径；`/oi33/medals/user/:uid/manage` 管理页不在白名单） |
| `/oi33/algorithm/user/:uid` | ✅ 允许 | 某用户的算法掌握面板（仅本人或 flag≥2 老师的令牌可见；`/:uid/edit` 评定页不在白名单） |
| `/oi33/admin`, `/oi33/requests` | ✅ 允许 | 管理/审批页（仍需对应页面权限） |
| `/oi33/tokens` | ✅ 允许 | Token 列表 |
| `/oi33/api/daily/*` | ✅ 允许 | GET 所有令牌可读；POST 仅 `daily:write` 且仅限 `/task`、`/plan` |
| `/oi33/checkin` | ❌ 禁止 | POST 会写入签到记录 |
| `/oi33/badge/manage/*/del` | ❌ 禁止 | GET 内部会删除徽章 |
| `/oi33/medals/grant`、`/oi33/medals/revoke`、`/oi33/medals/level`、`/oi33/medals/save`、`/oi33/medals/:id/delete`、`/oi33/medals/scan`、`/oi33/medals/config` | ❌ 禁止 | 奖章写操作路由（非白名单，且 POST 会被方法拦截） |
| `/oi33/coin/inc` | ❌ 禁止 | 非白名单（且 POST 会被方法拦截） |
| `/oi33/profile/edit/*` | ❌ 禁止 | 非白名单（且 POST 会被方法拦截） |
| 其他未列出的路径 | ❌ 禁止 | 默认不在白名单中 |

---

## 五、错误码参考

| 响应 | 说明 |
|------|------|
| `200 OK` + JSON | 请求成功，`?noTemplate=1` 生效 |
| `200 OK` + HTML | 请求成功，但返回了 HTML 页面（未加 `?noTemplate=1`） |
| `404` / `NotFoundError` | 路径不是有效路由（如把题目列表误写成 `/problem`，正确为 `/p`）。能收到 404 说明 Token 验证和白名单均已通过 |
| `500` / `Error: Invalid or expired token` | Token 无效、过期或域名不匹配 |
| `500` / `Error: Read-only token cannot perform write operations` | 用无 `daily:write` 的 Token 执行 POST/PUT/DELETE/PATCH |
| `400` / `{"ok":false,"error":"..."}` | 每日任务接口参数错误（日期、题号、数量、已发奖励的日期被覆盖等） |
| `500` / `Error: This route is not available via token` | 请求的 URL 不在 Token 白名单中 |
| `500` / `Serialize failure` | JSON 序列化失败（通常数据量过大） |

> Token 拦截抛出的是普通 `Error`，Hydro 统一按 500 返回；这是预期行为，不代表服务器故障。
