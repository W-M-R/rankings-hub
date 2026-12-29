import { exportPrefs, mergePrefs } from './preferences.js';
import { createClient } from './client-v1.js';
import { appVersion, older, itemOK } from './contract-v1.js';
import seed from './seed-v1.js';
import { icon, glyphs, graph, backdrop, esc, safe, number, plus, captions } from './ui.js';

const $ = (s) => document.querySelector(s);
const main = $('#main'),
  nav = $('#nav'),
  dialog = $('#panel'),
  query = $('#q');
const STORE = 'rankings-hub/v1';
const basePrefs = () => ({ groups: [], terms: '', saved: {}, follow: {}, hidden: {}, gain: 10 });
let prefs = basePrefs(),
  cached = true;
try {
  const saved = JSON.parse(localStorage.getItem(STORE) || '{}');
  if (Array.isArray(saved.groups)) prefs.groups = saved.groups.filter((k) => typeof k === 'string');
  if (typeof saved.terms === 'string') prefs.terms = saved.terms;
  if ([5, 10, 20, 30].includes(saved.gain)) prefs.gain = saved.gain;
  for (const k of ['saved', 'follow', 'hidden']) {
    prefs[k] = Object.fromEntries(
      Object.entries(saved[k] || {}).filter(([key, x]) => itemOK(x) && key === x.key && Array.isArray(x.tags)),
    );
  }
} catch {
  cached = false;
}
let db,
  byId,
  items,
  labels,
  page = 'daily',
  offset = 0,
  period = 7,
  source = '',
  region = '',
  kind = '',
  scope = '',
  timer;
const pageSize = 15;
const sections = [
  ['', ['daily', 'following', 'saved', 'archive']],
  ['增长追踪', ['early', 'steady', 'cross', 'revival']],
  ['产品机会', ['pain', 'gap', 'geo', 'paid', 'alt']],
  ['探索频道', ['ai', 'new', 'dev', 'money', 'design', 'free', 'trends']],
  ['更多', ['sources', 'hidden']],
];

const regionLabel = (cc) => {
  const code = cc.toUpperCase();
  let name = db.regions[code];
  if (!name)
    try {
      name = new Intl.DisplayNames(['zh-Hans'], { type: 'region' }).of(code);
    } catch {}
  return name && name !== code ? name + ' · ' + code : code;
};
const unique = (list) => {
  const seen = new Set();
  return list.filter((x) => {
    if (seen.has(x.key)) return false;
    seen.add(x.key);
    return true;
  });
};
const visible = (x) => !prefs.hidden[x.key];
const days = () => db.day.split('-').map(Number);
const itemFor = (id) =>
  byId.get(id) || Object.values({ ...prefs.saved, ...prefs.follow, ...prefs.hidden }).find((x) => x.id === id);
const toggleBtn = (action, x, ico, label, on) =>
  '<button class="icon ' +
  (on ? 'active' : '') +
  '" data-action="' +
  action +
  '" data-id="' +
  esc(x.id) +
  '" aria-label="' +
  esc(label) +
  '" title="' +
  esc(label) +
  '" aria-pressed="' +
  !!on +
  '">' +
  icon(ico, 17, on && ico === 'bookmark') +
  '</button>';
const ext = (url, text) =>
  '<a class="button" target="_blank" rel="noopener noreferrer" href="' +
  safe(url) +
  '">' +
  esc(text) +
  icon('out', 14) +
  '</a>';
const actionBtn = (action, text, ico, id = '', cls = 'button') =>
  '<button class="' +
  cls +
  '" data-action="' +
  action +
  '" data-id="' +
  esc(id) +
  '">' +
  (ico ? icon(ico, 16) : '') +
  esc(text) +
  '</button>';
const pill = (g) =>
  '<span class="pill ' +
  (['ai', 'design', 'dev', 'alt', 'free'].includes(g)
    ? 'tone2'
    : ['pain', 'gap', 'paid', 'money'].includes(g)
      ? 'tone3'
      : ['new', 'geo', 'trends', 'cross'].includes(g)
        ? 'tone4'
        : '') +
  '">' +
  icon(glyphs[g], 13) +
  esc(labels[g] || db.allLabels[g] || '其他') +
  '</span>';
function toast(message) {
  const tip = $('#toast');
  tip.textContent = message;
  tip.className = 'on';
  clearTimeout(timer);
  timer = setTimeout(() => (tip.className = ''), 2500);
}
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify(prefs));
    cached = true;
  } catch {
    cached = false;
    toast('浏览器存储不可用，偏好只在当前页面生效');
  }
}
function reset() {
  offset = 0;
  source = '';
  region = '';
  kind = '';
  scope = '';
}
function navigate(hash) {
  nav.classList.remove('open');
  $('#scrim').hidden = true;
  if (dialog.open) dialog.close();
  query.value = '';
  reset();
  const [p, id] = hash.replace(/^#/, '').split('/');
  page = Object.hasOwn(labels, p) ? p : 'daily';
  if (page === 'steady' && [3, 7, 14].includes(+id)) period = +id;
  else if (byId.get(id)?.window) period = byId.get(id).window;
  render();
  window.scrollTo(0, 0);
  if (id && byId.has(id)) detail(id);
  else if (id && ![3, 7, 14].includes(+id)) {
    const old = db.archive.flatMap((a) => a.items).find((x) => x.id === id);
    if (old)
      openPanel(
        '历史记录',
        '<h2>' +
          esc(old.title) +
          '</h2><p class="bodytext">' +
          esc(old.proof) +
          '</p><div class="tags">' +
          ext(old.url, '打开原始来源') +
          '</div>',
      );
    else toast('这条记录已不在本期榜单。');
  }
}
function drawNav() {
  const known = new Set(sections.flatMap(([, keys]) => keys));
  const extra = Object.keys(db.labels).filter((k) => !known.has(k));
  const active = [...sections.slice(0, -1), ['其他栏目', extra], sections.at(-1)]
    .map(([name, keys]) => [name, keys.filter((k) => Object.hasOwn(labels, k))])
    .filter(([, keys]) => keys.length);
  nav.innerHTML =
    '<div class="mobile spread"><strong>栏目导航</strong>' +
    actionBtn('closeNav', '', 'close', '', 'icon') +
    '</div>' +
    active
      .map(
        ([name, groups]) =>
          (name ? '<div class="navgroup">' + name + '</div>' : '') +
          groups
            .map((k) => {
              const count = {
                saved: Object.keys(prefs.saved).length,
                following: Object.keys(prefs.follow).length,
                hidden: Object.keys(prefs.hidden).length,
              }[k];
              return (
                '<a class="navbtn ' +
                (page === k && !query.value ? 'on' : '') +
                '" href="#' +
                k +
                '">' +
                icon(glyphs[k], 17) +
                esc(labels[k]) +
                (count ? '<span class="badge">' + count + '</span>' : '') +
                '</a>'
              );
            })
            .join(''),
      )
      .join('') +
    '<a class="navbtn" href="rankings.html">' +
    icon('bars') +
    '原始榜单' +
    icon('out', 14) +
    '</a>';
}
function hero(x) {
  if (!x) return '';
  const s = x.series || [],
    stat = x.stats?.[x.window],
    delta = stat ? plus(stat.delta) : '';
  const label = x.unit === 'Star' ? 'Star' : '名';
  return (
    '<button class="hero" data-action="detail" data-id="' +
    esc(x.id) +
    '">' +
    backdrop() +
    '<span class="line">' +
    icon('trend', 18) +
    '增长聚焦　/　' +
    x.window +
    ' 日追踪</span><span class="corner">' +
    icon('out', 20) +
    '</span>' +
    '<h2>' +
    esc(x.title) +
    '</h2><p>' +
    esc(x.analysis?.summary || x.note || x.guide || x.summary || x.proof) +
    '</p>' +
    '<div class="hero-num"><b>' +
    esc(delta) +
    '</b><span>' +
    label +
    ' · ' +
    stat.up +
    ' 天上升</span></div>' +
    '<div class="figure">' +
    graph(x, true) +
    '<div class="graphdates"><span>' +
    s[0][0].slice(5) +
    '</span><span>' +
    s.at(-1)[0].slice(5) +
    '</span></div></div></button>'
  );
}
function controls(x) {
  return (
    '<div class="tools">' +
    toggleBtn('follow', x, 'bell', prefs.follow[x.key] ? '取消关注' : '关注变化', prefs.follow[x.key]) +
    toggleBtn('saved', x, 'bookmark', prefs.saved[x.key] ? '取消收藏' : '收藏', prefs.saved[x.key]) +
    toggleBtn('hidden', x, 'hide', prefs.hidden[x.key] ? '恢复显示' : '忽略', prefs.hidden[x.key]) +
    '</div>'
  );
}
function row(x) {
  const text =
    x.analysis?.summary ||
    x.note ||
    ((db.picks.includes(x.id) || x.unit) && x.guide) ||
    x.summary ||
    x.guide ||
    x.next;
  const prev = prefs.follow[x.key];
  const change = prev && prev.asOf !== db.day && prev.proof !== x.proof && prev.group === x.group;
  const old = x.asOf && x.asOf !== db.day;
  const proof = x.proof || x.date || x.tags.join(' · ') || '查看来源';
  return (
    '<article class="result"><div class="cardtop"><div class="meta">' +
    pill(x.group) +
    '<span>' +
    esc(x.source) +
    '</span>' +
    (x.cc || !x.date || x.unit ? '' : '<span>' + esc(x.date) + '</span>') +
    (old ? '<span>存档 · ' + esc(x.asOf) + '</span>' : change ? '<span class="gain">有变化</span>' : '') +
    '</div>' +
    controls(x) +
    '</div>' +
    '<button data-action="detail" data-id="' +
    esc(x.id) +
    '" class="tap"><h3>' +
    esc(x.title) +
    '</h3><p>' +
    esc(text) +
    '</p></button>' +
    (change ? '<p class="small">关注时 · ' + esc(prev.proof) + '</p>' : '') +
    '<div class="rowfoot"><span class="proof">' +
    esc(proof) +
    '</span>' +
    (x.series?.length > 1 ? '<span class="spark">' + graph(x) + '</span>' : '') +
    '<a class="link" target="_blank" rel="noopener noreferrer" href="' +
    safe(x.url) +
    '">原文 ' +
    icon('out', 14) +
    '</a></div></article>'
  );
}
function followup() {
  const f = db.followup,
    gain = prefs.gain;
  if (!f.regions || !f.values?.[gain]) return '';
  const { counts, apps } = f.values[gain],
    total = counts.reduce((a, b) => a + b, 0);
  const colors = ['#228863', '#9bada7', '#dc8558'];
  return (
    '<section class="box"><div class="barhead"><h3 class="line">' +
    icon('bars', 16) +
    '冲榜 7 天后</h3><span>Google Play</span></div>' +
    '<p>' +
    f.from.slice(5) +
    ' 单日上升至少以下名次</p><div class="picker">' +
    [5, 10, 20, 30]
      .map(
        (n) =>
          '<button aria-pressed="' +
          (gain === n) +
          '" data-action="gain" data-id="' +
          n +
          '" class="' +
          (gain === n ? 'on' : '') +
          '">' +
          n +
          ' 名</button>',
      )
      .join('') +
    '</div>' +
    (total
      ? '<div class="segments" aria-hidden="true">' +
        counts.map((c, i) => '<span style="flex:' + c + ';background:' + colors[i] + '"></span>').join('') +
        '</div>' +
        counts
          .map(
            (c, i) =>
              '<div class="metric"><span class="dot" style="background:' +
              colors[i] +
              '"></span>' +
              ['持平或上升', '回落仍在榜', '跌出前 100'][i] +
              '<i>' +
              c +
              ' 条</i><b>' +
              ((c * 100) / total).toFixed(1) +
              '%</b></div>',
          )
          .join('')
      : '<p>该门槛暂无样本</p>') +
    '<hr class="rule"><small>' +
    f.regions +
    ' 区 · ' +
    apps +
    ' 款应用 · ' +
    total +
    ' 条地区记录</small><p>仅计三次快照齐全的地区。同一应用在不同地区单独计算。</p></section>'
  );
}
function sidebar() {
  return (
    '<aside class="side"><div id="followup">' +
    followup() +
    '</div>' +
    (db.themes.length
      ? '<section class="box"><div class="barhead"><h3 class="line">' +
        icon('message', 16) +
        '需求主题</h3><span>条目数</span></div>' +
        db.themes
          .slice(0, 5)
          .map(
            (t, i) =>
              '<button class="topic" data-action="topic" data-id="' +
              esc(t.tag) +
              '"><span>0' +
              (i + 1) +
              '</span>' +
              esc(t.tag) +
              '<b>' +
              t.count +
              '</b>' +
              icon('out', 14) +
              '</button>',
          )
          .join('') +
        '<p>来自社区提问和低分上升的应用，一条记录可属于多个主题。</p></section>'
      : '') +
    '<section class="box"><h3>订阅每日情报</h3><p>选择感兴趣的栏目，在 RSS 阅读器中接收更新。</p><hr class="rule">' +
    actionBtn('settings', '偏好与订阅', 'rss', '', 'link') +
    '</section>' +
    '<section class="box"><h3>本期数据</h3><p>' +
    db.markets.apple?.length +
    ' 个 iOS 地区 · ' +
    (db.markets.google?.length || 0) +
    ' 个 Android 地区<br>' +
    (db.aiCount + db.translated) +
    ' 条 AI 摘要或中文导读 · ' +
    db.items.length +
    ' 条栏目记录</p>' +
    (db.distribution?.channel === 'stable'
      ? '<p><a class="link" target="_blank" rel="noopener" href="https://github.com/W-M-R/rankings-hub/releases/tag/' +
        esc(db.distribution.tag) +
        '">稳定版 ' +
        esc(db.distribution.tag) +
        '</a></p>'
      : '') +
    '<hr class="rule"><a href="#sources" class="link">来源与方法 ' +
    icon('right', 15) +
    '</a></section></aside>'
  );
}
const words = () =>
  prefs.terms
    .toLowerCase()
    .split(/[，,\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
function textOf(x) {
  return [
    x.title,
    x.source,
    x.summary,
    x.note,
    x.guide,
    x.analysis?.summary,
    x.proof,
    x.genre,
    x.cc,
    x.cc && regionLabel(x.cc),
    x.language,
    labels[x.group],
    ...x.tags,
  ]
    .join(' ')
    .toLowerCase();
}
function interest(x) {
  const group = prefs.groups.includes(x.group) ? 30 : 0;
  const term = words().some((word) => textOf(x).includes(word)) ? 60 : 0;
  const similar = Object.values(prefs.saved).filter((y) => x.tags.some((t) => y.tags.includes(t))).length;
  return group + term + Math.min(similar, 4) * 2 + (prefs.follow[x.key] ? 25 : 0);
}
function curated() {
  const base = db.picks.map((id) => byId.get(id)).filter(Boolean);
  const picks = new Set(db.picks);
  const score = (x) => interest(x) + (picks.has(x.id) ? 8 : 0);
  const ranked = [...base, ...items.filter((x) => !picks.has(x.id))]
    .filter(visible)
    .sort((a, b) => score(b) - score(a));
  const groups = new Set();
  const list = [];
  for (const x of unique(ranked)) {
    if (groups.has(x.group)) continue;
    list.push(x);
    groups.add(x.group);
  }
  return list;
}
function markList(key) {
  return Object.values(prefs[key])
    .reverse()
    .map((x) => byId.get(x.id) || items.find((y) => y.key === x.key) || x);
}
function rows() {
  const s = query.value.trim().toLowerCase();
  if (s)
    return unique(
      items.filter(
        (x) =>
          visible(x) &&
          (!scope || ['gap', 'pain'].includes(x.group)) &&
          s.split(/\s+/).every((w) => textOf(x).includes(w)),
      ),
    );
  if (page === 'daily') return curated();
  if (['saved', 'following', 'hidden'].includes(page))
    return markList(page === 'following' ? 'follow' : page).filter((x) => page === 'hidden' || visible(x));
  let r = items.filter((x) => x.group === page && visible(x));
  if (page === 'steady') r = r.filter((x) => x.window === period);
  if (page === 'pain')
    r.sort((a, b) => Number(b.explicit) - Number(a.explicit) || Number(b.votes || 0) - Number(a.votes || 0));
  return r;
}
function filters(list) {
  const select = (k, def, arr, v) =>
    '<select aria-label="' +
    def +
    '" data-filter="' +
    k +
    '"><option value="">' +
    def +
    '</option>' +
    [...new Set(arr.filter(Boolean))]
      .sort()
      .map(
        (t) =>
          '<option value="' +
          esc(t) +
          '" ' +
          (v === t ? 'selected' : '') +
          '>' +
          esc(k === 'region' ? regionLabel(t) : t) +
          '</option>',
      )
      .join('') +
    '</select>';
  const t =
    page === 'steady' && !query.value
      ? [3, 7, 14]
          .map(
            (n) =>
              '<button class="chip ' +
              (n === period ? 'on' : '') +
              '" data-action="period" data-id="' +
              n +
              '">' +
              n +
              ' 天</button>',
          )
          .join('')
      : '';
  const relevant = !query.value && ['steady', 'geo', 'paid', 'gap'].includes(page);
  return (
    '<div class="filters">' +
    t +
    (relevant
      ? select(
          'region',
          '全部地区',
          list.map((x) => x.cc?.toUpperCase()),
          region,
        )
      : '') +
    (new Set(list.map((x) => x.source)).size > 1
      ? select(
          'source',
          '全部来源',
          list.map((x) => x.source),
          source,
        )
      : '') +
    (list.some((x) => x.tags.length)
      ? select(
          'kind',
          '全部主题',
          list.flatMap((x) => x.tags),
          kind,
        )
      : '') +
    '</div>'
  );
}
function header(title, desc, action = '') {
  return '<div class="head"><div><h1>' + esc(title) + '</h1><p>' + esc(desc) + '</p></div>' + action + '</div>';
}
function render() {
  drawNav();
  const searching = query.value.trim() !== '',
    current = searching ? 'search' : page;
  const [y, m, d] = days();
  const list = rows();
  const personal =
    prefs.groups.length ||
    words().length ||
    Object.keys(prefs.saved).length ||
    Object.keys(prefs.follow).length;
  let content = '';
  if (current === 'daily') {
    const canLead = (x) => x.group === 'steady' && x.series?.length > 2 && x.stats?.[x.window] && visible(x);
    const lead = list.find(canLead) || items.find(canLead);
    content =
      header(
        '今日情报',
        y +
          ' 年 ' +
          m +
          ' 月 ' +
          d +
          ' 日　·　' +
          (personal ? '根据关注和偏好精选' : '从 ' + Object.keys(db.labels).length + ' 个栏目中精选'),
        '<span class="date"><i class="dot"></i>' + db.version.slice(11, 16) + ' UTC 更新</span>',
      ) +
      '<div class="columns"><div>' +
      hero(lead) +
      '<div class="barhead"><h2>今日精选</h2>' +
      actionBtn('settings', '调整偏好', 'sliders', '', 'link') +
      '</div>' +
      '<div class="feed">' +
      (list
        .filter((x) => x.id !== lead?.id)
        .map(row)
        .join('') || '<div class="empty">没有可显示的精选</div>') +
      '</div></div>' +
      sidebar() +
      '</div>';
  } else if (current === 'sources') {
    content =
      header(labels[page], captions[page]) +
      '<div class="box"><h3>计算口径</h3><p class="bodytext">涨星和名次变化按 UTC 日期对齐。iOS 取综合榜与所采分类榜中的最好名次，Android 取免费榜。低星评论仅聚合前 50 条近期样本中的一至二星反馈。多个关键词可同时命中，不代表全量评价。付费榜显示商店标价，不推算销量和营收。项目链接仅作索引，使用前请核对许可和来源。</p><hr class="rule"><div class="tags">' +
      ext('https://github.com/W-M-R/rankings-hub/blob/main/GUIDE.md', '查看说明') +
      ext(new URL('data/health.json', location.href).href, '基础采集状态') +
      ext(new URL('data/radar/brief.json', location.href).href, '情报 JSON') +
      '</div><h3 style="margin-top:20px">更多查找入口</h3><p>以下站点仅提供直达链接，不计入自动采集。</p><div class="tags">' +
      db.directory.map(([label, url]) => ext(url, label)).join('') +
      '</div><hr class="rule"><h3>自动采集</h3><div class="status-list">' +
      db.sources
        .map(
          (x) =>
            '<div class="detailrow"><span>' +
            esc(x.source) +
            '</span><span class="' +
            (x.error ? 'loss' : 'gain') +
            '">' +
            esc(x.error || x.count + (x.requested ? ' / ' + x.requested : '')) +
            '</span></div>',
        )
        .join('') +
      '</div></div>';
  } else if (current === 'archive') {
    content =
      header(labels[page], captions[page]) +
      [{ day: db.day, items: db.picks.map((id) => byId.get(id)) }, ...db.archive]
        .map(
          (a) =>
            '<section class="box archive"><h3>' +
            esc(a.day) +
            '</h3>' +
            a.items
              .filter(visible)
              .map(
                (x) =>
                  '<a class="detailrow" target="_blank" rel="noopener noreferrer" href="' +
                  safe(x.url) +
                  '"><span>' +
                  esc((db.allLabels[x.group] || '其他') + '　' + x.title) +
                  '</span>' +
                  icon('out', 15) +
                  '</a>',
              )
              .join('') +
            '</section>',
        )
        .join('');
  } else {
    const result = list.filter(
      (x) =>
        (!source || x.source === source) &&
        (!region || x.cc?.toUpperCase() === region) &&
        (!kind || x.tags.includes(kind)),
    );
    if (offset >= result.length) offset = 0;
    const title = searching ? (scope ? '需求主题' : '搜索结果') : labels[page];
    const cmd = searching
      ? actionBtn('reset', '清除', 'close')
      : db.labels[page]
        ? actionBtn('subscribe', '订阅', 'rss', page)
        : '';
    content =
      header(
        title,
        searching ? '“' + query.value.trim() + '”' : captions[page] || '查看本期收录的条目。',
        cmd,
      ) +
      filters(list) +
      (result.length
        ? '<div class="barhead"><h2>' +
          result.length +
          ' 条' +
          (searching ? '结果' : '记录') +
          '</h2><span>第 ' +
          (1 + offset / pageSize) +
          ' / ' +
          Math.ceil(result.length / pageSize) +
          ' 页</span></div><div class="feed">' +
          result
            .slice(offset, offset + pageSize)
            .map(row)
            .join('') +
          '</div>'
        : '<div class="empty"><h3>暂无匹配记录</h3><p>' +
          (page === 'saved' && !searching
            ? '点击卡片上的书签即可收藏。'
            : page === 'following' && !searching
              ? '点击铃铛，记录你想继续追踪的项目。'
              : '试试其他栏目或筛选条件。') +
          '</p>' +
          actionBtn('reset', '回到今日', 'home') +
          '</div>') +
      (result.length > pageSize
        ? '<div class="foot"><button class="button" data-action="prev" ' +
          (offset ? '' : 'disabled') +
          '>上一页</button><span class="small">' +
          (offset + 1) +
          ' – ' +
          Math.min(offset + pageSize, result.length) +
          ' / ' +
          result.length +
          '</span><button class="button" data-action="next" ' +
          (offset + pageSize >= result.length ? 'disabled' : '') +
          '>下一页</button></div>'
        : '');
  }
  main.innerHTML = (!cached ? '<p class="notice">浏览器存储不可用，偏好仅在本页有效。</p>' : '') + content;
  document.title = (searching ? '搜索' : labels[page]) + ' · Rankings Hub';
}
function openPanel(title, body) {
  dialog.innerHTML =
    '<div class="dtop line spread"><h2 id="dialog-title">' +
    esc(title) +
    '</h2>' +
    actionBtn('close', '', 'close', '', 'icon') +
    '</div><div class="dwrap">' +
    body +
    '</div>';
  dialog.querySelector('[data-action=close]').setAttribute('aria-label', '关闭');
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
function detail(id) {
  const x = itemFor(id);
  if (!x) return;
  const history = x.series || [],
    r = x.reviews;
  const links = (x.links || []).filter((l) => l[1] !== x.url);
  const same = (x.related || []).map((i) => byId.get(i)).filter((y) => y && visible(y));
  const other = x.semantic ? '语义相关' : x.tags.length ? '同主题线索' : '';
  const a = x.analysis;
  const subset =
    history.length > 1
      ? '<section class="panelbox"><div class="line spread"><h4>' +
        esc(x.unit) +
        ' 走势</h4><small>' +
        history[0][0] +
        ' → ' +
        history.at(-1)[0] +
        '</small></div><div class="plot">' +
        graph(x, true) +
        '</div><div class="stats">' +
        [1, 3, 7, 14]
          .map(
            (n) =>
              '<div><small>' +
              n +
              ' 天净变化</small><b>' +
              (x.stats?.[n] ? plus(x.stats[n].delta) : '—') +
              '</b></div>',
          )
          .join('') +
        '</div><p class="small">正数表示改善，缺少起止快照时留空。' +
        (x.unit === '名次' ? '名次数值越小越好。' : '') +
        '</p><details><summary class="link">每日记录</summary>' +
        history
          .slice()
          .reverse()
          .map(
            ([d, v, c]) =>
              '<div class="detailrow"><span>' +
              d +
              '</span><span>' +
              number(v) +
              ' ' +
              esc(x.unit) +
              (c != null ? ' · ' + number(c) + ' 条评分' : '') +
              '</span></div>',
          )
          .join('') +
        '</details></section>'
      : '';
  openPanel(
    '项目详情',
    '<div class="line spread">' +
      pill(x.group) +
      controls(x) +
      '</div><h2>' +
      esc(x.title) +
      '</h2><div class="meta">' +
      esc([x.source, x.proof].filter(Boolean).join(' · ')) +
      '</div>' +
      (x.guide || x.note || a
        ? '<section class="panelbox"><h4>' +
          (a ? 'AI 导读 · 请核对原文' : x.note ? '中文导读' : '数据解读') +
          '</h4><p>' +
          esc(a?.summary || x.note || x.guide) +
          '</p></section>'
        : '') +
      '<p class="bodytext" style="margin-top:14px">' +
      esc(x.summary) +
      '</p>' +
      '<p class="small">' +
      esc(
        [x.date, x.language, x.license && '许可 ' + x.license, x.pushed && '最近推送 ' + x.pushed]
          .filter(Boolean)
          .join(' · '),
      ) +
      '</p>' +
      '<div class="tags">' +
      ext(x.url, '原始来源') +
      links.map((l) => ext(l[1], l[0])).join('') +
      '</div>' +
      subset +
      (r
        ? '<section class="panelbox"><h4>低星评论样本</h4><p>近 ' +
          r.total +
          ' 条评价中，' +
          r.low +
          ' 条为一至二星</p>' +
          r.groups
            .map((g) => '<div class="metric"><span>' + esc(g.name) + '</span><b>' + g.count + ' 条</b></div>')
            .join('') +
          '<p class="small">关键词匹配，类别可重叠。未匹配的评论不归类。</p></section>'
        : x.group === 'gap'
          ? '<p class="notice">本期没有该应用的评论样本，仅观察到排名和评分。</p>'
          : '') +
      (x.markets
        ? '<h3>在榜地区</h3><p>' +
          esc(x.markets.map(regionLabel).join('、')) +
          '</p><small>仅统计当日已采集的地区与榜单。</small>'
        : '') +
      '<h3>下一步验证' +
      (a ? ' · AI 建议' : '') +
      '</h3><p class="bodytext">' +
      esc(a?.next || x.next) +
      '</p><h3>原型思路</h3><p class="bodytext">' +
      esc(a?.plan || x.plan) +
      '</p><div class="tags">' +
      actionBtn('brief', '复制调研提纲', 'copy', id) +
      actionBtn('share', '复制链接', 'out', id) +
      '</div>' +
      (other && same.length
        ? '<h3>' +
          other +
          '</h3><small>' +
          esc(x.tags.join(' · ')) +
          (x.semantic ? '　按多语言语义相似度关联' : '　按关键词关联') +
          '</small>' +
          same
            .map(
              (y) =>
                '<button class="detailrow" data-action="detail" data-id="' +
                esc(y.id) +
                '"><span>' +
                esc(y.title) +
                '</span><small>' +
                esc(labels[y.group]) +
                '</small></button>',
            )
            .join('')
        : '') +
      '<p class="small" id="feedback" role="status"></p>',
  );
}
function promptFor(x) {
  const compare = (x.related || [])
    .map((i) => byId.get(i))
    .filter((y) => y && visible(y))
    .map((y) => y.title + ' ' + y.url);
  return [
    '请调研「' + x.title + '」，区分一手证据、作者自述和待验证的假设。',
    '观察日期 ' + (x.asOf || db.day),
    x.url,
    x.proof,
    x.summary,
    ...x.links.map((l) => l.join(' ')),
    ...compare,
    '优先验证：' + (x.analysis?.next || x.next),
    '原型建议：' + (x.analysis?.plan || x.plan),
    '请列出目标用户、三种替代方案、差评中的共性问题、标价和付费路径，给出一个周末能完成的验证计划。缺少证据的项目请标明未知，不要推算收入。',
  ].join('\n');
}
function subscription(g = 'feed') {
  const options = { feed: '每日精选', ...db.labels };
  return (
    '<div class="panelbox"><h4>RSS 订阅</h4><select aria-label="订阅频道" id="channel" class="input">' +
    Object.entries(options)
      .map(([k, v]) => '<option value="' + k + '" ' + (g === k ? 'selected' : '') + '>' + esc(v) + '</option>')
      .join('') +
    '</select><input aria-label="订阅地址" readonly class="input" id="feedUrl" value="' +
    esc(new URL('data/radar/' + g + '.xml', location.href).href) +
    '"><div class="tags">' +
    actionBtn('copy', '复制订阅地址', 'copy') +
    '<a target="_blank" rel="noopener" class="link" id="openFeed" href="data/radar/' +
    g +
    '.xml">查看 RSS ' +
    icon('out', 14) +
    '</a></div><p id="feedback" role="status" class="small"></p><p class="small">每次成功更新后发布。公开 RSS 按栏目订阅，不包含浏览器中的个人偏好。</p></div>'
  );
}
function settings() {
  openPanel(
    '偏好与订阅',
    '<h4>优先展示</h4><p class="bodytext">选中的栏目、收藏项目的相关主题和关注更新会排在前面。</p><div class="tags">' +
      Object.entries(db.labels)
        .map(
          ([k, v]) =>
            '<button class="chip ' +
            (prefs.groups.includes(k) ? 'on' : '') +
            '" data-action="pref" aria-pressed="' +
            prefs.groups.includes(k) +
            '" data-id="' +
            k +
            '">' +
            esc(v) +
            '</button>',
        )
        .join('') +
      '</div><h3><label for="keywords">关注关键词</label></h3><input class="input" id="keywords" maxlength="220" value="' +
      esc(prefs.terms) +
      '" placeholder="例如：Mac，语音转写，MCP"><p class="small">用逗号分隔，关注和收藏仅保存在此浏览器中。</p><div class="tags">' +
      actionBtn('savePrefs', '保存偏好', 'check', '', 'button solid') +
      actionBtn('clearPrefs', '重置偏好', 'clock') +
      '</div>' +
      '<div class="panelbox"><h4>换域名或设备</h4>' +
      '<p class="small">导出已保存的收藏、关注、隐藏列表和偏好。在另一台设备或新站导入即可合并。文件只在本机处理，请妥善保管。</p>' +
      '<div class="tags">' +
      actionBtn('exportPrefs', '导出备份', 'bookmark') +
      actionBtn('importPrefs', '导入备份', '') +
      '</div><input type="file" id="prefsFile" accept="application/json,.json" hidden>' +
      '<p class="small" role="status" id="prefsStatus"></p></div>' +
      subscription(),
  );
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    const msg = $('#feedback');
    if (msg) msg.textContent = '已复制到剪贴板。';
    else toast('已复制');
  } catch {
    const area = document.createElement('textarea');
    area.className = 'input';
    area.rows = 5;
    area.value = text;
    dialog.querySelector('.dwrap').prepend(area);
    area.focus();
    area.select();
  }
}
function toggle(which, id) {
  const x = itemFor(id);
  if (!x) return;
  const bag = prefs[which],
    remove = !!bag[x.key];
  if (remove) delete bag[x.key];
  else bag[x.key] = { ...x, asOf: db.day };
  const note = {
    saved: remove ? '已取消收藏' : '已加入收藏',
    follow: remove ? '已取消关注' : '已开始追踪该项目',
    hidden: remove ? '已恢复显示' : '已忽略，可在「已忽略」恢复',
  }[which];
  save();
  render();
  if (dialog.open && which !== 'hidden' && itemFor(id)) {
    const scroll = dialog.scrollTop;
    detail(id);
    dialog.scrollTop = scroll;
    $('#feedback').textContent = note;
  } else {
    if (dialog.open) dialog.close();
    if (cached) toast(note);
  }
}
document.querySelectorAll('[data-icon]').forEach((el) => {
  el.innerHTML = icon(el.dataset.icon, el.id === 'menu' ? 22 : 17);
});
$('#menu').onclick = () => {
  nav.classList.add('open');
  $('#scrim').hidden = false;
};
$('#scrim').onclick = () => {
  nav.classList.remove('open');
  $('#scrim').hidden = true;
};
dialog.addEventListener('click', (e) => {
  if (e.target !== dialog) return;
  const r = dialog.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
});
document.addEventListener('click', (e) => {
  if (!db) return;
  const navLink = e.target.closest('a[href^="#"]');
  if (navLink && navLink.hash === location.hash) {
    e.preventDefault();
    navigate(location.hash);
    return;
  }
  const b = e.target.closest('button[data-action]');
  if (!b) return;
  const { id, action } = b.dataset;
  switch (action) {
    case 'closeNav':
      $('#scrim').click();
      return;
    case 'close':
      dialog.close();
      return;
    case 'detail':
      detail(id);
      return;
    case 'follow':
    case 'saved':
    case 'hidden':
      toggle(action, id);
      return;
    case 'gain':
      prefs.gain = Number(id);
      save();
      $('#followup').innerHTML = followup();
      return;
    case 'period':
      period = Number(id);
      reset();
      break;
    case 'topic':
      query.value = id;
      reset();
      scope = 'demand';
      break;
    case 'prev':
      offset = Math.max(0, offset - pageSize);
      break;
    case 'next':
      offset += pageSize;
      break;
    case 'settings':
      settings();
      return;
    case 'subscribe':
      openPanel('订阅栏目', subscription(id));
      return;
    case 'brief':
      copy(promptFor(itemFor(id)));
      return;
    case 'share':
      copy(new URL('#' + itemFor(id).group + '/' + id, location.href).href);
      return;
    case 'copy':
      copy($('#feedUrl').value);
      return;
    case 'pref':
      b.setAttribute('aria-pressed', String(b.classList.toggle('on')));
      return;
    case 'exportPrefs': {
      const file = new Blob([exportPrefs(prefs)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = 'rankings-hub-' + db.day + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      return;
    }
    case 'importPrefs':
      $('#prefsFile').click();
      return;
    case 'clearPrefs':
      dialog.querySelectorAll('[data-action=pref]').forEach((b) => {
        b.classList.remove('on');
        b.setAttribute('aria-pressed', 'false');
      });
      $('#keywords').value = '';
      return;
    case 'savePrefs':
      prefs.groups = Array.from(dialog.querySelectorAll('[data-action=pref].on'), (b) => b.dataset.id);
      prefs.terms = $('#keywords').value;
      save();
      dialog.close();
      if (cached) toast('偏好已保存');
      if (location.hash !== '#daily') location.hash = 'daily';
      else navigate('#daily');
      return;
    case 'reset':
      if (location.hash === '#daily') navigate('#daily');
      else location.hash = 'daily';
      return;
    default:
      return;
  }
  render();
  window.scrollTo(0, 0);
});
document.addEventListener('change', async (e) => {
  if (e.target.id === 'prefsFile') {
    const file = e.target.files[0];
    if (!file) return;
    const status = $('#prefsStatus');
    e.target.value = '';
    let next;
    try {
      if (file.size > 16 * 1024 * 1024) throw Error('size');
      next = mergePrefs(prefs, await file.text());
    } catch (error) {
      status.textContent = error.message === 'keywords'
        ? '合并的关键词超过 220 字，请先精简后重试。'
        : '无法导入，请选择本站导出的 JSON 备份。原有偏好已保留。';
      return;
    }
    if (!dialog.open || !status.isConnected) return;
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
    } catch {
      status.textContent = '浏览器无法保存备份，请检查可用空间。原有偏好已保留。';
      return;
    }
    prefs = next;
    cached = true;
    dialog.close();
    render();
    toast('备份已合并，当前共收藏 ' + Object.keys(prefs.saved).length + ' 项');
    return;
  }
  const v = e.target.value;
  if (e.target.id === 'channel') {
    const path = 'data/radar/' + v + '.xml';
    $('#feedUrl').value = new URL(path, location.href).href;
    $('#openFeed').href = path;
    $('#feedback').textContent = '';
  } else if (e.target.dataset.filter) {
    if (e.target.dataset.filter === 'source') source = v;
    if (e.target.dataset.filter === 'region') region = v;
    if (e.target.dataset.filter === 'kind') kind = v;
    offset = 0;
    render();
  }
});
document.addEventListener('keydown', (e) => {
  if (dialog.open) return;
  if (e.key === 'Escape') {
    $('#scrim').click();
    if (document.activeElement === query) {
      query.value = '';
      reset();
      if (db) render();
      query.blur();
    }
  }
  if (e.key === '/' && document.activeElement !== query) {
    e.preventDefault();
    query.focus();
  }
});
query.addEventListener('input', () => {
  reset();
  if (db) render();
  window.scrollTo(0, 0);
});
if (location.origin === 'https://w-m-r.github.io' && location.pathname.startsWith('/rankings-hub/')) {
  const note = document.createElement('div');
  note.className = 'container sync-notice';
  note.innerHTML =
    '此处保留备用快照。<a class="link" href="https://rankings-hub.starexplorer.top/">前往每日更新的新站 ↗</a>' +
    '　如有收藏，可在“偏好与订阅”导出备份，再到新站导入。';
  $('#syncNotice').before(note);
}
const syncNotice = $('#syncNotice');
const client = createClient({
  base: new URL('api/v1/', location.href),
  allowPreview: ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname),
  store: { getItem: (k) => localStorage.getItem(k), setItem: (k, v) => localStorage.setItem(k, v) },
  seed,
});
function present(result, checking = false) {
  const { source, reason, persisted } = result;
  const first = !db;
  if (db !== result.db) {
    db = result.db;
    items = db.items;
    byId = new Map(items.map((x) => [x.id, x]));
    labels = {
      ...db.labels,
      daily: '今日情报',
      saved: '我的收藏',
      following: '我的关注',
      archive: '往期日报',
      hidden: '已忽略',
      sources: '数据来源',
    };
    if (first || !Object.hasOwn(labels, page)) navigate(location.hash);
    else {
      offset = 0;
      render();
    }
  }
  document.documentElement.dataset.sync = checking ? 'checking' : source;
  const notices = [];
  if (reason === 'upgrade' || reason === 'schema') notices.push('新数据需要更新客户端，当前内容仍可阅读。');
  if (source === 'seed') notices.push('正在显示 ' + db.day + ' 的内置示例。');
  else if (source === 'partial') notices.push('部分记录有误，仅显示可用内容。');
  else if (source !== 'live')
    notices.push('正在显示 ' + db.day + (source === 'previous' ? ' 的上一期数据。' : ' 的本地缓存。'));
  if (checking) notices.push('正在检查更新…');
  if (persisted === false) notices.push('本次更新无法保存到本机。');
  if (older(appVersion, db.config.latestAppVersion))
    notices.push('新版本 ' + db.config.latestAppVersion + ' 可用。');
  $('#syncMessage').textContent = notices.join(' ');
  $('#retry').hidden = checking || source === 'live';
  syncNotice.hidden = !notices.length;
}
let busy = false,
  lastCheck = 0,
  retryTimer,
  failures = 0;
function scheduleRetry() {
  const delay = [5000, 30000, 120000][failures++] || 300000;
  retryTimer = setTimeout(() => {
    if (!document.hidden) refresh();
  }, delay);
}
async function refresh() {
  if (busy) return;
  busy = true;
  clearTimeout(retryTimer);
  lastCheck = Date.now();
  try {
    const result = navigator.onLine === false ? await client.restore() : await client.refresh();
    present(result);
    if (result.source === 'live') failures = 0;
    else if (!['schema', 'upgrade'].includes(result.reason)) scheduleRetry();
  } catch (error) {
    console.error(error);
    $('#syncMessage').textContent = '更新暂时不可用，请稍后重试。';
    syncNotice.hidden = false;
    $('#retry').hidden = false;
  } finally {
    busy = false;
  }
}
async function boot() {
  const local = await client.restore();
  if (local.source === 'cache') present(local, true);
  const timer = setTimeout(() => {
    if (!db) present(local, true);
  }, 1200);
  await refresh();
  clearTimeout(timer);
}
$('#retry').onclick = refresh;
window.addEventListener('hashchange', () => {
  if (db) navigate(location.hash);
});
window.addEventListener('online', refresh);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && (failures || Date.now() - lastCheck > 300000)) refresh();
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
boot();
