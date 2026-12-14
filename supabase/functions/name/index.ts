/**
 * AI 起名 · Supabase Edge Function 版（国内可直连的演示入口）
 *
 * 为什么有这一版：Vercel 的 *.vercel.app 域名在国内被 DNS 污染、打不开，
 * 作业主体仍部署在 Vercel，这个函数只是给现场答辩用的可直连地址。
 *
 * 同一个地址既是页面也是接口：
 *   GET  <fn-url>                → 返回 index.html
 *   GET  <fn-url>?action=models  → 返回模型清单 JSON
 *   POST <fn-url>                → SSE 流式返回 3 组名字，并写入 name_history
 *
 * 模型配置仍然是 modelConfigMap 配置驱动，四个模型共用一套 streamChat。
 */
import { createClient } from "npm:@supabase/supabase-js@2";

const PAGE = "<!DOCTYPE html>\n<html lang=\"zh-CN\">\n<head>\n<meta charset=\"UTF-8\" />\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" />\n<title>名笺 · AI 起名</title>\n<link rel=\"icon\" href=\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='10' fill='%239c2b26'/%3E%3Ctext x='32' y='42' font-size='30' text-anchor='middle' fill='%23fff8ee' font-family='serif'%3E%E5%90%8D%3C/text%3E%3C/svg%3E\" />\n<style>\n  :root {\n    --paper: #f7f2e8;\n    --paper-deep: #efe6d6;\n    --ink: #23211e;\n    --ink-soft: #6b6258;\n    --line: #ddd1bd;\n    --seal: #9c2b26;\n    --seal-soft: #c4564c;\n    --card: #fffdf8;\n    --shadow: 0 10px 30px rgba(70, 55, 35, 0.08);\n  }\n  * { box-sizing: border-box; }\n  body {\n    margin: 0; min-height: 100vh; color: var(--ink);\n    font-family: \"Noto Serif SC\", \"Songti SC\", \"STSong\", \"SimSun\", Georgia, serif;\n    background:\n      radial-gradient(circle at 12% 8%, rgba(255, 255, 255, 0.9), transparent 45%),\n      radial-gradient(circle at 88% 0%, rgba(196, 86, 76, 0.10), transparent 40%),\n      linear-gradient(180deg, var(--paper), var(--paper-deep));\n    background-attachment: fixed;\n  }\n  .wrap { max-width: 860px; margin: 0 auto; padding: 52px 24px 80px; }\n  header { display: flex; align-items: flex-end; gap: 16px; }\n  .seal {\n    width: 58px; height: 58px; border-radius: 8px; background: var(--seal); color: #fff8ee;\n    display: grid; place-items: center; font-size: 26px; line-height: 1.05; letter-spacing: 1px;\n    box-shadow: inset 0 0 0 2px rgba(255, 248, 238, 0.35); transform: rotate(-2deg);\n  }\n  h1 { margin: 0; font-size: 30px; font-weight: 600; letter-spacing: 3px; }\n  .sub { margin: 6px 0 0; color: var(--ink-soft); font-size: 14px; letter-spacing: 1px; }\n  .rule { height: 1px; background: linear-gradient(90deg, var(--line), transparent); margin: 26px 0 26px; }\n\n  .panel {\n    background: var(--card); border: 1px solid var(--line); border-radius: 14px;\n    padding: 22px; box-shadow: var(--shadow);\n  }\n  label { display: block; font-size: 13px; letter-spacing: 2px; color: var(--ink-soft); margin-bottom: 8px; }\n  textarea {\n    width: 100%; min-height: 96px; resize: vertical; line-height: 1.7;\n    font-family: inherit; font-size: 15px; color: var(--ink);\n    background: #fffefb; border: 1px solid var(--line); border-radius: 10px;\n    padding: 12px 14px; outline: none; transition: border-color .2s, box-shadow .2s;\n  }\n  textarea:focus { border-color: var(--seal-soft); box-shadow: 0 0 0 3px rgba(196, 86, 76, .12); }\n\n  .model-row { display: flex; align-items: center; gap: 10px; margin-bottom: 16px; }\n  .model-row .tag {\n    font-size: 13px; letter-spacing: 2px; color: var(--ink-soft); white-space: nowrap;\n  }\n  select {\n    flex: 1; max-width: 320px; padding: 9px 12px; font-family: inherit; font-size: 14px; color: var(--ink);\n    background: #fffefb; border: 1px solid var(--line); border-radius: 8px; outline: none; cursor: pointer;\n  }\n  select:focus { border-color: var(--seal-soft); box-shadow: 0 0 0 3px rgba(196, 86, 76, .12); }\n  .model-hint { font-size: 12px; color: #a99d8b; }\n\n  .examples { display: flex; gap: 8px; flex-wrap: wrap; margin: 12px 0 18px; }\n  .example {\n    font-family: inherit; font-size: 12px; padding: 6px 12px; cursor: pointer;\n    background: #fffefb; border: 1px dashed var(--line); border-radius: 999px; color: var(--ink-soft);\n  }\n  .example:hover { border-color: var(--seal-soft); color: var(--seal); }\n\n  button.primary {\n    width: 100%; padding: 14px; font-size: 16px; letter-spacing: 4px; font-family: inherit;\n    color: #fff8ee; background: var(--seal); border: 0; border-radius: 10px; cursor: pointer;\n    transition: transform .15s, opacity .15s;\n  }\n  button.primary:hover { transform: translateY(-1px); }\n  button.primary:disabled { opacity: .55; cursor: not-allowed; transform: none; }\n\n  .result { margin-top: 22px; }\n  .result-head { display: flex; align-items: center; justify-content: space-between; }\n  .result-title { font-size: 14px; letter-spacing: 2px; color: var(--ink-soft); }\n  .badge {\n    font-size: 12px; padding: 4px 10px; border-radius: 999px;\n    background: var(--paper-deep); color: var(--ink-soft);\n  }\n  .output {\n    margin-top: 14px; min-height: 200px; white-space: pre-wrap; word-break: break-word;\n    font-size: 19px; line-height: 2.1; letter-spacing: .5px;\n  }\n  .output.placeholder { color: #b6ab9a; font-size: 15px; letter-spacing: 1px; }\n  .cursor::after {\n    content: \"\"; display: inline-block; width: 2px; height: 1.05em; margin-left: 3px;\n    background: var(--seal); vertical-align: -2px; animation: blink 1s steps(1) infinite;\n  }\n  @keyframes blink { 50% { opacity: 0; } }\n\n  .error-box {\n    display: none; margin-top: 14px; padding: 12px 14px; border-radius: 10px;\n    background: #fdf0ee; border: 1px solid #f0c9c3; color: #8f2b23; font-size: 14px; line-height: 1.7;\n  }\n  .notice {\n    display: none; margin-top: 12px; padding: 10px 14px; border-radius: 10px;\n    font-size: 13px; line-height: 1.7; color: #7d6a4f;\n    background: #f8f1e3; border: 1px dashed #dcc9a8;\n  }\n  .foot { margin-top: 22px; font-size: 12px; color: #a99d8b; line-height: 1.9; }\n</style>\n</head>\n<body>\n<div class=\"wrap\">\n  <header>\n    <div class=\"seal\">名笺</div>\n    <div>\n      <h1>AI 起名</h1>\n      <p class=\"sub\">说出你的想法，三组好名字会逐字浮现</p>\n    </div>\n  </header>\n\n  <div class=\"rule\"></div>\n\n  <section class=\"panel\">\n    <div class=\"model-row\">\n      <span class=\"tag\">选择模型</span>\n      <select id=\"modelSelect\">\n        <option value=\"doubao\">豆包 Seed 2.1 Pro</option>\n      </select>\n      <span class=\"model-hint\" id=\"modelHint\"></span>\n    </div>\n\n    <label for=\"requirement\">起名需求</label>\n    <textarea id=\"requirement\" maxlength=\"200\" placeholder=\"例如：男孩，姓林，秋天出生，希望名字有书卷气\"></textarea>\n\n    <div class=\"examples\">\n      <button class=\"example\" data-text=\"男孩，姓林，秋天出生，希望名字有书卷气\">男孩 · 姓林 · 书卷气</button>\n      <button class=\"example\" data-text=\"女孩，姓苏，希望温柔一点，带点诗意\">女孩 · 姓苏 · 温柔诗意</button>\n      <button class=\"example\" data-text=\"英文名，男生，喜欢自然和山野，好读好记\">英文名 · 男生 · 自然</button>\n    </div>\n\n    <button class=\"primary\" id=\"generateBtn\">起 名</button>\n  </section>\n\n  <section class=\"panel result\">\n    <div class=\"result-head\">\n      <span class=\"result-title\">起名结果</span>\n      <span class=\"badge\" id=\"statusBadge\">等待输入</span>\n    </div>\n    <div class=\"output placeholder\" id=\"output\">名字会在这里逐字出现……</div>\n    <div class=\"error-box\" id=\"errorBox\"></div>\n    <div class=\"notice\" id=\"notice\"></div>\n  </section>\n\n  <p class=\"foot\">四个模型共用同一套调用代码（modelConfigMap 配置驱动）；密钥只从环境变量读取，前端不接触 API Key；每条结果连同所用模型一起写入 Supabase 的 name_history 表。</p>\n</div>\n\n<script>\nconst els = {\n  requirement: document.getElementById('requirement'),\n  generateBtn: document.getElementById('generateBtn'),\n  output: document.getElementById('output'),\n  statusBadge: document.getElementById('statusBadge'),\n  errorBox: document.getElementById('errorBox'),\n  notice: document.getElementById('notice'),\n  modelSelect: document.getElementById('modelSelect'),\n  modelHint: document.getElementById('modelHint'),\n};\n\nconst API_PATH = location.pathname;\nlet busy = false;\n\n// 模型清单由 /api/name 的 GET 下发（源头是后端的 modelConfigMap）\nasync function loadModels() {\n  try {\n    const resp = await fetch(API_PATH + '?action=models');\n    const data = await resp.json();\n    const models = data.models || [];\n    els.modelSelect.innerHTML = models\n      .map((m) => `<option value=\"${m.id}\">${m.label}</option>`)\n      .join('');\n    els.modelSelect.value = data.defaultModel || models[0]?.id || 'doubao';\n    updateHint(data);\n  } catch {\n    els.modelHint.textContent = '模型清单加载失败';\n  }\n}\n\nlet modelCache = [];\nfunction updateHint(data) {\n  if (data?.models) modelCache = data.models;\n  const current = modelCache.find((m) => m.id === els.modelSelect.value);\n  els.modelHint.textContent = current ? (current.ready ? '密钥已就绪' : '缺少密钥') : '';\n}\n\nels.modelSelect.addEventListener('change', () => updateHint());\nloadModels();\n\ndocument.querySelectorAll('.example').forEach((btn) => {\n  btn.addEventListener('click', () => {\n    els.requirement.value = btn.dataset.text;\n    els.requirement.focus();\n  });\n});\n\nfunction showError(message) {\n  els.errorBox.textContent = message;\n  els.errorBox.style.display = 'block';\n}\n\nfunction hideError() {\n  els.errorBox.style.display = 'none';\n  els.errorBox.textContent = '';\n}\n\nfunction setNotice(message) {\n  els.notice.textContent = message || '';\n  els.notice.style.display = message ? 'block' : 'none';\n}\n\nasync function generate() {\n  if (busy) return;\n  const requirement = els.requirement.value.trim();\n  if (!requirement) {\n    showError('请先填写起名需求，例如“女孩、姓苏、希望温柔一点”');\n    els.requirement.focus();\n    return;\n  }\n\n  busy = true;\n  hideError();\n  setNotice('');\n  els.generateBtn.disabled = true;\n  els.generateBtn.textContent = '生成中…';\n  els.output.textContent = '';\n  els.output.classList.remove('placeholder');\n  els.output.classList.add('cursor');\n  els.statusBadge.textContent = '生成中';\n\n  let received = '';\n  let finished = false;\n  let hadError = false;\n\n  try {\n    const resp = await fetch(API_PATH, {\n      method: 'POST',\n      headers: { 'Content-Type': 'application/json' },\n      body: JSON.stringify({ requirement, model: els.modelSelect.value }),\n    });\n\n    if (!resp.ok || !resp.body) {\n      const detail = await resp.json().catch(() => ({ error: `请求失败（HTTP ${resp.status}）` }));\n      throw new Error(detail.error || `请求失败（HTTP ${resp.status}）`);\n    }\n\n    const reader = resp.body.getReader();\n    const decoder = new TextDecoder('utf-8');\n    let buffer = '';\n\n    while (true) {\n      const { done, value } = await reader.read();\n      if (done) break;\n\n      buffer += decoder.decode(value, { stream: true });\n      const lines = buffer.split('\\n');\n      buffer = lines.pop() || '';\n\n      for (const line of lines) {\n        const trimmed = line.trim();\n        if (!trimmed.startsWith('data:')) continue;\n\n        const payload = trimmed.slice(5).trim();\n        if (!payload || payload === '[DONE]') continue;\n\n        let event;\n        try {\n          event = JSON.parse(payload);\n        } catch {\n          continue;\n        }\n\n        if (event.text) {\n          received += event.text;\n          els.output.textContent = received;\n        }\n        if (event.error) {\n          hadError = true;\n          showError(event.error);\n        }\n        if (event.done) {\n          finished = true;\n          els.statusBadge.textContent = event.saved ? '已保存到 Supabase' : '未保存';\n          if (event.warning) setNotice(event.warning);\n        }\n      }\n    }\n\n    if (!finished && !hadError && !received) showError('连接中断，没有收到内容，请重试');\n  } catch (err) {\n    showError(err.message || '请求失败');\n  } finally {\n    busy = false;\n    els.generateBtn.disabled = false;\n    els.generateBtn.textContent = '起 名';\n    els.output.classList.remove('cursor');\n    if (!received) {\n      els.output.classList.add('placeholder');\n      els.output.textContent = '名字会在这里逐字出现……';\n    }\n  }\n}\n\nels.generateBtn.addEventListener('click', generate);\nels.requirement.addEventListener('keydown', (e) => {\n  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') generate();\n});\n</script>\n</body>\n</html>\n";

const ARK_BASE_URL = Deno.env.get("ARK_BASE_URL") || "https://ark.cn-beijing.volces.com/api/v3";
const ARK_API_KEY = Deno.env.get("ARK_API_KEY") || "";

const modelConfigMap = {
  doubao: {
    label: "豆包 Seed 2.1 Pro",
    baseURL: ARK_BASE_URL,
    apiKey: ARK_API_KEY,
    model: Deno.env.get("DOUBAO_MODEL") || "doubao-seed-2-1-pro-260915",
    keyEnv: "ARK_API_KEY",
    supportsThinkingSwitch: true,
  },
  deepseek: {
    label: "DeepSeek V4.1 Flash",
    baseURL: ARK_BASE_URL,
    apiKey: ARK_API_KEY,
    model: Deno.env.get("DEEPSEEK_MODEL") || "deepseek-v4-1-flash-261017",
    keyEnv: "ARK_API_KEY",
  },
  qwen: {
    label: "通义千问 Qwen Plus",
    baseURL: Deno.env.get("QWEN_BASE_URL") || "https://dashscope.aliyuncs.com/compatible-mode/v1",
    apiKey: Deno.env.get("QWEN_API_KEY") || "",
    model: Deno.env.get("QWEN_MODEL") || "qwen-plus",
    keyEnv: "QWEN_API_KEY",
  },
  kimi: {
    label: "Kimi K3.1 Pro",
    baseURL: ARK_BASE_URL,
    apiKey: ARK_API_KEY,
    model: Deno.env.get("KIMI_MODEL") || "kimi-k3-1-pro-261024",
    keyEnv: "ARK_API_KEY",
    supportsThinkingSwitch: true,
    params: { temperature: 0.6 },
  },
};

const DEFAULT_MODEL = "doubao";

const SYSTEM_PROMPT = `你是资深中文起名顾问。根据用户的起名需求，给出 3 组名字方案。
输出格式严格为三行，每行一组：
1. 名字 —— 寓意（30 字以内）
只输出这三行，不要标题、不要寒暄、不要额外说明。`;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS },
  });
}

function getSupabase() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  return createClient(url, key);
}

/** 共用调用：把 modelConfigMap 里任意一份配置跑成一条 SSE 流 */
async function streamChat(
  config: { baseURL: string; apiKey: string; model: string; supportsThinkingSwitch?: boolean; params?: Record<string, unknown> },
  requirement: string,
  onDelta: (d: string) => void,
) {
  const payload: Record<string, unknown> = {
    model: config.model,
    stream: true,
    temperature: 0.8,
    max_tokens: 800,
    ...(config.params || {}),
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: `起名需求：${requirement}\n请给出 3 组名字和寓意。` },
    ],
  };
  if (config.supportsThinkingSwitch) payload.thinking = { type: "disabled" };

  const upstream = await fetch(`${config.baseURL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(60000),
  });

  if (!upstream.ok) {
    const detail = await upstream.text();
    throw new Error(`模型返回 ${upstream.status}：${detail.slice(0, 300)}`);
  }

  const reader = upstream.body!.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let fullText = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const data = trimmed.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const parsed = JSON.parse(data);
        const delta = parsed.choices?.[0]?.delta?.content;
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

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);

  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  if (req.method === "GET") {
    if (url.searchParams.get("action") === "models") {
      const models = Object.entries(modelConfigMap).map(([id, cfg]) => ({
        id,
        label: cfg.label,
        model: cfg.model,
        ready: Boolean(cfg.apiKey),
      }));
      return json({ models, defaultModel: DEFAULT_MODEL });
    }
    return new Response(PAGE, {
      headers: { "Content-Type": "text/html; charset=utf-8", ...CORS },
    });
  }

  if (req.method !== "POST") return json({ error: "只支持 GET 和 POST 请求" }, 405);

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const requirement = String(body.requirement ?? "").trim();
  const modelId = String(body.model ?? DEFAULT_MODEL).trim();
  const config = (modelConfigMap as Record<string, typeof modelConfigMap.doubao>)[modelId];

  if (!requirement) return json({ error: "请先填写起名需求" }, 400);
  if (requirement.length > 200) return json({ error: "起名需求请控制在 200 字以内" }, 400);
  if (!config) return json({ error: `不支持的模型：${modelId}` }, 400);
  if (!config.apiKey) {
    return json(
      { error: `当前选择 ${config.label}，但服务端没有配置 ${config.keyEnv}，请补上环境变量后重试` },
      500,
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: unknown) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));

      let fullText = "";
      try {
        fullText = await streamChat(config, requirement, (delta) => send({ text: delta }));
      } catch (err) {
        const message =
          err instanceof Error && err.name === "TimeoutError"
            ? "模型响应超时（60 秒），请稍后重试"
            : `调用 ${config.label} 失败：${(err as Error)?.message || String(err)}`;
        send({ error: message });
        controller.close();
        return;
      }

      if (!fullText.trim()) {
        send({ error: `${config.label} 没有返回内容，请检查模型是否已开通、模型 ID 是否正确` });
        controller.close();
        return;
      }

      let saved = false;
      let warning = "";
      const supabase = getSupabase();
      if (!supabase) {
        warning = "未取到 SUPABASE_URL / SUPABASE_ANON_KEY，本次结果未保存";
      } else {
        const { error } = await supabase.from("name_history").insert({
          user_requirement: requirement,
          name_result: fullText,
          model_name: config.model,
        });
        if (error) warning = `写入历史记录失败：${error.message}`;
        else saved = true;
      }

      send({ done: true, model: config.model, modelId, saved, warning });
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      ...CORS,
    },
  });
});
