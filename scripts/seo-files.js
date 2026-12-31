/* 自动生成 robots.txt、sitemap.xml 与 atom.xml，零额外依赖。 */
'use strict';

function xmlEscape(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function siteBase(config) {
  return String(config.url || 'https://shiq.me').replace(/\/+$/, '');
}

function postUrl(base, postPath) {
  const clean = String(postPath || '').replace(/^\/+/, '').replace(/index\.html$/, '');
  return `${base}/${clean}`;
}

function toIsoDate(value) {
  if (!value) return new Date().toISOString();
  if (typeof value.toISOString === 'function') return value.toISOString();
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d.toISOString() : new Date().toISOString();
}

hexo.extend.generator.register('hb-robots', function () {
  const base = siteBase(this.config);
  return {
    path: 'robots.txt',
    data: `User-agent: *\nAllow: /\n\nSitemap: ${base}/sitemap.xml\n`
  };
});

hexo.extend.generator.register('hb-sitemap', function (locals) {
  const base = siteBase(this.config);
  const posts = locals.posts.sort('-date').toArray();
  const entries = [
    { loc: `${base}/`, lastmod: posts[0] ? toIsoDate(posts[0].updated || posts[0].date) : toIsoDate() },
    { loc: `${base}/calendar/`, lastmod: toIsoDate() },
    { loc: `${base}/chat/`, lastmod: toIsoDate() },
    ...posts.map((post) => ({
      loc: postUrl(base, post.path),
      lastmod: toIsoDate(post.updated || post.date)
    }))
  ];
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map((e) => `  <url><loc>${xmlEscape(e.loc)}</loc><lastmod>${xmlEscape(e.lastmod)}</lastmod></url>`),
    '</urlset>',
    ''
  ].join('\n');
  return { path: 'sitemap.xml', data: xml };
});

hexo.extend.generator.register('hb-atom', function (locals) {
  const base = siteBase(this.config);
  const posts = locals.posts.sort('-date').toArray().slice(0, 20);
  const updated = posts[0] ? toIsoDate(posts[0].updated || posts[0].date) : toIsoDate();
  const title = this.config.title || '沃雅妮莎的个人空间';
  const subtitle = this.config.subtitle || '';
  const author = this.config.author || '大碗螺蛳粉';

  const items = posts.map((post) => {
    const link = postUrl(base, post.path);
    const summary = String(post.description || '').trim() || String(post.excerpt || post.content || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 240);
    return [
      '  <entry>',
      `    <title>${xmlEscape(post.title)}</title>`,
      `    <link href="${xmlEscape(link)}"/>`,
      `    <id>${xmlEscape(link)}</id>`,
      `    <published>${xmlEscape(toIsoDate(post.date))}</published>`,
      `    <updated>${xmlEscape(toIsoDate(post.updated || post.date))}</updated>`,
      `    <summary type="text">${xmlEscape(summary)}</summary>`,
      '  </entry>'
    ].join('\n');
  });

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    `  <title>${xmlEscape(title)}</title>`,
    `  <subtitle>${xmlEscape(subtitle)}</subtitle>`,
    `  <link href="${xmlEscape(`${base}/atom.xml`)}" rel="self"/>`,
    `  <link href="${xmlEscape(`${base}/`)}"/>`,
    `  <id>${xmlEscape(`${base}/`)}</id>`,
    `  <updated>${xmlEscape(updated)}</updated>`,
    `  <author><name>${xmlEscape(author)}</name></author>`,
    ...items,
    '</feed>',
    ''
  ].join('\n');
  return { path: 'atom.xml', data: xml };
});
