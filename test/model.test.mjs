import assert from 'node:assert/strict'
import test from 'node:test'
import {
  defaultSchema, validateSchema, projectRows, renderStateText, applyOps, buildUpdatedRow,
  normalizeSettings, mergeSettings, makeSnapshot, snapshotBytes, countRows, normalizeProgress, SNAPSHOT_BYTES,
  validateSummaryDraft, validateSummarySet, normalizeStoredSummary, renderSummaryText,
  fillBuiltinPromptDefaults, MAX_RULE_CHARS,
} from '../lib/model.mjs'
import { normalizeMeta } from '../lib/store.mjs'

test('默认结构：五张内置表，主角单条、其余多条', () => {
  const schema = defaultSchema()
  assert.deepEqual(schema.tables.map(t => t.id), ['hero', 'characters', 'items', 'skills', 'quests'])
  assert.equal(schema.tables.find(t => t.id === 'hero').single, true)
  assert.equal(schema.tables.every(t => t.enabled === true && t.hidden === false), true)
  assert.equal(schema.tables.every(t => [t.note, t.addRule, t.setRule, t.removeRule].every(v => typeof v === 'string' && v.trim().length > 0 && [...v].length <= MAX_RULE_CHARS)), true)
  assert.equal(schema.tables.every(t => t.columns.every(c => c.hidden === false)), true)
  assert.equal(validateSchema(schema).tables.length, 5)
})

test('内置提示词迁移：只补内置表的空白项，不覆盖已有内容，保存后清空也不会被回填', () => {
  const base = defaultSchema()
  const old = structuredClone(base)
  for (const table of old.tables) {
    table.note = ''
    table.addRule = ''
    table.setRule = ''
    table.removeRule = ''
  }
  const items = old.tables.find(t => t.id === 'items')
  items.note = '只记重要物品'
  old.tables.push({
    id: 'factions', title: '势力', single: false, enabled: true, hidden: false,
    note: '', addRule: '', setRule: '', removeRule: '',
    columns: [{ key: 'name', label: '名称', hidden: false }],
  })
  const migrated = normalizeMeta({ schema: old, settings: { autoTidy: false }, progress: {} })
  const hero = migrated.schema.tables.find(t => t.id === 'hero')
  assert.equal(hero.note, base.tables.find(t => t.id === 'hero').note)
  assert.equal(hero.addRule, base.tables.find(t => t.id === 'hero').addRule)
  assert.equal(migrated.schema.tables.find(t => t.id === 'items').note, '只记重要物品')
  assert.equal(migrated.schema.tables.find(t => t.id === 'items').addRule, base.tables.find(t => t.id === 'items').addRule)
  assert.equal(migrated.schema.tables.find(t => t.id === 'factions').note, '')
  assert.equal(migrated.schemaDefaultsVersion, 1)

  const cleared = structuredClone(migrated)
  cleared.schema.tables.find(t => t.id === 'hero').note = ''
  assert.equal(normalizeMeta(cleared).schema.tables.find(t => t.id === 'hero').note, '')

  const manual = fillBuiltinPromptDefaults(old, { onlyEmpty: true })
  assert.equal(manual.tables.find(t => t.id === 'items').note, '只记重要物品')
  assert.equal(manual.tables.find(t => t.id === 'hero').note, base.tables.find(t => t.id === 'hero').note)
  assert.equal(manual.tables.find(t => t.id === 'factions').note, '')
})

test('结构校验：内置表不能删、single 不能改，重复 id/key 拒绝', () => {
  const base = defaultSchema()
  const withoutHero = { tables: base.tables.filter(t => t.id !== 'hero') }
  assert.throws(() => validateSchema(withoutHero), /内置状态表不能删除/)
  const changed = defaultSchema()
  changed.tables[0].single = false
  assert.throws(() => validateSchema(changed), /内置状态表.*单条或多条/)
  const dup = defaultSchema()
  dup.tables[1].id = 'items'
  assert.throws(() => validateSchema(dup), /id 重复/)
  const dupCol = defaultSchema()
  dupCol.tables[1].columns.push({ key: 'name', label: '重复' })
  assert.throws(() => validateSchema(dupCol), /列 key 重复/)
})

test('结构校验：可新增自定义表，表和列只能隐藏不能删除，已有表 single 不能改', () => {
  const base = defaultSchema()
  const withCustom = {
    tables: [...base.tables, { id: 'factions', title: '势力', single: false, columns: [{ key: 'name', label: '名称' }] }],
  }
  const saved = validateSchema(withCustom, base)
  assert.equal(saved.tables.length, 6)
  const custom = saved.tables.find(t => t.id === 'factions')
  assert.equal(custom.hidden, false)
  assert.equal(custom.enabled, true)
  assert.equal(custom.columns[0].hidden, false)
  assert.throws(() => validateSchema(base, saved), /不能删除，只能隐藏/)
  const hiddenTable = structuredClone(saved)
  hiddenTable.tables.find(t => t.id === 'factions').hidden = true
  assert.equal(validateSchema(hiddenTable, saved).tables.find(t => t.id === 'factions').hidden, true)
  assert.throws(() => validateSchema({ tables: saved.tables.map(t => ({ ...t, columns: t.columns.slice(0, -1) })) }, saved), /不能删除，只能隐藏/)
  const hiddenColumns = structuredClone(saved)
  hiddenColumns.tables.find(t => t.id === 'items').columns[0].hidden = true
  assert.equal(validateSchema(hiddenColumns, saved).tables.find(t => t.id === 'items').columns[0].hidden, true)
  const changed = structuredClone(saved)
  changed.tables.find(t => t.id === 'factions').single = true
  assert.throws(() => validateSchema(changed, saved), /单条或多条设置建立后不能修改/)
})

test('结构校验：表说明、增改删规则、参与整理与隐藏字段，超长或类型错被拒', () => {
  const schema = defaultSchema()
  const hero = schema.tables[0]
  hero.enabled = false
  hero.hidden = true
  hero.note = '  只记主角的变化  '
  hero.addRule = '新增规则'
  hero.setRule = '修改规则'
  hero.removeRule = '删除规则'
  hero.columns[0].hidden = true
  const saved = validateSchema(schema)
  const out = saved.tables[0]
  assert.equal(out.enabled, false)
  assert.equal(out.hidden, true)
  assert.equal(out.note, '只记主角的变化')
  assert.equal(out.addRule, '新增规则')
  assert.equal(out.setRule, '修改规则')
  assert.equal(out.removeRule, '删除规则')
  assert.equal(out.columns[0].hidden, true)
  const tooLong = defaultSchema()
  tooLong.tables[0].note = '字'.repeat(501)
  assert.throws(() => validateSchema(tooLong), /表说明不超过 500 字/)
  const badFlag = defaultSchema()
  badFlag.tables[0].enabled = 'yes'
  assert.throws(() => validateSchema(badFlag), /参与整理设置须为布尔值/)
})

test('projectRows：只保留当前结构里的列，空值丢弃，single 表只留第一条', () => {
  const schema = defaultSchema()
  const raw = {
    hero: [{ id: 'h1', values: { identity: '学生', legacy: '旧列' }, pinned: true }, { id: 'h2', values: { identity: '第二条' } }],
    items: [{ id: 'i1', values: { name: '钥匙', qty: ' ', lostColumn: 'x' } }],
    unknown: [{ id: 'u1', values: { name: '忽略' } }],
  }
  const rows = projectRows(raw, schema)
  assert.equal(rows.hero.length, 1)
  assert.deepEqual(rows.hero[0], { id: 'h1', values: { identity: '学生' }, pinned: true })
  assert.deepEqual(rows.items[0], { id: 'i1', values: { name: '钥匙' } })
  assert.equal(rows.unknown, undefined)
})

test('renderStateText：在预算内渲染，超出整条略过并标明剩余数量', () => {
  const schema = defaultSchema()
  const rows = projectRows({
    hero: [{ id: 'h', values: { identity: '旅行者', location: '旧城' } }],
    characters: [
      { id: 'c1', values: { name: '林澄', relation: '朋友', status: '平静', location: '灯塔镇' } },
      { id: 'c2', values: { name: '周姨', relation: '店主', status: '忙碌', location: '旧花店' } },
      { id: 'c3', values: { name: '阿澄', relation: '路人', status: '未知' } },
    ],
    items: [{ id: 'i', values: { name: '铜钥匙', qty: '1', holder: '主角' } }],
  }, schema)
  const snapshot = makeSnapshot({ coversThrough: 3, rows, updatedAt: '2026-12-20T00:00:00.000Z', schema })
  const full = renderStateText(snapshot, schema, 4000)
  assert.equal(full.hidden, 0)
  assert.equal(full.shown, 5)
  assert.match(full.text, /【当前状态】/)
  assert.match(full.text, /〔主角〕身份：旅行者/)
  assert.match(full.text, /〔人物〕1\. 姓名：林澄/)
  assert.ok(full.text.length <= 4000)

  const tiny = renderStateText(snapshot, schema, 130)
  assert.ok(tiny.text.length <= 130)
  assert.equal(tiny.shown + tiny.hidden, 5)
  assert.match(tiny.text, /还有 \d+ 条状态未列出/)
  assert.equal(renderStateText(null, schema, 300).text, '')
})

test('renderStateText：隐藏表和隐藏列不注入，停用的表仍注入', () => {
  const schema = defaultSchema()
  const characters = schema.tables.find(t => t.id === 'characters')
  characters.enabled = false
  characters.columns.find(c => c.key === 'note').hidden = true
  schema.tables.find(t => t.id === 'items').hidden = true
  schema.tables.find(t => t.id === 'hero').columns.find(c => c.key === 'condition').hidden = true
  const rows = projectRows({
    hero: [{ id: 'h', values: { identity: '学生', location: '旧城', condition: '疲惫' } }],
    characters: [{ id: 'c', values: { name: '林澄', note: '隐藏备注' } }],
    items: [{ id: 'i', values: { name: '铜钥匙' } }],
  }, schema)
  const snapshot = makeSnapshot({ coversThrough: 1, rows, updatedAt: '2026-12-21T00:00:00.000Z', schema })
  const out = renderStateText(snapshot, schema, 4000)
  assert.match(out.text, /身份：学生/)
  assert.match(out.text, /林澄/)
  assert.doesNotMatch(out.text, /疲惫/)
  assert.doesNotMatch(out.text, /隐藏备注/)
  assert.doesNotMatch(out.text, /铜钥匙/)
})

test('applyOps：新增、修改、删除并生成条目 id；不修改原对象', () => {
  const schema = defaultSchema()
  const base = projectRows({ items: [{ id: 'old1', values: { name: '旧钥匙', qty: '1' } }] }, schema)
  const before = JSON.stringify(base)
  const result = applyOps(base, schema, [
    { op: 'add', table: 'hero', fields: { identity: '学生' } },
    { op: 'add', table: 'items', fields: { name: '铜钥匙', qty: '2', holder: '主角' } },
    { op: 'set', table: 'items', id: 'old1', fields: { qty: '0', note: '生锈' } },
    { op: 'remove', table: 'items', id: 'old1' },
  ])
  assert.equal(JSON.stringify(base), before)
  assert.equal(result.added, 2)
  assert.equal(result.changed, 1)
  assert.equal(result.removed, 1)
  assert.equal(result.rows.hero.length, 1)
  assert.equal(result.rows.items.length, 1)
  assert.match(result.rows.items[0].id, /^r_[0-9a-f]+$/)
  assert.deepEqual(result.rows.items[0].values, { name: '铜钥匙', qty: '2', holder: '主角' })
})

test('applyOps：锁定条目（pinned/edited）任何改动都整份拒绝', () => {
  const schema = defaultSchema()
  const base = projectRows({
    characters: [
      { id: 'c1', values: { name: '林澄', status: '平静' }, pinned: true },
      { id: 'c2', values: { name: '周姨', status: '忙碌' }, edited: true },
    ],
  }, schema)
  assert.throws(() => applyOps(base, schema, [
    { op: 'set', table: 'characters', id: 'c1', fields: { status: '受伤' } },
  ]), /已被玩家固定或修改/)
  assert.throws(() => applyOps(base, schema, [
    { op: 'remove', table: 'characters', id: 'c2' },
  ]), /已被玩家固定或修改/)
})

test('applyOps：set 可以把字段清空，但条目不能被清到没有内容', () => {
  const schema = defaultSchema()
  const base = projectRows({ items: [{ id: 'i1', values: { name: '钥匙', qty: '1', note: '旧说明' } }] }, schema)
  const cleared = applyOps(base, schema, [
    { op: 'set', table: 'items', id: 'i1', fields: { note: '' } },
  ])
  assert.deepEqual(cleared.rows.items[0].values, { name: '钥匙', qty: '1' })
  assert.throws(() => applyOps(base, schema, [
    { op: 'set', table: 'items', id: 'i1', fields: { name: '', qty: '', note: '' } },
  ]), /改空了/)
})

test('applyOps：单条表限制、非法表/列/值、整份校验失败不改数据', () => {
  const schema = defaultSchema()
  const base = projectRows({ hero: [{ id: 'h', values: { identity: '学生' } }] }, schema)
  assert.throws(() => applyOps(base, schema, [
    { op: 'add', table: 'hero', fields: { identity: '另一个' } },
  ]), /已经有内容/)
  assert.throws(() => applyOps(base, schema, [
    { op: 'remove', table: 'hero', id: 'h' },
  ]), /不能删除单条/)
  assert.throws(() => applyOps(base, schema, [
    { op: 'add', table: 'nothing', fields: { name: 'x' } },
  ]), /不存在的状态表/)
  assert.throws(() => applyOps(base, schema, [
    { op: 'set', table: 'hero', id: 'h', fields: { noSuch: 'x' } },
  ]), /没有的列/)
  assert.throws(() => applyOps(base, schema, [
    { op: 'add', table: 'items', fields: { name: 12 } },
  ]), /须为文字/)
  assert.throws(() => applyOps(base, schema, [
    { op: 'add', table: 'items', fields: { name: '钥匙' } },
    { op: 'remove', table: 'items', id: 'missing' },
  ]), /不存在/)
  // 整份失败不会修改传入的 base
  assert.equal(base.items.length, 0)
})

test('applyOps：隐藏表/列与停用表拒绝，隐藏列原值保留，新条目隐藏列为空', () => {
  const schema = defaultSchema()
  const items = schema.tables.find(t => t.id === 'items')
  items.columns.find(c => c.key === 'note').hidden = true
  const base = projectRows({ items: [{ id: 'i1', values: { name: '钥匙', qty: '1', note: '旧备注' } }] }, schema)
  const updated = applyOps(base, schema, [
    { op: 'set', table: 'items', id: 'i1', fields: { qty: '2' } },
    { op: 'add', table: 'items', fields: { name: '新钥匙' } },
  ])
  assert.deepEqual(updated.rows.items[0].values, { name: '钥匙', qty: '2', note: '旧备注' })
  assert.deepEqual(updated.rows.items[1].values, { name: '新钥匙' })
  assert.throws(() => applyOps(base, schema, [
    { op: 'set', table: 'items', id: 'i1', fields: { note: '改隐藏列' } },
  ]), /已隐藏的列/)

  const disabled = structuredClone(schema)
  disabled.tables.find(t => t.id === 'items').enabled = false
  assert.throws(() => applyOps(base, disabled, [
    { op: 'add', table: 'items', fields: { name: 'x' } },
  ]), /不参与整理/)

  const hiddenTable = structuredClone(schema)
  hiddenTable.tables.find(t => t.id === 'items').hidden = true
  assert.throws(() => applyOps(base, hiddenTable, [
    { op: 'set', table: 'items', id: 'i1', fields: { qty: '2' } },
  ]), /已隐藏，不能整理/)
})

test('buildUpdatedRow：玩家编辑保留固定、标记 edited，空内容拒绝', () => {
  const schema = defaultSchema()
  const table = schema.tables.find(t => t.id === 'characters')
  const row = { id: 'c1', values: { name: '林澄', status: '平静' }, pinned: true }
  const next = buildUpdatedRow(table, row, { name: '林澄', status: '受伤', relation: '' })
  assert.deepEqual(next, { id: 'c1', values: { name: '林澄', status: '受伤' }, edited: true, pinned: true })
  assert.throws(() => buildUpdatedRow(table, row, {}), /至少要保留一项内容/)
  assert.throws(() => buildUpdatedRow(table, row, { bogus: 'x' }), /没有这一列/)
})

test('buildUpdatedRow：玩家编辑保留隐藏列原值，隐藏列不可修改', () => {
  const schema = defaultSchema()
  const table = schema.tables.find(t => t.id === 'items')
  table.columns.find(c => c.key === 'note').hidden = true
  const row = { id: 'i1', values: { name: '钥匙', qty: '1', note: '旧备注' }, pinned: true }
  const next = buildUpdatedRow(table, row, { name: '新钥匙', qty: '2' })
  assert.deepEqual(next, {
    id: 'i1', values: { name: '新钥匙', qty: '2', note: '旧备注' }, edited: true, pinned: true,
  })
  assert.throws(() => buildUpdatedRow(table, row, { name: '钥匙', note: '改' }), /已隐藏，不能修改/)
})

test('设置归一化与合并：夹到合法范围，保留默认值', () => {
  assert.deepEqual(normalizeSettings({}), { autoTidy: true, tidyEvery: 8, stateBudget: 1200 })
  assert.deepEqual(normalizeSettings({ autoTidy: false, tidyEvery: 99, stateBudget: 50 }),
    { autoTidy: false, tidyEvery: 30, stateBudget: 200 })
  const merged = mergeSettings({ autoTidy: true, tidyEvery: 8, stateBudget: 1200 }, { autoTidy: false, tidyEvery: 4, bogus: 1 })
  assert.deepEqual(merged, { autoTidy: false, tidyEvery: 4, stateBudget: 1200 })
  assert.deepEqual(mergeSettings(merged, { tidyEvery: 'oops' }).tidyEvery, 4)
})

test('快照：makeSnapshot 归一化并计数，大小限制可判', () => {
  const schema = defaultSchema()
  const rows = projectRows({ hero: [{ id: 'h', values: { identity: '学生' } }] }, schema)
  const snapshot = makeSnapshot({ coversThrough: 4, rows, updatedAt: '2026-12-20T00:00:00.000Z', schema })
  assert.equal(snapshot.v, 1)
  assert.equal(snapshot.coversThrough, 4)
  assert.equal(countRows(snapshot.rows, schema), 1)
  assert.ok(snapshotBytes(snapshot) < SNAPSHOT_BYTES)
})

test('进度归一化：lastTidy 记录校验，不再读取旧 lastTidyError', () => {
  assert.deepEqual(normalizeProgress({ compactedTurn: 3, lastTidyError: { message: '旧字段' } }), {
    lastTidy: null,
  })
  const progress = normalizeProgress({
    compactedTurn: 4,
    compactedAt: '2026-12-21T00:00:00.000Z',
    lastTidy: {
      at: '2026-12-21T00:00:00.000Z', source: 'auto', turn: 8, fromTurn: 1, toTurn: 8,
      attempts: 2, added: 1, updated: 2, removed: 0, elapsedMs: 12.4, ok: true,
      error: { category: 'model', message: '成功后清空' },
    },
  })
  assert.equal(progress.lastTidy.ok, true)
  assert.equal(progress.lastTidy.error, null)
  assert.equal(progress.lastTidy.attempts, 2)
  assert.equal(progress.lastTidy.elapsedMs, 12)
  const failed = normalizeProgress({
    lastTidy: {
      at: 'x', source: 'manual', turn: 0, fromTurn: null, toTurn: null, attempts: 0,
      ok: false, error: { category: 'bogus', message: '坏了' },
    },
  }).lastTidy
  assert.equal(failed.ok, false)
  assert.equal(failed.turn, null)
  assert.equal(failed.fromTurn, null)
  assert.deepEqual(failed.error, { category: 'infrastructure', message: '坏了' })
  assert.equal(normalizeProgress({ lastTidy: { source: 'other' } }).lastTidy, null)
})

test('场记纪要规格：概览、正文长度与每轮覆盖校验', () => {
  const good = { overview: '拿到铜钥匙', text: '记'.repeat(240) }
  assert.deepEqual(validateSummaryDraft(good), good)
  assert.throws(() => validateSummaryDraft({ overview: '', text: good.text }), /缺少概览/)
  assert.throws(() => validateSummaryDraft({ overview: '概'.repeat(31), text: good.text }), /超过 30 字/)
  assert.throws(() => validateSummaryDraft({ overview: '短', text: '记'.repeat(239) }), /240–480 字/)
  assert.throws(() => validateSummaryDraft({ overview: '长', text: '记'.repeat(481) }), /240–480 字/)

  const set = validateSummarySet([
    { round: 2, overview: '第二轮', text: '记'.repeat(241) },
    { round: 1, overview: '第一轮', text: '记'.repeat(240) },
  ], [1, 2])
  assert.deepEqual(set.map(entry => entry.round), [1, 2])
  assert.throws(() => validateSummarySet([{ round: 1, overview: '一', text: '记'.repeat(240) }], [1, 2]), /缺少第 2 轮的纪要/)
  assert.throws(() => validateSummarySet([
    { round: 1, overview: '一', text: '记'.repeat(240) },
    { round: 1, overview: '又', text: '记'.repeat(240) },
  ], [1]), /重复/)
  assert.throws(() => validateSummarySet([
    { round: 3, overview: '三', text: '记'.repeat(240) },
  ], [1]), /不在本窗/)
  const stored = normalizeStoredSummary({ round: 3, overview: '概', text: '记'.repeat(240), edited: true, updatedAt: 'x' }, 3)
  assert.equal(stored.edited, true)
  assert.equal(normalizeStoredSummary({ round: 3, overview: '概', text: '短' }, 3), null)
})

test('剧情纪要注入：最多最近 15 条，超出时显示真实未列出条数', () => {
  const entries = Array.from({ length: 20 }, (_, index) => ({
    round: index + 1,
    overview: `概${index + 1}`,
    text: '记'.repeat(240),
  }))
  const text = renderSummaryText(entries)
  assert.match(text, /^【剧情纪要】/)
  assert.match(text, /第 6 轮/)
  assert.match(text, /第 20 轮/)
  assert.doesNotMatch(text, /第 5 轮/)
  assert.match(text, /（另有 5 条更早纪要未列出）$/)
  assert.equal(renderSummaryText([]), '')
  assert.equal(renderSummaryText(entries.slice(0, 15)).includes('未列出'), false)
})
