// CPU-only, bounded, and isolated from credentials. Only curated public fields enter the models.
import { encodeCached } from './vector-cache.mjs';
import { join } from 'node:path';
import { ROOT, writeJson, readJson } from '../lib/util.mjs';
import { unique } from '../lib/radar-utils.mjs';

const { rows, ids } = readJson(join(ROOT, 'raw/lang-in.json'));
const settings = { dtype: 'q8', session_options: { intraOpNumThreads: 2, interOpNumThreads: 1 } };
const directory = join(ROOT, 'raw/model-cache');
const result = { nearby: {}, topics: {} };
const store = () => writeJson(join(ROOT, 'raw/lang-out.json'), result);
const order = unique(
  [...ids.map((id) => rows.find((x) => x.id === id)).filter(Boolean), ...rows],
  (x) => x.key,
);
const byKey = new Map(order.map((x) => [x.key, x]));
const prompts = {
  语音转写: '会议录音、语音识别、听写和字幕转录',
  图片与视频: '修图拍照、相机滤镜、视频剪辑和图像生成工具',
  笔记与知识: '个人笔记、文献书签管理和本地知识库',
  翻译与学习: '学习外语、背单词、翻译工具与教育课程',
  文档处理: '扫描文档、识别 PDF、转换格式或处理电子表格',
  自动化: '智能体执行任务、自动化工作流和电脑操作',
  设计体验: '用户界面设计、组件库和设计系统',
  隐私与本地: '保护隐私、离线使用和自托管服务',
  开发效率: '编程工具、工程开发、调试、终端与编辑器插件',
  订阅与价格: '订阅价格、付费墙、续费和退款问题',
  健康与习惯: '健康饮食管理、运动健身和睡眠记录',
  娱乐与内容: '影视短剧、听音乐和音视频播放器',
  'AI 模型': '训练人工智能模型、大语言模型推理和评测',
};
const revision = '2c4055b12046f11709e9df2c122e59ffbdc2f900';
async function encode(inputs) {
  const { env, pipeline } = await import('@huggingface/transformers');
  env.cacheDir = directory;
  const embed = await pipeline('feature-extraction', 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', {
    ...settings,
    revision,
  });
  const vectors = [];
  for (let start = 0; start < inputs.length; start += 12) {
    const batch = inputs.slice(start, start + 12);
    const out = await embed(batch, { pooling: 'mean', normalize: true });
    vectors.push(...out.tolist());
  }
  await embed.dispose();
  return vectors;
}
function dot(a, b) {
  let score = 0;
  for (let k = 0; k < a.length; k++) score += a[k] * b[k];
  return score;
}
const inputs = [
  ...Object.values(prompts),
  ...order.map((x) => (x.title + ' ' + x.description).slice(0, 180)),
];
const { vectors: all, computed } = await encodeCached({
  inputs,
  directory,
  version: revision + '/q8/mean/normalized/v1',
  infer: encode,
});
console.log('Embedded', computed, 'of', inputs.length, 'texts');
const topics = all.slice(0, Object.keys(prompts).length);
const vectors = all.slice(topics.length);
for (let i = 0; i < order.length; i++) {
  const scores = [];
  for (let j = 0; j < order.length; j++) {
    if (i === j) continue;
    const sim = dot(vectors[i], vectors[j]);
    if (sim >= 0.53) scores.push([order[j].key, sim]);
  }
  scores.sort((a, b) => b[1] - a[1]);
  const peers = unique(scores, (x) => byKey.get(x[0]).group)
    .slice(0, 5)
    .map((x) => byKey.get(x[0]).id);
  if (peers.length) result.nearby[order[i].key] = peers;
  const [best] = topics
    .map((v, j) => [Object.keys(prompts)[j], dot(vectors[i], v)])
    .sort((a, b) => b[1] - a[1]);
  if (best[1] >= 0.46) result.topics[order[i].key] = best[0];
}
store();
console.log(
  'Language models:',
  Object.keys(result.nearby).length,
  'semantic matches,',
  Object.keys(result.topics).length,
  'topic labels',
);
