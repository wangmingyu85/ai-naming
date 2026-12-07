# AI 起名 · 多模型切换版（Vercel Node）

《练习三》实验项目：一个 Vercel Node 函数 + 一个静态页面，实现「输入起名需求 → 选择模型 → 流式输出 3 组名字和寓意 → 写入 Supabase 历史」。

## 文件结构

```
package.json        # type: module，脚本与依赖
.gitignore          # 忽略 node_modules / .env
index.html          # 前端页面：模型下拉框 + 起名表单 + 流式结果
api/name.js         # Vercel Node 函数：modelConfigMap + 共用调用代码 + SSE + 存库
sql/init.sql        # 正式版建表 SQL（开启 RLS + 策略）
sql/debug-disable-rls.sql  # 调试版建表 SQL（关闭 RLS）
docs/supabase-权限配置.md   # 调试/正式权限说明，可直接写进报告
```

## 多模型实现要点

- `modelConfigMap` 里放四份配置，每份含 `label / baseURL / apiKey / model / keyEnv`：
  - `doubao`：火山方舟 `doubao-seed-2-1-pro-260915`
  - `deepseek`：火山方舟 `deepseek-v4-1-flash-261017`
  - `kimi`：火山方舟 `kimi-k3-1-pro-261024`（关闭思考，`temperature=0.6`）
  - `qwen`：阿里云百炼兼容模式 `qwen-plus`（需要单独密钥）
- 只有一个 `streamChat(config, requirement, onDelta)`，靠配置驱动，不为每个模型写一套代码。
- `GET /api/name` 返回模型清单（含 `ready`），前端下拉框据此渲染，和后端配置永远一致。
- `POST /api/name` 返回 SSE：`{text}` 增量 / `{done,model,saved,warning}` 结束 / `[DONE]`；成功则把「起名需求 + 结果 + 模型 ID」写进 `name_history`。

## 环境变量（`.env`，不要提交）

```
# 火山方舟
ARK_API_KEY=           # 豆包 / DeepSeek / Kimi 共用
DOUBAO_MODEL=doubao-seed-2-1-pro-260915
# 可选单独覆盖
# DOUBAO_API_KEY=
# DEEPSEEK_MODEL=deepseek-v4-1-flash-261017
# KIMI_MODEL=kimi-k3-1-pro-261024

# Supabase
SUPABASE_URL=
SUPABASE_ANON_KEY=

# 通义千问（阿里云百炼）——不填则该模型在下拉框显示「缺少密钥」
# QWEN_API_KEY=
# QWEN_MODEL=qwen-plus
```

## 运行

```bash
npm install @supabase/supabase-js dotenv
vercel dev            # 需要先 vercel login；页面在 http://localhost:3000
```

若本机访问不了 vercel 的登录接口，可用任意等价本地服务把 `/api/name` 映射到 `api/name.js`、`/` 映射到 `index.html` 预览，逻辑完全一致。

## 测试记录

| 模型 | 结果 | 历史表 model_name |
| --- | --- | --- |
| 豆包 Seed 2.1 Pro | 苏绾月 / 苏云舒 / 苏知予 | doubao-seed-2-1-pro-260915 |
| DeepSeek V4.1 Flash | 林砚修 / 林淮序 / 林知白 | deepseek-v4-1-flash-261017 |
| Kimi K3.1 Pro | 苏清婉 / 苏若溪 / 苏芷柔 | kimi-k3-1-pro-261024 |
| 通义千问 Qwen Plus | 待配置 QWEN_API_KEY | — |

## Supabase 权限（调试 vs 正式）

- 调试：`sql/debug-disable-rls.sql`，建表后执行 `alter table public.name_history disable row level security;`，anon 可直接读写，最快跑通。
- 正式：`sql/init.sql`，重新 `enable row level security` 并建策略；更严的做法是写入只走服务端 `service_role`，并从 anon 收回 `insert / select`。
- 完整说明（含可直接写进报告的段落、恢复命令、上线检查项）：`docs/supabase-权限配置.md`。
