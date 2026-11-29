# 极简导航 V2（Cloudflare Workers + D1 + 可选 KV）

功能：管理员密码登录、D1 云端网站/分类数据、多设备同步、自动网站 favicon、访问量排行、分类折叠、后台拖动分类/网站排序、JSON 导入导出。

## 1. 准备

需要 Node.js 20+、npm、Cloudflare 账号。进入项目目录：

```bash
npm install
npx wrangler login
```

## 2. 创建 D1 数据库

```bash
npx wrangler d1 create jijian-nav-db
```

命令会输出 `database_id`。打开 `wrangler.jsonc`，把 `替换为创建D1后得到的数据库ID` 替换为真实 ID。

## 3. 创建 KV（可选缓存绑定）

```bash
npx wrangler kv namespace create CACHE
```

把输出的 namespace `id` 填入 `wrangler.jsonc` 的 `kv_namespaces`。如果不需要 KV，可以删除整个 `kv_namespaces` 配置段；核心数据和排行仍由 D1 保存。当前版本 KV 仅用于清理统计缓存预留，业务数据以 D1 为准。

## 4. 设置管理员密码和会话密钥

不要把密码写进代码或提交到 GitHub：

```bash
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET
```

分别输入管理员登录密码和一段随机长密钥（建议至少 32 个随机字符）。可用以下命令生成随机值：

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

## 5. 初始化数据库并部署

```bash
npx wrangler d1 migrations apply jijian-nav-db --remote
npm run deploy
```

部署完成后，访问 Wrangler 输出的 `https://jijian-nav-v2.<你的子域>.workers.dev`。点击右上角「管理」登录。

## 本地预览

```bash
npx wrangler d1 migrations apply jijian-nav-db --local
npm run dev
```

本地开发时可在 `.dev.vars` 文件写入（不要提交该文件）：

```dotenv
ADMIN_PASSWORD=换成你的本地管理密码
SESSION_SECRET=换成至少32位随机字符串
```

## GitHub 部署

1. 把整个目录推送到自己的 GitHub 仓库。
2. 推荐使用 GitHub Actions 或在本地执行 `npm run deploy`。
3. GitHub Actions 若需自动部署，进入仓库 Settings → Secrets and variables → Actions，添加 `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`。再配置 workflow 并确保 D1/KV ID 已写入 wrangler 配置。也可以仅把 GitHub 作为源码仓库，Cloudflare Workers 负责实际运行。

## 数据与功能说明

- 网站、分类、排序、访问事件存储在 Cloudflare D1；不同设备访问同一 Worker 域名时共享同一份数据。
- 管理员登录使用 `ADMIN_PASSWORD`，会话由 `SESSION_SECRET` 签名并放在 HttpOnly Cookie 中。请使用 HTTPS（Workers 默认提供）。
- 网站图标默认使用 Google S2 favicon 服务。某些网站可能没有图标或该服务无法访问；可在后台给单个网站填写自定义 Logo URL。
- 热门榜按访问事件总数统计；当前统计为全站访问量，不是独立访客数。
- 分类折叠状态保存在当前浏览器 localStorage；分类顺序和网站顺序保存在 D1 并跨设备同步。
- 拖动网站卡片可调整当前分类内排序；拖动分类标题区域可调整分类排序。网站编辑方式：管理员模式下点击对应卡片。
- JSON 导入采用按 ID 新增/覆盖，不会自动删除数据库中未出现在 JSON 的记录。导出可用于备份。

## 安全提示

1. 管理员密码和会话密钥只通过 `wrangler secret put` 配置，严禁提交到公开仓库。
2. 定期通过后台导出 JSON 备份数据。
3. 若要更换管理员密码，重新执行 `npx wrangler secret put ADMIN_PASSWORD`。
4. 如需多管理员、细粒度权限、访问频率限制，可在此版本基础上继续扩展。
