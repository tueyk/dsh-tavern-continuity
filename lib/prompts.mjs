// dsh-tavern-continuity：给后台模型和酒馆自带压缩用的提示词与工具定义。
import { isTableTidyable } from './model.mjs'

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

function promptTables(schema) {
  return (schema?.tables || []).filter(table => isTableTidyable(table))
}

function promptColumns(table) {
  return (table.columns || []).filter(column => column.hidden !== true)
}

function schemaText(schema) {
  return promptTables(schema).map(table => {
    const columns = promptColumns(table).map(column => `${column.key}=${column.label}`).join('、')
    const lines = [`- 状态表 ${table.id}（${table.title}，${table.single ? '单条' : '多条'}）：${columns}`]
    if (table.note) lines.push(`  表说明：${table.note}`)
    if (table.addRule) lines.push(`  新增规则：${table.addRule}`)
    if (table.setRule) lines.push(`  修改规则：${table.setRule}`)
    if (table.removeRule) lines.push(`  删除规则：${table.removeRule}`)
    return lines.join('\n')
  }).join('\n')
}

function promptRows(schema, rows) {
  const out = {}
  for (const table of promptTables(schema)) {
    const list = Array.isArray(rows?.[table.id]) ? rows[table.id] : []
    out[table.id] = list.map(row => {
      const values = {}
      for (const column of promptColumns(table)) {
        const value = typeof row?.values?.[column.key] === 'string' ? row.values[column.key] : ''
        if (value.trim() !== '') values[column.key] = value
      }
      const outRow = { id: row.id, values }
      if (row.pinned === true) outRow.pinned = true
      if (row.edited === true) outRow.edited = true
      return outRow
    })
  }
  return out
}

export function buildTidyPrompt({ schema, rows, window, coversThrough, from, to, retry = null }) {
  const rounds = window.map(round => {
    const input = cleanStoryText(round.input)
    const text = cleanStoryText(round.text)
    return [
      `【第 ${round.turn} 轮】`,
      `玩家输入：${input ? clip(input, 4000, '玩家输入') : '（无）'}`,
      `正文：${clip(text, 12000, '正文')}`,
    ].join('\n')
  }).join('\n\n')
  const state = JSON.stringify(promptRows(schema, rows))
  const parts = [
    `请根据下面这一窗新剧情更新状态表。已整理到第 ${coversThrough} 轮；本窗为第 ${from}–${to} 轮。`,
    '',
    '【状态表结构】',
    schemaText(schema),
    '',
    '表规则优先级：表说明和增/改/删规则是玩家对本表的记录约定，本表记什么、何时增/改/删，与上面的通用整理说明冲突时按表规则；但不得违反只记本窗剧情明确发生的变化、不编造，也不得借表规则绕过受保护条目、单条表、字段长度和容量等硬约束。',
    '',
    '【当前状态】（数组内每条带 id、values；pinned 或 edited 的条目由玩家控制，不能改也不能删）',
    state,
    '',
    '【本窗新剧情】',
    rounds,
    '',
    '请用 state_submit 交回 ops 数组。没有变化就交回空数组；本窗没有出现过的原有条目不要重写。',
  ]
  if (retry) {
    const previous = retry.opsJson
      ? clip(String(retry.opsJson), 4000, '上次交回的操作')
      : '（上次没有交回有效的状态更新）'
    parts.push(
      '',
      '【上次交回未通过校验】',
      `上次交回：${previous}`,
      `未通过原因：${clip(String(retry.error ?? '').trim() || '格式或内容不合规', 500, '报错')}`,
      '请针对同一窗口、同一结构和同一批当前状态，重新用 state_submit 交回本窗完整的 ops；不要解释，也不要只处理报错提到的那一条而漏掉其他变化。',
    )
  }
  return parts.join('\n')
}
