// dsh-tavern-continuity（场记）：结构、快照、状态渲染和整理操作的纯逻辑，不碰宿主。
import { randomBytes } from 'node:crypto'

export const PLUGIN = 'dsh-tavern-continuity'
export const SNAPSHOT_VERSION = 1
export const SNAPSHOT_BYTES = 56 * 1024
export const MAX_OPS = 200
export const MAX_VALUE_CHARS = 2000
export const MAX_SCHEMA_TABLES = 20
export const MAX_COLUMNS = 20
export const MAX_LABEL_CHARS = 40
export const MAX_COLUMN_LABEL_CHARS = 30
export const MAX_RULE_CHARS = 500
export const DEFAULT_STATE_BUDGET = 1200
export const TIDY_WINDOW = 12
export const SUMMARY_OVERVIEW_MAX = 30
export const SUMMARY_TEXT_MIN = 240
export const SUMMARY_TEXT_MAX = 480
export const SUMMARY_INJECT_LIMIT = 15
export const SUMMARY_BATCH = 12

export const BUILTIN_IDS = Object.freeze(['hero', 'characters', 'items', 'skills', 'quests'])
const BUILTIN_SINGLE = Object.freeze({ hero: true, characters: false, items: false, skills: false, quests: false })

export const DEFAULT_SETTINGS = Object.freeze({ autoTidy: true, tidyEvery: 8, stateBudget: DEFAULT_STATE_BUDGET })
export const DEFAULT_PROGRESS = Object.freeze({ lastTidy: null })
export const LAST_TIDY_CATEGORIES = Object.freeze(['model', 'infrastructure', 'precondition'])
export const SCHEMA_DEFAULTS_VERSION = 1

const TABLE_ID_RE = /^[a-z][a-z0-9_]{0,31}$/
const COLUMN_KEY_RE = /^[a-z][a-zA-Z0-9_]{0,31}$/

const DEFAULT_TABLES = [
  {
    id: 'hero', title: '主角', single: true,
    columns: [
      { key: 'identity', label: '身份' },
      { key: 'location', label: '所在' },
      { key: 'condition', label: '当前状态' },
      { key: 'note', label: '备注' },
    ],
  },
  {
    id: 'characters', title: '人物', single: false,
    columns: [
      { key: 'name', label: '姓名' },
      { key: 'relation', label: '身份与关系' },
      { key: 'status', label: '当前状态' },
      { key: 'location', label: '所在' },
      { key: 'note', label: '备注' },
    ],
  },
  {
    id: 'items', title: '物品', single: false,
    columns: [
      { key: 'name', label: '名称' },
      { key: 'qty', label: '数量' },
      { key: 'holder', label: '持有或存放' },
      { key: 'note', label: '说明' },
    ],
  },
  {
    id: 'skills', title: '技能', single: false,
    columns: [
      { key: 'name', label: '名称' },
      { key: 'level', label: '等级或熟练度' },
      { key: 'effect', label: '效果' },
      { key: 'note', label: '备注' },
    ],
  },
  {
    id: 'quests', title: '任务', single: false,
    columns: [
      { key: 'name', label: '名称' },
      { key: 'status', label: '状态' },
      { key: 'goal', label: '目标' },
      { key: 'related', label: '相关人物或地点' },
      { key: 'note', label: '备注' },
    ],
  },
]

const DEFAULT_TABLE_PROMPTS = Object.freeze({
  hero: {
    note: '记录主角的身份、当前处境与关键个人状态，整局仅保留一条。各列仅写剧情已明确的事实：身份（姓名、性别、年龄、身份或职业等基本信息）；所在（当前所在地点或场景）；当前状态（身体、情绪、处境等会变化的状态）；备注（其他长期有用、但不便归入前几列的信息）。仅记录主角本人，不写入推测，也不重复记录其他表中的人物、物品或技能。',
    addRule: '当前无主角条目，且本窗剧情已明确主角的基本身份或当前处境时，新增一条；已有主角条目后不再新增，仅更新该条。',
    setRule: '主角的身份、所在地、当前状态或备注出现明确变化时，更新对应列；未发生变化的列不重写，不编造。',
    removeRule: '禁止删除主角条目。',
  },
  characters: {
    note: '记录对剧情有作用的重要人物及其现状，一人一条。姓名：人物姓名，同一人物仅记录一条；身份与关系：人物身份及与主角或其他重要人物的关系；当前状态：生死、健康、情绪、立场或动向等会变化的状态；所在：当前所在地点或场景；备注：其他长期有用的信息。仅记录剧情中已实际登场并产生作用的人物，不记录路人和仅在传闻中出现的人物。',
    addRule: '本窗有新的重要人物实际登场，且其姓名尚未记录时，新增一条；同一人物仅记录一条，不记录路人和仅在传闻中出现的人物。',
    setRule: '人物的身份与关系、当前状态、所在或备注发生明确变化时，更新对应列；人物死亡、离场或退场时，应在当前状态或所在列注明。未发生变化时不重写。',
    removeRule: '禁止删除人物条目；人物死亡、离场或不再影响剧情时，应在对应列注明状态并保留记录。',
  },
  items: {
    note: '记录主角持有、随身携带或明确由主角保管的重要物品及其现状，一物一条。名称：物品名称，同一种物品仅记录一条；数量：当前数量；持有或存放：持有者或保管、存放位置；说明：用途、效果、状态或来源。仅记录重要道具、装备、消耗品和任务物品，不记录随处可见的杂物；同类物品不应拆成多行重复记录。',
    addRule: '主角获得或开始保管一件尚未记录的重要物品时，新增一条；若已有同类物品记录，则改为更新数量、持有或存放、说明。',
    setRule: '物品的数量、持有或存放位置、用途或状态发生明确变化时，更新对应列；数量应按本窗剧情明确写出的变化更新，不推测、不重复累加。',
    removeRule: '物品用尽、丢失、毁坏、交出或售出，不再由主角持有或保管时，删除该条。',
  },
  skills: {
    note: '记录主角已经掌握或明确觉醒的技能、专长与特殊能力，一项技能一条。名称：技能或专长名称，同一技能仅记录一条；等级或熟练度：当前水平，如入门、熟练、精通或具体等级；效果：当前阶段能做什么及限制；备注：来源、消耗、代价或其他长期有用的信息。仅记录主角实际拥有且剧情已证实的能力，不记录他人的技能、传闻或尚未学会的潜能。',
    addRule: '主角在剧情中实际学会、觉醒或首次明确掌握一项新技能或专长时，新增一条；仅被提及、尚未学会或仍属推测的能力不予记录。',
    setRule: '技能的等级或熟练度、效果或备注出现明确变化时，更新对应列；仅在原有效果内再次使用且无变化时不重写。',
    removeRule: '技能被明确遗忘、封印、剥夺、失效或被替换时，删除该条；仅暂时无法使用时不予删除。',
  },
  quests: {
    note: '记录主角正在承担或推进的任务、明确目标与待办事件，一项任务一条。名称：任务或事件名称，同一任务仅记录一条；状态：当前进展状态，如进行中、待办、受阻等；目标：要达成什么及已知要求；相关人物或地点：与任务直接相关的人物、势力或地点；备注：期限、奖励、风险或其他重要信息。仅记录剧情已明确交代的任务，不记录推测的目标。',
    addRule: '主角明确接取、被委托或触发新的任务或待办事件时，新增一条；仅在传闻中提及、尚未与主角相关的不记录。',
    setRule: '任务的状态、目标、相关人物或地点、备注出现明确进展或变化时，更新对应列；仍未发生变化的旧任务不重写。',
    removeRule: '任务完成、失败、取消或主角明确放弃时，删除该条；仅进度推进时不删除，应更新状态、目标或备注。',
  },
})

const clone = value => JSON.parse(JSON.stringify(value))

export function defaultSchema() {
  return {
    tables: clone(DEFAULT_TABLES).map(table => ({
      ...table,
      enabled: true,
      hidden: false,
      ...clone(DEFAULT_TABLE_PROMPTS[table.id]),
      columns: table.columns.map(column => ({ ...column, hidden: false })),
    })),
  }
}

/** 给内置表的空白提示词补默认值；已有内容（包括玩家主动清空前的文字）保持不动。 */
export function fillBuiltinPromptDefaults(schema, { onlyEmpty = false } = {}) {
  return {
    tables: (schema?.tables || []).map(table => {
      const defaults = DEFAULT_TABLE_PROMPTS[table.id]
      if (!defaults) return table
      const next = { ...table }
      for (const field of ['note', 'addRule', 'setRule', 'removeRule']) {
        if (!onlyEmpty || !String(table[field] || '').trim()) next[field] = defaults[field]
      }
      return next
    }),
  }
}

function charLength(value) {
  return Array.from(String(value)).length
}

function fail(message) {
  throw new Error(message)
}

/**
 * 校验并归一化状态表结构。传 previous 时按“已有结构上编辑”的规则校验：
 * 内置表不能删、已有表的 id 和 single 不能改、已有表和列只能隐藏不能移除。
 */
export function validateSchema(value, previous = null) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.tables)) fail('状态表结构格式不对')
  if (value.tables.length < 1 || value.tables.length > MAX_SCHEMA_TABLES) fail(`状态表数量须在 1–${MAX_SCHEMA_TABLES} 张之间`)
  const prevMap = new Map((previous?.tables || []).map(table => [table.id, table]))
  const tables = []
  const ids = new Set()
  for (const raw of value.tables) {
    if (!raw || typeof raw !== 'object') fail('状态表结构里有不合法的表')
    const id = raw.id
    if (typeof id !== 'string' || !TABLE_ID_RE.test(id)) fail('状态表 id 须为小写字母开头的字母、数字或下划线，最多 32 个字符')
    if (ids.has(id)) fail(`状态表 id 重复：${id}`)
    ids.add(id)
    const prev = prevMap.get(id)
    if (BUILTIN_IDS.includes(id)) {
      if (raw.single !== BUILTIN_SINGLE[id]) fail(`内置状态表「${raw.title || id}」的单条或多条设置不能修改`)
    } else if (prev && (prev.single === true) !== (raw.single === true)) {
      fail(`状态表「${prev.title}」的单条或多条设置建立后不能修改`)
    }
    const title = typeof raw.title === 'string' ? raw.title.trim() : ''
    if (!title || charLength(title) > MAX_LABEL_CHARS) fail(`状态表名称须为 1–${MAX_LABEL_CHARS} 个字`)
    if (typeof raw.single !== 'boolean') fail(`状态表「${title}」缺少单条或多条设置`)
    const enabled = raw.enabled === undefined ? true : raw.enabled
    if (typeof enabled !== 'boolean') fail(`状态表「${title}」的参与整理设置须为布尔值`)
    const hidden = raw.hidden === undefined ? false : raw.hidden
    if (typeof hidden !== 'boolean') fail(`状态表「${title}」的隐藏设置须为布尔值`)
    const readRule = (rawValue, label) => {
      if (rawValue === undefined || rawValue === null) return ''
      if (typeof rawValue !== 'string') fail(`状态表「${title}」的${label}须为文字`)
      const text = rawValue.trim()
      if (charLength(text) > MAX_RULE_CHARS) fail(`状态表「${title}」的${label}不超过 ${MAX_RULE_CHARS} 字`)
      return text
    }
    const note = readRule(raw.note, '表说明')
    const addRule = readRule(raw.addRule, '新增规则')
    const setRule = readRule(raw.setRule, '修改规则')
    const removeRule = readRule(raw.removeRule, '删除规则')
    if (!Array.isArray(raw.columns)) fail(`状态表「${title}」缺少列定义`)
    if (raw.columns.length < 1 || raw.columns.length > MAX_COLUMNS) fail(`状态表「${title}」的列数须在 1–${MAX_COLUMNS} 之间`)
    const columns = []
    const keys = new Set()
    for (const rawColumn of raw.columns) {
      if (!rawColumn || typeof rawColumn !== 'object') fail(`状态表「${title}」里有不合法的列`)
      const key = rawColumn.key
      if (typeof key !== 'string' || !COLUMN_KEY_RE.test(key)) fail(`状态表「${title}」的列 key 须为字母开头的字母、数字或下划线，最多 32 个字符`)
      if (keys.has(key)) fail(`状态表「${title}」的列 key 重复：${key}`)
      keys.add(key)
      const label = typeof rawColumn.label === 'string' ? rawColumn.label.trim() : ''
      if (!label || charLength(label) > MAX_COLUMN_LABEL_CHARS) fail(`列名须为 1–${MAX_COLUMN_LABEL_CHARS} 个字`)
      const columnHidden = rawColumn.hidden === undefined ? false : rawColumn.hidden
      if (typeof columnHidden !== 'boolean') fail(`列「${label}」的隐藏设置须为布尔值`)
      columns.push({ key, label, hidden: columnHidden })
    }
    if (prev) {
      for (const prevColumn of prev.columns || []) {
        if (!keys.has(prevColumn.key)) fail(`状态表「${title}」的列「${prevColumn.label}」不能删除，只能隐藏`)
      }
    }
    tables.push({ id, title, single: raw.single, enabled, hidden, note, addRule, setRule, removeRule, columns })
  }
  for (const id of BUILTIN_IDS) {
    if (!ids.has(id)) fail(`内置状态表不能删除：${id}`)
  }
  if (previous) {
    for (const prevTable of previous.tables || []) {
      if (!ids.has(prevTable.id)) fail(`状态表「${prevTable.title}」不能删除，只能隐藏`)
    }
  }
  return { tables }
}

export function normalizeSchemaStored(value) {
  try {
    return validateSchema(value)
  } catch {
    return defaultSchema()
  }
}

/** 这张表是否参与整理：未停用、未隐藏，且至少有一列可见。 */
export function isTableTidyable(table) {
  if (!table || table.enabled === false || table.hidden === true) return false
  return Array.isArray(table.columns) && table.columns.some(column => column.hidden !== true)
}

export function normalizeSettings(value) {
  const raw = value && typeof value === 'object' ? value : {}
  const intIn = (number, fallback, low, high) => {
    const n = Math.round(Number(number))
    return Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : fallback
  }
  return {
    autoTidy: raw.autoTidy !== false,
    tidyEvery: intIn(raw.tidyEvery, DEFAULT_SETTINGS.tidyEvery, 4, 30),
    stateBudget: intIn(raw.stateBudget, DEFAULT_SETTINGS.stateBudget, 200, 4000),
  }
}

export function mergeSettings(current, patch) {
  const next = normalizeSettings(current)
  if (!patch || typeof patch !== 'object') return next
  if (typeof patch.autoTidy === 'boolean') next.autoTidy = patch.autoTidy
  if (patch.tidyEvery !== undefined) {
    const n = Math.round(Number(patch.tidyEvery))
    if (Number.isFinite(n)) next.tidyEvery = Math.min(30, Math.max(4, n))
  }
  if (patch.stateBudget !== undefined) {
    const n = Math.round(Number(patch.stateBudget))
    if (Number.isFinite(n)) next.stateBudget = Math.min(4000, Math.max(200, n))
  }
  return normalizeSettings(next)
}

export function normalizeLastTidy(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const source = value.source === 'auto' || value.source === 'manual' ? value.source : null
  if (!source) return null
  const positiveInt = candidate => (Number.isInteger(candidate) && candidate >= 1 ? candidate : null)
  const nonNegativeInt = candidate => (Number.isInteger(candidate) && candidate >= 0 ? candidate : 0)
  const ok = value.ok === true
  let error = null
  if (!ok) {
    const rawError = value.error && typeof value.error === 'object' ? value.error : {}
    const category = LAST_TIDY_CATEGORIES.includes(rawError.category) ? rawError.category : 'infrastructure'
    const message = typeof rawError.message === 'string' && rawError.message.trim()
      ? rawError.message.slice(0, 300)
      : '整理失败'
    error = { category, message }
  }
  return {
    at: typeof value.at === 'string' ? value.at : null,
    source,
    turn: positiveInt(value.turn),
    fromTurn: positiveInt(value.fromTurn),
    toTurn: positiveInt(value.toTurn),
    attempts: Math.min(2, nonNegativeInt(value.attempts)),
    added: nonNegativeInt(value.added),
    updated: nonNegativeInt(value.updated),
    removed: nonNegativeInt(value.removed),
    elapsedMs: Number.isFinite(Number(value.elapsedMs)) && Number(value.elapsedMs) >= 0 ? Math.round(Number(value.elapsedMs)) : 0,
    ok,
    error,
  }
}

export function normalizeProgress(value) {
  const raw = value && typeof value === 'object' ? value : {}
  return {
    lastTidy: normalizeLastTidy(raw.lastTidy),
  }
}

function emptyRowsFor(schema) {
  const rows = {}
  for (const table of schema.tables) rows[table.id] = []
  return rows
}

export { emptyRowsFor }

/** 把读到的状态按当前结构投影：只留当前结构里有的表和列，丢掉空值和旧列。 */
export function projectRows(rawRows, schema) {
  const source = rawRows && typeof rawRows === 'object' ? rawRows : {}
  const rows = {}
  for (const table of schema.tables) {
    const list = Array.isArray(source[table.id]) ? source[table.id] : []
    const out = []
    const seen = new Set()
    for (const raw of list) {
      if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) continue
      if (seen.has(raw.id)) continue
      const values = {}
      for (const column of table.columns) {
        const value = raw.values && typeof raw.values === 'object' ? raw.values[column.key] : undefined
        if (typeof value === 'string' && value.trim() !== '') values[column.key] = value.trim()
      }
      if (!Object.keys(values).length) continue
      const row = { id: raw.id, values }
      if (raw.pinned === true) row.pinned = true
      if (raw.edited === true) row.edited = true
      seen.add(raw.id)
      out.push(row)
      if (table.single) break
    }
    rows[table.id] = out
  }
  return rows
}

export function makeSnapshot({ coversThrough, rows, updatedAt, schema, summaryCount = 0 }) {
  return {
    v: SNAPSHOT_VERSION,
    coversThrough: Number.isInteger(coversThrough) && coversThrough >= 0 ? coversThrough : 0,
    updatedAt: typeof updatedAt === 'string' ? updatedAt : new Date().toISOString(),
    summaryCount: Number.isInteger(summaryCount) && summaryCount >= 0 ? summaryCount : 0,
    rows: projectRows(rows, schema),
  }
}

export function snapshotBytes(snapshot) {
  return new TextEncoder().encode(JSON.stringify(snapshot)).length
}

export function assertSnapshotSize(snapshot) {
  const bytes = snapshotBytes(snapshot)
  if (bytes > SNAPSHOT_BYTES) fail(`整理后的状态超过 ${Math.floor(SNAPSHOT_BYTES / 1024)} KB，没有保存；请先删减条目或列`)
  return bytes
}

export function countRows(rows, schema) {
  let total = 0
  for (const table of schema.tables) total += (rows?.[table.id] || []).length
  return total
}

/** 把某个结构下的条目改一处；用于玩家编辑、固定、解除保护、删除。 */
export function buildUpdatedRow(table, row, values) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) fail('改动的字段格式不对')
  const visibleKeys = new Set(table.columns.filter(column => column.hidden !== true).map(column => column.key))
  for (const [key, value] of Object.entries(values)) {
    if (!visibleKeys.has(key)) {
      if (table.columns.some(column => column.key === key)) fail(`状态表「${table.title}」的这一列已隐藏，不能修改`)
      fail(`状态表「${table.title}」没有这一列`)
    }
    if (typeof value !== 'string') fail('状态内容须为文字')
    if (charLength(value) > MAX_VALUE_CHARS) fail(`单个内容不超过 ${MAX_VALUE_CHARS} 字`)
  }
  const nextValues = {}
  for (const column of table.columns) {
    if (column.hidden === true) {
      const existing = row?.values && typeof row.values[column.key] === 'string' ? row.values[column.key].trim() : ''
      if (existing) nextValues[column.key] = existing
    } else {
      const raw = typeof values[column.key] === 'string' ? values[column.key].trim() : ''
      if (raw) nextValues[column.key] = raw
    }
  }
  if (!Object.keys(nextValues).length) fail('这条状态至少要保留一项内容；不需要它请删除')
  return {
    id: row.id,
    values: nextValues,
    edited: true,
    ...(row.pinned === true ? { pinned: true } : {}),
  }
}

function cleanValue(value) {
  return String(value).replace(/\s+/g, ' ').trim()
}

function joinedLength(lines) {
  if (!lines.length) return 0
  let total = lines.length - 1
  for (const line of lines) total += typeof line === 'string' ? line.length : String(line?.text ?? '').length
  return total
}

/**
 * 渲染给正文模型的状态段。按结构里的表顺序全量渲染，预算装不下的条目整条略过并在末尾标明还有几条。
 */
export function renderStateText(snapshot, schema, budget = DEFAULT_STATE_BUDGET) {
  const limit = Number.isFinite(Number(budget)) ? Math.max(50, Math.trunc(Number(budget))) : DEFAULT_STATE_BUDGET
  if (!snapshot || !schema || !Array.isArray(schema.tables)) return { text: '', shown: 0, hidden: 0, total: 0 }
  let chosen = ['【当前状态】']
  let total = 0
  let shown = 0
  for (const table of schema.tables) {
    if (table.hidden === true) continue
    const rows = Array.isArray(snapshot.rows?.[table.id]) ? snapshot.rows[table.id] : []
    const rowLines = []
    for (const row of rows) {
      const parts = []
      for (const column of table.columns) {
        if (column.hidden === true) continue
        const value = cleanValue(row?.values?.[column.key] ?? '')
        if (value) parts.push(`${column.label}：${value}`)
      }
      if (!parts.length) continue
      rowLines.push((table.single ? '' : `${rowLines.length + 1}. `) + parts.join('｜'))
    }
    total += rowLines.length
    if (!rowLines.length) continue
    for (let i = 0; i < rowLines.length; i++) {
      const line = (i === 0 ? `〔${table.title}〕` : '') + rowLines[i]
      const candidate = [...chosen, line]
      if (joinedLength(candidate) <= limit) {
        chosen = candidate
        shown++
      }
      // 后面的条目不再尝试，避免跳过一条后又塞进更长的后一条；整表按顺序截断
      else break
    }
  }
  if (!shown) return { text: '', shown: 0, hidden: total, total }
  let hidden = total - shown
  const suffixFor = count => `（还有 ${count} 条状态未列出）`
  // 追加“还有几条”也要算进预算；放不下就再退掉最后几条
  while (hidden > 0 && shown > 1) {
    const candidate = [...chosen, suffixFor(hidden)]
    if (joinedLength(candidate) <= limit) break
    chosen.pop()
    shown--
    hidden = total - shown
  }
  if (!shown || (hidden > 0 && joinedLength([...chosen, suffixFor(hidden)]) > limit)) {
    return { text: '', shown: 0, hidden: total, total }
  }
  if (hidden > 0) chosen = [...chosen, suffixFor(hidden)]
  return { text: chosen.join('\n'), shown, hidden, total }
}

function cleanSummaryLine(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

/** 校验一条纪要的概览和正文；不符合规格就抛错。 */
export function validateSummaryDraft(raw, { label = '纪要' } = {}) {
  if (!isPlainObject(raw)) fail(`${label}格式不对`)
  const overview = cleanSummaryLine(raw.overview)
  if (!overview) fail(`${label}缺少概览`)
  if (charLength(overview) > SUMMARY_OVERVIEW_MAX) {
    fail(`${label}的概览超过 ${SUMMARY_OVERVIEW_MAX} 字`)
  }
  const text = typeof raw.text === 'string' ? raw.text.trim() : ''
  const length = charLength(text)
  if (length < SUMMARY_TEXT_MIN || length > SUMMARY_TEXT_MAX) {
    fail(`${label}的正文须为 ${SUMMARY_TEXT_MIN}–${SUMMARY_TEXT_MAX} 字（当前 ${length} 字）`)
  }
  return { overview, text }
}

/** 读取已存纪要用的宽容校验；不合法返回 null。 */
export function normalizeStoredSummary(raw, round) {
  try {
    if (!isPlainObject(raw)) return null
    if (raw.round !== undefined && Number(raw.round) !== Number(round)) return null
    const clean = validateSummaryDraft(raw)
    return {
      round: Number(round),
      overview: clean.overview,
      text: clean.text,
      edited: raw.edited === true,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    }
  } catch {
    return null
  }
}

/** 校验模型交回的一批纪要：必须恰好覆盖需要的轮次，每轮一条。 */
export function validateSummarySet(raw, neededRounds, { label = '纪要' } = {}) {
  if (!Array.isArray(raw)) fail(`${label}必须是数组`)
  const needed = (Array.isArray(neededRounds) ? neededRounds : []).map(Number)
  const neededSet = new Set(needed)
  const byRound = new Map()
  raw.forEach((item, index) => {
    if (!isPlainObject(item)) fail(`第 ${index + 1} 条纪要格式不对`)
    const round = Number(item.round)
    if (!Number.isInteger(round) || !neededSet.has(round)) fail(`纪要轮次不在本窗需要生成的范围内：${String(item.round ?? '')}`)
    if (byRound.has(round)) fail(`第 ${round} 轮的纪要重复了`)
    byRound.set(round, { round, ...validateSummaryDraft(item, { label: `第 ${round} 轮纪要` }) })
  })
  if (raw.length !== needed.length || byRound.size !== neededSet.size) {
    const missing = needed.filter(round => !byRound.has(round))
    fail(missing.length ? `缺少第 ${missing.join('、')} 轮的纪要` : `${label}条数与需要生成的轮次不一致`)
  }
  return needed.map(round => byRound.get(round)).sort((a, b) => a.round - b.round)
}

/** 渲染给正文模型的剧情纪要段：最多最近 15 条，超出的固定提示未列出条数。 */
export function renderSummaryText(entries) {
  const valid = (Array.isArray(entries) ? entries : [])
    .filter(entry => entry && Number.isInteger(Number(entry.round)) && Number(entry.round) >= 1)
    .map(entry => ({ ...entry, round: Number(entry.round) }))
    .sort((a, b) => a.round - b.round)
  if (!valid.length) return ''
  const shown = valid.slice(-SUMMARY_INJECT_LIMIT)
  const lines = ['【剧情纪要】']
  for (const entry of shown) {
    lines.push(`第 ${entry.round} 轮｜概要：${cleanSummaryLine(entry.overview)}｜纪要：${cleanSummaryLine(entry.text)}`)
  }
  const hidden = valid.length - shown.length
  if (hidden > 0) lines.push(`（另有 ${hidden} 条更早纪要未列出）`)
  return lines.join('\n')
}

function defaultRowId(rows) {
  for (;;) {
    const id = `r_${randomBytes(4).toString('hex')}`
    if (!rows.some(row => row.id === id)) return id
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/**
 * 把整理模型交回的 ops 应用到状态行上。任何一条不合法就抛错，整份不写。
 * 返回新的行对象（不修改入参）。
 */
export function applyOps(rows, schema, ops, { makeId } = {}) {
  if (!Array.isArray(ops)) fail('状态更新必须是数组')
  if (ops.length > MAX_OPS) fail(`一次状态更新最多 ${MAX_OPS} 条操作`)
  const tableMap = new Map(schema.tables.map(table => [table.id, table]))
  const next = clone(emptyRowsFor(schema))
  for (const table of schema.tables) {
    const source = rows?.[table.id]
    if (Array.isArray(source)) next[table.id] = clone(projectRows({ [table.id]: source }, schema)[table.id])
  }
  const idFactory = typeof makeId === 'function' ? makeId : (tableId, list) => defaultRowId(list)
  const result = { added: 0, changed: 0, removed: 0 }
  ops.forEach((rawOp, index) => {
    const label = `第 ${index + 1} 条状态更新`
    if (!isPlainObject(rawOp)) fail(`${label}格式不对`)
    const table = tableMap.get(rawOp.table)
    if (!table) fail(`${label}引用了不存在的状态表：${String(rawOp.table ?? '')}`)
    if (table.hidden === true) fail(`${label}要操作的状态表「${table.title}」已隐藏，不能整理`)
    if (table.enabled === false) fail(`${label}要操作的状态表「${table.title}」不参与整理`)
    if (!isTableTidyable(table)) fail(`${label}要操作的状态表「${table.title}」没有可整理的列`)
    const list = next[table.id]
    if (rawOp.op === 'add') {
      if (table.single && list.length) fail(`${label}要向单条状态表「${table.title}」新增条目，但它已经有内容了`)
      const fields = normalizeOpFields(rawOp.fields, table, label)
      if (!Object.keys(fields).length) fail(`${label}新增的「${table.title}」条目没有任何内容`)
      const id = idFactory(table.id, list)
      if (typeof id !== 'string' || !id) fail(`${label}生成不了条目编号`)
      list.push({ id, values: fields })
      result.added++
      return
    }
    if (rawOp.op === 'set' || rawOp.op === 'remove') {
      const id = typeof rawOp.id === 'string' ? rawOp.id : ''
      const at = list.findIndex(row => row.id === id)
      if (!id || at < 0) fail(`${label}要操作的「${table.title}」条目不存在：${id || '缺少编号'}`)
      const row = list[at]
      if (row.pinned === true || row.edited === true) fail(`${label}要改动的「${table.title}」条目已被玩家固定或修改，模型不能改`)
      if (rawOp.op === 'remove') {
        if (table.single) fail(`${label}不能删除单条状态表「${table.title}」的条目`)
        list.splice(at, 1)
        result.removed++
        return
      }
      const fields = normalizeOpFields(rawOp.fields, table, label, true)
      if (!Object.keys(fields).length) fail(`${label}没有给出要修改的字段`)
      for (const [key, value] of Object.entries(fields)) {
        if (value === '') delete row.values[key]
        else row.values[key] = value
      }
      if (!Object.keys(row.values).length) fail(`${label}把「${table.title}」条目改空了；要删除请用 remove`)
      result.changed++
      return
    }
    fail(`${label}的操作类型不合法：${String(rawOp.op ?? '')}`)
  })
  return { rows: next, ...result }
}

function normalizeOpFields(fields, table, label, keepEmpty = false) {
  if (!isPlainObject(fields)) fail(`${label}缺少字段对象`)
  const keys = new Map(table.columns.filter(column => column.hidden !== true).map(column => [column.key, column]))
  const out = {}
  for (const [key, value] of Object.entries(fields)) {
    if (!keys.has(key)) {
      if (table.columns.some(column => column.key === key)) fail(`${label}引用了「${table.title}」已隐藏的列：${key}`)
      fail(`${label}引用了「${table.title}」没有的列：${key}`)
    }
    if (typeof value !== 'string') fail(`${label}的字段值须为文字`)
    if (charLength(value) > MAX_VALUE_CHARS) fail(`${label}的字段值超过 ${MAX_VALUE_CHARS} 字`)
    const cleaned = value.trim()
    if (cleaned !== '') out[key] = cleaned
    else if (keepEmpty) out[key] = ''
  }
  return out
}
