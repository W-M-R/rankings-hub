import { join } from 'node:path';
import { ROOT, today, writeJson, readJson, pool } from './lib/util.mjs';
import { getJson, getText, createLimiter } from './lib/http.mjs';
import {
  clean,
  http,
  repoOf,
  decode,
  plain,
  feed,
  field,
  dayAgo,
  unique,
  by,
  complaintGroups,
} from './lib/radar-utils.mjs';
import { spamReason } from './lib/spam.mjs';

const date = today(),
  jobs = [],
  items = [],
  entries = [];
const data = (p) => readJson(join(ROOT, 'data', p));
const json = (url) => getJson(url, { retries: 1, timeoutMs: 9000 });
const text = (url) => getText(url, { timeoutMs: 12000 });
const job = (group, source, fn, limit = 12) => jobs.push({ group, source, fn, limit });
const n = (v) => Number(v || 0).toLocaleString('en-US');
const guard = createLimiter(2),
  searchGuard = createLimiter(process.env.GITHUB_TOKEN ? 0.38 : 0.15);
const headers = process.env.GITHUB_TOKEN ? { authorization: 'Bearer ' + process.env.GITHUB_TOKEN } : {};
const github = (p) => getJson('https://api.github.com/' + p, { headers, retries: 1, timeoutMs: 8000 });
const validName = (x) => /^[\w.-]+\/[\w.-]+$/.test(x);
const topic = (group, source, term) => {
  job(group, source, async () => {
    await searchGuard();
    const q = encodeURIComponent('is:public fork:false archived:false ' + term);
    const j = await github('search/repositories?sort=stars&per_page=40&q=' + q);
    return j.items
      .filter((x) => !x.private && !spamReason(x))
      .map((r) => ({
        title: r.full_name,
        url: r.html_url,
        summary: r.description,
        date: r.created_at.slice(0, 10),
        proof: [
          n(r.stargazers_count) + ' ★',
          r.language,
          r.license?.spdx_id,
          '推送 ' + r.pushed_at.slice(0, 10),
        ]
          .filter(Boolean)
          .join(' · '),
        stars: r.stargazers_count,
        license: r.license?.spdx_id,
        pushed: r.pushed_at.slice(0, 10),
      }));
  });
};
for (const [group, source, url] of readJson(join(ROOT, 'content/feeds.json'), [])) {
  job(
    group,
    source,
    async () =>
      feed(await text(url))
        .filter((x) => !x.date || x.date >= dayAgo(date, 120))
        .map((x) => ({ ...x, proof: x.date || '公开订阅源' })),
    8,
  );
}
topic('ai', 'Agent Skills', 'topic:agent-skills pushed:>' + dayAgo(date, 10) + ' created:>' + dayAgo(date, 60));
topic('alt', '开源替代品', '"alternative to" in:description stars:>10 pushed:>' + dayAgo(date, 14));
topic('dev', 'GitHub · 工具', 'topic:developer-tools stars:>5 created:>' + dayAgo(date, 30));
topic('free', 'GitHub · 资源库', 'topic:awesome-list created:>' + dayAgo(date, 60));
job('pain', 'GitHub Issues', async () => {
  await searchGuard();
  const q = encodeURIComponent(
    'is:public is:issue is:open label:enhancement comments:>3 created:>' + dayAgo(date, 10),
  );
  const j = await github('search/issues?sort=comments&per_page=40&q=' + q);
  return j.items
    .filter((x) => x.user?.type === 'User' && !x.pull_request)
    .map((x) => ({
      title: x.title,
      url: x.html_url,
      summary: x.repository_url.split('/').slice(-2).join('/'),
      proof: x.comments + ' 条讨论 · 功能请求',
      date: x.created_at.slice(0, 10),
    }));
});
job('revival', 'GitHub Trending', async () => {
  const html = await text('https://github.com/trending?since=weekly');
  const candidates = [...html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)]
    .map(([, v]) => ({
      name: field(v, 'h2').match(/href="\/([\w.-]+\/[\w.-]+)"/)?.[1],
      gain: Number(v.match(/([\d,]+) stars? this week/i)?.[1].replaceAll(',', '')),
    }))
    .filter((x) => validName(x.name) && x.gain > 0);
  const rows = await pool(candidates, 3, async (x) => {
    const r = await github('repos/' + x.name);
    if (r.private || r.archived || !r.created_at || r.created_at.slice(0, 10) > dayAgo(date, 365)) return;
    return {
      title: r.full_name,
      summary: r.description,
      url: r.html_url,
      date: r.created_at.slice(0, 10),
      proof: '本周 +' + n(x.gain) + ' ★ · 建于 ' + r.created_at.slice(0, 10),
      stars: r.stargazers_count,
      license: r.license?.spdx_id,
      weekly: x.gain,
      links: [['GitHub 周趋势', 'https://github.com/trending?since=weekly']],
    };
  });
  return rows.filter((r) => r?.title).sort(by('weekly'));
});
job(
  'ai',
  'MCP Registry',
  async () => {
    const j = await json(
      'https://registry.modelcontextprotocol.io/v0.1/servers?limit=100&version=latest&updated_since=' +
        dayAgo(date, 7) +
        'T00:00:00Z',
    );
    return j.servers
      .map((x) => [x.server, x._meta?.['io.modelcontextprotocol.registry/official']])
      .filter(([, m]) => m?.status === 'active' && m.isLatest)
      .map(([s, m]) => ({
        title: s.title || s.name,
        url:
          http(s.repository?.url) ||
          http(s.websiteUrl) ||
          'https://registry.modelcontextprotocol.io/v0.1/servers/' +
            encodeURIComponent(s.name) +
            '/versions/latest',
        summary: s.description,
        proof: 'MCP · ' + s.version,
        date: m.updatedAt.slice(0, 10),
      }))
      .sort((a, b) => b.date.localeCompare(a.date));
  },
  18,
);
job('ai', 'Hugging Face Papers', async () =>
  (await json('https://huggingface.co/api/daily_papers?limit=30')).map((x) => ({
    title: x.paper.title || x.title,
    summary: x.paper.summary,
    url: 'https://huggingface.co/papers/' + x.paper.id,
    proof: n(x.paper.upvotes) + ' 票 · 论文',
    date: x.publishedAt?.slice(0, 10),
    links: x.paper.githubRepo ? [['实现', x.paper.githubRepo]] : [],
  })),
);
job('ai', 'OpenRouter', async () =>
  (await json('https://openrouter.ai/api/v1/models')).data.sort(by('created')).map((x) => {
    const price = ['prompt', 'completion']
      .map((k) => x.pricing?.[k])
      .map((p) => (p != null && Number(p) >= 0 ? Number((Number(p) * 1e6).toFixed(4)) : '未知'));
    return {
      title: x.name,
      summary: x.description,
      url: 'https://openrouter.ai/' + x.id,
      date: today(new Date(x.created * 1000)),
      proof: '每百万输入/输出 token · $' + price.join(' / $') + ' · 上下文 ' + n(x.context_length),
    };
  }),
);
job('free', 'Hugging Face Datasets', async () =>
  (await json('https://huggingface.co/api/datasets?sort=trendingScore&limit=20')).map((x) => ({
    title: x.id,
    url: 'https://huggingface.co/datasets/' + x.id,
    summary: x.description,
    proof: n(x.downloads) + ' 次下载 · ' + n(x.likes) + ' 赞',
    date: x.lastModified?.slice(0, 10),
  })),
);
job('dev', 'npm', async () =>
  (await json('https://registry.npmjs.org/-/v1/search?text=keywords%3Acli&size=50')).objects
    .sort((a, b) => b.package.date.localeCompare(a.package.date))
    .map(({ package: p, downloads: d }) => ({
      title: p.name + ' · ' + p.version,
      url: p.links.npm,
      summary: p.description,
      proof: n(d.weekly) + ' 周下载',
      date: p.date.slice(0, 10),
      links: [['代码', p.links.repository]],
    })),
);
job('dev', 'Open VSX', async () =>
  (await json('https://open-vsx.org/api/-/search?size=40&sortBy=timestamp&sortOrder=desc')).extensions
    .filter((x) => !x.deprecated && x.downloadCount >= 30)
    .map((x) => ({
      title: x.displayName || x.name,
      url: 'https://open-vsx.org/extension/' + x.namespace + '/' + x.name,
      summary: x.description,
      proof: '编辑器扩展 · ' + n(x.downloadCount) + ' 下载',
      date: x.timestamp.slice(0, 10),
    })),
);
job('dev', 'Homebrew', async () =>
  (await json('https://formulae.brew.sh/api/analytics/install-on-request/30d.json')).items
    .filter((x) => /^[a-z\d@.+_-]+$/i.test(x.formula))
    .map((x) => ({
      title: x.formula,
      url: 'https://formulae.brew.sh/formula/' + x.formula,
      proof: '30 天主动安装 ' + x.count,
    })),
);
for (const [group, source, query] of [
  ['pain', 'Ask HN', 'tags=ask_hn'],
  ['money', 'HN · 收入自述', 'tags=story&query=MRR'],
  ['money', 'HN · 独立经营', 'tags=story&query=indie%20hacker'],
]) {
  job(group, source, async () => {
    const endpoint = source === 'HN · 收入自述' ? 'search' : 'search_by_date';
    const j = await json('https://hn.algolia.com/api/v1/' + endpoint + '?' + query + '&hitsPerPage=100');
    return j.hits
      .filter(
        (x) =>
          x.title && (group !== 'pain' || /\?|looking for|need|wish|alternative|how do|what do/i.test(x.title)),
      )
      .filter((x) => group !== 'money' || /\bmrr\b|\$\d|profit|revenue|bootstrapp|income|paying/i.test(x.title))
      .map((x) => ({
        title: x.title.replace(/^Ask HN: /, ''),
        url: 'https://news.ycombinator.com/item?id=' + x.objectID,
        summary: plain(x.story_text || ''),
        proof: x.num_comments + ' 条评论' + (group === 'money' ? ' · 作者自述，未核验' : ''),
        date: x.created_at.slice(0, 10),
        votes: x.num_comments,
        links: [['原文', x.url]],
      }))
      .sort(by('votes'));
  });
}
for (const [key, group] of [
  ['qna', 'pain'],
  ['create', 'new'],
  ['ideas', 'pain'],
]) {
  job(group, 'V2EX · ' + key, async () =>
    (await json('https://www.v2ex.com/api/topics/show.json?node_name=' + key))
      .map((x) => ({
        title: x.title,
        url: 'https://www.v2ex.com/t/' + x.id,
        summary: plain(x.content || ''),
        proof: x.replies + ' 条回复',
        date: today(new Date(x.created * 1000)),
        votes: x.replies,
      }))
      .sort(by('votes')),
  );
}
for (const cc of ['US', 'JP', 'TW']) {
  job(
    'trends',
    'Google Trends · ' + cc,
    async () =>
      [
        ...(await text('https://trends.google.com/trending/rss?geo=' + cc)).matchAll(
          /<item>([\s\S]*?)<\/item>/g,
        ),
      ].map(([, v]) => {
        const title = plain(field(v, 'title'));
        return {
          title,
          summary: plain(field(v, 'ht:news_item_title')),
          url: 'https://trends.google.com/trends/explore?geo=' + cc + '&q=' + encodeURIComponent(title),
          proof: cc + ' · 搜索量约 ' + plain(field(v, 'ht:approx_traffic')),
          date: today(new Date(field(v, 'pubDate'))),
          links: [['报道', decode(field(v, 'ht:news_item_url'))]],
        };
      }),
    8,
  );
}
for (const lang of ['en', 'zh']) {
  const day = dayAgo(date, 2);
  job(
    'trends',
    'Wikipedia · ' + lang,
    async () =>
      (
        await json(
          'https://wikimedia.org/api/rest_v1/metrics/pageviews/top/' +
            lang +
            '.wikipedia/all-access/' +
            day.replaceAll('-', '/'),
        )
      ).items[0].articles
        .filter((x) => !/:|Main_Page|首页|首頁/.test(x.article))
        .map((x) => ({
          title: x.article.replaceAll('_', ' '),
          url: 'https://' + lang + '.wikipedia.org/wiki/' + encodeURIComponent(x.article),
          proof: n(x.views) + ' 次浏览',
          date: day,
        })),
    8,
  );
}
for (const cc of ['us', 'cn', 'jp']) {
  job(
    'paid',
    'App Store · ' + cc.toUpperCase(),
    async () => {
      await guard();
      const j = await json('https://itunes.apple.com/' + cc + '/rss/toppaidapplications/limit=100/json');
      const list = j.feed.entry
        .map((e, i) => [e.id?.attributes?.['im:id'], i + 1])
        .filter(([id]) => /^\d+$/.test(id));
      await guard();
      const r = await json(
        'https://itunes.apple.com/lookup?id=' +
          list.map((x) => x[0]).join(',') +
          '&country=' +
          cc +
          '&entity=software',
      );
      const ranks = new Map(list);
      return r.results
        .filter(
          (x) => x.price > 0 && x.userRatingCount > 0 && x.userRatingCount < 5000 && x.averageUserRating >= 4,
        )
        .map((x) => ({
          title: x.trackName,
          url: x.trackViewUrl,
          summary: x.description,
          cc,
          genre: x.primaryGenreName,
          date: x.releaseDate.slice(0, 10),
          price: x.formattedPrice,
          rank: ranks.get(String(x.trackId)),
          proof:
            '付费榜 #' +
            ranks.get(String(x.trackId)) +
            ' · ' +
            x.formattedPrice +
            ' · ' +
            x.averageUserRating.toFixed(1) +
            ' ★ · ' +
            x.userRatingCount +
            ' 评分',
        }))
        .sort((a, b) => a.rank - b.rank);
    },
    16,
  );
}
const results = await pool(jobs, 5, async ({ group, source, fn, limit }) => {
  const rows = unique(
    (await fn()).filter((x) => x?.title && http(x.url)),
    (x) => x.url,
  ).slice(0, limit);
  return rows.map((x) => ({
    ...x,
    source,
    group,
    title: clean(x.title, 115),
    url: http(x.url),
    summary: clean(x.summary),
    proof: clean(x.proof, 125),
    links: (x.links || []).filter((l) => http(l[1])).map(([k, v]) => [k, http(v)]),
  }));
});
for (const [i, v] of results.entries()) {
  const { source, group } = jobs[i];
  entries.push({
    source,
    group,
    count: v.length || 0,
    error: v.__error ? '采集失败' : !v.length ? '无匹配条目' : undefined,
  });
  if (Array.isArray(v)) items.push(...v);
}
// Only publish aggregate complaint labels, never account information or review text.
const candidates = ['cn', 'us', 'jp', 'gb', 'de', 'ca', 'au', 'tw', 'hk', 'kr', 'fr', 'sg'].flatMap((cc) => {
  const d = data('rising/apple/' + cc + '.json');
  return unique([...(d?.risingNow || []), ...(d?.justLaunched || [])], (x) => x.id)
    .filter(
      (x) => /^\d+$/.test(x.id) && x.ratingCount >= 15 && x.rating > 0 && x.rating < 3.9 && x.rankDelta > 0,
    )
    .sort(by('rankDelta'))
    .slice(0, 2)
    .map((x) => ({ cc, id: x.id }));
});
const reviews = {};
await pool(candidates, 3, async ({ cc, id }) => {
  await guard();
  const j = await json(
    'https://itunes.apple.com/' + cc + '/rss/customerreviews/id=' + id + '/sortBy=mostRecent/json',
  );
  const rows = (j.feed.entry || [])
    .map((x) => ({ stars: Number(x['im:rating']?.label), text: x.title?.label + ' ' + x.content?.label }))
    .filter((r) => r.stars);
  if (rows.length) reviews[cc + ':' + id] = complaintGroups(rows);
});
entries.push({
  source: 'App Store · 评论样本',
  group: 'gap',
  count: Object.keys(reviews).length,
  requested: candidates.length,
});
// Verify repository references using public metadata. Do not count multiple GitHub lists as distinct communities.
const referents = [
  ...(data('indie/showhn.json')?.items || []),
  ...(data('indie/lobsters.json')?.items || []),
  ...items.filter(
    (x) => x.source === 'MCP Registry' || x.source === 'npm' || x.source === 'Hugging Face Papers',
  ),
];
const referenced = unique(
  referents
    .flatMap((x) => [x.link, x.url, ...(x.links || []).map((l) => l[1])])
    .map(repoOf)
    .filter(Boolean),
  (x) => x,
).slice(0, 32);
const metadata = (
  await pool(referenced, 3, async (name) => {
    const r = await github('repos/' + name);
    if (r.private || r.archived || !r.full_name || r.size === 0) return;
    return {
      title: r.full_name,
      url: r.html_url,
      stars: r.stargazers_count,
      date: r.created_at.slice(0, 10),
      pushed: r.pushed_at.slice(0, 10),
      license: r.license?.spdx_id,
      summary: clean(r.description),
      ref: name,
    };
  })
).filter((x) => x?.title);
entries.push({
  source: 'GitHub · 项目核对',
  group: 'cross',
  count: metadata.length,
  requested: referenced.length,
});
writeJson(join(ROOT, 'raw/signals.json'), { date, entries, items, reviews, metadata });
console.log(
  'Signals:',
  items.length,
  'items,',
  entries.filter((r) => r.count).length,
  'sources,',
  Object.keys(reviews).length,
  'review samples',
);
console.log(entries.filter((x) => x.error));
