export const CODE_LIMITS = Object.freeze({
  files: 20,
  fileSize: 60000,
  totalSize: 220000,
  objects: 400,
  vertices: 180000,
  instances: 3000,
  drawCalls: 240,
  triangles: 500000,
  sourceVersion: 1,
});
export function codePath(value) {
  if (
    typeof value !== 'string' ||
    value.length > 160 ||
    !/^([\w-]+\/)*[\w.-]+\.(js|glsl|vert|frag|json|html|css)$/.test(value) ||
    value.split('/').some((s) => s === '.' || s === '..')
  )
    throw Error('代码文件必须是工作区内的相对路径，支持 JS / GLSL / JSON / HTML / CSS');
  return value;
}
export function validateFiles(files) {
  if (!Array.isArray(files) || files.length > CODE_LIMITS.files)
    throw Error('每个组件最多 20 个代码文件');
  const ids = new Set();
  let size = 0;
  return files.map((f) => {
    const path = codePath(f.path);
    if (ids.has(path)) throw Error('文件路径重复：' + path);
    ids.add(path);
    if (typeof f.content !== 'string' || f.content.length > CODE_LIMITS.fileSize)
      throw Error(path + ' 超过单文件 60 KB 限制');
    size += f.content.length;
    if (size > CODE_LIMITS.totalSize) throw Error('代码工作区超过 220 KB');
    return { path, content: f.content };
  });
}
export function codeHash(files) {
  let h = 2166136261;
  for (const f of files || [])
    for (const c of f.path + '\n' + f.content) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0).toString(16);
}
export function normalizeWorkspace(v) {
  if (!v || typeof v !== 'object') return null;
  const files = validateFiles(v.files || []),
    activeFiles = validateFiles(v.activeFiles || []),
    entry = codePath(v.entry || 'main.js');
  if (!entry.endsWith('.js')) throw Error('入口必须为 JavaScript 文件');
  const params =
    v.parameters && typeof v.parameters === 'object' && !Array.isArray(v.parameters)
      ? JSON.parse(JSON.stringify(v.parameters))
      : {};
  if (JSON.stringify(params).length > 12000) throw Error('代码参数超过 12 KB');
  return {
    version: 1,
    activation: String(v.activation || '').slice(0, 100),
    files,
    activeFiles,
    entry,
    activeEntry: codePath(v.activeEntry || entry),
    activeMode:
      v.activeMode === 'replace'
        ? 'replace'
        : v.activeMode === 'overlay'
          ? 'overlay'
          : v.mode === 'replace'
            ? 'replace'
            : 'overlay',
    activeParameters:
      v.activeParameters && typeof v.activeParameters === 'object'
        ? JSON.parse(JSON.stringify(v.activeParameters))
        : params,
    mode: v.mode === 'replace' ? 'replace' : 'overlay',
    parameters: params,
    enabled: v.enabled !== false,
    checkpoints: (Array.isArray(v.checkpoints) ? v.checkpoints : []).slice(-3).map((c) => ({
      id: String(c.id).slice(0, 100),
      label: String(c.label).slice(0, 80),
      files: validateFiles(c.files || []),
      entry: codePath(c.entry || 'main.js'),
      mode: c.mode === 'replace' ? 'replace' : 'overlay',
      parameters: c.parameters || {},
    })),
  };
}
export function makeWorkspace(kind = 'scene') {
  return {
    version: 1,
    entry: 'main.js',
    files: [],
    activeFiles: [],
    mode: kind === 'scene' ? 'overlay' : 'replace',
    parameters: {},
    enabled: true,
    checkpoints: [],
  };
}
export function workspaceDirty(w) {
  return (
    codeHash(w.files) !== codeHash(w.activeFiles) ||
    w.entry !== (w.activeEntry || w.entry) ||
    w.mode !== (w.activeMode || w.mode) ||
    JSON.stringify(w.parameters || {}) !== JSON.stringify(w.activeParameters || w.parameters || {})
  );
}
export function snapshotCode(w, label = '编辑前') {
  if (!w.files.length) return;
  w.checkpoints = [
    ...(w.checkpoints || []),
    {
      id: crypto.randomUUID(),
      label,
      files: JSON.parse(JSON.stringify(w.files)),
      entry: w.entry,
      mode: w.mode,
      parameters: JSON.parse(JSON.stringify(w.parameters)),
    },
  ].slice(-3);
}
export function writeCodeFiles(w, files) {
  const updates = validateFiles(files),
    next = new Map(w.files.map((f) => [f.path, f]));
  for (const f of updates) next.set(f.path, f);
  const checked = validateFiles([...next.values()]);
  snapshotCode(w);
  w.files = checked;
  return updates.map((f) => ({
    path: f.path,
    lines: f.content.split('\n').length,
    bytes: f.content.length,
  }));
}
export function editCodeFile(w, path, oldText, newText) {
  codePath(path);
  const f = w.files.find((f) => f.path === path);
  if (!f) throw Error('文件不存在');
  if (!oldText || f.content.split(oldText).length !== 2)
    throw Error('替换内容必须在文件中精确匹配一次，请重新读取文件');
  return writeCodeFiles(w, [{ path, content: f.content.replace(oldText, newText) }]);
}
