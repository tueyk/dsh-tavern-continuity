import assert from 'node:assert/strict'
import test from 'node:test'
import {
  defaultSchema, validateSchema, projectRows, renderStateText, applyOps, buildUpdatedRow,
  normalizeSettings, mergeSettings, makeSnapshot, snapshotBytes, countRows, SNAPSHOT_BYTES,
} from '../lib/model.mjs'

test('默认结构：五张内置表，主角单条、其余多条', () => {
  const schema = defaultSchema()
  assert.deepEqual(schema.tables.map(t => t.id), ['hero', 'characters', 'items', 'skills', 'quests'])
  assert.equal(schema.tables.find(t => t.id === 'hero').single, true)
  assert.equal(validateSchema(schema).tables.length, 5)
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

test('结构校验：可新增自定义表，可删自定义表，已有表 single 不能改', () => {
  const base = defaultSchema()
  const withCustom = {
    tables: [...base.tables, { id: 'factions', title: '势力', single: false, columns: [{ key: 'name', label: '名称' }] }],
  }
  const saved = validateSchema(withCustom, base)
  assert.equal(saved.tables.length, 6)
  assert.equal(validateSchema(base, saved).tables.length, 5) // 自定义表可以删
  const changed = structuredClone(saved)
  changed.tables.find(t => t.id === 'factions').single = true
  assert.throws(() => validateSchema(changed, saved), /单条或多条设置建立后不能修改/)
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

test('buildUpdatedRow：玩家编辑保留固定、标记 edited，空内容拒绝', () => {
  const schema = defaultSchema()
  const table = schema.tables.find(t => t.id === 'characters')
  const row = { id: 'c1', values: { name: '林澄', status: '平静' }, pinned: true }
  const next = buildUpdatedRow(table, row, { name: '林澄', status: '受伤', relation: '' })
  assert.deepEqual(next, { id: 'c1', values: { name: '林澄', status: '受伤' }, edited: true, pinned: true })
  assert.throws(() => buildUpdatedRow(table, row, {}), /至少要保留一项内容/)
  assert.throws(() => buildUpdatedRow(table, row, { bogus: 'x' }), /没有这一列/)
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
