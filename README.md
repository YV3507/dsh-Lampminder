# 星火计划

[![CI](https://github.com/YV3507/dsh-Lampminder/actions/workflows/ci.yml/badge.svg)](https://github.com/YV3507/dsh-Lampminder/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

这是一个只读的 DSH 插件，注册工具 `worthy_projects`，用来找**低关注、仍在维护、存在具体开放 Issue** 的 GitHub 仓库。它返回证据和可解释评分，供人决定是否进一步阅读和跟进。

它不会克隆仓库、安装依赖、运行代码、评论 Issue、创建 Fork 或提交 PR，也不调用模型。

## 安装与凭据

要求 DSH `^0.4.0-alpha.1`，即 `0.4.0-alpha.1` 及以上、低于 `0.5.0` 的 0.4 版本，运行时 Node.js 为 `22.12.0` 以上。当前在 `0.4.0-rc.1` 上运行验证；`0.4.0-alpha.1` 的工具注册、`Config` 实时字段、`configForms` 和 `plugins.bundle.config` 接口已核对一致。0.3 线尚未纳入：0.4 的公告列出了插件工具调用/前端接口的破坏性变化，需要在旧版本上实际运行验证后再放宽。

插件依赖 `@deepseek-ai/schemastery`；从工作区安装或开发时先执行：

```powershell
pnpm install --ignore-scripts
```

在 DSH 的 **Plugins** 页面选择添加本地插件并指向本目录；本机安装时也可以让 Agent 使用 `plugin_manager` 的 `install_bundle`，目标是这个目录。安装后，新工具为 `worthy_projects`。如果当前会话里还没看到它，新开一个会话。

插件只读取公开 GitHub 数据，需要一个**只读 GitHub Token**。不要把 Token 写进插件设置、工具参数或 `cordis.patch.yml`。二选一：

1. 在 DSH 的凭据存储中加入引用 `GITHUB_TOKEN`，例如在 `<DSH_HOME>/.credentials.yaml` 的 `refs` 中配置；
2. 启动 DSH 前设置环境变量 `GITHUB_TOKEN`。

插件页中的“GitHub 凭据引用”只保存引用名（默认 `GITHUB_TOKEN`），不保存 Token 本身。插件通过 DSH 的凭据服务解析它，取不到时才读取启动环境；Token 不会出现在工具结果、缓存或错误信息里。`inspect` 只读本地缓存，不需要 Token。

传输只连接 `https://api.github.com`，并保留证书与主机名校验。默认 HTTPS 客户端会纳入 Node 自带根证书、系统信任证书，以及设置了的 `NODE_EXTRA_CA_CERTS` / `SSL_CERT_FILE`，以兼容本机证书代理环境。

## 插件页设置

中文界面打开 **Plugins** → **星火计划**，英文界面打开 **Plugins** → **Lampminder**，默认进入“设置”标签。卡片内容使用 DSH 主题变量，并分为三组：

- **发现规则**：凭据引用、Star 上限、仓库年龄、最近活跃窗口、活跃年度数、最低分、每次返回条数。
- **扫描与输出**：每次搜索查询数、每页仓库数、单次 API 预算、并行仓库数。
- **高级设置**：刷新间隔、重试次数、仓库大小范围、请求超时、默认语言分区、缓存目录、保留候选数、缓存条目上限。点击“展开高级设置”显示。

默认值：

| 配置项 | 默认 | 含义 |
|---|---|---|
| `tokenRef` | `GITHUB_TOKEN` | DSH 凭据引用或环境变量名 |
| `cacheDir` | `$DSH_HOME/worthy-projects` | 本地状态和公开响应缓存目录 |
| `topK` | `5` | `find` 默认返回条数，1–10 |
| `maxStars` | `0` | Star 上限；试跑时可设为 10 扩大候选池 |
| `minRepoAgeYears` | `2` | 仓库最小年龄 |
| `activeWithinDays` | `90` | 最近人类提交窗口 |
| `minActiveYears` | `2` | 最少活跃日历年数 |
| `minScore` | `45` | 最低展示分数 |
| `searchQueriesPerRun` | `2` | 每次 `find` 最多发出的新搜索查询数 |
| `searchPageSize` | `10` | 每个搜索页仓库数 |
| `scanBudget` | `160` | 单次扫描最多网络请求数 |
| `concurrency` | `3` | 仓库并行评估数 |
| `minSizeKb` | `10` | 最小仓库大小 |
| `maxSizeMb` | `200` | 最大仓库大小 |
| `refreshHours` | `24` | 搜索分区游标和仓库重复检查的刷新时间 |
| `languagePartitions` | 常见语言列表 | 调用未给 `languages` 时轮换的语言分区，`*` 表示不限语言的分区 |
| `requestTimeoutMs` | `15000` | 单次 GitHub 请求超时 |
| `retries` | `1` | 网络错误和 5xx 的有限重试次数 |
| `maxStoredCandidates` | `300` | 本地可保留多少条候选供 `inspect` 查看 |
| `maxCacheEntries` | `600` | 缓存条目上限 |

设置保存前会校验范围；保存后立即写入 DSH 配置，并从下一次工具调用起生效。页面上的 `filters` 仍只是单次调用的覆盖值，不会改动这里的默认设置。配置字段由 Host 的 `Config` Schema 声明为实时字段，Client 卡片通过 DSH 的 `configForms` 读写。

令牌本体仍由 DSH 凭据管理，不会显示在这个页面。

## 调用

```json
{ "action": "find" }
```

返回本次新发现的候选。再次调用会继续向后面的搜索分区推进，并跳过之前已展示过的候选；扫描预算用完时，未检查的仓库会留到下一次调用继续。

可选筛选标签都放在 `filters` 中，字段可以任意省略：

```json
{
  "action": "find",
  "limit": 5,
  "filters": {
    "languages": ["TypeScript", "Go"],
    "topics": ["cli", "accessibility"],
    "issueLabels": ["bug", "help wanted"],
    "maxStars": 10,
    "minRepoAgeYears": 2,
    "activeWithinDays": 120,
    "minActiveYears": 3
  }
}
```

筛选语义：

- `languages`、`topics`、`issueLabels` 都是可选的标签列表；同一个列表内是 **任一匹配（any-of）**。
- `languages` 同时给出多个值时，会按语言拆成搜索分区；`topics` 同理。因此“语言和主题的范围”是两组 any-of 条件的组合。
- `issueLabels` 在本地按 Issue 标签过滤，不与仓库搜索条件混在一起。
- 省略某个字段表示不按它收窄；省略整个 `filters` 时使用插件设置里的默认语言分区。
- 数值字段只覆盖本次调用的门槛，不改变插件设置或历史扫描游标。

查看一条候选的完整评分、证据来源、关注点和限制：

```json
{ "action": "inspect", "candidateId": "gh-101-42" }
```

`candidateId` 来自 `find` 的结果。旧候选会在缓存超过 `maxStoredCandidates` 后被清理。

## 默认筛选规则

硬门槛：

- 公开、真实仓库，不是 Fork、镜像、归档、模板或机器人账号；
- 有明确许可证（不把缺失或 `NOASSERTION` 当作明确许可证）；
- Star 数不超过 `maxStars`（默认 0）；
- 仓库至少创建了 `minRepoAgeYears` 年（默认 2）；
- 近 `activeWithinDays` 天（默认 90）内有非机器人作者提交；
- 抽样的非机器人提交覆盖至少 `minActiveYears` 个不同日历年（默认 2）；
- 仓库大小、Issue 功能开关在设置范围内；
- Issue 开放、未锁定、未指派、没有检测到开放的关联 PR；
- Issue 带有所选标签之一（如果提供），且不属于安全/漏洞类问题；
- README/CONTRIBUTING 中没有检测到明确的“禁止 AI 贡献”表述。

“只有 0 Star”按扫描时的当前 Star 数判断，不代表历史上一直是 0。维护年限来自跨日历年的人类提交抽样，不只看 `pushed_at` 或 Issue 评论数。

评分满分 100 分，四项可解释拆分：

| 分组 | 分值 | 观察信号 |
|---|---:|---|
| 维护者开放度与贡献契合 | 25 | 非所有者作者的近期合并 PR、贡献指南、Issue 模板、帮助型标签 |
| 真实且清楚的需求 | 25 | Issue 开放时长、复现/预期与实际/错误输出/环境等文本信号、反应数 |
| 静态推断的可交付性 | 30 | 测试路径、GitHub Actions、Issue 范围、仓库大小、README |
| 低关注与低争抢度 | 20 | Star 数、Issue 评论数、最近更新时间、反应数 |

README/CONTRIBUTING 中找不到明确的 AI 贡献政策时扣 4 分并标记为不确定，不直接拒绝；明确指出禁止 AI 贡献时直接过滤。默认最低分为 45；`strong` 为 70 分以上。评分和标签均是可复核的静态启发式信号，不代表已经运行过代码，也不代表维护者一定接受帮助。

## 数据与本地状态

工具只请求 `https://api.github.com`，使用 GET；不会访问参数中提供的任意地址。响应按端点和短 TTL 缓存，并对已过期的缓存使用 ETag 条件请求。状态文件保存：

- 每个搜索分区的推进游标；
- 已展示候选和可 `inspect` 的记录；
- 预算耗尽时尚未评估的仓库队列；
- 最近的仓库重复检查时间和公开响应缓存。

Token 不在状态文件中。缓存里可能包含公开仓库、Issue、README 和贡献文档片段；不要把 `cacheDir` 放进共享位置。

## 已知边界

- GitHub 搜索结果和搜索分页本身有覆盖限制；插件按语言/主题分区并保存游标轮换，不保证穷尽 GitHub。
- 只读取 Issue 列表的第一页（最多 100 条，按更新时间倒序）和 Issue 时间线第一页（最多 100 个事件）。
- 不检查 Issue 评论里是否有人口头认领；开放关联 PR 也只能覆盖能观察到的时间线。
- 非机器人提交依靠 GitHub 作者类型、登录名和常见机器人名称判断。
- AI 贡献政策只扫描可读的 README 和 CONTRIBUTING，可能漏掉其他政策文件或误判自然语言表述。
- 测试/CI 只从代码树路径推断，仓库树可能被 GitHub 截断，插件没有构建或运行项目。
- 工具不会自动发起贡献。维护者是否欢迎帮助、Issue 是否仍然有效，需要人在 `inspect` 后判断。
- 插件页不保存 GitHub Token 本身；它只管理 Token 的凭据引用和插件设置。

## 开发与测试

安装依赖后，测试使用确定性的模拟 GitHub 客户端，不访问网络：

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm run check
pnpm test
```

测试覆盖发现规则、评分、缓存续跑、GitHub 请求、Host `Config` 实时字段、Client 页面注册和设置保存接口。CI 会在 Node.js 22 和 24、Ubuntu 和 Windows 上运行这些检查。在受限的 DSH Windows 沙箱里，`node --test` 的子进程可能被拦截；可在普通终端或 CI 中运行，或仅在 Node.js 24 下临时使用 `node --test --test-isolation=none`。

Host 入口导出 `Config`（全部为 `volatile` 字段），运行时每次工具调用都会重新读取当前值；Client 在 `plugins.bundle.config` 注册 Lampminder（中文界面为“星火计划”）的设置卡片。`pnpm-workspace.yaml` 使用 hoisted 链接模式，确保通过本地 link 安装时 `@deepseek-ai/schemastery` 能从工作区依赖中解析。

## 贡献

欢迎报告问题、补充测试和改进发现规则。提交前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)，并通过 `pnpm run check` 和 `pnpm test`。

## 安全

请不要在公开 Issue 中粘贴 GitHub Token、凭据文件或私有仓库信息。漏洞报告方式见 [SECURITY.md](SECURITY.md)。

## 许可证

本项目使用 [MIT License](LICENSE)，版权归 YV3507 所有。
