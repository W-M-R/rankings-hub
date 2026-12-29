import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, readJson } from './lib/util.mjs';

export function dailyMessage(
  data,
  { RADAR_GROUPS = '', RADAR_KEYWORDS = '', SITE_BASE = 'https://w-m-r.github.io/rankings-hub' } = {},
) {
  const groups = RADAR_GROUPS.split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  const terms = RADAR_KEYWORDS.toLowerCase()
    .split(/[,，]/)
    .map((v) => v.trim())
    .filter(Boolean);
  const allowed = (x) =>
    (!groups.length || groups.includes(x.group)) &&
    (!terms.length ||
      terms.some((w) => [x.title, x.note, x.summary, x.source, ...x.tags].join(' ').toLowerCase().includes(w)));
  const picks = data.picks.map((id) => data.items.find((r) => r.id === id)).filter(Boolean);
  const used = new Set(),
    lines = [];
  for (const x of [...picks, ...data.items]) {
    if (used.has(x.key) || !allowed(x)) continue;
    used.add(x.key);
    const title = x.title.replace(/[<>@*\[\]`]/g, ' ').slice(0, 62);
    lines.push('【' + data.labels[x.group] + '】' + title + '\n' + SITE_BASE + '/#' + x.group + '/' + x.id);
    if (lines.length === 8) break;
  }
  return lines.length ? 'Rankings Hub · ' + data.day + '\n\n' + lines.join('\n\n') : '';
}
export async function sendDigest(data, env, request = fetch) {
  const url = env.RADAR_WEBHOOK;
  if (!url) return '未配置推送地址，已跳过';
  if (new URL(url).protocol !== 'https:') throw Error('Webhook requires HTTPS');
  const text = dailyMessage(data, env);
  if (!text) return '没有匹配条目';
  const payload =
    env.RADAR_CHANNEL === 'feishu'
      ? { msg_type: 'text', content: { text } }
      : env.RADAR_CHANNEL === 'discord'
        ? { content: text, allowed_mentions: { parse: [] } }
        : { text };
  const res = await request(url, {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw Error('Webhook delivery failed');
  if (env.RADAR_CHANNEL === 'feishu' && (await res.json()).code !== 0) throw Error('Webhook rejected');
  return '推送已投递';
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = readJson(join(ROOT, 'data/radar/brief.json'));
  if (process.argv.includes('--preview')) console.log(dailyMessage(data, process.env));
  else
    try {
      console.log(await sendDigest(data, process.env));
    } catch {
      console.error('推送未成功，请检查地址与接收渠道。');
      process.exitCode = 1;
    }
}
