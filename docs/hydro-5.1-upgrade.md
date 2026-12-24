# Hydro 5.1.x 升级适配记录（OI33）

> 状态：**已完成**（2026-11-26；2026-12-24 追加 5.1.5）。目标：OI33 同时兼容
> **Hydro 5.0.x、5.1.0 与 5.1.5**（UI 4.58 / 4.59），5.1 的题面 `problem.statement`、
> 多题面编辑器、组队参赛全部接入，5.0 下自动走旧逻辑。
>
> 运行时判定全部用「能力检测 / 上下文变量是否存在」，不解析版本号：
> 5.1 的 handler 会注入 `statementsJSON`、`statements`、`stmtLangs`、`allowTeam`、
> `ContestModel.getTeamVid` 等，5.0 没有，模板与代码据此分支。

## 5.1.5 追加适配（2026-12-24）

- `templates/partials/scoreboard.html`：同步 5.1.5 对非 record 列 `column.value` 的
  `escape`（XSS 修复）。OI33 覆盖模板不能落后于核心。
- `templates/record_main.html`、`templates/problem_detail.html`：`socketUrl` /
  `pretestConnUrl` 改用 `d/<domain>/record-conn?...`，适配 5.1.5 的 `domainId` 注入顺序。
- `handler/ai/summary.ts`：`Ai33SummaryHandler.post` / `Ai33SummaryBatchHandler.post`
  改用 `@post('domainId')`；5.1.5 不再允许 query/body 覆盖合并后的 `domainId`，这两个
  管理操作用表单 body 指定目标域。
- `handler/patches/token.ts`：5.1.5 的 `h.args.domainId` 恒为当前请求域；daily API
  路径改用请求 body/query 里的目标域做 Token 校验和 `UserModel.getById`，避免受限
  Token 在根路径调用时被提前拒绝。
- 以上改动在 5.1.0 和 5.1.5（UI 4.59.2）依赖下均通过 `npm run check`。

### 同轮附带修复

- 首页第一张卡片不再强制居中：删除 `templates/partials/oi33-content.css` 中
  `.section__body` / `td` / `td p` 的 `text-align: center` / `justify-content: center`。
- 全站 LV 统一按资产计算：新增 `model/asset-valuation.ts`，在用户列表、资料页、记录页、
  WebSocket 记录行等加载路径附加 `oi33_asset_level`；`components/user.html` 和
  `components/oi33_user.html` 不再回退到 Hydro 的 `udoc.level`。

## 修复清单

| 级别 | 问题 | 位置 | 处理 |
| --- | --- | --- | --- |
| P0 | 题面编辑页没有 5.1 编辑器；已迁移题无法保存；旧多语言 JSON 会被包成单条题面 | `templates/problem_edit.html` | 双分支：`statementsJSON is defined` → 5.1 多题面编辑器（`#statement-tabs` / `#statement-editor-area` / `statementsJSON` / `statementLangs`），否则保留 5.0 的 `data-editor` + `data-lang` 旧编辑器 |
| P0 | OGP 读 `pdoc.content`（5.1 恒空）；旧语言页签与新版 partial 重复 | `templates/problem_detail.html` | OGP 按 `statements is defined` 分支：5.1 用 `statements\|statementRender(preferredLang, …)` + `stmtLangs`，5.0 保留原 `content`/`contentLang`；旧页签块限定 `statements is not defined` |
| P1 | AI 精简题意 / 难度 / 代码分析读不到 5.1 题面 | `handler/ai/problem-text.ts`（新增）、`handler/ai/summary.ts`（3 处）、`handler/ai/analyze.ts`（2 处） | 新增 `getProblemStatementText(pdoc)`：优先 `pdoc.statements` / `ProblemModel.getStatements`，无此 API（5.0）或查询失败时回退 `pdoc.content`；文件型题面用文件名占位 |
| P1 | 组队赛的 OC 赛制按成员 uid 读写队伍状态，`late` 标记失效 | `handler/contest.ts` | 新增 `contestStatusUid()`：`allowTeam` 且存在 `getTeamVid` 时把成员换成队伍 vuid，`recalcOcStatus` 对 vuid 读写；提交流程传 `h.team ?? h.user._id`；`record/judge` 仍只传成员 uid，由 `recalcOcStatus` 内部换算 |
| P1 | 组队赛排行榜显示内部 `team:<uid>:<rand>`，且看不到队员 | `templates/partials/scoreboard.html`、`handler/contest.ts`、`templates/components/oi33_user.html`、`templates/components/user.html` | OC 的 `scoreboardRow` 在有 `teamMembers` 时用 `displayName`；排行榜模板按核心 5.1 的 team 分支渲染队名 + 队员，`canView` 增加 `handler.team`；用户宏对虚拟用户优先 `displayName` |
| P1 | 比赛奖励把队伍 vuid 当获奖者（负数 uid，发放必失败） | `handler/cat/account.ts`、`templates/oi33_cat_food_contest_reward.html` | 队伍行按 `members` 展开到队员，每人各计一份；同一 uid 累加；负 uid 永不进发放 JSON；预览页新增「队伍」列和说明 |
| P2 | 编辑页缺 `Allow Team` 开关 | `templates/contest_edit.html` | 仅在 `model.contest.getTeamVid` 存在（5.1）时渲染；已开启的比赛 checkbox 置灰（核心约束不可关闭） |
| P2 | 比赛列表缺「我的队伍」入口 | `templates/contest_main.html` | 仅 5.1 且已登录时渲染侧栏卡片，链接核心 `/contest/team` |
| P2 | 模板覆盖数量过时 | `docs/patches.md`、`AGENTS.md` | 更新为 29 个，并补完整覆盖清单；新增本文件索引 |

## 关键实现说明

### 题面双分支（5.0 / 5.1 同一份模板）

`ProblemEditHandler`（5.1）总会设置 `statementsJSON`，5.0 不会，因此：

```jinja
{% if statementsJSON is defined %}
  … #statement-tabs / #statement-props / #statement-editor-area /
    #statement-file-input / statementsJSON / UiContext.statementLangs …
{% else %}
  … 4.58 的 data-editor + data-lang 页签 + pdoc.content …
{% endif %}
```

注意：5.1 的前端 `pages/problem_edit.page.jsx` 会无条件接管 `problem_edit` 页面，
所以 5.1 下**必须**提供上述 DOM 节点；5.0 下该脚本不存在，走旧编辑器 chunk。

展示页同理：5.1 的语言页签、文件页签、正文都已在
`partials/problem_description.html` 内完成，OI33 不能再渲染第二套页签。

### 组队参赛

- 队伍状态：`document.status` 的 `docId` 不变，`uid` 是负数 vuser，带
  `members` / `displayName`；`ContestModel.getTeamVid(domainId, tid, uid)` 负责换算。
- 5.0 没有 `allowTeam` / `getTeamVid`：`contestStatusUid()` 直接返回原 uid，
  `tsdoc.members` 不存在时奖励按单人处理，模板分支也不会命中。
- OC 的个人时限按**队伍**的 `startAt` 计算（队伍成员共用一个窗口），这是 5.1 的语义。
- 比赛奖励的展开规则：队伍得分 × 倍率后**每名队员各得一份**；预览页会列出队伍名，
  管理员可以在复制 JSON 前手动删减。

### AI 读题面

```ts
// handler/ai/problem-text.ts
const entries = pdoc.statements?.length ? pdoc.statements : await ProblemModel.getStatements(pdoc);
```

`ProblemModel.getStatements` 不存在（5.0）或抛错时回退 `pdoc.content`；
5.1 的文件型题面（PDF 等）没有 `content`，用「（本题题面文件：xxx）」占位，
避免 AI 把文件题当成空题。

## 验证结果（本地 5.1.0 实例）

- `npm run typecheck`（后端 + 前端）、`check:structure`、`check:locales` 通过。
- 迁移题 `/p/1`：`og:description` 已能输出题面；语言页签只有一套。
- 通过 OI33 的出题页新建双题面题目：`document.content` 保持空，`problem.statement`
  生成 `zh.md` / `en.md`；再次编辑可正常读取并保存（第二版内容、难度 4 均落库）。
- 组队：建队 → 邀请 → 接受 → 以队伍身份报名；`tsdoc` 为 `uid=-1000`、
  `members=[7,10]`；排行榜显示队名和队员；OC 的 `late` 标记成功写进**队伍** tsdoc。
- 比赛奖励预览：队伍 100 分 × 10 → 队员 uid 7 / 10 各 1000，JSON 中无负 uid。
- 测试数据已清理（临时用户、题目、比赛、队伍、记录、消息）。

## 5.0.x 回归要点

- 出题 / 改题：旧编辑器（Monaco/Markdown）正常，多语言 JSON 保存后仍是多语言。
- 题目页：OGP、语言页签与 5.0 原行为一致。
- AI：继续读 `pdoc.content`（helper 的回退分支）。
- 比赛：编辑页没有 `Allow Team`，列表没有「我的队伍」，排行榜/奖励按单人处理。
- 这些分支都由 5.1 才存在的变量/方法触发，不需要改配置。

## 后续升级回归清单

- [ ] 新建题：多语言 + 多文件（md/pdf）题面，保存后切语言 / 切文件；
- [ ] 旧题：单语言往返内容不变；旧多语言 JSON 保存后不出现 JSON 文本；
- [ ] 已迁移题二次编辑保存成功；`?lang=` / `?file=` 页签正常；og:description 非空；
- [ ] AI：重新生成、批量、流式、代码分析均能读到题面全文；
- [ ] OC：个人窗口后的补题标记 `late`、排行榜括号分；
- [ ] 组队：报名、排行榜、队伍记录可见性、比赛奖励展开；
- [ ] 首页侧栏、记录列表匿名化、奖章、猫猫广场等抽检。
