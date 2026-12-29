# Rankings Hub · 使用与维护

[今日情报](https://rankings-hub.starexplorer.top/) · [原始榜单](https://rankings-hub.starexplorer.top/rankings.html) · [每日 RSS](https://rankings-hub.starexplorer.top/data/radar/feed.xml) · [情报 JSON](https://rankings-hub.starexplorer.top/data/radar/brief.json)

## 从哪里开始

- [App 接入指南](API.md) 说明版本、缓存、回退和配置开关。在线访问一次并完成离线文件安装后，首页可在断网时读取本地缓存。没有可用缓存时会标明内置示例的日期。原始榜单、RSS 和外部链接仍需网络。

- 从首页的趋势卡片打开项目，查看历史快照、原始链接、同主题项目与原型思路。按 `/` 全局搜索，按 Esc 关闭弹窗或清空搜索。
- 在「偏好与订阅」选择栏目和关键词，按逗号分隔。首页按兴趣、收藏主题和关注记录优先排序。每日每栏最多一条，跨栏目按项目去重。相同项目只展示一次时可能少于 16 条。
- 铃铛保留一份关注时的指标，下次访问对照本期记录。书签收藏项目，眼睛按钮忽略项目，可在「已忽略」恢复。数据存在当前浏览器的 localStorage，不上传、不同步。下榜后显示存档，并不代表项目已停止。
- 「往期日报」按 UTC 日期保存最近 14 份公开精选。第一天仅有当天。每个栏目可以单独订阅 RSS，也可以用总订阅。栏目订阅最多返回 16 条，所有 RSS 都是公共内容。
- 「数据来源」显示本期来源覆盖与访问入口。未能自动采集的站点单列为外部链接。空来源不会编造候选，栏目为空时也可订阅。

## 怎么读数据

| 栏目 | 计算方式与限制 |
| --- | --- |
| 爆发前夜 | 在 GitHub 候选中取 50–1,000 Star、近 7 天有推送、最近一天涨星的项目。完整 3 天记录中，最新日增量超过前两天均值才标注加速。缺少足够历史的标为短期观察。 |
| 持续增长 | 按 3、7、14 个自然日对齐，首尾和中间各日都要有记录，净增长且至少 60% 的日期改善。应用和仓库每个窗口分别取最多 24 条。 |
| 跨平台热议 | 以 GitHub 的 owner/repo 规范化地址关联社区、论文与工具目录。只把可核对的项目链接算作关联，不按相似名字合并。 |
| 老项目回潮 | 从 GitHub 周趋势筛选创建满一年的仓库，使用周新增 Star 数。不能据此推断它曾沉寂。 |
| 用户需求、低分上升 | 提问与功能请求来自 V2EX、Ask HN 和 GitHub Issues。应用上升、评分大于 0 且低于 3.9、评分数至少 15。部分 iOS 市场每区最多取两个样本，每款分析近期至多 50 条评论，只保存低星分类计数，不保存评论原文、作者或账号。 |
| 海外机会 | iOS 上线不超过 90 天，至少 3 个当日采集区在榜，且中国区已采集、样本中没有该 ID。中国区采集缺失时不展示该榜。缺席不证明未上架。 |
| 小众付费、商业观察 | 付费榜覆盖美国、中国和日本 iOS，标价大于零、评分至少 4 分、评分数 1–4,999。作者收入自述、媒体报道和商店价格单独标注，无法据此推断销量、收入或利润。 |
| 开源替代 | 结合近期 GitHub 项目、自托管目录和人工清单。部署与许可需查看项目原文。 |
| 新品、AI、开发工具、开放资源、设计、搜索趋势 | 综合 Product Hunt、少数派、模型注册表、论文、包与扩展目录、设计媒体、Google Trends 和 Wikipedia 等。目录采样、评论和下载量含义不同，不作统一分数。 |
| 冲榜 7 天后 | 仅计第 −8、−7 和 0 天均有完整 100 条免费榜的 Google Play 地区。对第 −7 天相对前一天上升达到门槛的应用，用今天名次比较。前一天缺席不计。同一应用在不同地区分别计数。单日回看不代表长期规律。 |

iOS 使用免费综合榜与所采分类榜中的最好名次，两者可能切换。Android 使用免费榜。名次净变化以改善为正，图中越高代表表现越好。部分市场轮换采集，缺失日期不补零。当前 GitHub 日榜按近 3 天新建的项目选取，近一天的涨星值单列展示。所有来源均可能受接口变化、采集配额和过滤规则影响。请在试用或安装前自行核对发布者与许可证。

## 下载与缓存

新版客户端先检查 [更新标记](https://rankings-hub.starexplorer.top/api/v1/latest.json)。浏览器可缓存更新标记 15 分钟。已有上一批数据时优先下载增量包，在设备上解压和合并。若跳过多次更新或无法使用增量包，则下载完整包。校验失败保留本机缓存。具体见 [接口与压缩格式](API.md)。

旧站和新站分别保存本机偏好。要迁移收藏、关注、隐藏列表、关键词和栏目设置，请在[旧站](https://w-m-r.github.io/rankings-hub/)的“偏好与订阅”导出备份，在新站同一位置导入。导入会合并已有项目，重复项目保留本机记录。请保管好含个人偏好的 JSON 文件。RSS 用户请换用本页顶部的新地址。

## 每日任务

主站每日 UTC 02:00 左右（北京时间 10:00）开始采集，完成时间以页面为准。全部用户共用同一批数据。主站使用最近通过验证的正式版本和本机保存的历史数据，按来源记录采集状态。网站、API、RSS 和历史记录一起切换。校验失败时继续提供上次的内容。

GitHub 的 `daily` 工作流负责正式版发布和备用站。仓库变量 `RANKINGS_SELF_HOSTED=true` 时跳过云端定时采集。手动运行默认复用备用站数据。清除此变量可恢复 GitHub 采集，切回前应先同步历史记录并停用主站的采集定时器。README 中的榜单是仓库快照。

- `content/feeds.json` 收录公开 RSS / Atom，数组各项依次为栏目、来源名、HTTPS 地址。
- `content/alternatives.yml` 维护人工替代品，`content/directory.json` 维护外部访问入口。
- `content/notes.json` 按项目 key 保存精选中文导读。没有导读的记录保留原文和基于指标的中文解读。
- `data/radar/brief.json` 包含栏目、项目、精选、样本回看与来源状态。引用用 `id`，跨期识别用 `key`，不同市场的热门应用可能共用 key。原有榜单数据路径不变。
- `data/radar/feed.xml` 和 `data/radar/{栏目代码}.xml` 为订阅地址。可用代码为 `early steady cross revival gap geo paid pain alt ai new dev free money design trends`。

- 推送 main 只运行预览检查。发布 [正式版本](https://github.com/W-M-R/rankings-hub/releases) 后，[App 配置](content/app-config.json)、网页与 API 更新会复用线上榜单。采集源、导读和排行算法的修改在正式发布后的下次完整任务运行时生效。详见 [发布流程](API.md#发布和维护)。

### 本地运行

要求 Node.js 22 或更高版本、npm 与 curl。完整采集会访问多个公开服务，运行数分钟，还会重建 README、快照、data 和 charts。建议在单独的工作副本中运行。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm ci --prefix tools/language --ignore-scripts --no-audit --no-fund
export PLATFORMS=apple,mac,podcasts,google,github,indie
export ENABLE_GOOGLE_PLAY=true
export RADAR_LOCAL=1
export APPLE_RPS=3
# 需要更高公开 API 配额时，在当前终端通过环境变量提供 GITHUB_TOKEN
npm run all
python3 -m http.server 8080 --bind 127.0.0.1
```

只预览已发布结果时，可以从远端取出最新静态数据，无需执行采集。

```sh
git fetch --depth=1 origin gh-pages
git archive FETCH_HEAD data charts api sw.js | tar -xf -
python3 -m http.server 8080 --bind 127.0.0.1
```

已有本日 raw 目录时，`npm run build` 可离线重建榜单和简报，`npm run validate` 校验输出。只更新扩展源用 `npm run signals && npm run brief && npm run validate`。本地模型首次运行仍需下载。旧日期扩展数据不会混入本期。

### 可选模型

默认工作流用 CPU 运行固定版本的 [多语言 MiniLM](https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2) 做主题分类与相似度匹配。模型缓存在 raw/model-cache。每天只保留本轮需要的向量，重复文本复用计算结果。模型文件与向量不发布。相似度只用于推荐，不能证明两个项目相同。工作进程超时或依赖不可用时，回退到关键词关联与基于指标的解读。设置 `RADAR_LOCAL=0` 可跳过。

主站默认关闭生成式摘要，不需要付费模型密钥。以下 Actions 选项只适用于手动或恢复的 GitHub 采集。需要时将兼容 Chat Completions 的 HTTPS 地址和密钥分别存入 Actions Secrets 的 `RADAR_AI_URL`、`RADAR_AI_TOKEN`，模型名存入 Actions Variables 的 `RADAR_AI_MODEL`。仅发送入选的公开标题、短描述和指标，结果会公开。服务不可用时保留原始内容与本地导读。

### 订阅和推送

RSS 无需账号。机器人推送默认关闭，浏览器中的个人偏好不会传给定时任务。只有主动配置接收地址才会发送，建议仅在自己控制的私有渠道使用。

| Actions 配置 | 类型 | 用途 |
| --- | --- | --- |
| RADAR_WEBHOOK | Secret | 指向接收方的 HTTPS 地址。留空时不会发送。 |
| RADAR_CHANNEL | Variable | `feishu`、`discord` 或默认的 JSON text 格式。 |
| RADAR_GROUPS | Variable | 逗号分隔栏目代码，空值匹配所有栏目。 |
| RADAR_KEYWORDS | Secret | 匹配标题、描述、来源和主题的关键词，逗号分隔。 |
| PH_TOKEN | Secret | 可选的 Product Hunt GraphQL 凭证。公开 Atom 订阅无需该凭证。 |

工作流发布后最多发送 8 条，按项目去重。使用 `RADAR_GROUPS=ai,dev npm run notify:preview` 只预览正文。不要在公开仓库或提交记录中写入密钥。
