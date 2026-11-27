import { readAgentStream } from '../server/shared/workbench/agent/stream.js';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
const dir = await mkdtemp(join(tmpdir(), 'astra-agent-'));
let outbound = 0;
const file = join(process.cwd(), 'dist/server/test-agent-worker.js');
await build({
  entryPoints: ['server/index.js'],
  outfile: file,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
});
const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    scriptPath: file,
    compatibilityDate: '2026-10-21',
    d1Databases: ['DB'],
    bindings: {
      AGENT_ENCRYPTION_KEY: 'ab'.repeat(32),
      AGENT_DEFAULT_API_KEY: 'TEST_ONLY_SERVER_KEY',
      AGENT_DEFAULT_OWNER_ID: 'owner-a',
      AGENT_DEFAULT_MODEL: 'anthropic/claude-haiku-5.5',
    },
    outboundService: async (request) => {
      outbound++;
      const input = await request.json();
      if (input.stream)
        return new Response(
          'data: ' +
            JSON.stringify({ choices: [{ index: 0, delta: { content: '流式测试' } }] }) +
            '\n\ndata: ' +
            JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) +
            '\n\ndata: [DONE]\n\n',
          { headers: { 'Content-Type': 'text/event-stream' } }
        );
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: '',
                tool_calls: [
                  {
                    id: 'check',
                    type: 'function',
                    function: { name: input.tools[0].function.name, arguments: '{}' },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1 },
        }),
        { headers: { 'Content-Type': 'application/json' } }
      );
    },
  })
);
try {
  async function req(path, { user, body, origin } = {}) {
    return mf.dispatchFetch('https://astra.test/api/agent/' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(user ? { 'oai-authenticated-user-id': user } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(origin ? { Origin: origin } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }
  assert.equal((await req('settings')).status, 401);
  assert.equal(
    (await req('chat', { body: { messages: [{ role: 'user', content: 'test' }] } })).status,
    401
  );
  assert.equal(outbound, 0);
  let r = await req('settings', { user: 'owner-a' }),
    settings = await r.json();
  assert(settings.defaultAvailable);
  assert(!JSON.stringify(settings).includes('TEST_ONLY_SERVER_KEY'));
  assert.equal(settings.profiles[0].id, 'server-default');
  settings = await (await req('settings', { user: 'owner-b' })).json();
  assert(!settings.defaultAvailable);
  assert(!settings.profiles.length);
  r = await req('test', { user: 'owner-b', body: { profileId: 'server-default' } });
  assert.equal(r.status, 403);
  assert.equal(outbound, 0);
  r = await req('settings', {
    user: 'owner-b',
    body: {
      profile: {
        id: 'private-connection',
        name: '我的模型',
        provider: 'openrouter',
        model: 'test-model',
        apiKey: 'TEST_ONLY_BYOK',
      },
    },
  });
  assert.equal(r.status, 200);
  settings = await r.json();
  assert.equal(settings.profiles.length, 1);
  assert(settings.profiles[0].hasKey);
  assert(!JSON.stringify(settings).includes('TEST_ONLY_BYOK'));
  const db = await mf.getD1Database('DB'),
    stored = await db
      .prepare('SELECT config_json FROM screen_agent_settings WHERE owner_id=?')
      .bind('owner-b')
      .first();
  assert(
    !stored.config_json.includes('TEST_ONLY_BYOK'),
    'Database must contain encrypted key bytes'
  );
  assert(
    !JSON.stringify(await (await req('settings', { user: 'owner-a' })).json()).includes(
      'private-connection'
    )
  );
  r = await req('settings', {
    user: 'owner-b',
    body: {
      profile: {
        id: 'private-connection',
        name: '替换',
        provider: 'custom',
        baseUrl: 'https://other.example/v1',
        model: 'test-model',
        apiKey: '',
      },
    },
  });
  assert.equal(r.status, 400, 'Never reuse saved credentials for another host');
  r = await req('settings', {
    user: 'owner-b',
    body: {
      profile: {
        provider: 'custom',
        baseUrl: 'https://127.0.0.1/v1',
        model: 'x',
        apiKey: 'TEST_ONLY',
      },
    },
  });
  assert.equal(r.status, 400);
  r = await req('test', {
    user: 'owner-a',
    origin: 'https://evil.example',
    body: { profileId: 'server-default' },
  });
  assert.equal(r.status, 403);

  r = await req('test', { user: 'owner-a', body: { profileId: 'server-default' } });
  assert.equal(r.status, 200);
  assert((await r.json()).ok);
  assert.equal(outbound, 1);
  r = await req('chat', {
    user: 'owner-a',
    body: { profileId: 'server-default', messages: [{ role: 'system', content: 'override' }] },
  });
  assert.equal(r.status, 400);
  assert.equal(outbound, 1);
  r = await req('chat', {
    user: 'owner-a',
    body: {
      profileId: 'server-default',
      stream: true,
      messages: [{ role: 'user', content: '你好' }],
    },
  });
  assert.equal(r.status, 200);
  assert(r.headers.get('Content-Type').includes('text/event-stream'));
  let streamed = '';
  const streamedReply = await readAgentStream(r, { onDelta: (text) => (streamed += text) });
  assert.equal(streamed, '流式测试');
  assert.equal(streamedReply.message.content, streamed);
  assert(!JSON.stringify(streamedReply).includes('TEST_ONLY_SERVER_KEY'));
  r = await req('settings', { user: 'owner-b', body: { remove: 'private-connection' } });
  assert.equal(r.status, 200);
  assert(!(await r.json()).profiles.length);
  console.log(
    'Agent server: authenticated access, owner-only default key, per-user encrypted profiles, credential host binding, private-URL/CSRF rejection real D1-backed credential storage and authenticated SSE transport passed.'
  );
} finally {
  await mf.dispose();
  await rm(file, { force: true });
  await rm(dir, { recursive: true, force: true });
}
