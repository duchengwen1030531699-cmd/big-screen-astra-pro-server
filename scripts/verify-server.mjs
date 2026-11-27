import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { build } from 'esbuild';
import { createNode } from '../server/shared/workbench/catalog.js';
import { validateProject } from '../server/shared/workbench/schema.js';
import { scopedSql, assertPublicUrl } from '../server/security.js';

/** 构建供服务端接口回归测试使用的最小合法大屏项目。 */
function makeProject() {
  return validateProject({
    schema: 2,
    id: crypto.randomUUID(),
    name: 'Server Test Screen',
    width: 1920,
    height: 1080,
    theme: 'midnight',
    nodes: [createNode('text')],
  });
}
await build({
  entryPoints: ['server/index.js'],
  outfile: 'dist/server/test-worker.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
});
const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    scriptPath: 'dist/server/test-worker.js',
    compatibilityDate: '2026-10-21',
    d1Databases: ['DB'],
    r2Buckets: ['BUCKET'],
  })
);
try {
  const db = await mf.getD1Database('DB'),
    sql = await readFile('drizzle/0000_famous_vector.sql', 'utf8');
  for (const statement of sql
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean))
    await db.prepare(statement).run();
  async function req(path, { user, method = 'GET', body, cookie, origin } = {}) {
    return mf.dispatchFetch('http://astra.test' + path, {
      method,
      headers: {
        ...(user ? { 'oai-authenticated-user-id': user } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        ...(origin ? { Origin: origin } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }
  assert.equal((await req('/api/session')).status, 200);
  assert.equal((await req('/api/projects')).status, 401);
  assert.equal(
    (await req('/api/versions', { method: 'POST', body: { project: makeProject() } })).status,
    401
  );
  const p = makeProject();
  p.nodes[0].props.text = 'Protected project title';
  const first = await req('/api/versions', {
    user: 'owner-a',
    method: 'POST',
    body: { project: p, name: 'Before edit' },
  });
  assert.equal(first.status, 200);
  const version = await first.json();
  assert.equal((await req('/api/versions/' + version.id, { user: 'owner-b' })).status, 404);
  assert.equal((await req('/api/versions/' + version.id, { user: 'owner-a' })).status, 200);
  assert.equal(
    (await req('/api/versions', { user: 'owner-b', method: 'POST', body: { project: p } })).status,
    403
  );
  const rows = [
    { name: 'A区', value: 32, region: '东区' },
    { name: 'B区', value: 68, region: '西区' },
  ];
  assert.equal(
    (await req('/api/metrics', { user: 'owner-a', method: 'PUT', body: { projectId: p.id, rows } }))
      .status,
    200
  );
  let response = await req('/api/query', {
    user: 'owner-a',
    method: 'POST',
    body: {
      projectId: p.id,
      query: 'SELECT name,value FROM screen_metrics WHERE value > ? ORDER BY value DESC',
      params: [50],
    },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), [{ name: 'B区', value: 68 }]);
  response = await req('/api/query', {
    user: 'owner-b',
    method: 'POST',
    body: { projectId: p.id, query: 'SELECT name,value FROM screen_metrics' },
  });
  assert.deepEqual(await response.json(), [], 'SQL must be scoped to each owner');
  for (const query of [
    'DELETE FROM screen_metrics',
    'SELECT * FROM screen_projects',
    'SELECT * FROM screen_metrics; SELECT * FROM screen_projects',
    'SELECT * FROM screen_metrics -- comment',
    'SELECT * FROM screen_metrics UNION SELECT * FROM screen_projects',
  ])
    assert.throws(() => scopedSql(query, 'owner', 'p'));
  for (const url of [
    'http://localhost/x',
    'http://127.1/x',
    'http://169.254.169.254/x',
    'http://192.168.0.1/x',
    'file:///etc/passwd',
    'http://[::1]/x',
    'https://a.internal/x',
  ])
    assert.throws(() => assertPublicUrl(url));
  assertPublicUrl('https://example.com/data');
  response = await req('/api/publish', {
    user: 'owner-a',
    method: 'POST',
    body: { project: p, mode: 'password', password: 'test-pass-123' },
  });
  assert.equal(response.status, 200);
  const published = await response.json();
  let base = '/api/public/' + published.slug;
  response = await req(base);
  assert.equal(response.status, 401);
  assert(
    !(await response.text()).includes('Protected project title'),
    'Do not embed protected configurations in the public HTML'
  );
  assert.equal(
    (await req(base + '/unlock', { method: 'POST', body: { password: 'bad' } })).status,
    401
  );
  assert.equal(
    (
      await req(base + '/unlock', {
        method: 'POST',
        origin: 'https://other.test',
        body: { password: 'test-pass-123' },
      })
    ).status,
    403
  );
  response = await req(base + '/unlock', { method: 'POST', body: { password: 'test-pass-123' } });
  assert.equal(response.status, 200);
  let cookie = response.headers.get('set-cookie').split(';')[0];
  response = await req(base, { cookie });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).project.nodes[0].props.text, 'Protected project title');
  response = await req('/api/publish', {
    user: 'owner-a',
    method: 'POST',
    body: { project: p, mode: 'token' },
  });
  const tokenPublish = await response.json(),
    token = new URL(tokenPublish.url).searchParams.get('token');
  assert(token && token.length >= 32);
  assert.equal((await req(base, { cookie })).status, 401, 'Republishing rotates viewer grants');
  response = await req(base + '/unlock', { method: 'POST', body: { token } });
  assert.equal(response.status, 200);
  cookie = response.headers.get('set-cookie').split(';')[0];
  assert.equal((await req(base, { cookie })).status, 200);
  response = await req('/api/publish', {
    user: 'owner-a',
    method: 'POST',
    body: { project: p, mode: 'public' },
  });
  assert.equal(response.status, 200);
  assert.equal((await req(base)).status, 200);
  const versions = await (await req('/api/versions?projectId=' + p.id, { user: 'owner-a' })).json();
  assert(versions.length >= 4);
  const r2 = await mf.getR2Bucket('BUCKET');
  await r2.put('owner-a/asset-123', new Uint8Array([1, 2, 3]));
  await db
    .prepare(
      'INSERT INTO screen_media (id,owner_id,project_id,name,mime,size,object_key,created_at) VALUES (?,?,?,?,?,?,?,?)'
    )
    .bind(
      'asset-123',
      'owner-a',
      p.id,
      'test.glb',
      'model/gltf-binary',
      3,
      'owner-a/asset-123',
      Date.now()
    )
    .run();
  assert.equal((await req('/api/assets/asset-123', { user: 'owner-b' })).status, 404);
  assert.equal((await req('/api/assets/asset-123', { user: 'owner-a' })).status, 200);
  const ownerData = await (await req('/api/projects/' + p.id, { user: 'owner-a' })).json();
  assert.equal(ownerData.project.id, p.id);
  assert.equal((await req('/api/projects/' + p.id, { user: 'owner-b' })).status, 404);
  const sample = await readFile('fixtures/factory-sample.glb'),
    assetId = crypto.randomUUID(),
    form = new FormData();
  form.set('file', new Blob([sample], { type: 'model/gltf-binary' }), 'factory.glb');
  form.set('id', assetId);
  form.set('projectId', p.id);
  const uploadRequest = new Request('http://astra.test/api/assets', {
    method: 'POST',
    headers: { 'oai-authenticated-user-id': 'owner-a' },
    body: form,
  });
  response = await mf.dispatchFetch(uploadRequest.url, {
    method: 'POST',
    headers: Object.fromEntries(uploadRequest.headers),
    body: new Uint8Array(await uploadRequest.arrayBuffer()),
  });
  assert.equal(response.status, 200);
  p.assets = [
    {
      id: assetId,
      name: 'factory.glb',
      type: 'model',
      mime: 'model/gltf-binary',
      size: sample.length,
    },
  ];
  response = await req('/api/publish', {
    user: 'owner-a',
    method: 'POST',
    body: { project: p, mode: 'password', password: 'media-password' },
  });
  assert.equal(response.status, 200);
  assert.equal(
    (await req(base + '/assets/' + assetId)).status,
    401,
    'Uploaded media must share the screen access gate'
  );
  response = await req(base + '/unlock', { method: 'POST', body: { password: 'media-password' } });
  cookie = response.headers.get('set-cookie').split(';')[0];
  response = await req(base + '/assets/' + assetId, { cookie });
  assert.equal(response.status, 200);
  assert.equal((await response.arrayBuffer()).byteLength, sample.length);
  console.log(
    'Worker: real D1/R2, owner isolation, SQL scoping, read-only validation, password/Token gates, cookie rotation, CSRF, publication snapshots and rollback reads passed.'
  );
} finally {
  await mf.dispose();
  const { rm } = await import('node:fs/promises');
  await rm('dist/server/test-worker.js', { force: true });
}
