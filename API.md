# Rankings Hub · App 接入指南

[线上清单](https://rankings-hub.starexplorer.top/api/v1/manifest.json) · [今日精选](https://rankings-hub.starexplorer.top/api/v1/home.json) · [栏目](https://rankings-hub.starexplorer.top/api/v1/categories.json) · [地区](https://rankings-hub.starexplorer.top/api/v1/regions.json) · [配置](content/app-config.json)

网站和未来的移动端共用公开的静态 JSON。客户端固定使用 `https://rankings-hub.starexplorer.top/api/v1/`，无需登录、GitHub Token 或模型密钥。仓库只提供数据、显示开关和示例代码。原生功能、系统权限及新的交互仍由 App 自身发版。

## 稳定版与每日数据

[GitHub Releases](https://github.com/W-M-R/rankings-hub/releases) 负责选定正式代码和配置。App 始终从线上清单读每日数据。举例来说，连续十天都可以使用 `v1.0.0` 的采集程序和页面，同时每天收到新榜单。App 包内的原生代码仍由应用商店更新。

- `main` 和 Pull Request 只做预览与验证，不向 App 发布。草稿和预发布版本不会切换稳定版。
- 正式发布 `v1.x.y` 后，Actions 根据标签指向的提交构建并验证备用站。主站每小时查看一次已验证的稳定版本，并核对 GitHub Release、标签和提交号。主站使用自己的数据重建，全部校验通过后切换。用主站清单的 `current.distribution` 确认实际生效的标签与提交号。
- 每日采集在主站使用上次验证通过的正式版和本地滚动历史。普通提交、GitHub 暂时不可用、构建失败均不替换现有站点。GitHub Pages 保留独立快照，两个站点的批次号分别递增，请勿混合拼接。
- SDK 默认只接受 stable。缓存按通道和接口地址分开。仅本机开发时可传 `allowPreview: true`。浏览器优先用 Web Locks 串行提交，移动端多进程共享存储时可提供 `lock(name, task)` 实现互斥。
- 从旧域名迁移时请更新 SDK 的 `base`，首次打开新站需要联网。浏览器收藏、关注等偏好按域名保存。请在[旧站](https://w-m-r.github.io/rankings-hub/)的“偏好与订阅”选择“导出备份”，然后在[新站](https://rankings-hub.starexplorer.top/)同一位置选择“导入备份”。文件只在本机处理。RSS 阅读器需重新订阅新域名。

## 低流量同步（v1.0.1 起）

[下载客户端 SDK](https://github.com/W-M-R/rankings-hub/releases/tag/v1.0.4) 后把四个模块一起打包，接口地址沿用 v1。旧版读取器可继续按下文的 JSON 流程工作。

| 状态 | 请求 |
| --- | --- |
| 本机已有完整缓存 | 先读 [latest.json](https://rankings-hub.starexplorer.top/api/v1/latest.json)。若 `revision` 和 `id` 都匹配，直接读取本地数据 |
| 首次使用或数据变动 | 读 `manifest.json`，检查正式版信息，按缓存版本选择增量或完整包 |
| 独立 App | 从主站批次目录下载 Brotli 或 gzip 包。每次只取一种 |
| 浏览器 | 主站优先使用 HTTP Brotli 自动解压，其次为 gzip 包，支持离线读取 |
| 缺包、解压或校验失败 | 增量失败则下载完整包。完整包失败再验证原始 JSON。全部失败时保留已有缓存 |

`latest.json` 只用于跳过重复下载。保留 SDK 默认的 `transport` 即可。主站的 `via` 返回 `pages-br` 或 `pages-gz` 代表从当前域名获取压缩包，`unchanged` 代表命中本地缓存，`json` 代表使用原始 JSON。传入自定义 `read` 时还需提供 `binary(url, timeoutMs, expectedBytes)` 返回原始 Uint8Array，否则走 JSON。Node.js 22 使用内置 Brotli。移动端可指定 `codec` 为 `br` 或 `gz`，并提供 `inflate(bytes, codec, maxPlainBytes)` 返回 UTF-8 字节数组。

### 增量同步（v1.0.4 起）

主站的 `latest.json` 允许浏览器缓存 15 分钟。正常联网时，重复打开页面可以直接命中缓存，新发布内容可能晚一个缓存周期才被发现。清单每次重新验证，带内容 ID 的不可变文件可长期缓存。

1. 使用 [客户端](app/client-v1.js) 和 [解包模块](app/pack-v1.js) 时自动选包。已校验缓存批次的 ID 必须等于 `current.delta.from`，且增量格式为 1。跨过一批、首次启动或增量节省不足时，直接取完整包。旧版客户端可忽略 `delta`。
2. 原始增量包与完整包位于同一个批次目录，名称为 `delta-v1-<from>.br.bin` 或 `delta-v1-<from>.gz.bin`。先核对 `delta.br` 或 `delta.gz` 的字节数和摘要，再在客户端限量解压。`via` 为 `delta-br`、`delta-gz` 或 `delta-http-br` 时表示增量命中。
3. 增量包第一行是新索引。第二行的 `fields` 记录顶层键顺序，`changed` 只含变更字段。未变的内容复用已验证的原始快照，往期日报可用旧数组下标引用。条目表包含字段组合及复用标记、行布局、变化列和旧行下标，新增行用 −1。必须按新顺序还原，不能在已经筛选、排序或裁剪的数据上打补丁。
4. 主站声明 `httpBr` 时，浏览器可使用同目录的 `.br.http` 地址。浏览器处理 HTTP 内容编码，SDK 限制输出大小并核对 `httpBr` 中的解压后字节数和摘要，完整包返回 `pages-http-br`。任何路径最终都要校验新索引和完整快照的原始字节、版本及引用，成功后才整体替换缓存。使用原生解压器的客户端直接使用 `.bin` 文件。

### 压缩包格式

- 检查 `current.bundles.format === 1`。选取 `br` 或 `gz` 对应的 `bytes` 和 `sha256`。相对索引地址解析同目录的 `bundle-v1.br.bin` 或 `bundle-v1.gz.bin`。
- 先校验压缩字节数和 SHA-256。压缩包最大 8 MiB，解压上限 24 MiB。解压后是两行 UTF-8 JSON，第一行是原始索引，第二行是压缩字段后的快照。只在第一个 LF 处分隔。
- `items` 存为 `[shapes, layout, columns]`。按 layout 的顺序找到该行的字段列表，每个字段从对应列依次取出下一个值。空的 id 使用 `group + '-' + key` 还原，related 是从 0 开始的行号列表，全部行构造完成后换回 id。其余数据原样保留。[还原代码](app/pack-v1.js) 保持 JSON 字段顺序供索引复核。
- 构建任务逐字节复核两种格式。主站保留当前和上一批数据。旧批次过期时重新读取清单。GitHub Releases 上的附件服务于备用站，主站每日更新不会往 GitHub 上传数据。

## 原始 JSON 接入流程

1. 打开应用时先显示本机上次验证成功的内容。没有缓存时可使用随包发布的[带日期示例](app/seed-v1.js)，明确标注来源。
2. 请求 `manifest.json`，确认 `schemaVersion === 1`。先检查 `current.distribution` 的正式标签和提交号，拒绝版本下降及同一标签更换提交。再比较 `current.revision` 和 `current.id`。版本相同就复用缓存，旧清单不覆盖本机较新内容。
3. 相对 v1 根目录解析 `current.path`，它应为 `releases/<id>/index.json`。校验响应的 UTF-8 字节数与 SHA-256，再从索引的 `files` 里选文件。每个文件的路径都相对于这个索引。固定同一批次，避免发布期间混读两天的数据。
4. 简单客户端只需下载 `snapshot.json`。按需加载的客户端可先取 `config.json`、`home.json`、`categories.json`，再根据栏目加载列表和详情。每份文件都要校验索引中的 `bytes`、`sha256` 和文件中的 `schemaVersion`、`releaseId`、`version`。摘要基于原始 UTF-8 内容，校验前不要重新序列化。
5. 验证必需字段、最低版本、非空列表和引用后，使用单次写入或数据库事务提交整批内容。下载中断、文件混版、解析失败时保留旧缓存。首次安装没有缓存且新批次下载失败时，可尝试 `previous`。服务器只保留最近两个不同批次，首发的 `previous` 为 `null`。若目录已过期，重新读取清单。

### JavaScript 参考实现

将 [client-v1.js](app/client-v1.js)、[contract-v1.js](app/contract-v1.js)、[pack-v1.js](app/pack-v1.js) 和 [seed-v1.js](app/seed-v1.js) 随客户端打包。网站的 [main.js](app/main.js) 已经使用同一读取流程。

```js
import { createClient } from './app/client-v1.js';
import seed from './app/seed-v1.js';

const client = createClient({
  base: 'https://rankings-hub.starexplorer.top/api/v1/',
  version: '1.0.0',
  store: {
    getItem: key => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
  },
  seed,
});
const local = await client.restore();
console.log(local.source, local.db.day);
const result = await client.refresh();
console.log(result.source, result.reason, result.db.items.length);
```

`store` 可返回 Promise。移动端可换成持久存储，实现一次完整写入。示例依赖 URL、TextEncoder、fetch、AbortController 和 Web Crypto，环境缺少网络或摘要接口时可传入 `read(url, timeoutMs)` 返回原始文本、`digest(bytes)` 返回小写十六进制 SHA-256。默认单请求超时 8 秒。Swift 或 Kotlin 可按同一流程实现。每个环境应使用独立存储区，收藏与关注使用单独的键。

| 返回值 | 界面处理 |
| --- | --- |
| `source=live` | 最新清单已确认。若 `persisted=false`，提示本次内容只在内存中可用 |
| `cache` / `previous` | 显示日期、缓存或上一期标记，允许重试 |
| `seed` / `partial` | 标明示例或部分记录可用，避免替换完整缓存 |
| `reason=upgrade` / `schema` | 提示升级，允许继续浏览已有内容 |

网页首次使用需要联网下载页面文件。Service Worker 安装后缓存首页及其资源，页面数据由 v1 读取器独立管理。重新联网或隔一段时间切回页面时会检查清单。网络异常按 5 秒、30 秒、2 分钟、之后每 5 分钟重试，后台暂停。浏览器清理存储后需要重新联网。

## v1 文件约定

下列路径同时提供直接查看的最新副本。App 读取多个文件时请使用清单指向的固定目录。

| 路径 | 内容 |
| --- | --- |
| `config.json` | 支持的客户端版本和功能开关 |
| `home.json` | `day` 与按推荐顺序排列的 `items` 卡片 |
| `categories.json` | `categories[]` 含 `id`、`title`、`count`、`ranking`、`detail` |
| `rankings/<栏目>.json` | 按榜单顺序排列的卡片，如 [持续增长](https://rankings-hub.starexplorer.top/api/v1/rankings/steady.json) |
| `details/<栏目>.json` | 同一栏目的完整 `items`，按 `id` 找到详情。含可选走势、解读和关联 ID |
| `regions.json` | `regions` 将大写代码映射为中文名称，条目的 `cc` 为小写 |
| `history/index.json`、`history/YYYY-MM-DD.json` | UTC 日期倒序的 `days`，每期含 `day`、`items`。滚动保留最多 14 期 |
| `snapshot.json` | 完整简报，含 `day`、`labels`、`items`、`picks`、`archive`、`config`、`regions`。精选和关联均用 ID 引用 |

卡片的 `id`、`key`、`group`、`title`、`source`、`url`、`proof` 是字符串，`tags` 是字符串数组。详情另有 `summary`、`links` 和 `related`。用 `id` 区分本期栏目、窗口和地区，用 `key` 跨期识别同一个项目。历史卡片只依赖 `id`、`key`、`group`、`title`、`url`。遇到未知字段应忽略，新栏目按普通列表展示，个别坏记录应跳过。单个栏目允许为空。

## 哪些修改会更新 App

| 修改 | 生效时间 |
| --- | --- |
| [app-config.json](content/app-config.json)、网页或 API 构建文件 | 正式发布后，主站检查版本并用现有数据重建。部署成功后客户端下次检查时读取 |
| 采集源、导读、榜单算法 | 新版部署后，在下一次服务器完整采集时生效 |
| 新的原生页面、系统能力或本地存储迁移 | 在移动端工程完成并发布新版 App |

`schemaVersion` 是数据格式主版本，`version` 是采集时间，`revision` 是递增的发布序号。只改配置也会产生新批次。客户端版本号使用三段数字，当前参考实现为 1.0.0。日常更新保持 `minimumAppVersion` 不变。提高 `latestAppVersion` 只提示更新。提高最低版本会阻止旧客户端接收新内容，须先提供可更新的客户端。

`features.github` 控制爆发前夜、跨平台热议、老项目回潮及持续增长里的仓库。`apps` 控制应用趋势、冲榜回看与应用机会。`opportunities` 控制产品机会整组。`ai` 控制 AI 新能力栏目。开关作用于客户端展示，公共 JSON、RSS、用户已保存的本地记录仍保留。关闭某个栏目后，恢复开关即可重新显示。

## 发布和维护

1. 在 main 完成功能和测试。为下一次发布修改 `package.json` 及锁文件中的版本号，例如 `npm version patch --no-git-tag-version`。提交后确认 `check` 通过。
2. 在 GitHub Releases 创建匹配该提交的正式版本，标签为 `v` 加包版本，例如 `v1.0.1`。保持预发布选项关闭。单独推送标签不会上线。
3. 查看 [备用站发布记录](https://github.com/W-M-R/rankings-hub/actions/workflows/daily.yml) 和[主站清单](https://rankings-hub.starexplorer.top/api/v1/manifest.json)，核对 `current.distribution.tag` 与提交号。发布时复用现有数据。主站每小时约第 35 分钟检查一次正式版本，若正在采集则顺延。手动执行 GitHub 的 daily 只影响备用站。
4. 若某项更新出错，恢复上一版对应代码，发布一个更高的修复版本。这样旧客户端的防倒退检查仍有效。不要移动已发布标签。


- 在已检出 main 的干净工作副本中，用以下命令在本机预览配置更新，完整构建见 [维护指南](GUIDE.md)。

```sh
git fetch --depth=1 origin gh-pages
git archive FETCH_HEAD data charts api | tar -xf -
npm test
npm run api
npm run validate
python3 -m http.server 8080 --bind 127.0.0.1
```

- 生成器先在临时目录构建并校验，再替换 `api/v1/`。工作流先读回 gh-pages 的整个 `api/`，保留其他主版本目录。生成文件只发布到 gh-pages。独立的 [1.0.0 读取检查](tools/check-legacy.mjs) 会读取当前和上一批次。预发布验证失败时停止部署。推送后还会通过正式客户端读取公共地址并验证页面文件，若此时失败，需检查 Pages 部署状态。
- 若榜单有误，修复采集源并发布修复版本，再重跑完整任务。不要直接调低序号或手改线上快照。
- v1 只新增可选字段，原字段名、类型和含义保持稳定。删除字段或调整语义需要新建 `api/v2/`、单独的生成器和兼容性测试，同时继续生成 v1。新客户端完成迁移后再评估旧版维护周期。
