// dsh-tavern-continuity：给后台模型和酒馆自带压缩用的提示词与工具定义。

export const STATEKEEPER_SYSTEM = [
  '你是互动小说游戏的状态整理员。每次收到一张工单，里面给出当前状态表的结构、当前状态和一段新的剧情原文。',
  '你的职责是：只根据这段剧情中明确发生的变化，通过 state_submit 交回状态更新操作。',
  '',
  '规则：',
  '- 只记录剧情中明确写出或直接导致的变化，不推测、不补写、不续写、不评论、不解释。',
  '- 只能使用工单列出的状态表 id、列 key 和条目编号；不得发明表、列或条目编号。',
  '- 已有条目没有变化就不要提交；需要更新时用 set，只写发生变化的字段，字段值一律用文字。',
  '- 剧情中出现新的、以后仍有关联的人物、物品、技能或任务时，用 add 增加条目，不要自己给条目编号。',
  '- 已经彻底失去、用完或不再相关的条目用 remove 删除；单条状态表（主角）不能删除。',
  '- 标为 pinned 或 edited 的条目由玩家控制，不得提交任何修改或删除。',
  '- 每次只调用一次 state_submit；本窗没有任何变化时交回空的 ops 数组。不要输出正文或解释。',
].join('\n')

export const STATE_SUBMIT_DESCRIPTION = '把本窗剧情对应的状态更新交回给宿主。只在确实有变化时提交对应条目；没有变化交回空数组。每次整理只调用一次。'

export const STATE_SUBMIT_PARAMETERS = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['ops'],
  properties: {
    ops: {
      type: 'array',
      maxItems: 200,
      description: '状态更新操作列表；没有变化传空数组',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['op', 'table'],
        properties: {
          op: { type: 'string', enum: ['add', 'set', 'remove'], description: 'add 新增条目；set 改已有条目；remove 删除已有条目' },
          table: { type: 'string', description: '状态表 id，必须来自工单' },
          id: { type: 'string', description: '要修改或删除的条目编号；add 不需要填' },
          fields: {
            type: 'object',
            additionalProperties: { type: 'string' },
            description: 'add 或 set 要写入的字段：键是列 key，值是文字',
          },
        },
      },
    },
  },
})

export const COMPACTION_TEXT = [
  '本局另有扩展维护的状态表（主角、人物、物品、技能、任务等）。请把本段剧情中这些状态的明确变化写进对应的既有小节（人物、关系、物品与资源、伏笔与承诺、当前处境），保留专名、数值和变化前后的值（如等级 12 → 15、物品从谁转到谁、任务从进行中变为完成），约定、承诺、未解决伏笔保留原话并带轮次。不要新增小节，不要改变输出格式。',
].join('\n')

function cleanStoryText(value) {
  return String(value ?? '').replace(/\r\n/g, '\n').trim()
}

function clip(text, max, label) {
  if (text.length <= max) return text
  return text.slice(0, max) + `\n（${label}超过 ${max} 字，后面已截断）`
}

function schemaText(schema) {
  return schema.tables.map(table => {
    const columns = table.columns.map(column => `${column.key}=${column.label}`).join('、')
    return `- 状态表 ${table.id}（${table.title}，${table.single ? '单条' : '多条'}）：${columns}`
  }).join('\n')
}

export function buildTidyPrompt({ schema, rows, window, coversThrough, from, to }) {
  const rounds = window.map(round => {
    const input = cleanStoryText(round.input)
    const text = cleanStoryText(round.text)
    return [
      `【第 ${round.turn} 轮】`,
      `玩家输入：${input ? clip(input, 4000, '玩家输入') : '（无）'}`,
      `正文：${clip(text, 12000, '正文')}`,
    ].join('\n')
  }).join('\n\n')
  const state = JSON.stringify(rows)
  return [
    `请根据下面这一窗新剧情更新状态表。已整理到第 ${coversThrough} 轮；本窗为第 ${from}–${to} 轮。`,
    '',
    '【状态表结构】',
    schemaText(schema),
    '',
    '【当前状态】（数组内每条带 id、values；pinned 或 edited 的条目由玩家控制，不能改也不能删）',
    state,
    '',
    '【本窗新剧情】',
    rounds,
    '',
    '请用 state_submit 交回 ops 数组。没有变化就交回空数组；本窗没有出现过的原有条目不要重写。',
  ].join('\n')
}
