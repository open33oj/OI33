# 架构与约定

这份文档描述 OI33 重构后的目录形状与不可破坏的约定。新增功能前请先读
[adding-a-feature.md](adding-a-feature.md)，那里有一步不漏的清单。

## 目标

- **一层只做一件事**：`model/` 是数据与业务，`handler/` 只做路由与表单，`templates/` 负责渲染，
  `frontend/` 是浏览器脚本，`shared/` 是前后端都能用的纯常量/纯函数。
- **一个功能一个目录**：功能的公开 API 是目录里的 `index.ts`；目录内部怎么拆文件，外部不用知道。
- **纯规则与测试同目录**：凡是能被单测覆盖的判定（配额、阈值、分类、校验），都放进
  `rules.ts`，旁边必须有 `rules.test.ts`。
- **约定用脚本兜底**：`npm run check:structure` 校验路由、模板、桶（barrel）与规则测试，
  不靠人记。

## 目录

```
index.ts                  插件入口：挂 patches，按顺序 apply 各功能，启动定时任务
migrate.ts                /oi33/migrate 的 21 步迁移
model.ts                  Hydro 的 model 入口，转出 model/index.ts
model/
  index.ts                oi33Model 桶 + Collections 类型声明（唯一挂到 global.Hydro.model 的地方）
  types.ts                所有集合的字段类型（纯类型，无副作用）
  <feature>/              功能模块（medal、cat、…），见下
  <feature>.ts            还没有复杂到需要目录的功能（user、ai、meow、…）
  <feature>-rules.ts      纯规则；同名 .test.ts 是硬性要求
handler/
  <feature>/              功能路由目录：index.ts 注册路由，其它文件放 Handler
  <feature>.ts            只有一个入口文件的功能
  patches/                所有 monkey-patch（Hydro 升级时重点回归对象）
  ops.ts                  /oi33/admin/ops：健康状态与安全修复动作
  utils.ts                权限 / 用户加载等公共工具
templates/                Nunjucks：oi33_* 自有模板 + 与 core 同名同路径的覆盖模板
frontend/                 浏览器入口：只有顶层 *.page.ts 会被打包（见下）
shared/                   前后端共享的纯模块（不 import hydrooj / DB / DOM）：cat-map、medal-showcase
locales/zh.yaml           中文文案与页面标题
data/                     随插件分发的只读数据（OIerDB 学校表等）
scripts/                  校验脚本（check-locales / check-structure / typecheck）与运维脚本
docs/                     架构、开发流程
```

## 功能目录的形状

以 medal 为样板：

```
model/medal/
  index.ts          公开 API：export * from 下面各文件（顺序即依赖方向）
  definition.ts     集合、定义 CRUD、索引、域名配置
  award.ts          发放 / 撤销 / 升降级 / 统计 / 规则评估（两者互相调用，故同文件）
  initial.ts        内置 OJ 成就系列与像素图
  migrate.ts        一次性数据迁移（只被 migrate.ts 调用）
  definitions.ts    奖章定义 JSON 导入导出
  rules.ts          纯规则（分类、等级、展示、展示墙几何）
  rules.test.ts
handler/medal/
  index.ts          路由表（新增路由只改这里）+ record/judge 钩子
  manage.ts         管理页、编辑、配置、导入导出
  award.ts          发放 / 升级 / 撤销 / 扫描
  pages.ts          公开目录、持有者、用户奖章页、资料页注入
  showcase.ts       展示墙编辑
  shared.ts         表单解析与校验（纯函数）
  redirects.ts      旧 /oi33/achievements* 链接
```

`model/cat/` 遵循同样模式，并额外做了依赖分层：

```
eligibility.ts      实名准入（地图与大猫共用）
map.ts              地图数据、格子、领地统计
map-player.ts       小猫动作（加入/移动/染色/传送）
map-admin.ts        管理员绘图与强制迁移
map-plan.ts         路径计划执行
can.ts              猫罐头市场
account.ts          猫粮账本
school-shared.ts    大猫共享底座（集合、学校表、展示字段）
school.ts           大猫页面视图与特殊大猫
school-player.ts    绑定与投喂
school-transfer.ts  行政转移与贡献回填
school-reward.ts    周奖励结算
index.ts            汇总再导出
```

依赖方向：`index → 具体模块 → 共享底座`。任何模块都不反向 import 自己的 `index.ts`，
共享代码放底座文件而不是互相 import，避免循环。

## 路由

- 路由名必须是 `oi33_*`，路径必须在 `/oi33` 下；唯一的旧别名是
  `paste_show_legacy`（`/paste/show/:id`），白名单在 `scripts/check-structure.mjs`。
- 注册集中在功能的 `handler/<feature>/index.ts` 的 `apply(ctx)` 里。Handler 类放在同目录
  其它文件，由 `index.ts` import。
- 每个注册路由的文件要么导出 `apply()` 并被根 `index.ts` 挂载，要么被同功能入口 import
  （例如 `registerLegacyRedirects`）。
- 权限：路由级只表达 Hydro 的 `PRIV`；OI33 的 `realname_flag` 判定放在 Handler 内用
  `checkOi33Admin` / `checkUserFlag`，不要依赖路由 PRIV 表达身份等级。

## 模板

- 自有模板用 `oi33_*.html`，覆盖 core 的模板必须**同名同路径**（Hydro 以相对路径作为模板
  registry 的 key），所以覆盖模板只能放在 `templates/` 对应位置，不能挪进子目录。
  覆盖清单：`components/`、`partials/`、`layout/`、`user_detail.html`、`contest_*.html`、
  `problem_*.html`、`training_*.html`、`ranking.html`、`record_main.html`、`user_login.html`。
- 有 `{% set page_name = "oi33_xxx" %}` 的页面必须在 `locales/zh.yaml` 登记标题，
  `npm run check:locales` 会强制检查。
- `this.response.template` 与 `{% include %}` / `{% extends %}` 的目标必须存在，
  `scripts/check-structure.mjs` 会同时检查本地模板与 core 模板。

## 前端

- **只有 `frontend/` 顶层的 `*.page.ts` 会被 Hydro 打包**（`backendlib/builder.ts` 用
  `readdirSync` 且不递归）。所以入口文件必须留在顶层：`cat-can-arena.page.ts`、
  `medal-showcase.page.ts` 等。
- 逻辑可以拆到 `frontend/` 的子目录或普通模块（例如 `frontend/cat-can-arena/`），
  由入口 import；**不要**把被 import 的模块命名成 `*.page.ts`，否则它会被当成第二个入口
  重复打包。
- 页面脚本用 `AutoloadPage` / `NamedPage` 按 `page_name` 挂载；页面级 CSS 用
  `import './x.css'` 由 esbuild 注入（类型声明在 `frontend/css.d.ts`）。例外是全站级 CSS
  （`templates/partials/oi33-shell.css`、`templates/partials/oi33-content.css`）：它们由
  `layout/html5.html` 直接内联进 `<head>`，保证首屏就是最终字体/图标/布局，不要再把它们
  加回 page.ts 的 import（否则会重复注入并在 DOMContentLoaded 时闪一下）。
- 前后端共用的常量/纯函数放 `shared/`（地图几何在 `shared/cat-map.ts`，展示墙在
  `shared/medal-showcase.ts`），前端不要直接 import `model/*`。

### 全站外壳与导航

- `templates/partials/nav.html` 只负责渲染，不再写死导航内容：
  - 顶部条：`oi33.nav_links`，每行 `名称|URL`，支持站内 `/...` 路径和 http(s)
    外链；站内同标签打开，外站新标签，留空则不显示。
  - 左侧栏：`oi33.nav_groups`，整栏 YAML 可配。`handler/nav.ts` 在每个请求的
    `handler/after` 阶段把 `buildNavGroups(handler)` 挂到 `handler.oi33NavGroups`，
    模板只遍历分组和条目。条目支持：
    - `node: <Hydro Nav 节点名>`：权限仍由节点自己的 `checker` 决定（例如 `problem_main`）；
    - `label` + `href`（站内路径或 http(s) URL），或 `label` + `route`（Hydro 路由名，
      用 `handler.url` 解析）；
    - 可选 `icon`（导航 sprite 名，未知回退 `dot`，`none` 不显示）、`prefix` / `exact`
      （高亮规则）、`login`（仅登录）、`admin`（仅 OI33 flag≥2）。
  - 第一个分组是当前域导航；配置没有写标题时，侧栏用 `handler.domain.name` 显示当前域名标签。
    「每日任务」固定放在「常用功能」组，不占用第一个分组。
  - 设置项在 `/manage/setting` 的「OI33 设置」分组：空文本 = 内置默认，`[]` = 不显示侧栏
    条目。系统设置页的保存**不走** `Setting.validation`，所以 `handler/nav.ts` 额外在
    `handler/before/SystemSetting` 里校验 YAML，非法配置会直接拒绝保存而不是静默回退。
    解析使用 `yaml.load(..., { json: true })`，重复键按后者覆盖处理（例如误写两遍
    `login: true` 不会再让整份配置失效）。纯解析/默认值在 `model/nav-rules.ts`（有单测），
    运行时与权限过滤在 `model/nav.ts`。
  - 可用 `icon`：`home` `book` `book-open` `cap` `trophy` `clipboard` `activity`
    `chat` `message` `chart` `file-text` `award` `users` `paw` `crown` `can`
    `flask` `copy` `hammer` `gift` `pen` `shield` `settings` `layers`；写 `none`
    不显示图标，未知名称回退 `dot`。
  - 比赛详情页 Hydro 会提供 `response.body.overrideNav`；此时和旧顶栏一样，用比赛上下文
    导航替换整栏。
  - **用户个性化**（`/oi33/settings/theme`，`handler/theme.ts` + `model/theme*.ts`）：
    每人可分别配置**亮色 / 暗色**两套颜色，并提供「自定义 CSS」为主入口。第一组
    （基础栏目）和最后一组（管理）始终来自全站配置；`theme_nav_groups` 为 `null`
    时跟随全站中间分组，`[]` 表示主动清空中间分组；顶部链接同样可覆盖。
  - **受限自定义 CSS**：`theme_light_css` / `theme_dark_css`（旧逐项颜色字段仍保留，
    位于页面「高级」折叠区）。保存与读取都走 `sanitizeThemeCss`：
    - 只允许 `background-color` / `color` 两个声明；
    - 选择器必须命中 `THEME_CSS_SELECTORS` 白名单（`body` / `#panel` / `.footer` /
      `.section` 及其 header/body/footer/title / 表格 / 输入框 / 按钮 / 标题 /
      链接 / `pre` / `code` / `.oi33-topbar` / `.oi33-sidebar` / 侧栏条目 / 用户菜单）；
    - 颜色值仅接受 hex、`rgb[a]()`、`hsl[a]()`、关键字；拒绝注释、`@` 规则、
      `url()`、`var()`、`calc()`、`!important`、`<style>` 等；
    - 每条规则统一加上当前配色模式的前缀（亮色排除 `theme--dark`，暗色反之），
      亮色规则不会污染暗色；
    - 非法规则在保存时直接报错，读取时再校验一次（手改数据库也不会注入）。
    规则与单测在 `model/theme-rules.ts` / `.test.ts`。
  - **预设**：`THEME_PRESETS` 提供默认 + 胭脂 / 朱砂 / 绛紫 / 藕荷 / 天青 /
    黛蓝 / 竹青 / 苍绿 / 青瓷 / 秋香 / 茶色 / 玄青 / 月白共 13 套传统色；
    每套都包含亮/暗两份完整 CSS（由 `themeSnippet()` 生成）和色卡预览，点击预设会
    同时填入 CSS 编辑器与高级逐项颜色，便于继续微调。`themeWarnings()` 会对逐项
    颜色的文字/背景对比度给出提示；自定义 CSS 的对比度由用户自行把握。
  - **边界**：只覆盖页面/默认卡片/顶栏/侧栏/其文字与卡片内普通表单控件；
    评测状态色、难度色、奖章/徽章、图表、猫咪地图/奖章墙画布、代码高亮 token、
    图片等语义色保持不变；弹窗/下拉浮层保留站点模式配色，避免浮层文字不可读。
  - 页面同时列出 `NAV_ICONS` 白名单（编号 + 预览），未知图标回退 `dot`，`none`
    表示不显示。链接/路由/图标均经过 `nav-rules` 归一化：拒绝 `javascript:`、
    协议相对 `//`、反斜杠、控制字符和带凭据的外链；YAML 只作为数据，模板输出统一转义。
    逐项颜色、亮/暗整组、自定义 CSS、顶部链接和中间栏目都有「还原系统默认」按钮：
    `resetUserTheme` 只 `$unset` 选中项（亮色项同时清旧 `theme_*` 回退字段），
    不影响其它配置。`model/nav-rules.ts` / `.test.ts` 覆盖链接与 YAML 规则。

```yaml
- title: 社区
  items:
    - node: discussion_main
      icon: chat
    - label: 喵喵广场
      href: /oi33/meow
      icon: chat
      prefix: oi33_meow
    - label: 管理后台
      href: /oi33/admin
      icon: shield
      admin: true
```
- 外壳样式在 `templates/partials/oi33-shell.css`，由 `layout/html5.html` 直接
  `{% include %}` 进 `<head>`（不经过 entry.js 的 DOMContentLoaded 注入）：顶部条、侧栏、
  图标描边和字体会在首屏就是最终状态，不会出现「先另一种字体/图标再恢复」的闪烁。
  交互在 `frontend/oi33-shell.page.ts`，由 `AutoloadPage` 在所有页面加载：桌面端顶部条 +
  固定侧栏（`#panel` 让出 `--oi33-sidebar-w`），移动端（≤1000px）侧栏变成
  `html.oi33-nav-open` 抽屉。暗色主题走 `.theme--dark` 变量；`layout/oi33_wiki.html`
  复用同一个 partial。
- 桌面端在侧栏左下角固定一个 32px 圆角方形折叠按钮（`data-oi33-sidebar-toggle`，不随侧栏滑动）：
  展开时显示左箭头，点击后给 `<html>` 加 `oi33-sidebar-collapsed`——侧栏收成 64px 宽的
  图标栏（保留图标、隐藏 `.oi33-nav__text`，每个条目变成 40×40 圆角方块，分组标题变成
  一条细线，链接用 `title` 显示名称），`#panel` 让位从 `--oi33-sidebar-w`（200px）收到
  64px；按钮图标同时切成菜单（汉堡）以便展开。
  状态写入 `localStorage['oi33.sidebar.collapsed']`，`partials/nav.html` 的内联脚本在首屏
  解析外壳前恢复，所以刷新不会先展开再收起；`oi33-sidebar__scroll` 桌面端底部留 68px
  给按钮。移动端仍用汉堡抽屉，按钮隐藏，两者互不干扰。
- 用户可见错误页（403/404/...，`html.page--error`）和 immersive 认证页一样只保留
  顶部条：隐藏侧栏、左下角折叠按钮、移动端汉堡和遮罩，`#panel` 不再让出 `--oi33-sidebar-w`。
- 百科页（main/pages/show/edit）共用 `layout/oi33_wiki.html` 里的
  `.oi33-wiki-bar`：固定高度 46px 的工具栏卡片（边框 + 轻微阴影），左侧「百科首页 /
  全部页面」文本导航，随后依次是固定的「新建页面」（仅 OI33 admin）与当前页操作 chip；
  保证各页按钮组起点、高度和内容上边界一致。

## 数据

- 所有业务数据在 `oi33_*` 集合；集合类型写在 `model/types.ts`，并在 `model/index.ts` 的
  `Collections` 声明里登记。
- 新模型模块必须挂进 `model/index.ts`：`import * as xModel from './x'` + 在 `oi33Model`
  里 `...xModel`，否则 `global.Hydro.model.oi33` 看不到它（`check:structure` 会报错）。
- 目录变成一个功能包时，`model/index.ts` 只 import 这个包的 `index.ts`，由包内 `export *`
  汇总；不同模块出现同名导出会在编译期报错，不会静默覆盖。

## 纯规则与测试

- `rules.ts`（或历史命名 `*-rules.ts`）不得 import hydrooj / DB / DOM，测试用
  `node --test` 直接跑 TS。
- 因此规则模块如果 import 另一个运行时模块，specifier 必须带 `.ts` 扩展名
  （`shared/medal-showcase.ts` 就是这样被 `model/medal/rules.ts` 引用的）：Node 的
  type-stripping 不做无扩展名解析。类型导入用 `import type` 单独一行，同样要带 `.ts`。
- 每个规则模块必须有同名 `.test.ts`（`check:structure` 强制）。

## 校验

| 命令 | 覆盖 |
| --- | --- |
| `npm run typecheck` | 后端 TS（忽略第三方依赖的诊断，项目代码必须 0 错） |
| `npm run typecheck:frontend` | 前端 page 脚本与 `shared/` |
| `npm run lint` | eslint（非类型感知） |
| `npm test` | 纯规则单测 + locale 校验 |
| `npm run check:structure` | 路由唯一性/前缀/挂载、模板引用、model 桶、规则测试 |
| `npm run check` | 以上全部 |

`scripts/typecheck.mjs` 以 tsc 的退出码为准：配置级错误（没有 `file:line:col` 前缀）也会
判失败，不会再出现「tsc 已经中止但脚本打勾」的假绿。
