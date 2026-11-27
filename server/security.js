const encoder = new TextEncoder();
export const randomSecret = (n = 32) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (v) =>
    v.toString(16).padStart(2, '0')
  ).join('');
export const hex = (bytes) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
export async function hash(text) {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}
export async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  return hex(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: 100000 },
      key,
      256
    )
  );
}
export function equal(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  let difference = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return difference === 0;
}
async function signature(secret, payload) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(payload)));
}
export async function sessionCookie(publication) {
  const expiry = String(Math.floor(Date.now() / 1000) + 3600),
    sig = await signature(publication.session_secret, publication.slug + ':' + expiry);
  return expiry + '.' + sig;
}
export async function hasGrant(request, publication) {
  if (publication.mode === 'public') return true;
  const user = request.headers.get('oai-authenticated-user-id');
  if (user && user === publication.owner_id) return true;
  const cookies = request.headers.get('cookie') || '',
    match = cookies
      .split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith('astra_' + publication.slug + '='));
  if (!match) return false;
  const token = match.slice(match.indexOf('=') + 1),
    [expiry, sig] = token.split('.');
  if (
    !/^\d+$/.test(expiry) ||
    Number(expiry) < Date.now() / 1000 ||
    Number(expiry) > Date.now() / 1000 + 3700
  )
    return false;
  return equal(sig, await signature(publication.session_secret, publication.slug + ':' + expiry));
}
export function assertPublicUrl(value) {
  const u = new URL(value);
  if (
    !['https:', 'http:'].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.hash ||
    !['', '443', '80'].includes(u.port)
  )
    throw Error('仅支持公开 HTTP/HTTPS 数据接口');
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::' ||
    h === '::1' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    /^(127\.|10\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|224\.|23[4-9]\.|255\.)/.test(
      h
    ) ||
    h.includes(':')
  )
    throw Error('数据接口不允许指向本机或私有网络');
  return u;
}
const sqlWords = new Set(
  'select from screen_metrics where and or not null is in like between order by asc desc group having limit offset distinct as sum avg count min max round abs lower upper coalesce cast real integer text name value secondary region true false'.split(
    ' '
  )
);
export function scopedSql(query, owner, projectId, params = []) {
  if (
    typeof query !== 'string' ||
    query.length > 5000 ||
    !/^\s*select\b/i.test(query) ||
    /[;`]|--|\/\*|\*\//.test(query)
  )
    throw Error('仅支持单条只读 SELECT 查询');
  const code = query.replace(/'(?:''|[^'])*'/g, "''");
  if (!/\bfrom\s+screen_metrics\b/i.test(code)) throw Error('请查询 screen_metrics 数据表');
  for (const word of code.match(/[a-z_][a-z0-9_]*/gi) || [])
    if (!sqlWords.has(word.toLowerCase())) throw Error('不支持的 SQL 标识符：' + word);
  if (
    !Array.isArray(params) ||
    params.length > 30 ||
    params.some((p) => p !== null && !['string', 'number', 'boolean'].includes(typeof p))
  )
    throw Error('查询参数必须是简单值数组');
  const sql =
    'WITH screen_metrics AS (SELECT name,value,secondary,region FROM screen_metrics_private WHERE owner_id = ? AND project_id = ?) SELECT * FROM (' +
    query +
    ') LIMIT 2000';
  return { sql, params: [owner, projectId, ...params] };
}
