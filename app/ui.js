const paths = {
  home: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  star: 'm12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.9-6.2-3.3-6.2 3.3L7 14.2l-5-4.9 6.9-1z',
  bookmark: 'M5 4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17l-7-5-7 5z',
  search: 'M19 10A8 8 0 1 1 3 10a8 8 0 0 1 16 0M17 16l5 5',
  out: 'M6 18 18 6 M6 6h12v12',
  right: 'M3 12h17m-6-6 6 6-6 6',
  menu: 'M3 5h18M3 12h18M3 19h18',
  close: 'm6 6 12 12M6 18 18 6',
  sliders: 'M3 6h5m4 0h9M3 18h10m4 0h4M8 3h4v6H8zM13 15h4v6h-4z',
  bolt: 'm14 2-11 12h7l-1 8 12-13h-8z',
  trend: 'M2 18 10 10l4 4 8-9M15 5h7v7',
  orbit: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M6 17l11-11m-2 0h2v2',
  cross: 'M9 5H6a7 7 0 0 0 0 14h3M15 5h3a7 7 0 0 1 0 14h-3M7 12h10',
  clock: 'M3 11a9 9 0 1 1 3 8M3 4v7h6m3-4v6l4 2',
  book: 'M4 4h6l2 2 2-2h6v15h-6l-2 2-2-2H4zM12 6v15',
  globe: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M3 12h18M12 3c-6 5-6 13 0 18 6-5 6-13 0-18',
  money: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M15 8h-4a2 2 0 0 0 0 4h2a2 2 0 1 1 0 4H9m3-10v2m0 8v2',
  message: 'M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-6 4V5a1 1 0 0 1 1-1M7 9h10M7 13h6',
  alt: 'M3 7h17l-4-4m5 14H4l4 4',
  ai: 'M10 3c0 5-3 8-8 8 5 0 8 3 8 9 0-6 3-9 8-9-5 0-8-3-8-8M19 2v6m-3-3h6m-3 11v5m-2.5-2.5h5',
  new: 'm12 2 9 5v10l-9 5-9-5V7zm0 20V12l9-5M3 7l9 5',
  dev: 'm7 6-5 6 5 6m10-12 5 6-5 6M14 4l-4 16',
  free: 'M3 7h18v5H3zM5 12v9h14v-9M12 7v14m0-14C2 8 6-3 12 7c6-10 10 1 0 0',
  design: 'M12 3 3 21h18zM12 4v10M8 14h8',
  bars: 'M4 20v-8M12 20V4M20 20V8',
  gap: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M12 7v6m0 3h.01',
  hide: 'M4 4l16 16M9 5.5a12 12 0 0 1 13 6.5 15 15 0 0 1-3 4M6 7Q3.5 9 2 12q5 9 15 6M10 10a3 3 0 0 0 4 4',
  rss: 'M4 4a16 16 0 0 1 16 16M4 10a10 10 0 0 1 10 10M4 18a2 2 0 1 1 4 0 2 2 0 1 1-4 0',
  bell: 'M5 10a7 7 0 1 1 14 0v4l2 3H3l2-3zM10 20q2 3 4 0',
  check: 'M4 12l5 5L20 6',
  stack: 'm12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  copy: 'M8 8h12v13H8zM4 15H3V3h12v1',
};
export const glyphs = {
  daily: 'home',
  saved: 'bookmark',
  early: 'bolt',
  steady: 'trend',
  cross: 'cross',
  revival: 'clock',
  gap: 'gap',
  pain: 'message',
  paid: 'money',
  geo: 'globe',
  alt: 'alt',
  ai: 'ai',
  new: 'new',
  dev: 'dev',
  money: 'bars',
  design: 'design',
  free: 'free',
  trends: 'orbit',
  archive: 'book',
  sources: 'stack',
  hidden: 'hide',
  following: 'bell',
};
export const icon = (name, size = 17, fill = false) =>
  '<svg width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" aria-hidden="true" fill="' +
  (fill ? 'currentColor' : 'none') +
  '" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75"><path d="' +
  (paths[name] || paths.stack) +
  '"/></svg>';
export const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export const safe = (v) => {
  try {
    const u = new URL(v);
    return /^https?:$/.test(u.protocol) ? esc(u.href) : '#';
  } catch {
    return '#';
  }
};
export const number = (n) => Number(n).toLocaleString('zh-CN');
export const plus = (n) => (n > 0 ? '+' : '') + number(n);
export function graph(item, wide = false) {
  const raw = item.series || [];
  if (raw.length < 2) return '';
  const w = wide ? 390 : 88,
    h = wide ? 123 : 28,
    pad = wide ? 8 : 3;
  const values = raw.map((p) => p[1]),
    low = Math.min(...values),
    high = Math.max(...values);
  const first = Date.parse(raw[0][0]),
    span = Math.max(1, Date.parse(raw.at(-1)[0]) - first);
  const points = raw.map(([d, v]) => {
    const f = high === low ? 0.5 : (v - low) / (high - low);
    return [
      pad + ((Date.parse(d) - first) / span) * (w - pad * 2),
      pad + (h - 2 * pad) * (item.unit === '名次' ? f : 1 - f),
    ];
  });
  const d = 'M' + points.map(([x, y]) => x.toFixed(1) + ' ' + y.toFixed(1)).join(' L');
  const [x, y] = points.at(-1);
  return (
    '<svg viewBox="0 0 ' +
    w +
    ' ' +
    h +
    '" width="100%" role="img" aria-label="' +
    esc(item.unit + ' ' + values[0] + ' 至 ' + values.at(-1)) +
    '">' +
    (wide
      ? [0, 1, 2, 3]
          .map(
            (i) =>
              '<path d="M0 ' +
              (pad + (i * (h - 2 * pad)) / 3) +
              'h' +
              w +
              '" stroke="currentColor" opacity=".14" stroke-dasharray="3 5"/>',
          )
          .join('')
      : '') +
    '<path d="' +
    d +
    ' L' +
    x +
    ' ' +
    h +
    ' L' +
    pad +
    ' ' +
    h +
    'Z" fill="currentColor" opacity=".08"/><path d="' +
    d +
    '" fill="none" stroke="currentColor" stroke-width="' +
    (wide ? 3.5 : 1.8) +
    '" stroke-linecap="round" stroke-linejoin="round"/><circle cx="' +
    x +
    '" cy="' +
    y +
    '" r="' +
    (wide ? 5 : 2.4) +
    '" fill="currentColor"/></svg>'
  );
}
export function backdrop() {
  return (
    '<svg class="shape" viewBox="0 0 800 250" preserveAspectRatio="none" aria-hidden="true">' +
    Array.from(
      { length: 30 },
      (_, i) =>
        '<path d="M' +
        (160 + i * 6) +
        ' 280Q510 ' +
        (270 - i * 5) +
        ' 605 ' +
        (155 - i * 2) +
        'T860 ' +
        (-120 + i * 7) +
        '" stroke="#a2e4ba" opacity=".09" stroke-width="1" fill="none"/>',
    ).join('') +
    '</svg>'
  );
}
export const captions = {
  early: '50–1,000 Star，近一周有推送且最新一天仍在增长。优先展示近三天加速的项目。',
  steady: '仅纳入快照齐全、区间净增长且至少 60% 的天数有所上升的项目。应用按名次，代码库按 Star。',
  cross: '同一 GitHub 仓库在社区、工具目录或论文中出现。按链接核对，目录收录不代表用户口碑。',
  revival: '创建满一年的项目，本周重新进入 GitHub Trending 观察范围。周增量来自 GitHub Trending。',
  pain: '从开发者社区与产品反馈中提取提问和功能请求。先核实使用场景与付费意愿。',
  gap: '商店排名上升、评分低于 3.9 且至少有 15 条评分。点开查看有样本的低星反馈。',
  geo: '上线不超过 90 天，至少三个 iOS 地区在榜，中国区当日采集的榜单未见。不能据此断定未上架。',
  paid: '美、中、日 iOS 付费榜中，评分不低于 4 分且评分数少于 5,000 的应用。标价不代表收入。',
  alt: '从近期更新的开源项目、自托管目录和人工选录寻找可替代的工具。',
  ai: '发现新模型、智能体技能、MCP 服务、论文与可体验的模型演示。',
  new: '关注新发布的应用、独立作品与开发者的发布讨论。',
  dev: '跟踪包管理器、终端工具、编辑器和浏览器扩展的近期变化。',
  free: '收集开放数据、可用工具与开源应用。使用前请核对各自的许可和额度。',
  money: '独立开发者公开分享、产品订阅研究和公司动态。作者自述与媒体报道未经财务核验。',
  design: '界面、品牌与创意实践，回到案例原文研究具体设计决策。',
  trends: '不同地区的搜索与页面访问热度，观察短期事件对用户兴趣的影响。',
  saved: '收藏保存在当前浏览器。即使下榜，也会保留最近一次看到的内容。',
  following: '按项目跟踪数据变化。再次打开时，比较上次记录和本期指标。',
  hidden: '这些项目不会出现在其他栏目。取消忽略后即可恢复。',
  archive: '最近 14 期精选，每天保留一份。点按历史条目可打开原始来源。',
  sources: '查看本次采集与筛选结果。来源条数在跨栏目去重前统计。',
};
