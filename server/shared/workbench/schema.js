// @ts-check
/**
 * @fileoverview 大屏项目 Schema 校验、边界裁剪与安全导出模块。
 * @description 负责将外部导入或本地恢复的项目 JSON 规范化为合法的 `AstraProject`（schema = 2），
 * 并对敏感鉴权字段（如非公网地图 Token、动态请求头）与媒体 URL 进行安全过滤。
 */

import { validateConfig } from '../studio/presets.js';
import { normalizeWorkspace } from './code/workspace.js';
import { normalizeSceneEnvironment } from './scene/environment-config.js';
import { normalizeSceneObjects } from './scene/config.js';
import { catalog, themes, createNode } from './catalog.js';

/** @typedef {import('../types/astra.d.ts').AstraProject} AstraProject */

/**
 * 将任意值约束为有限数值区间 `[min, max]`，若非有限数字则回退到默认值。
 * @param {unknown} v 原始输入值
 * @param {number} min 允许最小值
 * @param {number} max 允许最大值
 * @param {number} fallback 回退默认值
 * @returns {number}
 */
const finite = (v, min, max, fallback) =>
  Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : fallback;

/**
 * 递归深拷贝纯 JSON 配置对象，确保校验过程不污染调用方原对象。
 * @template T
 * @param {T} value 待拷贝对象
 * @returns {T}
 */
const copyConfig = (value) =>
  Array.isArray(value)
    ? /** @type {any} */ (value.map(copyConfig))
    : value && typeof value === 'object'
      ? /** @type {any} */ (
          Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copyConfig(v)]))
        )
      : value;

/**
 * 校验并规范化大屏项目配置，确保所有画布参数、滤镜、素材索引与组件字段均在安全范围内。
 * @param {any} raw 原始项目 JSON 对象
 * @returns {AstraProject} 规范化后的标准大屏项目对象
 */
export function validateProject(raw) {
  if (!raw || raw.schema !== 2 || !Array.isArray(raw.nodes) || raw.nodes.length > 200)
    throw Error('请选择 Astra Studio 导出的项目配置，最多支持 200 个组件');
  const json = JSON.stringify(raw);
  if (json.length > 8 * 1024 * 1024) throw Error('项目配置过大，请将媒体素材放入素材库');
  const known = new Set(catalog.map((c) => c.type)),
    ids = new Set();
  const p = copyConfig(raw);
  p.id = typeof p.id === 'string' ? p.id : crypto.randomUUID();
  p.name = String(p.name || '未命名大屏').slice(0, 80);
  p.width = finite(p.width, 320, 15360, 1920);
  p.height = finite(p.height, 240, 8640, 1080);
  p.theme = themes.some((t) => t.id === p.theme) ? p.theme : 'midnight';
  p.fit = ['contain', 'cover', 'width', 'stretch'].includes(p.fit) ? p.fit : 'contain';
  p.background = {
    type: 'mesh',
    color: '',
    image: '',
    opacity: 0.35,
    density: 50,
    speed: 0.5,
    ...p.background,
  };
  if (!['mesh', 'stars', 'bokeh', 'grid', 'lines', 'plain'].includes(p.background.type))
    p.background.type = 'mesh';
  p.filters = {
    glow: 0,
    vignette: 0.18,
    brightness: 1,
    contrast: 1,
    saturation: 1,
    hue: 0,
    ...p.filters,
  };
  /** @type {Array<[string, number, number, number]>} 滤镜数值范围约束定义 */
  const filterRanges = [
    ['glow', 0, 10, 0],
    ['vignette', 0, 1, 0.18],
    ['brightness', 0.3, 2, 1],
    ['contrast', 0.5, 2, 1],
    ['saturation', 0, 2, 1],
    ['hue', -180, 180, 0],
  ];
  for (const [key, min, max, defaultValue] of filterRanges)
    p.filters[key] = finite(p.filters[key], min, max, defaultValue);
  const identity = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];
  p.filters.matrix =
    Array.isArray(p.filters.matrix) && p.filters.matrix.length === 20
      ? p.filters.matrix.map((v, i) => finite(v, -3, 3, identity[i]))
      : identity;
  p.grid = p.grid !== false;
  p.snap = p.snap !== false;
  p.assets = Array.isArray(p.assets)
    ? p.assets
        .filter((a) => a && typeof a.id === 'string' && typeof a.name === 'string')
        .slice(0, 500)
    : [];
  p.variables = p.variables && typeof p.variables === 'object' ? p.variables : {};
  p.nodes = p.nodes.map((n) => {
    if (!known.has(n.type)) throw Error('配置包含不支持的组件类型：' + n.type);
    const base = createNode(n.type);
    if (typeof n.id !== 'string' || ids.has(n.id)) n.id = crypto.randomUUID();
    ids.add(n.id);
    const item = {
      ...base,
      ...n,
      props: { ...base.props, ...n.props },
      style: { ...base.style, ...n.style },
      data: { ...base.data, ...n.data, fields: { ...base.data.fields, ...n.data?.fields } },
    };
    item.x = finite(n.x, -p.width, p.width * 2, 0);
    item.y = finite(n.y, -p.height, p.height * 2, 0);
    item.w = finite(n.w, 20, p.width * 3, 400);
    item.h = finite(n.h, 20, p.height * 3, 300);
    item.props.surfaceColor = /^#[0-9a-f]{6}$/i.test(item.props.surfaceColor || '')
      ? item.props.surfaceColor
      : '';
    item.props.geoCountry = ['china', 'japan'].includes(item.props.geoCountry)
      ? item.props.geoCountry
      : 'china';
    item.props.geoRegion = String(item.props.geoRegion || 'all').slice(0, 100);
    item.props.geoDepth = finite(item.props.geoDepth, 0.3, 5, 1.8);
    item.props.machineExplode = finite(item.props.machineExplode, 0, 1, 0);
    item.props.mapEngine = item.props.mapEngine === 'leaflet' ? 'leaflet' : 'mapbox';
    item.props.tileLayer = item.props.tileLayer === 'street' ? 'street' : 'satellite';
    item.props.lat = finite(item.props.lat, -85, 85, 31.23);
    item.props.lng = finite(item.props.lng, -180, 180, 121.49);
    item.props.zoom = finite(item.props.zoom, 1, 22, 15.2);
    item.props.exposure = finite(item.props.exposure, 0.6, 1.8, 1.12);
    item.props.reflectionIntensity = finite(item.props.reflectionIntensity, 0, 1.8, 0.6);
    item.props.quality = ['performance', 'balanced', 'high'].includes(item.props.quality)
      ? item.props.quality
      : 'balanced';
    item.props.sceneObjects = normalizeSceneObjects(item.props.sceneObjects);
    item.props.sceneEnvironment = item.props.sceneEnvironment
      ? normalizeSceneEnvironment(item.props.sceneEnvironment)
      : null;
    item.props.codeWorkspace = normalizeWorkspace(item.props.codeWorkspace);
    if (item.type === 'header' && item.props.headerConfig)
      item.props.headerConfig = validateConfig(item.props.headerConfig);
    item.rotation = finite(n.rotation, -360, 360, 0);
    item.events = Array.isArray(n.events)
      ? n.events
          .filter(
            (e) =>
              ['click', 'hover'].includes(e.on) &&
              ['filter', 'refresh', 'toggle', 'drill', 'link'].includes(e.action)
          )
          .slice(0, 20)
      : [];
    item.data.kind = ['static', 'http', 'sql', 'websocket'].includes(item.data.kind)
      ? item.data.kind
      : 'static';
    item.style.opacity = finite(item.style.opacity, 0, 1, 1);
    item.style.fontSize = finite(item.style.fontSize, 8, 160, 14);
    item.style.padding = finite(item.style.padding, 0, 100, 22);
    item.style.radius = finite(item.style.radius, 0, 80, 10);
    item.data.rows = Array.isArray(n.data?.rows)
      ? n.data.rows
          .slice(0, 2000)
          .map((r, i) =>
            r && typeof r === 'object'
              ? r
              : { name: String(i + 1), value: typeof r === 'number' ? r : 0 }
          )
      : [];
    return item;
  });
  return p;
}
/**
 * 生成可安全导出的项目副本：剥离私人 Mapbox Token 及非静态数据源的敏感 Headers。
 * @param {AstraProject} project 当前大屏项目对象
 * @returns {AstraProject} 脱敏后的导出项目副本
 */
export function projectForExport(project) {
  const p = copyConfig(project);
  for (const node of p.nodes) {
    if (node.props.mapToken && !node.props.mapToken.startsWith('pk.')) node.props.mapToken = '';
    if (node.data.kind !== 'static') node.data.headers = '{}';
  }
  return p;
}

/**
 * 校验媒体资源地址协议安全性，仅放行 http/https/blob 及常见的 base64 图片格式。
 * @param {unknown} value 待检查的 URL 字符串
 * @returns {string} 安全地址或空字符串
 */
export function safeMediaUrl(value) {
  if (typeof value !== 'string') return '';
  try {
    const u = new URL(value, location.origin);
    return ['https:', 'http:', 'blob:'].includes(u.protocol) ||
      /^data:image\/(png|jpeg|webp|gif);base64,/.test(value)
      ? value
      : '';
  } catch {
    return '';
  }
}
