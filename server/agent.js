import { localizedCompletion } from './reply-language.js';
import { replyLanguage } from './shared/workbench/agent/language.js';
import { consumeCompletionStream, completionResponse } from './agent-stream.js';
import { providers, providerById, DEFAULT_MODEL } from './shared/workbench/agent/providers.js';
import { toolDefinitions } from './shared/workbench/agent/contracts.js';
import { DESIGN_SYSTEM_PROMPT } from './shared/workbench/agent/prompt.js';
import { assertPublicUrl } from './security.js';
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
const fail = (message, status = 400, code = 'AGENT_ERROR', retryAfter) => {
  throw Object.assign(new Error(message), { status, code, retryAfter });
};
const ready = new WeakMap();
async function init(db) {
  if (!db) fail('智能体服务需要 D1 数据库', 503);
  if (!ready.has(db))
    ready.set(
      db,
      db
        .batch([
          db.prepare(
            'CREATE TABLE IF NOT EXISTS screen_agent_settings (owner_id TEXT PRIMARY KEY, config_json TEXT NOT NULL, updated_at INTEGER NOT NULL)'
          ),
          db.prepare(
            'CREATE TABLE IF NOT EXISTS screen_agent_limits (id TEXT PRIMARY KEY, calls INTEGER NOT NULL, expires_at INTEGER NOT NULL)'
          ),
        ])
        .catch((e) => {
          ready.delete(db);
          throw e;
        })
    );
  await ready.get(db);
}
async function keyMaterial(env) {
  if (!/^[a-f0-9]{64}$/i.test(env.AGENT_ENCRYPTION_KEY || ''))
    fail('服务端尚未配置 AGENT_ENCRYPTION_KEY，暂时不能保存模型密钥', 503);
  return crypto.subtle.importKey(
    'raw',
    Uint8Array.from(env.AGENT_ENCRYPTION_KEY.match(/../g), (x) => parseInt(x, 16)),
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt']
  );
}
export async function encryptKey(value, env, owner, profile) {
  const iv = crypto.getRandomValues(new Uint8Array(12)),
    key = await keyMaterial(env);
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(owner + ':' + profile) },
    key,
    new TextEncoder().encode(value)
  );
  return { iv: Array.from(iv), data: Array.from(new Uint8Array(data)) };
}
export async function decryptKey(value, env, owner, profile) {
  try {
    const data = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: new Uint8Array(value.iv),
        additionalData: new TextEncoder().encode(owner + ':' + profile),
      },
      await keyMaterial(env),
      new Uint8Array(value.data)
    );
    return new TextDecoder().decode(data);
  } catch {
    fail('密钥无法解密，请在设置中重新保存', 409);
  }
}
async function readSettings(db, owner) {
  const row = await db
    .prepare('SELECT config_json FROM screen_agent_settings WHERE owner_id=?')
    .bind(owner)
    .first();
  try {
    return row ? JSON.parse(row.config_json) : { activeProfile: 'server-default', profiles: [] };
  } catch {
    return { activeProfile: 'server-default', profiles: [] };
  }
}
function defaults(env, user) {
  return (
    !!env.AGENT_DEFAULT_API_KEY &&
    (env.LOCAL_DEV === 'true' ||
      (!!env.AGENT_DEFAULT_OWNER_ID && user.id === env.AGENT_DEFAULT_OWNER_ID) ||
      (!!env.AGENT_DEFAULT_OWNER_EMAIL &&
        user.email?.toLowerCase() === env.AGENT_DEFAULT_OWNER_EMAIL.toLowerCase()))
  );
}
function publicSettings(settings, env, user) {
  const profiles = settings.profiles.map(({ encryptedKey, ...p }) => ({
    ...p,
    hasKey: !!encryptedKey,
  }));
  if (defaults(env, user))
    profiles.unshift({
      id: 'server-default',
      name: '工作空间默认模型',
      provider: 'openrouter',
      baseUrl: providerById('openrouter').baseUrl,
      model: env.AGENT_DEFAULT_MODEL || DEFAULT_MODEL,
      hasKey: true,
      managed: true,
    });
  return {
    activeProfile: profiles.some((p) => p.id === settings.activeProfile)
      ? settings.activeProfile
      : profiles[0]?.id || '',
    profiles,
    providers,
    defaultAvailable: defaults(env, user),
    secretStorage: 'AES-GCM · 服务端加密',
    maxRounds: 16,
  };
}
export function checkedEndpoint(base) {
  let u;
  try {
    u = new URL(base);
  } catch {
    fail('请输入有效的 HTTPS API 地址');
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash)
    fail('接口地址仅支持不带凭据和参数的 HTTPS URL');
  try {
    assertPublicUrl(u.href);
  } catch {
    fail('模型接口不允许访问本机或私有网络');
  }
  return u.href.replace(/\/+$/, '');
}
async function profileFor(settings, id, env, user, model) {
  let p, key;
  if (id === 'server-default') {
    if (!defaults(env, user)) fail('默认模型仅供工作空间所有者使用，请保存自己的模型配置', 403);
    p = { ...providerById('openrouter'), model: env.AGENT_DEFAULT_MODEL || DEFAULT_MODEL };
    key = env.AGENT_DEFAULT_API_KEY;
  } else {
    const saved = settings.profiles.find((p) => p.id === id);
    if (!saved?.encryptedKey) fail('请先配置模型和 API Key', 409);
    p = { ...providerById(saved.provider), ...saved };
    key = await decryptKey(saved.encryptedKey, env, user.id, saved.id);
  }
  const selected = model || p.model;
  if (
    typeof selected !== 'string' ||
    !selected.trim() ||
    selected.length > 180 ||
    /[\r\n]/.test(selected)
  )
    fail('请选择有效的模型 ID');
  return { ...p, key, model: selected, baseUrl: checkedEndpoint(p.baseUrl) };
}
function toolSignature(call) {
  const signature = call.extra_content?.google?.thought_signature;
  return typeof signature === 'string' && signature.length < 100000
    ? { extra_content: { google: { thought_signature: signature } } }
    : {};
}
function reasoningSignature(message) {
  const state = message.reasoning_details;
  if (!Array.isArray(state)) return {};
  const details = state.filter((d) => d && d.type === 'reasoning.encrypted');
  return JSON.stringify(details).length < 100000 ? { reasoning_details: details } : {};
}
export function normalizeMessages(messages) {
  if (!Array.isArray(messages) || !messages.length || messages.length > 100)
    fail('对话格式无效或轮次过长');
  const clean = [];
  let toolIds = new Set();
  for (const m of messages) {
    if (!['user', 'assistant', 'tool'].includes(m.role)) fail('不支持的对话角色');
    if (m.role === 'tool') {
      if (!toolIds.has(m.tool_call_id)) fail('工具结果没有对应的调用');
      toolIds.delete(m.tool_call_id);
      clean.push({
        role: 'tool',
        tool_call_id: m.tool_call_id,
        content: String(m.content || '').slice(0, 100000),
      });
      continue;
    }
    if (toolIds.size) fail('上一轮工具结果不完整');
    const item = {
      role: m.role,
      content: typeof m.content === 'string' ? m.content.slice(0, 120000) : '',
      ...reasoningSignature(m),
    };
    if (m.role === 'assistant' && Array.isArray(m.tool_calls)) {
      item.tool_calls = m.tool_calls.slice(0, 20).map((c) => {
        if (
          typeof c.id !== 'string' ||
          !c.id ||
          toolIds.has(c.id) ||
          !toolDefinitions.some((t) => t.function.name === c.function?.name)
        )
          fail('工具调用格式无效');
        toolIds.add(c.id);
        let args =
          typeof c.function.arguments === 'string'
            ? c.function.arguments
            : JSON.stringify(c.function.arguments || {});
        if (args.length > 80000) fail('工具参数过大');
        return {
          id: c.id,
          type: 'function',
          function: { name: c.function.name, arguments: args },
          ...toolSignature(c),
        };
      });
    }
    clean.push(item);
  }
  if (toolIds.size) fail('缺少工具执行结果');
  return clean;
}
export function anthropicRequest(messages, tools, model, maxTokens) {
  const system = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n'),
    converted = [];
  for (const m of messages.filter((m) => m.role !== 'system')) {
    let role = m.role === 'tool' ? 'user' : m.role,
      content = [];
    if (m.role === 'tool')
      content = [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: m.content }];
    else {
      if (m.content) content.push({ type: 'text', text: m.content });
      for (const c of m.tool_calls || [])
        content.push({
          type: 'tool_use',
          id: c.id,
          name: c.function.name,
          input: JSON.parse(c.function.arguments || '{}'),
        });
    }
    if (!content.length) content = [{ type: 'text', text: '继续' }];
    if (converted.at(-1)?.role === role) converted.at(-1).content.push(...content);
    else converted.push({ role, content });
  }
  return {
    model,
    max_tokens: maxTokens,
    system,
    messages: converted,
    tools: tools.map((t) => ({
      name: t.function.name,
      description: t.function.description,
      input_schema: t.function.parameters,
    })),
  };
}
async function boundedText(response, max) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let text = '',
    bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > max) {
        await reader.cancel();
        fail('模型响应过大，请减少单次输出', 502, 'PROVIDER_RESPONSE_TOO_LARGE');
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}
async function fetchProvider(url, options) {
  let response;
  try {
    response = await fetch(url, { ...options, redirect: 'manual' });
  } catch {
    if (options.signal?.aborted)
      fail('模型请求已停止或超时，可继续完成草稿', 504, 'PROVIDER_TIMEOUT');
    fail('模型接口连接失败，请检查网络与接口地址', 502, 'PROVIDER_NETWORK');
  }
  if (!response.ok) {
    const status = response.status,
      retryAfter = Math.min(60, Math.max(1, Number(response.headers.get('Retry-After')) || 2));
    try {
      await response.body?.cancel();
    } catch {}
    if (status === 401 || status === 403)
      fail('模型鉴权失败，请在模型设置中检查该厂商的 API Key', 422, 'PROVIDER_AUTH');
    if (status === 404)
      fail('模型或接口不存在，请刷新模型列表或检查模型 ID', 422, 'PROVIDER_MODEL');
    if (status === 402) fail('模型账户余额不足，请检查模型账户', 402, 'PROVIDER_CREDIT');
    if (status === 400 || status === 422)
      fail('模型不接受当前请求，请检查模型 ID 与工具调用支持', 422, 'PROVIDER_REQUEST');
    if (status === 429)
      fail('模型厂商限流，请稍后继续完成草稿', 429, 'PROVIDER_RATE_LIMIT', retryAfter);
    fail('模型接口暂时不可用（HTTP ' + status + '）', 502, 'PROVIDER_UNAVAILABLE');
  }
  return response;
}
async function fetchJson(url, options) {
  const response = await fetchProvider(url, options);
  const content = await boundedText(response, 2 * 1024 * 1024);
  try {
    return JSON.parse(content);
  } catch {
    fail('模型返回的内容不是有效 JSON', 502, 'PROVIDER_JSON');
  }
}
export async function modelCompletion(
  profile,
  messages,
  signal,
  { test = false, finalOnly = false, maxOutputTokens, onDelta, onReset } = {}
) {
  const tools = test
    ? [
        {
          type: 'function',
          function: {
            name: 'connection_check',
            description: '确认工具调用兼容',
            parameters: { type: 'object', properties: {}, additionalProperties: false },
          },
        },
      ]
    : toolDefinitions;
  const maxTokens = test ? 128 : maxOutputTokens || (finalOnly ? 1200 : 8000),
    anthropic = profile.protocol === 'anthropic',
    url = profile.baseUrl + (anthropic ? '/messages' : '/chat/completions');
  const request = anthropic
    ? anthropicRequest(messages, tools, profile.model, maxTokens)
    : {
        model: profile.model,
        messages,
        tools,
        ...(profile.provider === 'openai' || profile.id === 'openai'
          ? { max_completion_tokens: maxTokens }
          : { max_tokens: maxTokens }),
        tool_choice: test ? { type: 'function', function: { name: 'connection_check' } } : 'auto',
        ...(profile.id === 'openrouter' || profile.provider === 'openrouter'
          ? { reasoning: { effort: 'low', exclude: true } }
          : {}),
      };
  if (finalOnly) {
    if (anthropic) {
      request.tool_choice = { type: 'none' };
    } else request.tool_choice = 'none';
  }
  if (onDelta) {
    request.stream = true;
    if (!anthropic) request.stream_options = { include_usage: true };
  }
  if (test && anthropic) request.tool_choice = { type: 'tool', name: 'connection_check' };
  const response = await fetchProvider(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(anthropic
        ? { 'x-api-key': profile.key, 'anthropic-version': '2023-06-01' }
        : { Authorization: 'Bearer ' + profile.key }),
      ...(profile.id === 'openrouter' || profile.provider === 'openrouter'
        ? {
            'HTTP-Referer': 'https://yinweinidongle.github.io/big-screen-astra/',
            'X-Title': 'Astra Studio',
          }
        : {}),
    },
    body: JSON.stringify(request),
    signal,
  });
  if (onDelta && response.headers.get('content-type')?.includes('text/event-stream'))
    return consumeCompletionStream(response, { anthropic, onDelta, onReset, signal });
  let data;
  try {
    data = JSON.parse(await boundedText(response, 2 * 1024 * 1024));
  } catch (e) {
    if (e.status) throw e;
    fail('模型没有返回有效回复', 502, 'PROVIDER_JSON');
  }
  if (anthropic) {
    const content = data.content || [];
    return {
      message: {
        role: 'assistant',
        content: content
          .filter((c) => c.type === 'text')
          .map((c) => c.text)
          .join('\n'),
        tool_calls: content
          .filter((c) => c.type === 'tool_use')
          .map((c) => ({
            id: c.id,
            type: 'function',
            function: { name: c.name, arguments: JSON.stringify(c.input) },
          })),
      },
      usage: {
        input_tokens: data.usage?.input_tokens || 0,
        output_tokens: data.usage?.output_tokens || 0,
      },
      finishReason: data.stop_reason,
    };
  }
  const msg = data.choices?.[0]?.message;
  if (!msg) fail('模型没有返回可用的回复', 502);
  return {
    message: {
      role: 'assistant',
      content: typeof msg.content === 'string' ? msg.content : '',
      ...reasoningSignature(msg),
      tool_calls: (msg.tool_calls || []).map((c) => ({
        id: c.id,
        type: 'function',
        ...toolSignature(c),
        function: {
          name: c.function?.name,
          arguments:
            typeof c.function?.arguments === 'string'
              ? c.function.arguments
              : JSON.stringify(c.function?.arguments || {}),
        },
      })),
    },
    usage: {
      input_tokens: data.usage?.prompt_tokens || 0,
      output_tokens: data.usage?.completion_tokens || 0,
    },
    finishReason: data.choices?.[0]?.finish_reason,
  };
}
const pruned = new WeakMap();
async function rateLimit(db, user) {
  const now = Date.now(),
    windows = [
      [600000, 60],
      [86400000, 600],
    ],
    statements = [];
  for (const [ms] of windows) {
    const id = user.id + ':' + ms + ':' + Math.floor(now / ms);
    statements.push(
      db
        .prepare(
          'INSERT INTO screen_agent_limits (id,calls,expires_at) VALUES (?,1,?) ON CONFLICT(id) DO UPDATE SET calls=calls+1'
        )
        .bind(id, now + ms),
      db.prepare('SELECT calls FROM screen_agent_limits WHERE id=?').bind(id)
    );
  }
  const result = await db.batch(statements);
  for (let i = 0; i < windows.length; i++)
    if (result[i * 2 + 1].results[0].calls > windows[i][1])
      fail('智能体请求较频繁，请稍后继续', 429, 'RATE_LIMITED', 30);
  if (now - (pruned.get(db) || 0) > 60000) {
    pruned.set(db, now);
    await db
      .prepare('DELETE FROM screen_agent_limits WHERE expires_at<?')
      .bind(now - 86400000)
      .run();
  }
}
export async function agentApi(request, env, user) {
  if (!user)
    return json(
      {
        error: '登录后使用智能创作。模型密钥只保存在服务端。',
        code: 'SIGN_IN_REQUIRED',
        signInUrl: '/signin-with-chatgpt?return_to=%2F%3Fassistant%3D1',
      },
      401
    );
  try {
    await init(env.DB);
    const path = new URL(request.url).pathname,
      settings = await readSettings(env.DB, user.id);
    if (path === '/api/agent/settings' && request.method === 'GET')
      return json(publicSettings(settings, env, user));
    if (request.method !== 'POST') fail('不支持这个智能体接口', 404);
    const raw = await request.text();
    if (raw.length > 750000) fail('智能体请求过大，请缩小编辑范围', 413);
    let input;
    try {
      input = JSON.parse(raw);
    } catch {
      fail('请求必须为 JSON');
    }
    if (path === '/api/agent/settings') {
      if (input.activeProfile !== undefined && input.profile === undefined) {
        if (
          input.activeProfile !== 'server-default' &&
          !settings.profiles.some((p) => p.id === input.activeProfile)
        )
          fail('配置不存在');
        settings.activeProfile = input.activeProfile;
      }
      if (input.remove) {
        settings.profiles = settings.profiles.filter((p) => p.id !== input.remove);
      }
      if (input.profile) {
        const v = input.profile,
          provider = providerById(v.provider);
        if (!provider) fail('请选择支持的模型厂商');
        const id =
            typeof v.id === 'string' && /^[a-z0-9-]{1,80}$/i.test(v.id) && v.id !== 'server-default'
              ? v.id
              : crypto.randomUUID(),
          old = settings.profiles.find((p) => p.id === id);
        if (!old && settings.profiles.length >= 10) fail('最多保存 10 组模型配置');
        const baseUrl = checkedEndpoint(v.baseUrl || provider.baseUrl),
          model = String(v.model || '').trim();
        if (!model || model.length > 180) fail('请输入模型 ID');
        const profile = {
          id,
          name: String(v.name || provider.name).slice(0, 60),
          provider: provider.id,
          baseUrl,
          model,
        };
        if (typeof v.apiKey === 'string' && v.apiKey.trim()) {
          if (v.apiKey.length > 2048 || /[\r\n]/.test(v.apiKey)) fail('密钥格式不正确');
          profile.encryptedKey = await encryptKey(v.apiKey.trim(), env, user.id, id);
        } else if (old?.encryptedKey) {
          if (old.baseUrl !== baseUrl || old.provider !== provider.id)
            fail('更换接口地址或厂商后，请重新输入该接口的 API Key');
          profile.encryptedKey = old.encryptedKey;
        } else fail('请输入 API Key');
        settings.profiles = [...settings.profiles.filter((p) => p.id !== id), profile];
        settings.activeProfile = id;
      }
      await env.DB.prepare(
        'INSERT INTO screen_agent_settings (owner_id,config_json,updated_at) VALUES (?,?,?) ON CONFLICT(owner_id) DO UPDATE SET config_json=excluded.config_json,updated_at=excluded.updated_at'
      )
        .bind(user.id, JSON.stringify(settings), Date.now())
        .run();
      return json(publicSettings(settings, env, user));
    }
    const p = await profileFor(
      settings,
      input.profileId || settings.activeProfile,
      env,
      user,
      input.model
    );
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(55000)]);
    if (path === '/api/agent/models') {
      const d = await fetchJson(p.baseUrl + '/models', {
        headers:
          p.protocol === 'anthropic'
            ? { 'x-api-key': p.key, 'anthropic-version': '2023-06-01' }
            : { Authorization: 'Bearer ' + p.key },
        signal,
      });
      const models = (d.data || d.models || [])
        .filter((m) => !m.supported_parameters || m.supported_parameters.includes('tools'))
        .map((m) => ({
          id: m.id || m.name,
          name: m.name || m.display_name || m.id,
          tools: m.supported_parameters ? m.supported_parameters.includes('tools') : null,
        }))
        .slice(0, 1000);
      return json({ models });
    }
    await rateLimit(env.DB, user);
    if (path === '/api/agent/test') {
      const result = await modelCompletion(
        p,
        [{ role: 'user', content: '请调用 connection_check 确认函数工具可用。' }],
        signal,
        { test: true }
      );
      return json({
        ok: result.message.tool_calls.some((c) => c.function.name === 'connection_check'),
        model: p.model,
        provider: p.provider || p.id,
        usage: result.usage,
      });
    }
    if (path === '/api/agent/chat') {
      const messages = normalizeMessages(input.messages);
      const latestUser = [...messages].reverse().find((m) => m.role === 'user'),
        requestedReplyLanguage = input.replyLanguage || replyLanguage(latestUser?.content || '');
      if (latestUser)
        latestUser.content +=
          '\n\n<astra_reply_preferences>请回答以上请求。默认使用简体中文；只有以上请求明确要求用其他语言回复时才切换。历史答复或问题本身使用外语不代表要求用外语回复。</astra_reply_preferences>';
      const context = [
        {
          role: 'system',
          content:
            DESIGN_SYSTEM_PROMPT +
            '\n回复语言：默认简体中文。仅当最新用户请求明确指定其他语言时才切换。回复只描述已验证的实际结果。' +
            (input.finalOnly === true
              ? '\n本轮工具已完成，不能再调用工具。只用 1–3 句总结实际修改内容和重要未解决问题；不复述保留数量或评估过程，不展示计划、分数、工具名、卡片或 JSON。不要宣称宿主已经保存；通过检查后会自动应用。'
              : ''),
        },
        ...messages,
      ];
      const requireChinese = requestedReplyLanguage !== 'follow-user',
        complete = (options) =>
          localizedCompletion(
            (messages, completionOptions) =>
              modelCompletion(p, messages, options.signal || signal, completionOptions),
            context,
            { ...options, requireChinese, finalOnly: input.finalOnly === true }
          );
      if (input.stream === true) return completionResponse(complete, p.model, signal);
      const result = await complete({ signal });
      return json({ ...result, model: p.model });
    }
    fail('智能体接口不存在', 404);
  } catch (e) {
    return json(
      {
        error: e.status ? e.message : '智能体服务暂时不可用，请重试',
        code: e.code || 'AGENT_ERROR',
        ...(e.retryAfter ? { retryAfter: e.retryAfter } : {}),
      },
      e.status || 500
    );
  }
}
