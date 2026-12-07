/**
 * AI 起名 · 多模型版
 *
 * 核心思路：
 *   1. 用 modelConfigMap 存放各模型配置（baseURL / apiKey / model / label）
 *   2. 四个模型共用一套调用代码 —— 它们都提供 OpenAI 兼容的
 *      POST {baseURL}/chat/completions 接口，入参与流式返回格式一致
 *   3. 密钥全部从环境变量读取，代码里不出现任何明文 Key
 *
 * 参考的火山方舟官方 curl（豆包）：
 *   curl https://ark.cn-beijing.volces.com/api/v3/chat/completions \
 *     -H "Content-Type: application/json" \
 *     -H "Authorization: Bearer $ARK_API_KEY" \
 *     -d '{"model":"doubao-seed-2-1-pro-260915","messages":[{"role":"user","content":"Hello!"}]}'
 *
 * 说明：豆包 / DeepSeek / Kimi 都托管在火山方舟，可复用同一把方舟密钥；
 *      通义千问走阿里云百炼的兼容模式，需要单独配置 QWEN_API_KEY（或 DASHSCOPE_API_KEY）。
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const ARK_BASE_URL = process.env.ARK_BASE_URL || 'https://ark.cn-beijing.volces.com/api/v3';

const modelConfigMap = {
  doubao: {
    label: '豆包 Seed 2.1 Pro',
    baseURL: ARK_BASE_URL,
    apiKey: process.env.DOUBAO_API_KEY || process.env.ARK_API_KEY,
    model: process.env.DOUBAO_MODEL || 'doubao-seed-2-1-pro-260915',
    keyEnv: 'DOUBAO_API_KEY',
    supportsThinkingSwitch: true,
  },
  deepseek: {
    label: 'DeepSeek V4.1 Flash',
    baseURL: ARK_BASE_URL,
    apiKey: process.env.DEEPSEEK_API_KEY || process.env.ARK_API_KEY,
    model: process.env.DEEPSEEK_MODEL || 'deepseek-v4-1-flash-261017',
    keyEnv: 'DEEPSEEK_API_KEY',
  },
  qwen: {
    label: '通义千问 Qwen Plus',
    baseURL: process.env.QWEN_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiKey: process.env.QWEN_API_KEY || process.env.DASHSCOPE_API_KEY,
    model: process.env.QWEN_MODEL || 'qwen-plus',
    keyEnv: 'QWEN_API_KEY',
  },
  kimi: {
    label: 'Kimi K3.1 Pro',
    baseURL: ARK_BASE_URL,
    apiKey: process.env.KIMI_API_KEY || process.env.ARK_API_KEY,
    model: process.env.KIMI_MODEL || 'kimi-k3-1-pro-261024',
    keyEnv: 'KIMI_API_KEY',
    // Kimi 关闭思考时只接受 temperature=0.6，且需显式关掉思考，否则出字很慢
    supportsThinkingSwitch: true,
    params: { temperature: 0.6 },
  },
};

const DEFAULT_MODEL = 'doubao';

const SYSTEM_PROMPT = `你是资深中文起名顾问。根据用户的起名需求，给出 3 组名字方案。
输出格式严格为三行，每行一组：
1. 名字 —— 寓意（30 字以内）
只输出这三行，不要标题、不要寒暄、不要额外说明。`;

let supabaseClient = null;

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function getSupabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  if (!supabaseClient) supabaseClient = createClient(url, key);
  return supabaseClient;
}

/** 共用调用：把 modelConfigMap 里任意一份配置跑成一条 SSE 流 */
async function streamChat(config, requirement, onDelta) {
  const payload = {
    model: config.model,
    stream: true,
    temperature: 0.8,
    max_tokens: 800,
    ...(config.params || {}),
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: `起名需求：${requirement}\n请给出 3 组名字和寓意。` },
    ],
  };
  if (config.supportsThinkingSwitch) payload.thinking = { type: 'disabled' };

  const upstream = await fetch(`${config.baseURL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(60000),
  });

  if (!upstream.ok) {
    const detail = await upstream.text();
    throw new Error(`模型返回 ${upstream.status}：${detail.slice(0, 300)}`);
  }

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;

      const data = trimmed.slice(5).trim();
      if (!data || data === '[DONE]') continue;

      try {
        const json = JSON.parse(data);
        const delta = json.choices?.[0]?.delta?.content;
        if (delta) {
          fullText += delta;
          onDelta(delta);
        }
      } catch {
        // 忽略心跳等非 JSON 分片
      }
    }
  }

  return fullText;
}

export default async function handler(req, res) {
  // 下拉框的模型清单由后端下发，保证与 modelConfigMap 一致
  if (req.method === 'GET') {
    const models = Object.entries(modelConfigMap).map(([id, cfg]) => ({
      id,
      label: cfg.label,
      model: cfg.model,
      ready: Boolean(cfg.apiKey),
    }));
    return sendJson(res, 200, { models, defaultModel: DEFAULT_MODEL });
  }

  if (req.method !== 'POST') return sendJson(res, 405, { error: '只支持 GET 和 POST 请求' });

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  body = body || {};

  const requirement = String(body.requirement ?? '').trim();
  const modelId = String(body.model ?? DEFAULT_MODEL).trim();
  const config = modelConfigMap[modelId];

  if (!requirement) return sendJson(res, 400, { error: '请先填写起名需求' });
  if (requirement.length > 200) return sendJson(res, 400, { error: '起名需求请控制在 200 字以内' });
  if (!config) return sendJson(res, 400, { error: `不支持的模型：${modelId}` });
  if (!config.apiKey) {
    return sendJson(res, 500, {
      error: `当前选择 ${config.label}，但服务端没有配置 ${config.keyEnv}，请在 .env 里补上后重试`,
    });
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  const send = (payload) => {
    if (res.writableEnded) return;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  let fullText = '';
  try {
    fullText = await streamChat(config, requirement, (delta) => send({ text: delta }));
  } catch (err) {
    const message =
      err?.name === 'TimeoutError'
        ? '模型响应超时（60 秒），请稍后重试'
        : `调用 ${config.label} 失败：${err?.message || String(err)}`;
    send({ error: message });
    return res.end();
  }

  if (!fullText.trim()) {
    send({ error: `${config.label} 没有返回内容，请检查模型是否已开通、模型 ID 是否正确` });
    return res.end();
  }

  // 保存：起名需求 + 名字方案 + 使用的模型
  let saved = false;
  let warning = '';
  const supabase = getSupabase();

  if (!supabase) {
    warning = '未配置 SUPABASE_URL / SUPABASE_ANON_KEY，本次结果未保存';
  } else {
    const { error } = await supabase.from('name_history').insert({
      user_requirement: requirement,
      name_result: fullText,
      model_name: config.model,
    });
    if (error) warning = `写入历史记录失败：${error.message}`;
    else saved = true;
  }

  send({ done: true, model: config.model, modelId, saved, warning });
  res.write('data: [DONE]\n\n');
  res.end();
}
