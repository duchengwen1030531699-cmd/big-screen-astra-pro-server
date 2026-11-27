import { agentApi } from './agent.js';
import { validateProject } from './shared/workbench/schema.js';
import {
  randomSecret,
  hash,
  passwordHash,
  equal,
  sessionCookie,
  hasGrant,
  assertPublicUrl,
  scopedSql,
} from './security.js';
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });
const fail = (message, status = 400) => {
  const e = new Error(message);
  e.status = status;
  throw e;
};
function identity(request, env) {
  const id = request.headers.get('oai-authenticated-user-id');
  if (id)
    return {
      id,
      email: request.headers.get('oai-authenticated-user-email') || '',
      name:
        request.headers.get('oai-authenticated-user-full-name') ||
        request.headers.get('oai-authenticated-user-email') ||
        'Astra 用户',
    };
  if (env.LOCAL_DEV === 'true') return { id: 'local-development-user', name: '本地开发者' };
  return null;
}
function requireUser(request, env) {
  const user = identity(request, env);
  if (!user) fail('请先登录，再使用云端保存、SQL 数据库与发布功能', 401);
  return user;
}
function csrf(request, env) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
  const origin = request.headers.get('origin');
  if (
    origin &&
    origin !== new URL(request.url).origin &&
    !(env.LOCAL_DEV === 'true' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))
  )
    fail('请求来源不受支持', 403);
}
async function body(request) {
  if (Number(request.headers.get('content-length')) > 8 * 1024 * 1024)
    fail('项目配置最大 8 MB', 413);
  const text = await request.text();
  if (text.length > 8 * 1024 * 1024) fail('项目配置最大 8 MB', 413);
  try {
    return JSON.parse(text);
  } catch {
    fail('请求内容必须是 JSON');
  }
}
async function ownedProject(db, id, user) {
  const previous = await db
    .prepare('SELECT owner_id FROM screen_projects WHERE id=?')
    .bind(id)
    .first();
  if (previous && previous.owner_id !== user.id) fail('无权修改这个项目', 403);
}
function checkedProject(raw) {
  try {
    return validateProject(raw);
  } catch (e) {
    fail(e.message);
  }
}
function saveStatements(db, project, user, name) {
  const config = JSON.stringify(project),
    now = Date.now(),
    versionId = crypto.randomUUID();
  return {
    versionId,
    now,
    statements: [
      db
        .prepare(
          'INSERT INTO screen_projects (id,owner_id,name,config_json,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,config_json=excluded.config_json,updated_at=excluded.updated_at'
        )
        .bind(project.id, user.id, project.name, config, now),
      db
        .prepare(
          'INSERT INTO screen_versions (id,project_id,owner_id,name,config_json,created_at) VALUES (?,?,?,?,?,?)'
        )
        .bind(
          versionId,
          project.id,
          user.id,
          String(name || '发布快照').slice(0, 100),
          config,
          now
        ),
    ],
  };
}
async function querySql(db, owner, projectId, query, params) {
  let scoped;
  try {
    scoped = scopedSql(query, owner, projectId, params);
  } catch (e) {
    fail(e.message);
  }
  try {
    return (
      await db
        .prepare(scoped.sql)
        .bind(...scoped.params)
        .all()
    ).results;
  } catch {
    fail('SQL 查询失败，请检查字段、参数与语法');
  }
}
async function queryHttp(data, variables = {}) {
  let url = String(data.url).replace(/\{\{\s*([a-z0-9_-]+)\s*\}\}/gi, (_, k) =>
      encodeURIComponent(String(variables[k] ?? ''))
    ),
    response;
  for (let i = 0; i < 4; i++) {
    assertPublicUrl(url);
    const headers = JSON.parse(data.headers || '{}');
    delete headers.Host;
    delete headers.host;
    delete headers.Cookie;
    delete headers.cookie;
    response = await fetch(url, {
      method: data.method === 'POST' ? 'POST' : 'GET',
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      ...(data.method === 'POST' ? { body: JSON.stringify(variables) } : {}),
    });
    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      url = new URL(response.headers.get('location'), url).href;
      continue;
    }
    break;
  }
  if (!response.ok) fail('数据接口返回 ' + response.status, 502);
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > 4 * 1024 * 1024) fail('接口响应超过 4 MB', 413);
  let value = JSON.parse(new TextDecoder().decode(buffer));
  for (const key of String(data.path || '')
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean)) {
    if (['constructor', 'prototype', '__proto__'].includes(key)) fail('响应路径不受支持');
    value = value?.[key];
  }
  if (!Array.isArray(value))
    value = Array.isArray(value?.data)
      ? value.data
      : Array.isArray(value?.rows)
        ? value.rows
        : [value];
  return value.slice(0, Math.min(2000, data.maxRows || 500));
}
async function publication(db, slug) {
  const row = await db.prepare('SELECT * FROM screen_publications WHERE slug=?').bind(slug).first();
  if (!row) fail('这个大屏不存在，或尚未发布', 404);
  return row;
}
function sanitizePublished(p, slug, origin) {
  const project = structuredClone(p);
  for (const a of project.assets) {
    delete a.blob;
    a.url = `/api/public/${slug}/assets/${a.id}`;
  }
  for (const n of project.nodes) {
    if (n.data.kind !== 'static') {
      n.data.headers = '{}';
      n.data.sql = '';
      n.data.params = '[]';
      if (n.data.kind !== 'websocket') n.data.path = '';
      n.data.url =
        n.data.kind === 'websocket'
          ? origin.replace(/^http/, 'ws') + `/api/public/${slug}/ws/${n.id}`
          : '';
    }
    if (n.props.mapToken && !n.props.mapToken.startsWith('pk.')) n.props.mapToken = '';
  }
  return project;
}
async function api(request, env) {
  const url = new URL(request.url),
    path = url.pathname,
    db = env.DB;
  csrf(request, env);
  if (path === '/api/examples/metrics')
    return json({
      rows: [
        { name: '浦东新区', value: 98.6, secondary: 94.2 },
        { name: '黄浦区', value: 96.4, secondary: 91.6 },
        { name: '徐汇区', value: 94.2, secondary: 89.3 },
        { name: '静安区', value: 92.8, secondary: 87.4 },
      ],
      source: 'demo',
      updatedAt: Date.now(),
    });
  if (path === '/api/examples/ws') {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return json({ error: '这是演示 WebSocket 推送地址' }, 426);
    const pair = new WebSocketPair(),
      [client, server] = Object.values(pair);
    server.accept();
    let tick = 0;
    const send = () => {
      try {
        server.send(
          JSON.stringify({
            rows: [
              { name: '节点 A', value: 120 + (tick % 20) },
              { name: '节点 B', value: 160 + (tick % 30) },
              { name: '节点 C', value: 140 + (tick % 15) },
            ],
            source: 'demo',
            updatedAt: Date.now(),
          })
        );
        tick++;
      } catch {
        clearInterval(timer);
      }
    };
    const timer = setInterval(send, 3000);
    server.addEventListener('close', () => clearInterval(timer));
    server.addEventListener('error', () => clearInterval(timer));
    send();
    return new Response(null, { status: 101, webSocket: client });
  }
  if (path === '/api/session')
    return json({ user: identity(request, env), signInUrl: '/signin-with-chatgpt?return_to=%2F' });
  if (path.startsWith('/api/agent/')) return agentApi(request, env, identity(request, env));
  if (path === '/api/health')
    return json({ status: 'ready', database: !!db, storage: !!env.BUCKET });
  if (!db) fail('云端数据库尚未配置，本机编辑与导出仍可使用', 503);
  if (path === '/api/projects' && request.method === 'GET') {
    const user = requireUser(request, env);
    return json(
      (
        await db
          .prepare(
            'SELECT id,name,updated_at FROM screen_projects WHERE owner_id=? ORDER BY updated_at DESC LIMIT 100'
          )
          .bind(user.id)
          .all()
      ).results
    );
  }
  if (path === '/api/projects' && request.method === 'POST') {
    const user = requireUser(request, env),
      input = await body(request),
      p = checkedProject(input.project);
    await ownedProject(db, p.id, user);
    const s = saveStatements(db, p, user, '云端保存');
    await db.batch(s.statements);
    return json({ id: p.id });
  }
  if (/^\/api\/projects\/[^/]+$/.test(path)) {
    const user = requireUser(request, env),
      row = await db
        .prepare('SELECT config_json FROM screen_projects WHERE id=? AND owner_id=?')
        .bind(path.split('/')[3], user.id)
        .first();
    if (!row) fail('项目不存在', 404);
    return json({ project: JSON.parse(row.config_json) });
  }
  if (path === '/api/versions' && request.method === 'GET') {
    const user = requireUser(request, env);
    return json(
      (
        await db
          .prepare(
            'SELECT id,name,created_at FROM screen_versions WHERE project_id=? AND owner_id=? ORDER BY created_at DESC LIMIT 50'
          )
          .bind(url.searchParams.get('projectId'), user.id)
          .all()
      ).results
    );
  }
  if (path === '/api/versions' && request.method === 'POST') {
    const user = requireUser(request, env),
      input = await body(request),
      p = checkedProject(input.project);
    await ownedProject(db, p.id, user);
    const s = saveStatements(db, p, user, input.name);
    await db.batch(s.statements);
    return json({ id: s.versionId, name: input.name || '云端快照', created_at: s.now });
  }
  if (/^\/api\/versions\/[^/]+$/.test(path)) {
    const user = requireUser(request, env),
      row = await db
        .prepare('SELECT config_json,name FROM screen_versions WHERE id=? AND owner_id=?')
        .bind(path.split('/')[3], user.id)
        .first();
    if (!row) fail('版本不存在或无访问权限', 404);
    return json({ project: JSON.parse(row.config_json), name: row.name });
  }
  if (path === '/api/metrics' && request.method === 'PUT') {
    const user = requireUser(request, env),
      input = await body(request);
    if (
      typeof input.projectId !== 'string' ||
      !Array.isArray(input.rows) ||
      input.rows.length > 2000
    )
      fail('数据表格式不正确');
    await ownedProject(db, input.projectId, user);
    const f = input.fields || { name: 'name', value: 'value', secondary: 'secondary' },
      rows = input.rows.slice(0, 2000),
      statements = [
        db
          .prepare('DELETE FROM screen_metrics_private WHERE owner_id=? AND project_id=?')
          .bind(user.id, input.projectId),
        ...rows.map((r) =>
          db
            .prepare(
              'INSERT INTO screen_metrics_private (id,owner_id,project_id,name,value,secondary,region) VALUES (?,?,?,?,?,?,?)'
            )
            .bind(
              crypto.randomUUID(),
              user.id,
              input.projectId,
              String(r[f.name] ?? '').slice(0, 200),
              Number(r[f.value]) || 0,
              Number(r[f.secondary]) || 0,
              String(r.region ?? '')
            )
        ),
      ];
    for (let i = 0; i < statements.length; i += 80) await db.batch(statements.slice(i, i + 80));
    return json({ rows: rows.length });
  }
  if (path === '/api/query' && request.method === 'POST') {
    const user = requireUser(request, env),
      input = await body(request);
    return json(await querySql(db, user.id, input.projectId, input.query, input.params));
  }
  if (path === '/api/assets' && request.method === 'POST') {
    const user = requireUser(request, env);
    if (!env.BUCKET) fail('云端素材存储尚未配置', 503);
    if (Number(request.headers.get('content-length')) > 51 * 1024 * 1024)
      fail('单个素材最大 50 MB', 413);
    if (!request.headers.get('Content-Type')?.startsWith('multipart/form-data'))
      fail('请使用文件表单上传素材');
    const form = await request.formData(),
      file = form.get('file'),
      id = form.get('id'),
      projectId = form.get('projectId');
    if (
      !file ||
      typeof file === 'string' ||
      file.size > 50 * 1024 * 1024 ||
      !/^[-a-z0-9]{10,80}$/i.test(id || '') ||
      !projectId
    )
      fail('素材文件或标识不正确');
    const ext = file.name.split('.').at(-1).toLowerCase();
    if (!['glb', 'gltf', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm', 'svg'].includes(ext))
      fail('不支持这个文件类型');
    await ownedProject(db, projectId, user);
    const previous = await db
      .prepare('SELECT owner_id FROM screen_media WHERE id=?')
      .bind(id)
      .first();
    if (previous && previous.owner_id !== user.id) fail('无权覆盖这个素材', 403);
    const mime = {
        svg: 'image/svg+xml',
        glb: 'model/gltf-binary',
        gltf: 'model/gltf+json',
        png: 'image/png',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        webp: 'image/webp',
        gif: 'image/gif',
        mp4: 'video/mp4',
        webm: 'video/webm',
      }[ext],
      objectKey = user.id + '/' + id;
    let content = file.stream();
    if (ext === 'svg') {
      if (file.size > 2 * 1024 * 1024) fail('SVG 素材最大 2 MB');
      const text = await file.text();
      content = text;
      if (
        /<\s*(script|foreignObject|iframe|object|embed)\b|\bon\w+\s*=|(?:href)\s*=\s*['"](?!#)|javascript:/i.test(
          text
        )
      )
        fail('SVG 包含不支持的脚本或外部引用');
    }
    await env.BUCKET.put(objectKey, content, { httpMetadata: { contentType: mime } });
    await db
      .prepare(
        'INSERT INTO screen_media (id,owner_id,project_id,name,mime,size,object_key,created_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,mime=excluded.mime,size=excluded.size,object_key=excluded.object_key'
      )
      .bind(id, user.id, projectId, file.name.slice(0, 150), mime, file.size, objectKey, Date.now())
      .run();
    return json({ id, url: '/api/assets/' + id });
  }
  if (/^\/api\/assets\/[^/]+$/.test(path)) {
    const user = requireUser(request, env),
      row = await db
        .prepare('SELECT * FROM screen_media WHERE id=? AND owner_id=?')
        .bind(path.split('/')[3], user.id)
        .first();
    return mediaResponse(row, request, env);
  }
  if (path === '/api/publish' && request.method === 'POST') {
    const user = requireUser(request, env),
      input = await body(request),
      p = checkedProject(input.project);
    await ownedProject(db, p.id, user);
    if (!['public', 'password', 'token'].includes(input.mode)) fail('访问方式不正确');
    if (
      input.mode === 'password' &&
      (typeof input.password !== 'string' ||
        input.password.length < 6 ||
        input.password.length > 256)
    )
      fail('查看密码需为 6–256 位');
    const existing = await db
        .prepare('SELECT id,slug FROM screen_publications WHERE owner_id=? AND project_id=?')
        .bind(user.id, p.id)
        .first(),
      slug = existing?.slug || randomSecret(9),
      publicationId = existing?.id || crypto.randomUUID(),
      salt = input.mode === 'password' ? randomSecret(16) : null,
      passHash = salt ? await passwordHash(input.password, salt) : null,
      token = input.mode === 'token' ? randomSecret(24) : null,
      tokenHash = token ? await hash(token) : null,
      snapshot = saveStatements(
        db,
        p,
        user,
        '发布快照 · ' + new Date().toISOString().slice(0, 16).replace('T', ' ')
      );
    const mediaIds = (
      await db.prepare('SELECT id FROM screen_media WHERE owner_id=?').bind(user.id).all()
    ).results.map((r) => r.id);
    for (const a of p.assets)
      if (!mediaIds.includes(a.id)) fail('素材“' + a.name + '”未同步，请重新上传后发布');
    await db.batch([
      ...snapshot.statements,
      db
        .prepare(
          'INSERT INTO screen_publications (id,project_id,owner_id,slug,name,config_json,mode,password_salt,password_hash,token_hash,session_secret,version_id,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,config_json=excluded.config_json,mode=excluded.mode,password_salt=excluded.password_salt,password_hash=excluded.password_hash,token_hash=excluded.token_hash,session_secret=excluded.session_secret,version_id=excluded.version_id,updated_at=excluded.updated_at'
        )
        .bind(
          publicationId,
          p.id,
          user.id,
          slug,
          p.name,
          JSON.stringify(p),
          input.mode,
          salt,
          passHash,
          tokenHash,
          randomSecret(),
          snapshot.versionId,
          snapshot.now
        ),
    ]);
    const origin =
      env.LOCAL_DEV === 'true' ? request.headers.get('origin') || url.origin : url.origin;
    return json({
      url: origin + '/view/' + slug + (token ? '?token=' + token : ''),
      slug,
      versionId: snapshot.versionId,
    });
  }
  if (path.startsWith('/api/public/')) {
    const parts = path.split('/'),
      slug = parts[3],
      pub = await publication(db, slug);
    if (parts[4] === 'unlock' && request.method === 'POST') {
      const input = await body(request),
        ip = request.headers.get('cf-connecting-ip') || 'unknown',
        window = Math.floor(Date.now() / 600000),
        attemptId = slug + ':' + window + ':' + (await hash(ip)).slice(0, 20);
      await db
        .prepare(
          'INSERT INTO screen_access_attempts (id,window_start,count) VALUES (?,?,1) ON CONFLICT(id) DO UPDATE SET count=count+1'
        )
        .bind(attemptId, Date.now())
        .run();
      const attempt = await db
        .prepare('SELECT count FROM screen_access_attempts WHERE id=?')
        .bind(attemptId)
        .first();
      if (attempt.count > 12) fail('尝试次数过多，请 10 分钟后重试', 429);
      const passed =
        pub.mode === 'public' ||
        (pub.mode === 'password' &&
          typeof input.password === 'string' &&
          input.password.length <= 256 &&
          equal(await passwordHash(input.password, pub.password_salt), pub.password_hash)) ||
        (pub.mode === 'token' &&
          typeof input.token === 'string' &&
          equal(await hash(input.token), pub.token_hash));
      if (!passed) fail(pub.mode === 'token' ? '访问令牌不正确' : '查看密码不正确', 401);
      const value = await sessionCookie(pub);
      return json({ ok: true }, 200, {
        'Set-Cookie': `astra_${slug}=${value}; HttpOnly; SameSite=Lax; Path=/api/public/${slug}; Max-Age=3600${url.protocol === 'https:' ? '; Secure' : ''}`,
      });
    }
    if (!(await hasGrant(request, pub)))
      return json({ error: '需要验证后查看', mode: pub.mode }, 401);
    const p = JSON.parse(pub.config_json);
    if (parts[4] === 'assets') {
      const assetId = parts[5];
      if (!p.assets.some((a) => a.id === assetId)) fail('素材不存在', 404);
      const row = await db
        .prepare('SELECT * FROM screen_media WHERE id=? AND owner_id=?')
        .bind(assetId, pub.owner_id)
        .first();
      return mediaResponse(row, request, env);
    }
    if (parts[4] === 'query' && request.method === 'POST') {
      const input = await body(request),
        node = p.nodes.find((n) => n.id === input.nodeId);
      if (!node) fail('数据组件不存在', 404);
      const variables = { ...p.variables, ...input.variables };
      if (node.data.kind === 'sql')
        return json(
          await querySql(
            db,
            pub.owner_id,
            p.id,
            node.data.sql,
            JSON.parse(node.data.params || '[]')
          )
        );
      if (node.data.kind === 'http') return json(await queryHttp(node.data, variables));
      fail('这个组件没有远程查询', 400);
    }
    if (parts[4] === 'ws') {
      const node = p.nodes.find((n) => n.id === parts[5]);
      if (!node || node.data.kind !== 'websocket') fail('实时数据源不存在', 404);
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
        fail('需要 WebSocket 连接', 426);
      const target = new URL(node.data.url);
      target.protocol = target.protocol === 'wss:' ? 'https:' : 'http:';
      assertPublicUrl(target.href);
      return fetch(target.href, { headers: { Upgrade: 'websocket' } });
    }
    if (parts.length === 4 && request.method === 'GET')
      return json({ project: sanitizePublished(p, slug, url.origin) });
  }
  fail('接口不存在', 404);
}
async function mediaResponse(row, request, env) {
  if (!row || !env.BUCKET) fail('素材不存在', 404);
  const object = await env.BUCKET.get(row.object_key, { range: request.headers });
  if (!object) fail('素材文件不存在', 404);
  const headers = new Headers({
    'Content-Type': row.mime,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=60',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  });
  object.writeHttpMetadata(headers);
  headers.set('Content-Type', row.mime);
  headers.set('ETag', object.httpEtag);
  headers.set('Accept-Ranges', 'bytes');
  if (object.range && request.headers.has('range')) {
    headers.set(
      'Content-Range',
      `bytes ${object.range.offset}-${object.range.offset + object.range.length - 1}/${object.size}`
    );
    headers.set('Content-Length', String(object.range.length));
    return new Response(object.body, { status: 206, headers });
  }
  return new Response(object.body, { headers });
}
/**
 * 解析并校验允许跨域访问的前端 Origin（仅在配置了 `env.CORS_ORIGIN` 时生效；未配置时保持严格同源策略）。
 * @param {Request} request
 * @param {Record<string, any>} env
 * @returns {string} 允许返回的 Origin，空字符串表示不附加跨域头
 */
function resolveCorsOrigin(request, env) {
  const configured = String(env?.CORS_ORIGIN || '').trim();
  if (!configured) return '';
  const origin = request.headers.get('Origin') || '';
  if (!origin) return '';
  if (configured === '*') return origin;
  const allowList = configured
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return allowList.includes(origin) ? origin : '';
}

/**
 * 为独立后端响应按需附加 CORS 响应头。
 * @param {Request} request
 * @param {Record<string, any>} env
 * @param {Response} response
 * @returns {Response}
 */
function withCors(request, env, response) {
  const allowedOrigin = resolveCorsOrigin(request, env);
  if (!allowedOrigin) return response;
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', allowedOrigin);
  headers.set('Access-Control-Allow-Credentials', 'true');
  headers.set('Vary', 'Origin');
  headers.set(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, oai-authenticated-user-id'
  );
  headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request, env, ctx) {
    try {
      // 前后端独立部署且启用了 CORS_ORIGIN 时，放行浏览器预检请求
      if (request.method === 'OPTIONS' && resolveCorsOrigin(request, env)) {
        return withCors(request, env, new Response(null, { status: 204 }));
      }
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/')) {
        return withCors(request, env, await api(request, env));
      }
      if (env.ASSETS) {
        const response = await env.ASSETS.fetch(request);
        if (response.status !== 404) return response;
        return env.ASSETS.fetch(new Request(new URL('/index.html', url), request));
      }
      // 纯后端 API 独立运行模式：返回清晰的服务健康状态而非 ASSETS 缺失报错
      return withCors(
        request,
        env,
        json({
          service: 'big-screen-astra-pro-server',
          mode: 'api-only',
          status: 'ok',
          endpoints: [
            '/api/session',
            '/api/projects',
            '/api/versions',
            '/api/publish',
            '/api/agent',
          ],
        })
      );
    } catch (e) {
      if (!e.status) console.error('Astra server error', e);
      return withCors(
        request,
        env,
        json({ error: e.status ? e.message : '服务暂时不可用，请稍后重试' }, e.status || 500)
      );
    }
  },
};
