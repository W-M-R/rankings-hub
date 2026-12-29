import { http } from './radar-utils.mjs';
import { sustained } from './insights.mjs';
export function checks(brief, alt, manifest, tracked) {
  const errors = [];
  if (!brief?.items?.length || !brief?.picks?.length) return ['每日简报缺失或为空'];
  const ids = new Set(brief.items.map((x) => x.id)),
    groups = Object.keys(brief.labels);
  if (brief.day !== manifest.generatedAt.slice(0, 10) || brief.version !== manifest.version)
    errors.push('简报版本与清单不一致');
  if (ids.size !== brief.items.length) errors.push('情报 ID 重复');
  if (brief.picks.some((i) => !ids.has(i))) errors.push('精选引用无效');
  for (const x of brief.items) {
    if (!groups.includes(x.group) || !x.title || !http(x.url) || x.links.some((l) => !http(l[1])))
      errors.push('条目链接或来源无效 ' + x.id);
    if (!/^[\w:.-]+$/.test(x.id) || x.related.some((id) => !ids.has(id))) errors.push('无效的关联条目 ' + x.id);
    if (x.group === 'steady' && !sustained(x.stats, x.window)) errors.push('不符合持续增长条件 ' + x.id);
    if (x.series?.some(([d, v]) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || !Number.isFinite(v)))
      errors.push('时间序列无效 ' + x.id);
    if (x.group === 'geo' && (x.markets.length < 3 || x.markets.includes('cn')))
      errors.push('跨区域统计错误 ' + x.id);
  }
  if (alt?.items?.some((c) => c.alternatives.some((x) => !http(x.url)))) errors.push('开源替代品链接格式错误');
  if (tracked?.items?.some((x) => !x.spark?.length)) errors.push('涨星榜缺少历史快照');
  return errors;
}
