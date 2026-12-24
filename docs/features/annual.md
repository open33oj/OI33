# 2026 年报

入口：`/oi33/annual`（当前域）。2026 年报永远是**当前登录用户 + 当前 Hydro 域**，不能通过 URL 查看他人；统计窗口按冬至节点切分。

## 访问规则

- 管理员（Hydro 系统管理员或 OI33 `realname_flag >= 2`）不受冬至时间限制，数据按当前时间实时聚合，页面显示 `ADMIN PREVIEW · 实时预览`。
- 普通用户（含未登录）在 `2026-12-22 04:50` 前看到 LOCKED 倒计时页。
- 解锁后普通用户可查看；未登录用户跳转登录。
- 没有演示用户或模拟数据。

## 数据口径

- 窗口：`2025-12-21 00:00 → 2026-12-22 00:00`（Asia/Shanghai），排除 `pretest`。
- 提交/AC/活跃天数/最长连续/年度 AC 题数/热力图：`record` 集合，排除 `pretest`、`RECORD_PRETEST`、`RECORD_GENERATE`。
- 总字符数/总行数：窗口内所有提交的 `code`（与提交/AC 同一过滤口径）；字符数按 Unicode 码点，总行数按实际行数统计（空行计入，代码末尾的换行不额外计一行）。
- 语言分布、高光、题目信息：`record` + `ProblemModel`。
- 年度最高时段：按 Asia/Shanghai 小时聚合。
- 本域分位：年度 AC 题数在窗口内活跃用户中的相对位置；`activeUsers` 为窗口内有提交的用户数。TOP 名次按并列名次；超过比例只统计 AC 题数严格更少的活跃用户。
- 比赛：`document`（contest）+ `document.status`（attend）+ 规则榜单；只统计正式比赛，排除 `homework` 作业；年度奖章按窗口内 `earnedAt`、算法掌握按窗口内 `updatedAt` 且当前为熟练（level 3）的知识点统计，两者为 33OJ 全站数据。
- 社区：签到按 `oi33_log` 中 `type=checkin` 且 `action=checkin` 的记录、喵喵被赞（不含自赞）为 33OJ 全站数据；题解、讨论按当前域统计。
- 隐藏题目标题和标签按真实标题读取，不做公开可见性过滤。
- 高光口径：`FIRST_AC` 第一道 AC、`LAST_AC` 最后一道 AC、`MOST_TRIED` AC 前尝试最多、`MOST_CHARS` 字符数最多、`LONGEST_CODE` 代码行数。
- 分享卡底部展示活跃天数、窗口内所有提交的总字符数和总行数；不再展示最长连续和域内分位。
- 页面由 `handler/annual.ts` 调用 `model/annual.ts` 聚合；结构化数据通过 `window.__ANNUAL_REPORTS__` 注入。
- 分享卡二维码读取 `SystemModel.get('server.url')`，目标是当前域的年报路由；未配置时退回请求 host。

## 文件

- 聚合：`model/annual.ts`
- 路由/注入：`handler/annual.ts`
- 页面模板（构建后随插件分发）：`data/annual-report.html`
- 前端模板源码与构建脚本在 Hydro 工作区的 `demo/annual-report/`（`src/template.html`、`src/style.css`、`src/app.js`、`src/build.js`），不随 OI33 插件仓库分发。

## 边界

- 当前没有独立快照表；解锁后的普通用户读取的是固定年度窗口上的实时数据；页面文案已明确说明，不承诺“重测后不变”。
- 管理员只看自己的年报；如需查看任意用户，需要另加 `?uid=` 权限校验。
