# Supabase 权限配置说明（可直接写进报告）

## 1. 为什么要有 RLS

`name_history` 表默认可以被「任何持有 anon key 的客户端」访问。Supabase 的行级安全（Row Level Security，RLS）就是数据库层面的门禁：开启后，每条 SQL 都要先过策略（policy）检查，没有策略就一律拒绝。

调试阶段为了少踩坑，通常是先把门禁关掉；正式上线必须重新打开，否则前端打包出来的 anon key 一旦泄露，任何人都能读走全部起名记录、甚至往表里灌垃圾数据。

## 2. 调试期：临时关闭 RLS

在 SQL Editor 执行（见 `sql/debug-disable-rls.sql`）：

```sql
alter table public.name_history disable row level security;
```

验证是否真的关掉：

```sql
select relrowsecurity as rls_enabled from pg_class where relname = 'name_history';
-- rls_enabled = false 表示已关闭
```

关闭期间：`anon` 可以直接 insert / select，本项目 `api/name.js` 用 anon key 写入，页面立刻能看到「已保存到 Supabase」。这一状态只适合本地调试和课堂演示。

## 3. 正式上线：恢复 RLS + 收紧权限

### 第一步，重新开启 RLS

```sql
alter table public.name_history enable row level security;
```

### 第二步，选择一种权限模型

**方案 A（推荐，后端写库型）**

前端永远不碰数据库，写入只发生在 Vercel 函数里：

1. Supabase → Project Settings → API → 取 `service_role` key，只配到 Vercel 的环境变量（`SUPABASE_SERVICE_ROLE_KEY`），不进仓库、不进前端。
2. `api/name.js` 里把建客户端时用的 key 换成 `SUPABASE_SERVICE_ROLE_KEY`（service_role 本身绕过 RLS，但权限只存在服务端）。
3. 数据库侧把匿名权限收回：

```sql
drop policy if exists anon_insert_name_history on public.name_history;
drop policy if exists anon_select_name_history on public.name_history;
revoke insert, select on public.name_history from anon, authenticated;
```

这样浏览器即使拿到 anon key，也只能读到空结果，写不进去。

**方案 B（有登录体系，按用户隔离）**

如果项目接了 Supabase Auth，给表加一列归属用户，再按 `auth.uid()` 授权：

```sql
alter table public.name_history add column if not exists user_id uuid default auth.uid();

create policy own_select_name_history on public.name_history
  for select to authenticated using (user_id = auth.uid());

create policy own_insert_name_history on public.name_history
  for insert to authenticated with check (user_id = auth.uid());
```

效果：每个登录用户只能看到、只能写入自己的记录，互相隔离。

**方案 C（只读展示）**

历史记录页只允许看，不允许从浏览器写：

```sql
revoke insert on public.name_history from anon, authenticated;
-- select 仍保留给 anon，或改为 to authenticated
```

写库依旧走服务端的 service_role。

### 第三步，其他上线必做项

- `service_role` key 只放服务端环境变量，绝不写进 `index.html` 或仓库。
- Vercel 的 Production / Preview 环境变量分开配置，密钥定期轮换。
- 关闭 Supabase 里不需要的公开访问（Table Editor 的「API」开关）、开启数据库备份。
- 加索引与限流：`create index on public.name_history (created_at desc);`，接口侧按 IP 做频率限制，防止刷表。

## 4. 本项目当前状态

- 建表语句：`sql/debug-disable-rls.sql`（调试）与 `sql/init.sql`（正式，含策略与注释）。
- 当前演示环境：`relrowsecurity = false`，即调试口径，可直接跑通写入。
- 提交前若要「正式口径」，执行 `sql/init.sql` 即可一键恢复 RLS 与策略；若要完全收紧，再按方案 A 收回 anon 权限。
