# 线上探测结果

- 时间（UTC）: 2026-12-07 08:17:48
- 首页 GET / → HTTP 200
- 接口 GET /api/name → HTTP 200

## 首页前 120 字符
```
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, i```

## /api/name 返回
```json
{"models":[{"id":"doubao","label":"豆包 Seed 2.1 Pro","model":"doubao-seed-2-1-pro-260915","ready":true},{"id":"deepseek","label":"DeepSeek V4.1 Flash","model":"deepseek-v4-1-flash-261017","ready":true},{"id":"qwen","label":"通义千问 Qwen Plus","model":"qwen-plus","ready":false},{"id":"kimi","label":"Kimi K3.1 Pro","model":"kimi-k3-1-pro-261024","ready":true}],"defaultModel":"doubao"}```
