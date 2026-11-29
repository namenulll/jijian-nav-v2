CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  collapsed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sites (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  logo_url TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(category_id) REFERENCES categories(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id TEXT NOT NULL,
  visited_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(site_id) REFERENCES sites(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sites_category_sort ON sites(category_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_visits_site_date ON visits(site_id, visited_at);
INSERT OR IGNORE INTO categories(id,name,sort_order) VALUES
 ('ai','AI 工具',1),('video','影视视频',2),('news','新闻资讯',3),('live','直播频道',4),('music','音乐音频',5),('dev','开发资源',6),('tools','在线工具',7),('life','生活购物',8);
INSERT OR IGNORE INTO sites(id,category_id,name,url,description,sort_order) VALUES
 ('chatgpt','ai','ChatGPT','https://chatgpt.com/','AI 对话助手',1),
 ('claude','ai','Claude','https://claude.ai/','AI 助手',2),
 ('github','dev','GitHub','https://github.com/','代码托管与开源社区',1),
 ('bilibili','video','哔哩哔哩','https://www.bilibili.com/','视频与弹幕社区',1),
 ('youtube','video','YouTube','https://www.youtube.com/','全球视频平台',2),
 ('wikipedia','tools','维基百科','https://www.wikipedia.org/','自由百科全书',1),
 ('cloudflare','dev','Cloudflare','https://dash.cloudflare.com/','网络与边缘云平台',2),
 ('google','tools','Google','https://www.google.com/','网页搜索',2);
