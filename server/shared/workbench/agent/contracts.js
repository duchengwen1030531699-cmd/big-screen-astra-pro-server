import { catalog, createNode, chartTypes } from '../catalog.js';
import { skyPresets, texturePresets } from '../scene/environment-config.js';
import { scenePresets, modelPresets, materialPresets } from '../scene/config.js';
const str = (description, maxLength = 160) => ({ type: 'string', description, maxLength });
const num = (min, max) => ({ type: 'number', minimum: min, maximum: max });
const choice = (values) => ({ type: 'string', enum: values });
const obj = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const arr = (items, maxItems = 80) => ({ type: 'array', items, maxItems });
const bool = { type: 'boolean' };
export const styleSchema = obj({
  background: bool,
  border: choice(['glass', 'corners', 'sweep', 'orbit', 'line', 'gradient', 'solid', 'none']),
  skin: choice(['default', 'command', 'precision', 'botanical', 'orbital']),
  texture: choice(['none', 'grid', 'diagonal', 'image']),
  radius: num(0, 80),
  opacity: num(0, 1),
  padding: num(0, 100),
  fontFamily: choice(['sans-serif', 'PingFang SC', 'Microsoft YaHei', 'monospace', 'serif']),
  fontSize: {
    ...num(8, 160),
    description: '基础字号(px)，数字与标题按预设比例缩放，不改变组件布局。',
  },
  fontWeight: { type: 'number', enum: [300, 400, 500, 600, 700] },
  color: { type: 'string', pattern: '^(|#[0-9a-fA-F]{6})$' },
  accent: { type: 'string', pattern: '^(|#[0-9a-fA-F]{6})$' },
  gradient: bool,
  gradientTo: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
  shadow: num(0, 80),
  bgOpacity: num(0, 100),
  glow: num(0, 15),
});
export const layoutSchema = obj({
  x: num(-15360, 30720),
  y: num(-8640, 17280),
  w: num(20, 30720),
  h: num(20, 17280),
  rotation: num(-360, 360),
});
const common = ['title', 'subtitle', 'showTitle'];
const chart = [
  'legend',
  'grid',
  'smooth',
  'seriesName',
  'secondaryName',
  'chartDesign',
  'chartPalette',
  'centerLabel',
  'centerValue',
];
const spatial = [
  'sceneEnvironment',
  'variant',
  'sceneStyle',
  'showHUD',
  'sceneTitle',
  'sceneCode',
  'sceneNote',
  'fov',
  'autoRotate',
  'rotateSpeed',
  'energy',
  'shader',
  'material',
  'ambient',
  'directional',
  'exposure',
  'reflectionIntensity',
  'shadows',
  'adaptiveQuality',
  'terrain',
  'quality',
  'modelScale',
  'modelSpin',
  'modelAnimation',
  'showPOI',
  'camera',
  'target',
  'geoCountry',
  'geoRegion',
  'geoDepth',
  'machineExplode',
  'machineCutaway',
  'machineWireframe',
  'machineRunning',
];
const fields = {
  number: ['value', 'unit', 'decimals', 'compact', 'flip', 'prefix', 'trend', 'useDataValue'],
  text: ['text', 'align'],
  clock: [],
  progress: ['value', 'unit', 'decimals', 'useDataValue'],
  table: ['autoScroll', 'rows', 'interval', 'listName', 'listValue'],
  ranking: ['autoScroll', 'rows', 'interval', 'listName', 'listValue'],
  header: [],
  decoration: ['decoration'],
  image: ['url', 'assetId', 'objectFit'],
  svg: ['url', 'assetId', 'objectFit'],
  video: ['url', 'assetId', 'objectFit'],
  scene: spatial,
  globe: [...spatial, 'surfaceColor'],
  model: spatial,
  map: [
    ...spatial,
    'lng',
    'lat',
    'zoom',
    'pitch',
    'bearing',
    'buildings',
    'dem',
    'mapEngine',
    'tileLayer',
    'gisOverlays',
  ],
};
const overrides = {
  sceneEnvironment: obj({
    sky: choice(skyPresets.map((s) => s.id)),
    brightness: num(0.2, 2),
    rotation: num(-180, 180),
    blur: num(0, 0.6),
    fog: num(0, 0.015),
    rain: num(0, 1),
  }),
  surfaceColor: {
    type: 'string',
    pattern: '^(|#[0-9a-fA-F]{6})$',
    description:
      '地球主体表面实际材质颜色；用户要求改变地球本体颜色时使用此字段。style.accent 主要控制轮廓、光晕与装饰，不代替主体颜色。空字符串恢复默认。',
  },
  value: num(-1e12, 1e12),
  fontSize: num(8, 160),
  fov: num(20, 70),
  autoRotate: bool,
  rotateSpeed: num(0.05, 2),
  quality: choice(['performance', 'balanced', 'high']),
  geoCountry: choice(['china', 'japan']),
  geoRegion: str('all 或数据中的省份英文名称，如 Zhejiang Province；中国也支持省份中文简称', 100),
  geoDepth: num(0.3, 5),
  machineExplode: num(0, 1),
  machineCutaway: bool,
  machineWireframe: bool,
  machineRunning: bool,
  mapEngine: choice(['mapbox', 'leaflet']),
  tileLayer: choice(['satellite', 'street']),
  gisOverlays: bool,
  lat: num(-85, 85),
  lng: num(-180, 180),
  zoom: num(1, 20),
  variant: choice(['city', 'agriculture', 'industry', 'park', 'regions', 'machine']),
  sceneStyle: choice(['default', 'command', 'precision', 'botanical', 'orbital']),
  chartDesign: choice(['default', 'command', 'precision', 'botanical', 'orbital']),
  chartPalette: choice(['theme', 'mono']),
  material: choice(['original', 'glass', 'white', 'metal', 'energy']),
  objectFit: choice(['contain', 'cover', 'fill']),
  align: choice(['left', 'center', 'right']),
  decimals: num(0, 4),
  rows: num(1, 12),
  interval: num(1, 20),
  trend: num(-100, 100),
  ambient: num(0, 5),
  directional: num(0, 8),
  exposure: num(0.6, 1.8),
  reflectionIntensity: num(0, 1.8),
  terrain: num(0, 10),
  camera: { ...arr(num(-500, 500), 3), minItems: 3 },
  target: { ...arr(num(-500, 500), 3), minItems: 3 },
  url: str('素材 URL，优先使用已登记的 assetId', 2048),
  assetId: str('当前素材库中的 ID', 100),
};
export function componentSchema(type) {
  const item = catalog.find((c) => c.type === type);
  if (!item) throw Error('未知组件：' + type);
  const base = createNode(type),
    keys =
      type === 'header'
        ? []
        : [...common, ...(chartTypes.includes(type) ? chart : fields[type] || [])];
  return {
    type,
    name: item.name,
    description: item.description,
    props: obj(
      Object.fromEntries(
        keys.map((k) => [
          k,
          overrides[k] ||
            (typeof base.props[k] === 'boolean'
              ? bool
              : typeof base.props[k] === 'number'
                ? num(-10000, 10000)
                : str(k, k === 'text' ? 1000 : 160)),
        ])
      )
    ),
    style: styleSchema,
    layout: layoutSchema,
    ...(type === 'header'
      ? {
          tool: 'configure_header',
          patch: headerPatchSchema,
          note: 'Header 标题使用 patch.title；不可通过 update_widgets.props 修改。',
        }
      : {}),
  };
}
const widgetChanges = obj({
  name: str('图层名称', 60),
  layout: layoutSchema,
  style: styleSchema,
  props: {
    type: 'object',
    description: '先查询组件 schema，只允许该组件支持的字段；Header 请使用 configure_header',
    maxProperties: 35,
  },
});
const point = obj({ x: num(0, 1600), y: num(0, 600) }, ['x', 'y']);
export const headerPatchSchema = obj({
  title: str('主标题'),
  subtitle: str('副标题'),
  fontSize: num(16, 80),
  fontFamily: choice(['sans-serif', 'PingFang SC', 'Microsoft YaHei', 'monospace', 'serif']),
  fontWeight: { type: 'number', enum: [300, 400, 500, 600, 700] },
  letterSpacing: num(0, 24),
  titleX: num(0, 1600),
  titleY: num(0, 600),
  titleColor: str('六位 HEX 颜色', 7),
  accent: str('副标题颜色', 7),
  titleGradient: bool,
  titleGradientTo: str('渐变终点', 7),
  textGlow: num(0, 20),
  subtitleSize: num(6, 24),
  subtitleSpacing: num(0, 12),
  subtitleOffset: num(12, 100),
  subtitleOpacity: num(0, 1),
  bgColor: str('底色', 7),
  bgOpacity: num(0, 1),
  fit: choice(['stretch', 'contain', 'cover']),
});
const scalar = { type: ['string', 'number', 'boolean', 'null'] };
const row = { type: 'object', maxProperties: 30, additionalProperties: scalar };
const sceneMaterialSchema = {
  ...obj({
    preset: choice(materialPresets.map((m) => m.id)),
    color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
    metalness: num(0, 1),
    roughness: num(0, 1),
    opacity: num(0.05, 1),
    emissive: num(0, 3),
    texture: choice(texturePresets.map((t) => t.id)),
    textureRepeat: { ...arr(num(0.1, 64), 2), minItems: 2 },
    textureRotation: num(-180, 180),
  }),
  description:
    'original 恢复模型原材质，不应用颜色等覆盖参数；修改外观请显式选择其他 preset，例如 graphite 金属、glass 玻璃、hologram 全息。切换 preset 会应用新预设默认参数，再叠加本次显式传入的参数；同一 preset 内为增量修改。',
};
const tool = (name, description, parameters, mutates = false) => ({
  type: 'function',
  function: { name, description, parameters },
  mutates,
});
export const agentTools = [
  tool(
    'get_project_context',
    '读取草稿概览、真实组件 ID、选中对象与约束；full 包含预设与素材。用户消息已有 currentContext 时无需重复读取，不能猜测 ID。',
    obj({ detail: choice(['summary', 'full']) })
  ),
  tool(
    'get_component_schema',
    '查询某种组件的可编辑 props、style、layout 字段和范围。',
    obj({ type: choice(catalog.map((c) => c.type)) }, ['type'])
  ),
  tool(
    'get_widget',
    '读取一个组件的可编辑配置、静态数据样例及 Header / 场景对象。',
    obj({ id: str('组件 ID', 100) }, ['id'])
  ),
  tool(
    'query_widgets',
    '按名称、标题或类型查询组件；可批量读取指定 ID 的样式、字段和配置。代码只返回文件清单，精确源码用 read_code_file。',
    obj(
      {
        query: str('名称或标题关键词', 100),
        type: choice(catalog.map((c) => c.type)),
        ids: arr(str('ID', 100), 40),
        offset: num(0, 200),
        limit: num(1, 50),
      },
      []
    )
  ),
  tool(
    'get_scene_state',
    '读取已有场景的完整对象、材质、动画、标签、相机与代码文件清单，避免猜测对象参数。',
    obj({ id: str('场景组件 ID', 100) }, ['id'])
  ),
  tool(
    'inspect_runtime',
    '等待画布准备并读取指定组件的实际渲染、数据状态与字段样例。不会额外请求外部数据或声称截图审美评估。',
    obj({ ids: arr(str('ID', 100), 40), waitMs: num(0, 5000) })
  ),
  tool(
    'get_design_changes',
    '核对本轮实际新增、修改、删除、保留数量及修改字段。交付前检查是否符合用户要求。',
    obj({})
  ),
  tool(
    'plan_design',
    '读取上下文后，依据用户意图自动判断新建还是优化及编辑范围。任何修改前必须调用；用户不需要手动选模式。局部修改用 targetIds 限定组件；删除原有组件用 removeIds 声明。checks 记录可验证的标题、属性或组件数量。',
    obj(
      {
        mode: choice(['create', 'refine']),
        scope: choice(['all', 'selection']),
        title: str('本轮设计目标', 80),
        industry: choice([
          'city',
          'agriculture',
          'industry',
          'campus',
          'regions',
          'gis',
          'machine',
          'general',
        ]),
        style: str('视觉语言', 200),
        objectives: arr(str('可检查的具体目标', 120), 8),
        targetIds: arr(str('仅允许编辑的组件 ID；局部修改时提供', 100), 80),
        removeIds: arr(str('本轮明确需要删除的原有组件 ID', 100), 40),
        checks: arr(
          obj(
            {
              kind: choice(['count', 'exists', 'title', 'prop']),
              id: str('组件 ID，count 无需填写', 100),
              key: str('props 字段，prop 时填写', 80),
              value: {
                ...scalar,
                maxLength: 300,
                description:
                  'count:1–200整数；exists:true或false且必须有id；title:字符串；prop:属性值且必须有id/key。不要填占位null。',
              },
            },
            ['kind', 'value']
          ),
          20
        ),
      },
      ['mode', 'scope', 'title', 'industry', 'style', 'objectives']
    ),
    true
  ),
  tool(
    'create_dashboard',
    '仅新建模式可用。以不同的行业原生布局创建作品，全部组件仍可编辑。新建后必须继续按需求调整内容、指标、主题、场景。',
    obj(
      {
        industry: choice([
          'city',
          'agriculture',
          'industry',
          'campus',
          'regions',
          'gis',
          'machine',
          'global',
          'blank',
        ]),
        name: str('作品名称', 80),
        width: num(640, 7680),
        height: num(480, 4320),
        theme: choice(['midnight', 'glacier', 'violet', 'amber', 'jade', 'paper']),
      },
      ['industry', 'name']
    ),
    true
  ),
  tool(
    'configure_canvas',
    '修改草稿主题、名称、背景与电影滤镜。切换主题会保留组件自行设置的颜色。',
    obj({
      name: str('名称', 80),
      theme: choice(['midnight', 'glacier', 'violet', 'amber', 'jade', 'paper']),
      background: obj({
        type: choice(['mesh', 'stars', 'bokeh', 'grid', 'lines', 'plain']),
        color: str('HEX 背景颜色', 7),
        opacity: num(0, 1),
        density: num(10, 100),
        speed: num(0, 2),
      }),
      filters: obj({
        glow: num(0, 5),
        vignette: num(0, 0.8),
        brightness: num(0.5, 1.5),
        contrast: num(0.5, 1.5),
        saturation: num(0, 1.5),
        hue: num(-180, 180),
      }),
    }),
    true
  ),
  tool(
    'add_widget',
    '添加原生组件。返回 ID 后使用 update_widgets / set_static_data 配置，不能添加任意代码。',
    obj({ type: choice(catalog.map((c) => c.type)), name: str('名称', 60), layout: layoutSchema }, [
      'type',
      'layout',
    ]),
    true
  ),
  tool(
    'update_widgets',
    '原子批量修改组件；任何一个失败则整批回滚。props 字段按组件 schema 校验；不会修改锁定对象。',
    obj(
      {
        updates: arr(
          obj({ id: str('真实组件 ID', 100), changes: widgetChanges }, ['id', 'changes']),
          40
        ),
      },
      ['updates']
    ),
    true
  ),
  tool(
    'arrange_widgets',
    '批量配置位置尺寸、自动对齐或等距。保留全部数据与业务配置。',
    obj(
      {
        items: arr(obj({ id: str('ID', 100), layout: layoutSchema }, ['id', 'layout']), 60),
        align: choice(['left', 'center', 'right', 'top', 'middle', 'bottom', 'none']),
        distribute: choice(['x', 'y', 'none']),
      },
      ['items']
    ),
    true
  ),
  tool(
    'duplicate_widgets',
    '复制组件并保留数据、样式、代码与交互，重新生成 ID；原有组件保持不变。',
    obj(
      {
        ids: { ...arr(str('ID', 100), 20), minItems: 1 },
        offsetX: num(-1000, 1000),
        offsetY: num(-1000, 1000),
      },
      ['ids']
    ),
    true
  ),
  tool(
    'remove_widgets',
    '删除指定未锁定组件，至少保留一个组件。删除原有组件前必须在 plan_design.removeIds 中声明；选中或 targetIds 范围外不得删除。',
    obj({ ids: arr(str('ID', 100), 40) }, ['ids']),
    true
  ),
  tool(
    'set_static_data',
    '为图表、指标和列表设置静态 JSON 数据，明确作为演示数据；配置字段映射。',
    obj(
      {
        id: str('ID', 100),
        rows: arr(row, 500),
        fields: obj({ name: str('字段', 60), value: str('字段', 60), secondary: str('字段', 60) }),
      },
      ['id', 'rows']
    ),
    true
  ),
  tool(
    'bind_data_source',
    '绑定 HTTP / WebSocket 数据地址和字段。不传递密钥或 Authorization；不会测试或查询外部服务。',
    obj(
      {
        id: str('ID', 100),
        kind: choice(['http', 'websocket']),
        url: str('公开 HTTPS/WSS URL 或 /api/examples/metrics', 2048),
        path: str('响应数组路径', 120),
        poll: num(5, 86400),
        method: choice(['GET', 'POST']),
        maxRows: num(1, 2000),
        fields: obj({ name: str('字段', 60), value: str('字段', 60), secondary: str('字段', 60) }),
      },
      ['id', 'kind', 'url']
    ),
    true
  ),
  tool(
    'configure_header',
    '在当前 Header 中编辑。可查询 presets 名称；选择预设自动匹配背景与轨迹并保留文字。effect 应用到全部光轨；lines 精调现有光轨，保持原 id 和轮廓。',
    obj(
      {
        id: str('Header 组件 ID', 100),
        presetId: str('背景预设 ID', 60),
        patch: headerPatchSchema,
        backgroundOpacity: num(0, 1),
        effect: str('效果 ID', 30),
        duration: num(1, 20),
        lines: arr(
          obj(
            {
              id: str('光轨 ID', 80),
              color: str('HEX', 7),
              width: num(0.3, 8),
              glow: num(0, 20),
              opacity: num(0.1, 1),
              mirror: bool,
              visible: bool,
              effect: str('效果', 30),
              points: { ...arr(point, 200), minItems: 2 },
            },
            ['id']
          ),
          80
        ),
      },
      ['id']
    ),
    true
  ),
  tool(
    'add_scene_objects',
    '在已有 3D 场景中添加建筑、设备、GLB 或交互标签，保留原场景。GLB 使用已登记 assetId 或内置 modelPreset；标签信息与弹出层一起配置。',
    obj(
      {
        id: str('场景组件 ID', 100),
        objects: arr(
          {
            type: 'object',
            properties: { material: sceneMaterialSchema },
            description: `kind:preset|model|label; preset:${scenePresets.map((p) => p.id).join('|')}; modelPreset:${modelPresets.map((p) => p.id).join('|')}; position:[x,y,z]; material:{preset,color,metalness,roughness,opacity,emissive,texture,textureRepeat:[u,v],textureRotation}; label:{title,description,status,rows:[{label,value,unit}]}. ground 为可配置纹理的地面，mountains 为远山。`,
          },
          20
        ),
      },
      ['id', 'objects']
    ),
    true
  ),
  tool(
    'update_scene_objects',
    '修改已有场景中的特定模型或标签。保留未提及的材质、标签和基础场景。',
    obj(
      {
        id: str('场景 ID', 100),
        updates: arr(
          obj(
            {
              objectId: str('场景对象 ID', 100),
              changes: { type: 'object', properties: { material: sceneMaterialSchema } },
            },
            ['objectId', 'changes']
          ),
          32
        ),
      },
      ['id', 'updates']
    ),
    true
  ),
  tool(
    'remove_scene_objects',
    '从已有场景中移除指定未锁定模型或标签，保留其他对象和基础场景；只用于用户明确要求移除的内容。',
    obj(
      { id: str('场景组件 ID', 100), objectIds: { ...arr(str('对象 ID', 100), 32), minItems: 1 } },
      ['id', 'objectIds']
    ),
    true
  ),
  tool(
    'configure_events',
    '配置图表、列表与 POI 的点击/悬浮联动。目标必须是草稿中的真实组件。',
    obj(
      {
        id: str('ID', 100),
        events: arr(
          obj(
            {
              on: choice(['click', 'hover']),
              action: choice(['filter', 'refresh', 'toggle', 'drill']),
              target: str('目标 ID 或 *', 100),
              key: str('字段', 60),
              value: str('值或 $name / $value', 160),
            },
            ['on', 'action', 'target']
          ),
          20
        ),
      },
      ['id', 'events']
    ),
    true
  ),
  tool(
    'get_code_api',
    '读取前端代码工作区、运行入口、Three.js 能力、参数、交互与资源预算。编写代码前先读取，不得臆造 API。',
    obj({ target: choice(['scene', 'frontend']) }, ['target'])
  ),
  tool(
    'list_code_files',
    '列出组件代码文件、行数、版本和可恢复检查点；支持自定义前端组件与现有 3D 场景。',
    obj({ id: str('组件 ID', 100) }, ['id'])
  ),
  tool(
    'read_code_file',
    '按行读取代码文件以便精确修改，默认返回前 180 行。',
    obj(
      {
        id: str('组件 ID', 100),
        path: str('工作区相对文件路径', 160),
        startLine: num(1, 10000),
        endLine: num(1, 10000),
      },
      ['id', 'path']
    )
  ),
  tool(
    'write_code_files',
    '在组件独立工作区原子写入多个前端代码文件：JS / GLSL / JSON / HTML / CSS。代码自行实现用户需求；不要替换为素材预设。写入后必须 run_code 实际编译运行。',
    obj(
      {
        id: str('组件 ID', 100),
        files: arr(
          obj({ path: str('相对路径', 160), content: str('完整源代码', 60000) }, [
            'path',
            'content',
          ]),
          20
        ),
        entry: str('JS 入口路径，默认 main.js', 160),
        mode: choice(['overlay', 'replace']),
        parameters: { type: 'object', maxProperties: 60 },
      },
      ['id', 'files']
    ),
    true
  ),
  tool(
    'edit_code_file',
    '精确替换一个文件中唯一匹配的文本。保留其他代码；不匹配时先重新 read_code_file。修改后 run_code。',
    obj(
      {
        id: str('组件 ID', 100),
        path: str('相对路径', 160),
        oldText: str('唯一旧文本', 60000),
        newText: str('替换文本', 60000),
        expectedHash: str('可选的工作区版本约束', 30),
      },
      ['id', 'path', 'oldText', 'newText']
    ),
    true
  ),
  tool(
    'delete_code_file',
    '从组件代码工作区删除文件；有检查点可回滚。之后必须重新 run_code 验证引用。',
    obj({ id: str('组件 ID', 100), path: str('相对路径', 160) }, ['id', 'path']),
    true
  ),
  tool(
    'run_code',
    '编译和运行当前文件，接回实际画布；返回 JS/GLSL 诊断、运行状态与性能。失败保留上次成功画面，依据具体错误 edit_code_file 后重试。',
    obj({ id: str('组件 ID', 100) }, ['id']),
    true
  ),
  tool(
    'restore_code_checkpoint',
    '恢复一个文件检查点，保留其他组件；恢复后 run_code 验证。',
    obj({ id: str('组件 ID', 100), checkpointId: str('检查点 ID', 100) }, ['id', 'checkpointId']),
    true
  ),
  tool(
    'evaluate_design',
    '渲染当前草稿，读取实际 DOM/3D 性能反馈，检查边界、遮挡、数据、素材、交互与资源预算。必须在完成前调用，依据反馈修正。检查结果是结构/运行证据，不代表视觉审美已经验证。',
    obj({})
  ),
  tool(
    'repair_layout',
    '对未锁定且在编辑范围内的组件执行确定性修复：纠正越界与错误交互引用；其他问题仍需按评估报告修改。',
    obj({}),
    true
  ),
];
export const toolDefinitions = agentTools.map(({ type, function: fn }) => ({ type, function: fn }));
export function assertSchema(value, schema, path = '参数') {
  if (schema.enum && !schema.enum.includes(value)) throw Error(path + ' 不在允许选项中');
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  if (schema.type && !types.includes(type)) throw Error(path + ' 类型应为 ' + types.join('/'));
  if (type === 'string') {
    if (schema.maxLength && value.length > schema.maxLength) throw Error(path + ' 文本过长');
    if (schema.pattern && !new RegExp(schema.pattern).test(value))
      throw Error(path + ' 格式不正确');
  }
  if (
    type === 'number' &&
    (!Number.isFinite(value) ||
      value < (schema.minimum ?? -Infinity) ||
      value > (schema.maximum ?? Infinity))
  )
    throw Error(path + ' 数值超出范围');
  if (type === 'array') {
    if (value.length > (schema.maxItems ?? 1000) || value.length < (schema.minItems ?? 0))
      throw Error(path + ' 数组长度超限');
    if (schema.items) value.forEach((v, i) => assertSchema(v, schema.items, path + '[' + i + ']'));
  }
  if (type === 'object') {
    if (!value || Object.keys(value).length > (schema.maxProperties ?? 100))
      throw Error(path + ' 对象字段过多');
    for (const k of schema.required || []) if (!(k in value)) throw Error(path + ' 缺少 ' + k);
    for (const [k, v] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(k)) throw Error('不支持的字段');
      if (schema.properties?.[k]) assertSchema(v, schema.properties[k], path + '.' + k);
      else if (schema.additionalProperties === false) throw Error(path + ' 不支持字段 ' + k);
      else if (typeof schema.additionalProperties === 'object')
        assertSchema(v, schema.additionalProperties, path + '.' + k);
    }
  }
}

export const readOnlyTools = new Set(
  agentTools.filter((t) => !t.mutates).map((t) => t.function.name)
);
