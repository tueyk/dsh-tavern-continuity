import assert from 'node:assert/strict'
import test from 'node:test'
import { apply, name as pluginName } from '../index.mjs'
import { defaultSchema } from '../lib/model.mjs'

function validSummaries(rounds) {
  return rounds.map(round => ({
    round,
    overview: `第 ${round} 轮概要`,
    text: `第 ${round} 轮` + '记'.repeat(240),
  }))
}

function createFakeHost({ member = true } = {}) {
  const handlers = new Map()
  const events = new Map()
  const gameData = new Map()
  const turnsByGame = new Map()
  const versions = new Map()
  const heads = new Map()
  const flags = new Map()
  const turnRecords = new Map()
  const published = []
  const runTaskCalls = []
  const startTaskCalls = []
  let memberDef = null
  let turnSectionDef = null
  let compactionSectionDef = null
  let settlementTaskDef = null
  const manualTaskDefs = new Map()
  let cleanup = null
  let nextOps
  let runTaskImpl = null
  let compactionInfo = {
    foreground: { mode: 'off', rounds: 20, percent: 80, retainRounds: 10 },
    background: { mode: 'off', rounds: 20, percent: 80 },
  }

  const keyOf = (gameId, turn) => `${gameId}:${turn}`
  const versionOf = (gameId, turn) => versions.get(keyOf(gameId, turn))
  const headOf = gameId => heads.get(gameId) || 0
  const flagsOf = gameId => flags.get(gameId) || {}

  const tavern = {
    apiVersion: 8,
    capabilities: { scriptLibrary: 1, contextCompaction: 1 },
    handle(route, fn) { handlers.set(route, fn) },
    on(event, fn) { events.set(event, fn) },
    turnSection(def) { turnSectionDef = def },
    compactionSection(def) { compactionSectionDef = def },
    settlementTask(def) { settlementTaskDef = def },
    manualTask(def) { manualTaskDefs.set(def.name, def) },
    member: member ? (def => { memberDef = def }) : undefined,
    async startTask(args) {
      startTaskCalls.push(args)
      return { started: true }
    },
    async publishState(payload) { published.push(payload) },
    async readGameData({ gameId }) {
      const found = gameData.get(gameId)
      return found === undefined ? null : JSON.parse(JSON.stringify(found))
    },
    async saveGameData({ gameId, data }) { gameData.set(gameId, JSON.parse(JSON.stringify(data))) },
    async getTurnState({ gameId }) {
      const turn = headOf(gameId)
      if (!turn) throw Object.assign(new Error('no game'), { code: 'TAVERN_PLUGIN_NOT_FOUND' })
      const f = flagsOf(gameId)
      const generating = f.generating === true
      const settling = f.settling === true
      return {
        gameId, turn, textVersion: versionOf(gameId, turn), greeting: false,
        generating, settling, busy: generating || settling, settled: !(generating || settling),
      }
    },
    async getContextCompaction() {
      return JSON.parse(JSON.stringify(compactionInfo))
    },
    async getTurn({ gameId, turn }) {
      const head = headOf(gameId)
      const t = Number(turn)
      if (!Number.isInteger(t) || t < 1 || t > head) return null
      const source = turnsByGame.get(gameId)?.get(t)
      if (!source) return null
      const key = versionOf(gameId, t)
      if (!key) return null
      return { gameId, turn: t, textVersion: key, greeting: false, text: source.text, rawText: source.text, paragraphs: [] }
    },
    async getHistory({ gameId, from, to }) {
      const head = headOf(gameId)
      const first = Math.max(1, Number(from) || 1)
      const last = Math.min(head, Number(to) || head, first + 49)
      const list = turnsByGame.get(gameId)
      const out = []
      if (!list) return out
      for (let t = first; t <= last; t++) {
        const item = list.get(t)
        if (item) out.push({ turn: t, input: item.input, text: item.text, rawText: item.text })
      }
      return out
    },
    async readTurnData({ gameId, turn }) {
      const head = headOf(gameId)
      const max = Math.min(Number(turn) || 1, head)
      for (let t = max; t >= 1; t--) {
        const key = versionOf(gameId, t)
        if (!key) continue
        const record = turnRecords.get(`${gameId}:${t}:${key}`)
        if (record) return { turn: t, textVersion: key, data: JSON.parse(JSON.stringify(record)) }
      }
      return null
    },
    async listTurnData({ gameId, turn, textVersion, from = 1, to = turn, limit = 20, cursor } = {}) {
      const head = headOf(gameId)
      const currentVersion = versionOf(gameId, head)
      if (!Number.isSafeInteger(turn) || turn < 0
        || (turn === 0 ? textVersion !== null : typeof textVersion !== 'string' || !textVersion)) {
        throw new TypeError('需要 getTurnState 返回的 turn 和 textVersion')
      }
      if (turn !== head || (turn > 0 && textVersion !== currentVersion)) {
        throw Object.assign(new Error('这一轮的正文版本已不是当前显示的版本'), { code: 'TAVERN_PLUGIN_STALE_VERSION' })
      }
      const first = Math.max(1, Number(from) || 1)
      const last = Math.min(head, Number(to) || turn, turn)
      const before = cursor && Number.isInteger(cursor.before) ? cursor.before : last + 1
      const records = []
      for (let t = Math.min(last, before - 1); t >= first && records.length < limit; t--) {
        const key = versionOf(gameId, t)
        if (!key) continue
        const record = turnRecords.get(`${gameId}:${t}:${key}`)
        if (record) records.push({ turn: t, textVersion: key, data: JSON.parse(JSON.stringify(record)) })
      }
      const nextCursor = records.length === limit && records.at(-1).turn > first
        ? { version: 'fake', before: records.at(-1).turn }
        : null
      return { records, nextCursor }
    },
    async saveTurnData({ gameId, turn, textVersion, data }) {
      const head = headOf(gameId)
      const t = Number(turn)
      const key = versionOf(gameId, t)
      if (!Number.isInteger(t) || t < 1 || t > head || !key) {
        throw Object.assign(new Error('turn unavailable'), { code: 'TAVERN_PLUGIN_TURN_UNAVAILABLE' })
      }
      if (textVersion !== undefined && textVersion !== key) {
        throw Object.assign(new Error('stale version'), { code: 'TAVERN_PLUGIN_STALE_VERSION' })
      }
      if (data === null) turnRecords.delete(`${gameId}:${t}:${key}`)
      else turnRecords.set(`${gameId}:${t}:${key}`, JSON.parse(JSON.stringify(data)))
      return { turn: t, textVersion: key }
    },
    async runTask(args) {
      runTaskCalls.push(args)
      const tool = args.tools?.find(item => item.name === 'state_submit')
        || memberDef?.tools?.find(item => item.name === 'state_submit')
      if (runTaskImpl) return await runTaskImpl({ args, tool, host })
      if (Array.isArray(nextOps)) {
        await tool.execute({
          gameId: args.gameId,
          arguments: { ops: nextOps, summaries: summariesFromPrompt(args.prompt) },
        })
      }
      return { text: '' }
    },
  }

  function summariesFromPrompt(prompt) {
    const match = String(prompt || '').match(/需要生成纪要的轮次：第 ([0-9、]+) 轮/)
    if (!match) return []
    return match[1].split('、').map(Number).filter(Number.isInteger).map(round => ({
      round,
      overview: `第 ${round} 轮概要`,
      text: `第 ${round} 轮` + '记'.repeat(240),
    }))
  }

  const host = {
    tavern,
    handlers,
    events,
    published,
    runTaskCalls,
    startTaskCalls,
    gameData,
    turnRecords,
    get memberDef() { return memberDef },
    get turnSectionDef() { return turnSectionDef },
    get compactionSectionDef() { return compactionSectionDef },
    get settlementTaskDef() { return settlementTaskDef },
    get manualTaskDef() { return manualTaskDefs.get('tidy-now') || null },
    get manualTaskDefs() { return manualTaskDefs },
    get cleanup() { return cleanup },
    set nextOps(value) { nextOps = value },
    get nextOps() { return nextOps },
    set runTaskImpl(value) { runTaskImpl = value },
    setCompaction(value) {
      compactionInfo = JSON.parse(JSON.stringify(value))
    },
    setBusy(gameId, patch) { flags.set(gameId, { ...flagsOf(gameId), ...patch }) },
    addTurn(gameId, turn, { text = `第${turn}轮正文`, input = `行动${turn}`, version = `v${turn}` } = {}) {
      if (!turnsByGame.has(gameId)) turnsByGame.set(gameId, new Map())
      turnsByGame.get(gameId).set(turn, { text, input })
      versions.set(keyOf(gameId, turn), version)
      if (turn > headOf(gameId)) heads.set(gameId, turn)
    },
    addTurns(gameId, count) {
      const start = headOf(gameId) + 1
      for (let i = 0; i < count; i++) host.addTurn(gameId, start + i)
    },
    setHead(gameId, turn) { heads.set(gameId, turn) },
    setVersion(gameId, turn, version) { versions.set(keyOf(gameId, turn), version) },
    record(gameId, turn) {
      const version = versionOf(gameId, turn)
      return version ? (turnRecords.get(`${gameId}:${turn}:${version}`) || null) : null
    },
    async call(route, args) {
      const fn = handlers.get(`dsh-tavern-continuity/${route}`)
      assert.ok(fn, `missing handler ${route}`)
      return await fn(args)
    },
    async settle(gameId, turn) {
      await settlementTaskDef.run({ gameId, turn, signal: undefined })
    },
    async manual(gameId, turn = headOf(gameId)) {
      await manualTaskDefs.get('tidy-now').run({ gameId, turn, signal: undefined })
    },
    async backfill(gameId, turn = headOf(gameId)) {
      await manualTaskDefs.get('backfill-summaries').run({ gameId, turn, signal: undefined })
    },
  }

  apply({
    tavern,
    effect(init) { cleanup = init() },
  })
  return host
}

test('插件名与注册的公开接口', () => {
  assert.equal(pluginName, 'dsh-tavern-continuity')
  const host = createFakeHost()
  for (const route of [
    'list', 'update', 'set-pin', 'unpin-edit', 'remove', 'schema', 'settings', 'tidy',
    'summary-save', 'summary-remove', 'summary-backfill-info', 'summary-backfill',
  ]) {
    assert.ok(host.handlers.has(`dsh-tavern-continuity/${route}`), `缺少处理函数 ${route}`)
  }
  assert.equal(host.memberDef.name, 'statekeeper')
  assert.equal(host.memberDef.tools[0].name, 'state_submit')
  assert.equal(host.turnSectionDef.name, 'state')
  assert.equal(host.compactionSectionDef, null)
  assert.equal(host.settlementTaskDef.name, 'auto-tidy')
  assert.equal(host.manualTaskDef.name, 'tidy-now')
  assert.equal(host.manualTaskDefs.get('backfill-summaries').name, 'backfill-summaries')
  assert.equal(host.events.has('context-compacted'), false)
})

test('自动整理：不到间隔不调用；到第 8 轮调用一次并写入快照，状态进入本轮注入', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 7)
  await host.settle('g1', 7)
  assert.equal(host.runTaskCalls.length, 0)

  host.addTurn('g1', 8)
  host.nextOps = [
    { op: 'add', table: 'hero', fields: { identity: '学生', location: '旧花店' } },
    { op: 'add', table: 'items', fields: { name: '铜钥匙', qty: '1', holder: '主角' } },
  ]
  await host.settle('g1', 8)
  assert.equal(host.runTaskCalls.length, 1)
  assert.equal(host.runTaskCalls[0].member, 'statekeeper')
  assert.match(host.runTaskCalls[0].prompt, /第 1–8 轮/)
  const view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.snapshot.coversThrough, 8)
  assert.equal(view.snapshot.recordTurn, 8)
  assert.equal(view.snapshot.rows.hero[0].values.identity, '学生')
  assert.equal(view.snapshot.rows.items[0].values.name, '铜钥匙')
  assert.equal(view.canEdit, true)
  assert.deepEqual(
    { ...view.progress.lastTidy, elapsedMs: 0 },
    {
      at: view.progress.lastTidy.at, source: 'auto', turn: 8, fromTurn: 1, toTurn: 8,
      attempts: 1, added: 2, updated: 0, removed: 0, elapsedMs: 0, ok: true, error: null,
    },
  )
  assert.equal(typeof view.progress.lastTidy.elapsedMs, 'number')
  assert.equal(typeof host.published.at(-1)?.data?.busy, 'boolean')

  const injected = await host.turnSectionDef.text({ gameId: 'g1', turn: 8 })
  assert.match(injected, /【当前状态】/)
  assert.match(injected, /身份：学生/)
  assert.match(injected, /铜钥匙/)
})

test('自动整理关闭时不产生后台模型调用，手动仍可用', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 8)
  const res = await host.call('settings', { gameId: 'g1', patch: { autoTidy: false, tidyEvery: 4 } })
  assert.equal(res.settings.autoTidy, false)
  assert.equal(res.settings.tidyEvery, 4)
  await host.settle('g1', 8)
  assert.equal(host.runTaskCalls.length, 0)
  assert.equal(await host.call('list', { gameId: 'g1' }).then(v => v.snapshot), null)

  host.nextOps = [{ op: 'add', table: 'hero', fields: { identity: '旅人' } }]
  await host.manual('g1')
  assert.equal(host.runTaskCalls.length, 1)
  assert.equal((await host.call('list', { gameId: 'g1' })).snapshot.coversThrough, 8)
})

test('一次整理只处理一个 12 轮窗口，积压时下次接着整理', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 30)
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false } })
  host.nextOps = [{ op: 'add', table: 'quests', fields: { name: '找出路' } }]
  await host.manual('g1', 30)
  assert.equal(host.runTaskCalls.length, 1)
  assert.match(host.runTaskCalls[0].prompt, /本窗为第 1–12 轮/)
  assert.doesNotMatch(host.runTaskCalls[0].prompt, /【第 13 轮】/)
  assert.equal(host.record('g1', 12).coversThrough, 12)
  assert.equal(host.record('g1', 30), null)

  await host.manual('g1', 30)
  assert.equal(host.runTaskCalls.length, 2)
  assert.match(host.runTaskCalls[1].prompt, /本窗为第 13–24 轮/)
  assert.equal(host.record('g1', 24).coversThrough, 24)

  await host.manual('g1', 30)
  assert.equal(host.runTaskCalls.length, 3)
  assert.match(host.runTaskCalls[2].prompt, /本窗为第 25–30 轮/)
  assert.equal(host.record('g1', 30).coversThrough, 30)
  assert.match(host.runTaskCalls[2].prompt, /找出路/) // 当前状态随工单带入
})

test('玩家编辑、固定、解除保护、删除与模型保护', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 4)
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false } })
  host.nextOps = [
    { op: 'add', table: 'characters', fields: { name: '林澄', relation: '朋友', status: '平静' } },
  ]
  await host.manual('g1', 4)
  const view = await host.call('list', { gameId: 'g1' })
  const charId = view.snapshot.rows.characters[0].id
  assert.match(charId, /^r_/)

  const edited = await host.call('update', {
    gameId: 'g1', tableId: 'characters', id: charId,
    values: { name: '林澄', relation: '朋友', status: '受伤' },
  })
  assert.equal(edited.ok, true)
  let after = await host.call('list', { gameId: 'g1' })
  assert.equal(after.snapshot.rows.characters[0].values.status, '受伤')
  assert.equal(after.snapshot.rows.characters[0].edited, true)

  // 玩家改过的条目被模型改动 → 整次失败，快照不变
  host.addTurn('g1', 5)
  const callsBeforeProtect = host.runTaskCalls.length
  host.nextOps = [{ op: 'set', table: 'characters', id: charId, fields: { status: '死亡' } }]
  await assert.rejects(() => host.manual('g1', 5), /已被玩家固定或修改/)
  assert.equal(host.runTaskCalls.length, callsBeforeProtect + 2) // 首次 + 一次纠错重试
  after = await host.call('list', { gameId: 'g1' })
  assert.equal(after.snapshot.rows.characters[0].values.status, '受伤')
  assert.equal(after.snapshot.coversThrough, 4)
  assert.equal(after.progress.lastTidy.ok, false)
  assert.equal(after.progress.lastTidy.attempts, 2)
  assert.equal(after.progress.lastTidy.error.category, 'model')
  assert.match(after.progress.lastTidy.error.message, /已被玩家固定或修改/)
  assert.equal(host.record('g1', 5), null)

  // 固定、取消固定、交还模型
  await host.call('set-pin', { gameId: 'g1', tableId: 'characters', id: charId, pinned: true })
  after = await host.call('list', { gameId: 'g1' })
  assert.equal(after.snapshot.rows.characters[0].pinned, true)
  await host.call('unpin-edit', { gameId: 'g1', tableId: 'characters', id: charId })
  after = await host.call('list', { gameId: 'g1' })
  assert.equal(after.snapshot.rows.characters[0].edited, undefined)
  assert.equal(after.snapshot.rows.characters[0].pinned, true)
  await host.call('set-pin', { gameId: 'g1', tableId: 'characters', id: charId, pinned: false })
  after = await host.call('list', { gameId: 'g1' })
  assert.equal(after.snapshot.rows.characters[0].pinned, undefined)
  assert.equal(after.snapshot.rows.characters[0].edited, undefined)
  host.nextOps = [{ op: 'set', table: 'characters', id: charId, fields: { status: '恢复' } }]
  await host.manual('g1', 5)
  after = await host.call('list', { gameId: 'g1' })
  assert.equal(after.snapshot.rows.characters[0].values.status, '恢复')
  assert.equal(after.progress.lastTidy.ok, true)
  assert.equal(after.progress.lastTidy.error, null)
  assert.equal(after.progress.lastTidy.attempts, 1)

  // 删除
  host.nextOps = []
  host.addTurn('g1', 6)
  await host.manual('g1', 6)
  await host.call('remove', { gameId: 'g1', tableId: 'characters', id: charId })
  after = await host.call('list', { gameId: 'g1' })
  assert.equal(after.snapshot.rows.characters.length, 0)
})

test('时间线：回退与重新生成后读对应剧情线的快照，不改写旧版本', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 4)
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false } })
  host.nextOps = [{ op: 'add', table: 'items', fields: { name: '旧钥匙' } }]
  await host.manual('g1', 4)
  assert.equal(host.record('g1', 4).coversThrough, 4)

  host.addTurns('g1', 4) // 5–8
  host.nextOps = [{ op: 'add', table: 'items', fields: { name: '新地图' } }]
  await host.manual('g1', 8)
  assert.equal(host.record('g1', 8).coversThrough, 8)
  let view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.snapshot.coversThrough, 8)
  assert.equal(view.snapshot.rows.items.length, 2)

  // 回退到第 4 轮：第 8 轮快照不再可见，回到第 4 轮快照
  host.setHead('g1', 4)
  view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.snapshot.coversThrough, 4)
  assert.equal(view.snapshot.rows.items.length, 1)
  assert.equal(view.snapshot.rows.items[0].values.name, '旧钥匙')

  // 重新生成第 5 轮：新版本，旧版本上的快照不适用；第 4 轮快照仍是基准
  host.setHead('g1', 5)
  host.addTurn('g1', 5, { version: 'v5-regen', text: '新的第 5 轮' })
  host.setVersion('g1', 5, 'v5-regen')
  view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.snapshot.coversThrough, 4)
  host.nextOps = [{ op: 'add', table: 'items', fields: { name: '新钥匙' } }]
  await host.manual('g1', 5)
  assert.match(host.runTaskCalls.at(-1).prompt, /本窗为第 5–5 轮/)
  view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.snapshot.coversThrough, 5)
  assert.deepEqual(view.snapshot.rows.items.map(i => i.values.name).sort(), ['新钥匙', '旧钥匙'].sort())
  assert.equal(host.record('g1', 5).coversThrough, 5)
})

test('更晚轮次上手动改过状态后，下一次整理的新快照仍能盖过旧快照被读到', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 4)
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false } })
  host.nextOps = [{ op: 'add', table: 'hero', fields: { identity: '学生' } }]
  await host.manual('g1', 4)
  host.addTurns('g1', 26) // 5–30
  let view = await host.call('list', { gameId: 'g1' })
  const heroId = view.snapshot.rows.hero[0].id
  await host.call('update', {
    gameId: 'g1', tableId: 'hero', id: heroId,
    values: { identity: '学生', location: '旧城' },
  })
  assert.equal(host.record('g1', 30).coversThrough, 4)

  host.nextOps = [{ op: 'add', table: 'items', fields: { name: '铜钥匙', qty: '1' } }]
  await host.manual('g1', 30)
  assert.match(host.runTaskCalls.at(-1).prompt, /本窗为第 5–16 轮/)
  view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.snapshot.recordTurn, 30)
  assert.equal(view.snapshot.coversThrough, 16)
  assert.equal(view.snapshot.rows.hero[0].values.location, '旧城')
  assert.equal(view.snapshot.rows.items[0].values.name, '铜钥匙')

  // 回退到旧快照所在轮次之前：后写入的快照不可见，回到第 4 轮那份
  host.setHead('g1', 3)
  view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.snapshot, null)
})

test('整理期间剧情版本变化：结果不写入并留下失败原因', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 8)
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false } })
  let release
  let started
  const startedPromise = new Promise(resolve => { started = resolve })
  host.runTaskImpl = async ({ tool }) => {
    started()
    await new Promise(resolve => { release = resolve })
    await tool.execute({
      gameId: 'g1',
      arguments: {
        ops: [{ op: 'add', table: 'hero', fields: { identity: '旧' } }],
        summaries: validSummaries([1, 2, 3, 4, 5, 6, 7, 8]),
      },
    })
    return { text: '' }
  }
  const pending = host.manual('g1', 8).then(() => 'resolved', error => error.message)
  await startedPromise
  host.setVersion('g1', 8, 'v8-new')
  release()
  const message = await pending
  assert.match(message, /剧情已经变化/)
  assert.equal(host.record('g1', 8), null)
  const view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.progress.lastTidy.ok, false)
  assert.equal(view.progress.lastTidy.error.category, 'precondition')
  assert.equal(view.progress.lastTidy.attempts, 1)
  assert.match(view.progress.lastTidy.error.message, /剧情已经变化/)
})

test('启用门槛：压缩模式不是关闭时不运行、不调用模型，改回关闭后恢复', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 8)
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false } })
  host.setCompaction({
    foreground: { mode: 'manual', rounds: 20, percent: 80, retainRounds: 10 },
    background: { mode: 'off', rounds: 20, percent: 80 },
  })
  const before = host.runTaskCalls.length
  const view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.running, false)
  assert.equal(view.gate.foregroundMode, 'manual')
  assert.match(view.gate.message, /手动/)
  assert.equal(view.schema, null)
  await host.settle('g1', 8)
  await assert.rejects(() => host.manual('g1', 8), /只在「关闭」时运行/)
  assert.equal(host.runTaskCalls.length, before)

  host.setCompaction({
    foreground: { mode: 'off', rounds: 20, percent: 80, retainRounds: 10 },
    background: { mode: 'manual', rounds: 20, percent: 80 },
  })
  const resumed = await host.call('list', { gameId: 'g1' })
  assert.equal(resumed.running, true)
  assert.match(resumed.gate.hint, /后台/)
  host.nextOps = []
  await host.manual('g1', 8)
  assert.equal(host.runTaskCalls.length, before + 1)
})

test('自动整理失败后进入间隔冷却，不会每轮反复调用；手动仍可重试', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 8)
  host.nextOps = null // 模型没有交回工具
  await host.settle('g1', 8)
  assert.equal(host.runTaskCalls.length, 2) // 首次 + 一次纠错重试
  let view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.progress.lastTidy.ok, false)
  assert.equal(view.progress.lastTidy.error.category, 'model')
  assert.equal(view.progress.lastTidy.attempts, 2)
  assert.match(view.progress.lastTidy.error.message, /模型没有交回状态更新/)

  host.addTurn('g1', 9)
  host.nextOps = [{ op: 'add', table: 'hero', fields: { identity: '学生' } }]
  await host.settle('g1', 9)
  assert.equal(host.runTaskCalls.length, 2) // 冷却中跳过

  for (let i = 10; i <= 16; i++) host.addTurn('g1', i)
  await host.settle('g1', 16)
  assert.equal(host.runTaskCalls.length, 3)
  view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.progress.lastTidy.ok, true)
  assert.equal(view.progress.lastTidy.error, null)
  assert.equal(view.snapshot.coversThrough, 12)
})

test('开始整理、状态表结构与生成中禁止改动', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 2)
  const started = await host.call('tidy', { gameId: 'g1' })
  assert.deepEqual(started, { started: true })
  assert.deepEqual(host.startTaskCalls.at(-1), { gameId: 'g1', name: 'tidy-now' })

  host.setBusy('g1', { generating: true })
  await assert.rejects(() => host.call('tidy', { gameId: 'g1' }), /正在整理或补齐纪要|生成或结算/)
  await assert.rejects(() => host.call('schema', { gameId: 'g1', schema: defaultSchema() }), /生成或结算/)
  host.setBusy('g1', { generating: false })

  const schema = defaultSchema()
  schema.tables.push({ id: 'factions', title: '势力', single: false, columns: [{ key: 'name', label: '名称' }] })
  const saved = await host.call('schema', { gameId: 'g1', schema })
  assert.equal(saved.schema.tables.length, 6)
  const view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.schema.tables.at(-1).id, 'factions')
})

test('注入：没有快照返回空串；超预算截断在设置的字数内', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 8)
  assert.equal(await host.turnSectionDef.text({ gameId: 'g1', turn: 8 }), '')
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false, stateBudget: 200 } })
  host.nextOps = [
    { op: 'add', table: 'hero', fields: { identity: '名字很长的旅行者', location: '遥远的山城' } },
    { op: 'add', table: 'characters', fields: { name: '林澄', relation: '同行很多年的朋友', status: '平静地在灯塔镇等待', location: '灯塔镇' } },
    { op: 'add', table: 'characters', fields: { name: '周姨', relation: '旧花店的主人', status: '在旧花店里忙碌', location: '旧花店' } },
    { op: 'add', table: 'characters', fields: { name: '阿澄', relation: '听说过名字的陌生人', status: '下落不明', location: '未知' } },
    { op: 'add', table: 'items', fields: { name: '铜钥匙', qty: '1', holder: '主角', note: '盖着蓝色鸢尾花印章' } },
  ]
  await host.manual('g1', 8)
  const text = await host.turnSectionDef.text({ gameId: 'g1', turn: 8 })
  const [stateText, summaryText] = text.split('\n\n【剧情纪要】')
  assert.ok(stateText.length <= 200)
  assert.ok(summaryText)
  assert.match(text, /还有 \d+ 条状态未列出/)
})

test('模型输出校验失败自动纠错重试一次，第二次成功写入', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 8)
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false } })
  let calls = 0
  host.runTaskImpl = async ({ tool }) => {
    calls += 1
    const ops = calls === 1
      ? [{ op: 'set', table: 'items', id: 'missing', fields: { qty: '1' } }]
      : [{ op: 'add', table: 'items', fields: { name: '铜钥匙', qty: '1' } }]
    await tool.execute({
      gameId: 'g1',
      arguments: { ops, summaries: validSummaries([1, 2, 3, 4, 5, 6, 7, 8]) },
    })
    return { text: '' }
  }
  await host.manual('g1', 8)
  assert.equal(host.runTaskCalls.length, 2)
  const retryPrompt = host.runTaskCalls[1].prompt
  assert.match(retryPrompt, /【上次交回未通过校验】/)
  assert.match(retryPrompt, /条目不存在/)
  assert.match(retryPrompt, /"table":"items"/)
  const view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.snapshot.rows.items[0].values.name, '铜钥匙')
  assert.equal(view.progress.lastTidy.ok, true)
  assert.equal(view.progress.lastTidy.source, 'manual')
  assert.equal(view.progress.lastTidy.turn, 8)
  assert.equal(view.progress.lastTidy.fromTurn, 1)
  assert.equal(view.progress.lastTidy.toTurn, 8)
  assert.equal(view.progress.lastTidy.attempts, 2)
  assert.equal(view.progress.lastTidy.added, 1)
  assert.equal(view.progress.lastTidy.error, null)

  const beforeSkip = view.progress.lastTidy
  await assert.rejects(() => host.manual('g1', 8), /没有新的剧情需要整理/)
  assert.deepEqual((await host.call('list', { gameId: 'g1' })).progress.lastTidy, beforeSkip)
})

test('首次校验失败后剧情版本变化：不再重试，不写入', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 8)
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false } })
  let calls = 0
  host.runTaskImpl = async ({ tool }) => {
    calls += 1
    await tool.execute({
      gameId: 'g1',
      arguments: {
        ops: [{ op: 'set', table: 'items', id: 'missing', fields: { qty: '1' } }],
        summaries: validSummaries([1, 2, 3, 4, 5, 6, 7, 8]),
      },
    })
    host.setVersion('g1', 8, 'v8-new')
    return { text: '' }
  }
  await assert.rejects(() => host.manual('g1', 8), /剧情已经变化/)
  assert.equal(calls, 1)
  const view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.progress.lastTidy.ok, false)
  assert.equal(view.progress.lastTidy.error.category, 'precondition')
  assert.equal(view.progress.lastTidy.attempts, 1)
  assert.equal(host.record('g1', 8), null)
})

test('取消或超时类失败不重试，归为 infrastructure', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 4)
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false } })
  host.runTaskImpl = async () => {
    const error = new Error('aborted')
    error.name = 'AbortError'
    throw error
  }
  await assert.rejects(() => host.manual('g1', 4), /整理已取消或超时/)
  assert.equal(host.runTaskCalls.length, 1)
  const view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.progress.lastTidy.ok, false)
  assert.equal(view.progress.lastTidy.error.category, 'infrastructure')
  assert.equal(view.progress.lastTidy.attempts, 1)
})

test('表说明与增改删规则进整理工单，不进系统提示词；超长被拒', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 8)
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false } })
  const schema = defaultSchema()
  const items = schema.tables.find(t => t.id === 'items')
  items.note = '只记影响剧情的物品'
  items.addRule = '首次出现时新增'
  items.setRule = '数量或持有人变化时修改'
  items.removeRule = '彻底用完时删除'
  await host.call('schema', { gameId: 'g1', schema })
  host.nextOps = []
  await host.manual('g1', 8)
  const prompt = host.runTaskCalls[0].prompt
  assert.match(prompt, /只记影响剧情的物品/)
  assert.match(prompt, /首次出现时新增/)
  assert.match(prompt, /数量或持有人变化时修改/)
  assert.match(prompt, /彻底用完时删除/)
  assert.match(prompt, /表规则优先级/)
  assert.doesNotMatch(host.memberDef.system, /只记影响剧情的物品/)
  const bad = defaultSchema()
  bad.tables[0].note = '字'.repeat(501)
  await assert.rejects(() => host.call('schema', { gameId: 'g1', schema: bad }), /不超过 500 字/)
})

test('隐藏列与隐藏表：不注入、不进工单，数据保留可恢复，对隐藏对象写 ops 被拒', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 4)
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false } })
  host.nextOps = [
    { op: 'add', table: 'items', fields: { name: '铜钥匙', qty: '1', note: '旧花店' } },
    { op: 'add', table: 'characters', fields: { name: '林澄', status: '平静' } },
  ]
  await host.manual('g1', 4)
  let view = await host.call('list', { gameId: 'g1' })
  const itemsId = view.snapshot.rows.items[0].id
  const charsId = view.snapshot.rows.characters[0].id
  const hiddenSchema = JSON.parse(JSON.stringify(view.schema))
  hiddenSchema.tables.find(t => t.id === 'items').columns.find(c => c.key === 'note').hidden = true
  hiddenSchema.tables.find(t => t.id === 'characters').hidden = true
  await host.call('schema', { gameId: 'g1', schema: hiddenSchema })
  await assert.rejects(() => host.call('update', {
    gameId: 'g1', tableId: 'characters', id: charsId, values: { name: '林澄' },
  }), /已隐藏，先恢复再改/)
  let injected = await host.turnSectionDef.text({ gameId: 'g1', turn: 4 })
  assert.match(injected, /铜钥匙/)
  assert.doesNotMatch(injected, /旧花店/)
  assert.doesNotMatch(injected, /林澄/)

  host.addTurn('g1', 5)
  host.nextOps = [{ op: 'set', table: 'items', id: itemsId, fields: { qty: '2' } }]
  await host.manual('g1', 5)
  const prompt = host.runTaskCalls.at(-1).prompt
  assert.match(prompt, /铜钥匙/)
  assert.doesNotMatch(prompt, /旧花店/)
  assert.doesNotMatch(prompt, /林澄/)
  view = await host.call('list', { gameId: 'g1' })
  assert.deepEqual(view.snapshot.rows.items[0].values, { name: '铜钥匙', qty: '2', note: '旧花店' })
  assert.equal(view.snapshot.rows.characters[0].values.name, '林澄')
  injected = await host.turnSectionDef.text({ gameId: 'g1', turn: 5 })
  assert.doesNotMatch(injected, /旧花店/)
  assert.doesNotMatch(injected, /林澄/)

  host.addTurn('g1', 6)
  host.nextOps = [{ op: 'set', table: 'items', id: itemsId, fields: { note: '改隐藏列' } }]
  await assert.rejects(() => host.manual('g1', 6), /已隐藏的列/)
  view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.progress.lastTidy.error.category, 'model')
  assert.equal(view.snapshot.coversThrough, 5)

  host.addTurn('g1', 7)
  host.nextOps = [{ op: 'set', table: 'characters', id: charsId, fields: { status: '受伤' } }]
  await assert.rejects(() => host.manual('g1', 7), /已隐藏，不能整理/)
  view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.snapshot.rows.characters[0].values.status, '平静')

  const restored = JSON.parse(JSON.stringify(hiddenSchema))
  restored.tables.find(t => t.id === 'items').columns.find(c => c.key === 'note').hidden = false
  restored.tables.find(t => t.id === 'characters').hidden = false
  await host.call('schema', { gameId: 'g1', schema: restored })
  injected = await host.turnSectionDef.text({ gameId: 'g1', turn: 7 })
  assert.match(injected, /旧花店/)
  assert.match(injected, /林澄/)
})

test('表级参与整理开关：停用表不更新仍展示，全部停用不调模型不写快照', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 4)
  host.nextOps = [
    { op: 'add', table: 'characters', fields: { name: '林澄', status: '平静' } },
    { op: 'add', table: 'hero', fields: { identity: '学生' } },
  ]
  await host.manual('g1', 4)
  const view = await host.call('list', { gameId: 'g1' })
  const heroId = view.snapshot.rows.hero[0].id
  const schemaOff = JSON.parse(JSON.stringify(view.schema))
  schemaOff.tables.find(t => t.id === 'characters').enabled = false
  await host.call('schema', { gameId: 'g1', schema: schemaOff })
  host.addTurn('g1', 5)
  host.nextOps = [{ op: 'set', table: 'hero', id: heroId, fields: { location: '旧城' } }]
  const callsBefore = host.runTaskCalls.length
  await host.manual('g1', 5)
  assert.equal(host.runTaskCalls.length, callsBefore + 1)
  const prompt = host.runTaskCalls.at(-1).prompt
  assert.doesNotMatch(prompt, /状态表 characters/)
  assert.doesNotMatch(prompt, /林澄/)
  const after = await host.call('list', { gameId: 'g1' })
  assert.equal(after.snapshot.rows.characters[0].values.status, '平静')
  assert.equal(after.snapshot.rows.hero[0].values.location, '旧城')
  const injected = await host.turnSectionDef.text({ gameId: 'g1', turn: 5 })
  assert.match(injected, /林澄/)

  const allOff = JSON.parse(JSON.stringify(after.schema))
  for (const table of allOff.tables) table.enabled = false
  await host.call('schema', { gameId: 'g1', schema: allOff })
  const calls = host.runTaskCalls.length
  const lastBefore = (await host.call('list', { gameId: 'g1' })).progress.lastTidy
  await assert.rejects(() => host.manual('g1', 5), /没有参与整理的状态表/)
  assert.equal(host.runTaskCalls.length, calls)
  host.addTurns('g1', 8) // 6–13
  await host.settle('g1', 13)
  assert.equal(host.runTaskCalls.length, calls)
  const end = await host.call('list', { gameId: 'g1' })
  assert.deepEqual(end.progress.lastTidy, lastBefore)
  assert.equal(end.snapshot.coversThrough, 5)
})

test('压缩模式能力缺失或查询失败时一律不运行', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 4)
  host.tavern.capabilities.contextCompaction = 0
  let view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.running, false)
  assert.equal(view.gate.code, 'unsupported')
  await host.settle('g1', 4)
  assert.equal(host.runTaskCalls.length, 0)
  assert.equal(await host.turnSectionDef.text({ gameId: 'g1', turn: 4 }), '')

  host.tavern.capabilities.contextCompaction = 1
  host.tavern.getContextCompaction = async () => { throw new Error('boom') }
  view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.running, false)
  assert.equal(view.gate.code, 'query-failed')
  await assert.rejects(() => host.call('settings', { gameId: 'g1', patch: { autoTidy: false } }), /读不到酒馆的压缩模式/)
})

test('整理顺带生成每轮纪要，注入含纪要且不占状态文字预算', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 8)
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false, stateBudget: 200 } })
  host.nextOps = [{ op: 'add', table: 'hero', fields: { identity: '学生', location: '灯塔镇' } }]
  await host.manual('g1', 8)
  const view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.summaries.length, 8)
  assert.deepEqual(view.summaries.map(entry => entry.round), [1, 2, 3, 4, 5, 6, 7, 8])
  for (const entry of view.summaries) {
    assert.ok(entry.overview.length <= 30)
    assert.ok(Array.from(entry.text).length >= 240 && Array.from(entry.text).length <= 480)
    assert.equal(entry.edited, false)
  }
  assert.equal(view.snapshot.summaryCount, 8)
  assert.equal(view.summaryCount, 8)
  assert.match(host.runTaskCalls[0].prompt, /需要生成纪要的轮次：第 1、2、3、4、5、6、7、8 轮/)
  const record = host.record('g1', 8)
  assert.equal(record.coversThrough, 8)
  assert.equal(record.summaryCount, 8)
  assert.ok(record.summary)

  const text = await host.turnSectionDef.text({ gameId: 'g1', turn: 8 })
  const [stateText, summaryText] = text.split('\n\n【剧情纪要】')
  assert.ok(stateText.length <= 200)
  assert.match(stateText, /【当前状态】/)
  assert.ok(summaryText)
  assert.match(summaryText, /第 8 轮｜概要：第 8 轮概要｜纪要：/)
})

test('注入最多最近 15 条纪要，超出显示真实未列出条数', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 20)
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false } })
  host.nextOps = []
  await host.manual('g1', 12)
  await host.manual('g1', 20)
  const view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.summaries.length, 20)
  assert.equal(view.summaryCount, 20)
  const text = await host.turnSectionDef.text({ gameId: 'g1', turn: 20 })
  assert.match(text, /第 6 轮｜概要：/)
  assert.match(text, /第 20 轮｜概要：/)
  assert.doesNotMatch(text, /第 5 轮｜概要：/)
  assert.match(text, /（另有 5 条更早纪要未列出）$/)
})

test('纪要面板操作：编辑、手动新增、删除，重复与长度不合规被拒', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 8)
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false } })
  host.nextOps = []
  await host.manual('g1', 8)
  let view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.summaries.length, 8)

  const edited = await host.call('summary-save', {
    gameId: 'g1', round: 3, overview: '改后概览', text: '改'.repeat(240), isNew: false,
  })
  assert.equal(edited.summary.edited, true)
  view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.summaries.find(entry => entry.round === 3).overview, '改后概览')
  assert.equal(view.summaries.find(entry => entry.round === 3).edited, true)
  assert.equal(view.snapshot.summaryCount, 8)

  await assert.rejects(() => host.call('summary-save', {
    gameId: 'g1', round: 3, overview: '重复', text: '改'.repeat(240), isNew: true,
  }), /不能重复新增/)
  await assert.rejects(() => host.call('summary-save', {
    gameId: 'g1', round: 9, overview: '无此轮', text: '改'.repeat(240), isNew: true,
  }), /第 1–8 轮/)
  await assert.rejects(() => host.call('summary-save', {
    gameId: 'g1', round: 3, overview: '太短', text: '短', isNew: false,
  }), /240–480 字/)

  host.addTurn('g1', 9)
  const added = await host.call('summary-save', {
    gameId: 'g1', round: 9, overview: '手动新增', text: '新增'.repeat(120), isNew: true,
  })
  assert.equal(added.summary.edited, true)
  view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.summaries.length, 9)
  assert.equal(view.snapshot.summaryCount, 9)

  const removed = await host.call('summary-remove', { gameId: 'g1', round: 3 })
  assert.equal(removed.count, 8)
  view = await host.call('list', { gameId: 'g1' })
  assert.deepEqual(view.summaries.map(entry => entry.round), [1, 2, 4, 5, 6, 7, 8, 9])
  assert.equal(view.snapshot.summaryCount, 8)
  await assert.rejects(() => host.call('summary-remove', { gameId: 'g1', round: 3 }), /还没有纪要/)
})

test('纪要跟随剧情线：回退、重新生成过滤旧线纪要，已有的不被整理覆盖', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 8)
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false } })
  host.nextOps = []
  await host.manual('g1', 8)
  let view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.summaries.length, 8)

  host.setHead('g1', 4)
  view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.summaries.length, 4)
  assert.deepEqual(view.summaries.map(entry => entry.round), [1, 2, 3, 4])

  host.setHead('g1', 5)
  host.addTurn('g1', 5, { version: 'v5-regen', text: '新的第 5 轮' })
  host.setVersion('g1', 5, 'v5-regen')
  view = await host.call('list', { gameId: 'g1' })
  assert.deepEqual(view.summaries.map(entry => entry.round), [1, 2, 3, 4])

  const before = view.summaries.find(entry => entry.round === 1)
  host.nextOps = []
  await host.manual('g1', 5)
  const prompt = host.runTaskCalls.at(-1).prompt
  assert.match(prompt, /需要生成纪要的轮次：第 5 轮/)
  assert.doesNotMatch(prompt, /需要生成纪要的轮次：第 1、/)
  view = await host.call('list', { gameId: 'g1' })
  assert.deepEqual(view.summaries.map(entry => entry.round), [1, 2, 3, 4, 5])
  assert.equal(view.summaries.find(entry => entry.round === 1).overview, before.overview)
  assert.equal(view.snapshot.coversThrough, 5)
})

test('手动补齐纪要：先预检缺轮与批数，确认后分批；不自动写状态快照', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 15)
  host.nextOps = []
  const info = await host.call('summary-backfill-info', { gameId: 'g1' })
  assert.equal(info.missing, 15)
  assert.equal(info.batches, 2)
  assert.equal(host.runTaskCalls.length, 0)

  const started = await host.call('summary-backfill', { gameId: 'g1' })
  assert.deepEqual(started, { started: true })
  assert.equal(host.startTaskCalls.at(-1).name, 'backfill-summaries')
  assert.equal(host.runTaskCalls.length, 0)

  await host.backfill('g1', 15)
  assert.equal(host.runTaskCalls.length, 2)
  assert.match(host.runTaskCalls[0].prompt, /本批为第 1–12 轮/)
  assert.match(host.runTaskCalls[0].prompt, /ops 必须交空数组/)
  assert.match(host.runTaskCalls[1].prompt, /本批为第 13–15 轮/)
  const view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.summaries.length, 15)
  assert.equal(view.turn, 15)
  assert.equal(view.snapshot, null)
  assert.equal((await host.call('summary-backfill-info', { gameId: 'g1' })).missing, 0)
})

test('整理中途压缩模式改走：不写纪要与状态快照', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 4)
  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false } })
  host.nextOps = []
  host.runTaskImpl = async ({ tool }) => {
    await tool.execute({ gameId: 'g1', arguments: { ops: [], summaries: validSummaries([1, 2, 3, 4]) } })
    host.setCompaction({
      foreground: { mode: 'manual', rounds: 20, percent: 80, retainRounds: 10 },
      background: { mode: 'off', rounds: 20, percent: 80 },
    })
    return { text: '' }
  }
  await assert.rejects(() => host.manual('g1', 4), /只在「关闭」时运行/)
  host.setCompaction({
    foreground: { mode: 'off', rounds: 20, percent: 80, retainRounds: 10 },
    background: { mode: 'off', rounds: 20, percent: 80 },
  })
  const view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.summaries.length, 0)
  assert.equal(view.snapshot, null)
  assert.equal(view.progress.lastTidy.ok, false)
  assert.equal(view.progress.lastTidy.error.category, 'precondition')
})

test('补齐纪要后整理：同轮的状态快照与纪要合存仍可读，已有纪要不重写', async () => {
  const host = createFakeHost()
  host.addTurns('g1', 3)
  host.nextOps = []
  await host.call('summary-backfill', { gameId: 'g1' })
  await host.backfill('g1', 3)
  assert.equal((await host.call('list', { gameId: 'g1' })).summaries.length, 3)
  assert.equal(host.record('g1', 3).coversThrough, undefined)

  await host.call('settings', { gameId: 'g1', patch: { autoTidy: false } })
  host.nextOps = [{ op: 'add', table: 'hero', fields: { identity: '学生' } }]
  await host.manual('g1', 3)
  const prompt = host.runTaskCalls.at(-1).prompt
  assert.match(prompt, /本窗没有需要生成的场记纪要/)
  const view = await host.call('list', { gameId: 'g1' })
  assert.equal(view.summaries.length, 3)
  assert.equal(view.snapshot.coversThrough, 3)
  const record = host.record('g1', 3)
  assert.equal(record.coversThrough, 3)
  assert.equal(record.summary.round, 3)
  const text = await host.turnSectionDef.text({ gameId: 'g1', turn: 3 })
  assert.match(text, /【当前状态】/)
  assert.match(text, /【剧情纪要】/)
  assert.match(text, /第 3 轮｜概要/)
})
