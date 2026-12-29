import { dayAgo, unique, http, repoOf, clean, identity } from './radar-utils.mjs';

// Join against actual UTC days. A missing observation is never a zero.
export function changes(points, day, invert = false) {
  const history = new Map(points.filter(([d, n]) => d <= day && Number.isFinite(n)));
  if (!history.has(day)) return {};
  const out = {};
  for (const n of [1, 3, 7, 14]) {
    const start = dayAgo(day, n);
    if (!history.has(start)) continue;
    let up = 0,
      obs = 0,
      prev = history.get(start);
    const sign = invert ? -1 : 1;
    for (let d = n - 1; d >= 0; d--) {
      const v = history.get(dayAgo(day, d));
      if (v == null) continue;
      if ((v - prev) * sign > 0) up++;
      obs++;
      prev = v;
    }
    out[n] = { delta: (history.get(day) - history.get(start)) * sign, up, observed: obs };
  }
  return out;
}
export function sustained(stats, d) {
  const x = stats[d];
  return !!x && x.delta > 0 && x.observed === d && x.up >= Math.ceil(d * 0.6);
}
export function seriesForApp(x, day) {
  const y = Number(day.slice(0, 4));
  return (x.spark || []).map(([md, r, v]) => [
    md.length > 5 ? md : (md > day.slice(5) ? y - 1 : y) + '-' + md,
    r,
    v,
  ]);
}
export function followup(regions) {
  const result = {};
  for (const gain of [5, 10, 20, 30]) {
    const ids = new Set(),
      counts = [0, 0, 0];
    for (const [prev, base, end] of regions) {
      for (const [id, rank] of Object.entries(base)) {
        if (prev[id] == null || prev[id] - rank < gain) continue;
        ids.add(id);
        counts[end[id] == null ? 2 : end[id] <= rank ? 0 : 1]++;
      }
    }
    result[gain] = { counts, apps: ids.size };
  }
  return result;
}
const matches = [
  [
    '语音转写',
    /transcri|whisper|speech.to.text|dictation|语音|转写|录音|听写|会议纪要/i,
    '对比同一段中英混合录音的错字、时间戳和导出步骤。',
    '音频切片 → 转写 → 校对与导出',
  ],
  [
    '图片与视频',
    /camera|image|video|photo|摄像|相机|图片|修图|视频|剪辑|胶片|影片|撮影/i,
    '选十张相同的素材，对比编辑步骤、导出耗时和水印限制。',
    '本地文件选择 → 处理预览 → 无损导出',
  ],
  [
    '笔记与知识',
    /note\b|obsidian|notion|journal|knowledge|bookmark|笔记|收藏|日记|知识库|稍后读/i,
    '用一组真实笔记测试导入、查找和跨端导出。',
    '本地索引 → 全文检索 → Markdown 导出',
  ],
  [
    '翻译与学习',
    /translat|flashcard|language learning|vocabulary|learn |education|外语|背单词|学习|翻译|教育/i,
    '用同一篇双语材料测试理解、复习和纠错成本。',
    '内容切分 → 双语卡片 → 间隔复习',
  ],
  [
    '文档处理',
    /pdf|spreadsheet|excel|document|ocr|文档|表格|扫描|报表/i,
    '收集五份脱敏表格，检查格式保留和批量导出。',
    '文档解析 → 字段校对 → 表格导出',
  ],
  [
    '自动化',
    /agent|skill|automation|mcp\b|workflow|自动化|智能体|工作流/i,
    '只选一个重复任务，比较人工与自动完成的耗时、失败率和成本。',
    '只读输入 → 工具调用 → 结果确认和回滚',
  ],
  [
    '设计体验',
    /\bui\b|\bux\b|design|figma|字体|界面|设计|配色/i,
    '还原一个核心交互，记录从打开到首次完成需要多少步。',
    '交互原型 → 可用性测试 → 组件实现',
  ],
  [
    '隐私与本地',
    /offline|self.host|privacy|local.first|本地|离线|隐私|自托管/i,
    '断网测试核心功能，列出仍然离不开云服务的步骤。',
    '本地存储 → 离线处理 → 可选同步',
  ],
  [
    '开发效率',
    /developer|coding|debug|terminal|\bcli\b|typescript|python|代码|插件|终端|开发/i,
    '在小型示例工程里测首次配置耗时和已有工具的迁移成本。',
    '命令行原型 → 配置导入 → 编辑器集成',
  ],
  [
    '订阅与价格',
    /subscription|pricing|expensive|paywall|mrr\b|订阅|定价|付费|收费/i,
    '核对价格页和免费限制，访谈三位用过付费功能的用户。',
    '核心功能试用 → 用量计量 → 付费意愿测试',
  ],
  [
    '健康与习惯',
    /fitness|habit|health|exercise|sleep|健康|运动|睡眠|习惯|健身/i,
    '记录完成一次日常打卡的步骤和一周内的放弃原因。',
    '快捷录入 → 本地记录 → 周度回顾',
  ],
  [
    '娱乐与内容',
    /drama|podcast|music|player|娱乐|播客|短剧|音乐|播放器/i,
    '对比发现内容、恢复进度和关闭推荐的体验。',
    '内容索引 → 播放队列 → 本地进度',
  ],
  [
    'AI 模型',
    /\b(?:ai|llm|model|inference|gpu|rag|gpt)\b|模型|推理|大语言/i,
    '准备十个真实输入，比较正确率、首个结果延迟和单次费用。',
    '样例集 → 推理接口 → 人工评分面板',
  ],
];
export function tagsFor(x) {
  const text = [x.title, x.genre, x.summary, x.source].join(' ');
  return matches
    .filter(([, re]) => re.test(text))
    .map(([label]) => label)
    .slice(0, 3);
}
export function opportunity(x) {
  const match = matches.find(([label]) => x.tags?.includes(label));
  const next = {
    pain: '先找三位有相同诉求的人，核对现有替代方案和实际使用频率。',
    paid: '核对商店价格、内购项目和差评，测试更轻量版本的付费意愿。',
    gap: '先阅读近期一至二星评论，区分短期版本故障和长期未满足的需求。',
    geo: '核对目标市场是否已上架，再检查语言、价格和本地竞品。',
    alt: '核对许可证、导入格式、部署说明与最近一个版本的维护记录。',
    free: '确认许可、使用额度和数据更新时间，再用小样本做兼容性测试。',
    money: '查找作者原始披露，区分一次性流水、经常性收入和实际利润。',
    cross: '分别查看项目与讨论页，区分真实试用反馈和重复转发。',
    trends: '对照一周搜索与社区记录，排除单次新闻事件。',
  }[x.group];
  return [
    next || match?.[2] || '对照原始来源，选一个具体使用场景和已有方案比较。',
    match?.[3] || '最小交互原型 → 记录任务完成率 → 访谈首批用户',
  ];
}
export function makeItem(x) {
  const url = http(x.url);
  if (!url || !x.title) return null;
  const tags = tagsFor(x);
  return {
    ...x,
    title: clean(x.title, 126),
    url,
    summary: clean(x.summary, 185),
    key: identity(url),
    tags,
    links: unique(
      (x.links || []).filter((a) => http(a[1])).map(([label, u]) => [clean(label, 45), http(u)]),
      (a) => a[1],
    ).slice(0, 8),
  };
}
export function spread(rows, max = 36) {
  const buckets = new Map(),
    out = [];
  for (const row of rows) {
    if (!buckets.has(row.source)) buckets.set(row.source, []);
    buckets.get(row.source).push(row);
  }
  for (let i = 0; out.length < max; i++) {
    const before = out.length;
    for (const list of buckets.values()) if (list[i] && out.length < max) out.push(list[i]);
    if (before === out.length) break;
  }
  return out;
}
export function crossPlatform(rows, stars) {
  const mentions = new Map();
  for (const x of rows) {
    const name = repoOf(x.url) || x.links?.map((l) => repoOf(l[1])).find(Boolean);
    // Repository mirrors, issue titles, and weekly GitHub lists do not count as independent sources.
    if (!name || /github|^开源替代品|^Agent Skills/i.test(x.source)) continue;
    const discussion = x.links?.find((l) => l[0] === '讨论')?.[1] || x.url;
    if (repoOf(discussion) && !['Obsidian', 'MCP Registry', '自托管目录'].includes(x.source)) continue;
    if (!mentions.has(name)) mentions.set(name, []);
    mentions.get(name).push([x.source, discussion, x.proof]);
  }
  const out = [];
  for (const [name, refs] of mentions) {
    const meta = stars.get(name);
    if (!meta || meta.stars < 2) continue;
    const evidence = unique(refs, (r) => r[0]);
    out.push({
      ...meta,
      group: 'cross',
      source: 'GitHub × ' + evidence.map((r) => r[0]).join(' · '),
      proof:
        meta.stars +
        ' ★ · ' +
        evidence
          .map((r) => r[2])
          .filter(Boolean)
          .join(' · '),
      links: evidence.map(([src, url]) => [src, url]),
      mentions: evidence.length,
    });
  }
  const score = (x) => x.mentions * 10 + Number(x.source.includes('Show HN')) * 5 + Math.log10(1 + x.stars);
  return out.sort((a, b) => score(b) - score(a));
}
export function leaders(repos, day) {
  const early = [],
    steady = [];
  for (const r of repos) {
    const d = r.stats[1]?.delta,
      prior = r.stats[3]?.delta;
    if (r.stars >= 50 && r.stars <= 1000 && d > 0 && r.pushed && r.pushed >= dayAgo(day, 7)) {
      const accel = prior != null && d > (prior - d) / 2 && r.stats[3].observed === 3;
      early.push({
        ...r,
        group: 'early',
        accel,
        proof:
          r.stars +
          ' ★ · 今日 +' +
          d +
          ' · ' +
          (accel ? '高于前两天均值' : prior == null ? '短期观察' : '近期活跃'),
      });
    }
    if ([3, 7, 14].some((w) => sustained(r.stats, w))) steady.push({ ...r, group: 'steady' });
  }
  return {
    early: early.sort((a, b) => Number(b.accel) - Number(a.accel) || b.stats[1].delta - a.stats[1].delta),
    steady,
  };
}
