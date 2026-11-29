const COOKIE = 'jjnav_session';
const SESSION_SECONDS = 60 * 60 * 24 * 7;
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const text = (data, status = 200, headers = {}) => new Response(data, { status, headers });
const id = () => crypto.randomUUID();

async function hmac(value, secret) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
}
async function makeSession(secret) {
  const payload = btoa(JSON.stringify({ exp: Math.floor(Date.now()/1000) + SESSION_SECONDS, nonce: id() }));
  return `${payload}.${await hmac(payload, secret)}`;
}
async function isAdmin(request, env) {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return false;
  const raw = request.headers.get('Cookie') || '';
  const token = raw.split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
  if (!token) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig || await hmac(payload, env.SESSION_SECRET) !== sig) return false;
  try { return JSON.parse(atob(payload)).exp > Math.floor(Date.now()/1000); } catch { return false; }
}
async function body(request) { try { return await request.json(); } catch { return null; } }
function validUrl(value) { try { const u = new URL(value); return ['http:','https:'].includes(u.protocol); } catch { return false; } }
async function seedCheck(env) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM categories').first();
  if (!row?.n) return;
  // Schema migration owns initial data; no runtime writes here.
}
async function api(request, env, url) {
  if (!env.DB) return json({ error: 'D1 未绑定，请按 README 配置 DB' }, 503);
  const path = url.pathname;
  if (path === '/api/health') return json({ ok: true, storage: 'D1' });
  if (path === '/api/login' && request.method === 'POST') {
    const b = await body(request);
    if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return json({ error: '请先设置 ADMIN_PASSWORD 和 SESSION_SECRET' }, 503);
    if (!b || typeof b.password !== 'string' || b.password !== env.ADMIN_PASSWORD) return json({ error: '管理员密码错误' }, 401);
    const token = await makeSession(env.SESSION_SECRET);
    return json({ ok: true }, 200, { 'set-cookie': `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_SECONDS}` });
  }
  if (path === '/api/logout' && request.method === 'POST') return json({ ok: true }, 200, { 'set-cookie': `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0` });
  if (path === '/api/me') return json({ admin: await isAdmin(request, env) });
  if (path === '/api/data' && request.method === 'GET') {
    const [cats, sites, hot] = await Promise.all([
      env.DB.prepare('SELECT id,name,sort_order,collapsed FROM categories ORDER BY sort_order,id').all(),
      env.DB.prepare('SELECT id,category_id,name,url,description,logo_url,sort_order FROM sites ORDER BY sort_order,name').all(),
      env.DB.prepare(`SELECT s.id,s.name,s.url,s.logo_url,COUNT(v.id) AS visits FROM sites s LEFT JOIN visits v ON v.site_id=s.id GROUP BY s.id ORDER BY visits DESC LIMIT 10`).all()
    ]);
    return json({ categories: cats.results || [], sites: sites.results || [], hot: hot.results || [] });
  }
  if (path === '/api/visit' && request.method === 'POST') {
    const b = await body(request);
    if (!b?.site_id || typeof b.site_id !== 'string') return json({ error: '缺少 site_id' }, 400);
    const exists = await env.DB.prepare('SELECT id FROM sites WHERE id=?').bind(b.site_id).first();
    if (!exists) return json({ error: '网站不存在' }, 404);
    await env.DB.prepare('INSERT INTO visits(site_id) VALUES(?)').bind(b.site_id).run();
    if (env.CACHE) await env.CACHE.delete('public:stats');
    return json({ ok: true });
  }
  const admin = await isAdmin(request, env);
  if (!admin) return json({ error: '需要管理员登录' }, 401);
  if (path === '/api/admin/category' && request.method === 'POST') {
    const b = await body(request);
    if (!b || typeof b.name !== 'string' || !b.name.trim()) return json({ error: '分类名称不能为空' }, 400);
    const cid = b.id || id();
    await env.DB.prepare('INSERT INTO categories(id,name,sort_order,collapsed) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,sort_order=excluded.sort_order,collapsed=excluded.collapsed')
      .bind(cid, b.name.trim().slice(0,40), Number(b.sort_order)||0, b.collapsed?1:0).run();
    return json({ ok:true, id:cid });
  }
  if (path === '/api/admin/category-order' && request.method === 'POST') {
    const b = await body(request); if (!Array.isArray(b?.ids)) return json({error:'ids 必须是数组'},400);
    const stmts = b.ids.map((x,i)=>env.DB.prepare('UPDATE categories SET sort_order=? WHERE id=?').bind(i+1,x));
    if (stmts.length) await env.DB.batch(stmts);
    return json({ok:true});
  }
  if (path === '/api/admin/category-delete' && request.method === 'POST') {
    const b = await body(request); if (!b?.id) return json({error:'缺少分类 ID'},400);
    await env.DB.prepare('DELETE FROM categories WHERE id=?').bind(b.id).run(); return json({ok:true});
  }
  if (path === '/api/admin/site' && request.method === 'POST') {
    const b = await body(request);
    if (!b || !b.name?.trim() || !validUrl(b.url) || !b.category_id) return json({error:'请填写名称、有效网址和分类'},400);
    const sid = b.id || id();
    const logo = b.logo_url?.trim() || `https://www.google.com/s2/favicons?domain_url=${encodeURIComponent(b.url)}&sz=128`;
    await env.DB.prepare('INSERT INTO sites(id,category_id,name,url,description,logo_url,sort_order) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET category_id=excluded.category_id,name=excluded.name,url=excluded.url,description=excluded.description,logo_url=excluded.logo_url,sort_order=excluded.sort_order')
      .bind(sid,b.category_id,b.name.trim().slice(0,80),b.url,b.description||'',logo,Number(b.sort_order)||0).run();
    return json({ok:true,id:sid});
  }
  if (path === '/api/admin/site-delete' && request.method === 'POST') {
    const b = await body(request); if (!b?.id) return json({error:'缺少网站 ID'},400);
    await env.DB.prepare('DELETE FROM sites WHERE id=?').bind(b.id).run(); return json({ok:true});
  }
  if (path === '/api/admin/site-order' && request.method === 'POST') {
    const b = await body(request); if (!Array.isArray(b?.ids)) return json({error:'ids 必须是数组'},400);
    const stmts = b.ids.map((x,i)=>env.DB.prepare('UPDATE sites SET sort_order=? WHERE id=?').bind(i+1,x));
    if (stmts.length) await env.DB.batch(stmts); return json({ok:true});
  }
  if (path === '/api/admin/export' && request.method === 'GET') {
    const [categories,sites]=await Promise.all([env.DB.prepare('SELECT * FROM categories ORDER BY sort_order').all(),env.DB.prepare('SELECT * FROM sites ORDER BY sort_order').all()]);
    return json({categories:categories.results,sites:sites.results});
  }
  if (path === '/api/admin/import' && request.method === 'POST') {
    const b=await body(request); if(!Array.isArray(b?.categories)||!Array.isArray(b?.sites)) return json({error:'JSON 格式不正确'},400);
    const stmts=[];
    for(const c of b.categories) if(c.id&&c.name) stmts.push(env.DB.prepare('INSERT INTO categories(id,name,sort_order,collapsed) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,sort_order=excluded.sort_order,collapsed=excluded.collapsed').bind(String(c.id),String(c.name),Number(c.sort_order)||0,c.collapsed?1:0));
    for(const s of b.sites) if(s.id&&s.category_id&&s.name&&validUrl(s.url)) stmts.push(env.DB.prepare('INSERT INTO sites(id,category_id,name,url,description,logo_url,sort_order) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET category_id=excluded.category_id,name=excluded.name,url=excluded.url,description=excluded.description,logo_url=excluded.logo_url,sort_order=excluded.sort_order').bind(String(s.id),String(s.category_id),String(s.name),String(s.url),String(s.description||''),String(s.logo_url||''),Number(s.sort_order)||0));
    for(let i=0;i<stmts.length;i+=90) await env.DB.batch(stmts.slice(i,i+90)); return json({ok:true,imported:stmts.length});
  }
  return json({error:'API 不存在'},404);
}
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(request,env,url); } catch (e) { return json({error:'服务器处理失败',detail:env.ENVIRONMENT==='development'?String(e):undefined},500); }
    }
    return env.ASSETS.fetch(request);
  }
};
