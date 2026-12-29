import { sha, today } from './util.mjs';

export function http(value) {
  try {
    const u = new URL(value);
    if (/^https?:$/.test(u.protocol) && !u.username && !u.password) return u.href;
  } catch {}
  return '';
}
export const clean = (v, length = 155) =>
  String(v ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, length);
export const dayAgo = (day, n) => today(new Date(Date.parse(day.slice(0, 10)) - n * 86400000));
export const by = (key) => (a, b) => (b[key] ?? 0) - (a[key] ?? 0);
export const unique = (items, key) => {
  const seen = new Set();
  return items.filter((x) => {
    const v = key(x);
    if (seen.has(v)) return false;
    seen.add(v);
    return true;
  });
};
export function repoOf(url) {
  const u = http(url);
  if (!u) return '';
  const { hostname, pathname } = new URL(u);
  if (!/^(www\.)?github\.com$/i.test(hostname)) return '';
  const name = pathname.match(/^\/([a-z0-9._-]+\/[a-z0-9._-]+)(?:\/|$)/i)?.[1]?.replace(/\.git$/i, '');
  return name && !/^(topics|orgs|marketplace|users|settings|search|features|collections|sponsors)\//i.test(name)
    ? name.toLowerCase()
    : '';
}
export function identity(url) {
  const u = new URL(url);
  const ios = u.hostname === 'apps.apple.com' && u.pathname.match(/\/id(\d+)/)?.[1];
  if (ios) return 'ios:' + ios;
  if (u.hostname === 'play.google.com' && /^[\w.]+$/.test(u.searchParams.get('id') || ''))
    return 'play:' + u.searchParams.get('id');
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|ref$)/.test(k)) u.searchParams.delete(k);
  u.hash = '';
  return sha(u.href.replace(/\/$/, '')).slice(0, 18);
}
export function decode(s = '') {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, (v) => {
      if (v[1] !== '#')
        return { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&nbsp;': ' ' }[
          v.toLowerCase()
        ];
      const n = Number(v.slice(2, -1).replace(/^x/i, '0x'));
      return n <= 0x10ffff ? String.fromCodePoint(n) : '';
    });
}
export const plain = (v) => clean(decode(decode(v)).replace(/<[^>]*>/g, ' '), 180);
export const field = (xml, k) =>
  new RegExp('<' + k + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + k + '>', 'i').exec(xml)?.[1] || '';
export function feed(xml) {
  const rows = [];
  for (const m of xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)) {
    const v = m[2],
      href = v.match(/<link\b[^>]*?href=["']([^"']+)["']/i)?.[1] || field(v, 'link');
    const url = http(decode(href).trim());
    const title = plain(field(v, 'title'));
    const date = Date.parse(field(v, 'pubDate') || field(v, 'published') || field(v, 'updated'));
    if (title && url)
      rows.push({
        title,
        url,
        summary: plain(field(v, 'description') || field(v, 'summary') || field(v, 'content')).split(
          ' Discuss ',
        )[0],
        date: Number.isFinite(date) ? today(new Date(date)) : null,
      });
  }
  return rows;
}
export const xmlEscape = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c],
  );
export function complaintGroups(reviews) {
  const issues = [
    [
      '价格与订阅',
      /paywall|payment|expensive|subscri|refund|收费|订阅|扣费|退款|太贵|充值|付费|会员|課金|返金/i,
    ],
    ['广告干扰', /\bads?\b|advert|广告|廣告|広告/i],
    [
      '稳定性与加载',
      /crash|bug\b|slow|freez|loading|doesn.t work|broken|闪退|加载|崩溃|卡顿|打不开|无法使用|太卡|フリーズ|落ちる/i,
    ],
    ['登录与同步', /login|sign in|sync|password|account|登录|登陆|同步|验证|账号|ログイン/i],
    ['隐私与权限', /privacy|permission|tracking|隐私|权限|跟踪/i],
    ['功能缺失', /missing|need to|can.t|please add|希望|建议|不支持|没有|功能/i],
  ];
  const low = reviews.filter((r) => r.stars > 0 && r.stars <= 2);
  return {
    total: reviews.length,
    low: low.length,
    groups: issues
      .map(([name, re]) => ({ name, count: low.filter((r) => re.test(r.text)).length }))
      .filter((x) => x.count)
      .sort(by('count')),
  };
}
