// dsh-tavern-continuity：宿主侧的状态存取、整理、注入文本和压缩配合逻辑。
import { randomBytes } from 'node:crypto'
import {
  TIDY_WINDOW, projectRows, makeSnapshot, assertSnapshotSize,
  countRows, renderStateText, buildUpdatedRow, applyOps, validateSchema, mergeSettings, isTableTidyable,
} from './model.mjs'
import { createStore } from './store.mjs'
import {
  STATE_SUBMIT_DESCRIPTION, STATE_SUBMIT_PARAMETERS, buildTidyPrompt,
} from './prompts.mjs'

const MAX_MESSAGE_CHARS = 300

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function toMessage(error) {
  const text = String(error?.message || error || '整理失败')
  return text.length > MAX_MESSAGE_CHARS ? text.slice(0, MAX_MESSAGE_CHARS) : text
}

function mapWriteError(error) {
  const code = error && error.code
  if (code === 'TAVERN_PLUGIN_STALE_VERSION' || code === 'TAVERN_PLUGIN_TURN_UNAVAILABLE') {
    return tidyError('precondition', '剧情已经变化，这次没有写入')
  }
  return error instanceof Error ? error : new Error(toMessage(error))
}

function tidyError(category, message) {
  const error = new Error(message)
  error.tidyCategory = category
  return error
}

function tidyErrorCategory(error) {
  const category = error && error.tidyCategory
  return category === 'model' || category === 'infrastructure' || category === 'precondition'
    ? category
    : 'infrastructure'
}

function safeJson(value) {
  try { return JSON.stringify(value) } catch { return '[无法序列化的参数]' }
}

function makeRowId(list) {
  for (;;) {
    const id = `r_${randomBytes(4).toString('hex')}`
    if (!list.some(row => row.id === id)) return id
  }
}

function logWarn(...args) {
  try { console.warn('[dsh-tavern-continuity]', ...args) } catch { /* ignore */ }
}

export function createMemoryService(tavern, options = {}) {
  const now = typeof options.now === 'function' ? options.now : () => new Date()
  const nowIso = () => now().toISOString()
  const store = createStore(tavern, { now })
  const running = new Set()
  const pendingStarts = new Set()
  const captures = new Map()
  const writeQueues = new Map()
  const pendingWrites = new Map()
  const lifetime = new AbortController()
  let memberName = ''

  function pendingWriteCount(gameId) {
    return pendingWrites.get(gameId) || 0
  }

  function withWrite(gameId, fn) {
    pendingWrites.set(gameId, pendingWriteCount(gameId) + 1)
    const previous = writeQueues.get(gameId) || Promise.resolve()
    const run = previous.then(fn, fn)
    writeQueues.set(gameId, run.catch(() => {}))
    return run.finally(() => {
      const left = pendingWriteCount(gameId) - 1
      if (left <= 0) pendingWrites.delete(gameId)
      else pendingWrites.set(gameId, left)
    })
  }

  function requireGameId(gameId) {
    if (typeof gameId !== 'string' || !gameId) throw new Error('缺少对局信息')
  }

  async function safeTurnState(gameId) {
    try { return await tavern.getTurnState({ gameId }) } catch { return null }
  }

  async function currentTurnState(gameId) {
    const ts = await safeTurnState(gameId)
    if (!ts) throw new Error('还没有打开可查看的对局')
    return ts
  }

  async function publish(gameId, reason = '') {
    if (typeof tavern.publishState !== 'function') return
    try {
      await tavern.publishState({
        gameId,
        name: 'state',
        data: {
          at: nowIso(),
          reason,
          busy: running.has(gameId) || pendingWriteCount(gameId) > 0,
        },
      })
    } catch { /* 面板没开或旧宿主不支持 */ }
  }

  function makeSubmitTool() {
    return {
      name: 'state_submit',
      description: STATE_SUBMIT_DESCRIPTION,
      parameters: STATE_SUBMIT_PARAMETERS,
      execute: async context => {
        const gameId = context?.gameId || context?.sessionId
        let slot = gameId ? captures.get(gameId) : null
        if (!slot && captures.size === 1) slot = captures.values().next().value
        if (!slot) return { ok: false, error: '当前没有进行中的状态整理任务' }
        if (slot.submitted) return { ok: false, error: '本次整理已经交回过状态更新，只接受一次 state_submit 调用' }
        let args
        if (context && Object.hasOwn(context, 'arguments')) args = context.arguments
        else if (context && Object.hasOwn(context, 'args')) args = context.args
        else args = context
        if (typeof args === 'string') {
          try { args = JSON.parse(args) } catch {
            return { ok: false, error: 'state_submit 的参数不是合法 JSON' }
          }
        }
        if (!args || typeof args !== 'object' || !Array.isArray(args.ops)) {
          return { ok: false, error: 'state_submit 需要 ops 数组；没有变化请交回空数组' }
        }
        slot.submitted = true
        slot.ops = args.ops
        return { ok: true }
      },
    }
  }
  const submitTool = makeSubmitTool()

  function linkSignal(signal) {
    if (lifetime.signal.aborted) return lifetime.signal
    if (!signal) return lifetime.signal
    try {
      if (typeof AbortSignal.any === 'function') return AbortSignal.any([lifetime.signal, signal])
    } catch { /* ignore */ }
    return signal
  }

  async function askState(gameId, prompt, signal) {
    const slot = { submitted: false, ops: null }
    captures.set(gameId, slot)
    try {
      const args = { gameId, prompt, signal: linkSignal(signal) }
      if (memberName) args.member = memberName
      else args.tools = [submitTool]
      try {
        await tavern.runTask(args)
      } catch (error) {
        if (signal?.aborted || error?.name === 'AbortError') {
          throw tidyError('infrastructure', '整理已取消或超时，这次没有写入')
        }
        throw error
      }
    } finally {
      if (captures.get(gameId) === slot) captures.delete(gameId)
    }
    if (!slot.submitted || !Array.isArray(slot.ops)) throw tidyError('model', '模型没有交回状态更新')
    return slot.ops
  }

  async function listView(gameId) {
    requireGameId(gameId)
    const ts = await currentTurnState(gameId)
    const meta = await store.readMeta(gameId)
    const turn = Number.isInteger(ts?.turn) && ts.turn > 0 ? ts.turn : 0
    const snapshot = turn ? await store.readSnapshot(gameId, turn, meta.schema) : null
    const progress = meta.progress
    const compactedTurn = progress.compactedTurn > 0 && progress.compactedTurn <= turn ? progress.compactedTurn : 0
    return {
      gameId,
      turn,
      textVersion: ts?.textVersion ?? null,
      generating: ts?.generating === true,
      settling: ts?.settling === true,
      busy: ts?.busy === true || running.has(gameId) || pendingStarts.has(gameId) || pendingWriteCount(gameId) > 0,
      tidyRunning: running.has(gameId) || pendingStarts.has(gameId),
      canEdit: turn >= 1 && ts?.generating !== true && ts?.settling !== true && ts?.busy !== true
        && !running.has(gameId) && !pendingStarts.has(gameId) && pendingWriteCount(gameId) === 0,
      schema: meta.schema,
      settings: meta.settings,
      progress: {
        compactedTurn,
        compactedAt: compactedTurn ? progress.compactedAt : null,
        lastTidy: progress.lastTidy || null,
      },
      snapshot: snapshot ? {
        recordTurn: snapshot.recordTurn,
        coversThrough: snapshot.coversThrough,
        updatedAt: snapshot.updatedAt,
        rows: snapshot.rows,
        rowCount: countRows(snapshot.rows, meta.schema),
      } : null,
    }
  }

  async function renderTurnText(gameId, turn) {
    try {
      const meta = await store.readMeta(gameId)
      const snapshot = await store.readSnapshot(gameId, turn, meta.schema)
      if (!snapshot) return ''
      return renderStateText(snapshot, meta.schema, meta.settings.stateBudget).text
    } catch {
      return ''
    }
  }

  async function recordLastTidy(gameId, record) {
    if (typeof gameId !== 'string' || !gameId) return
    try {
      await store.updateMeta(gameId, meta => {
        meta.progress.lastTidy = record
        return meta
      })
    } catch { /* ignore */ }
  }

  async function collectWindow(gameId, since, head) {
    const out = []
    let cursor = Math.max(1, (Number(since) || 0) + 1)
    while (cursor <= head && out.length < TIDY_WINDOW) {
      const to = Math.min(head, cursor + 49)
      let batch
      try { batch = await tavern.getHistory({ gameId, from: cursor, to }) } catch { batch = [] }
      if (Array.isArray(batch) && batch.length) {
        let maxTurn = cursor - 1
        const sorted = [...batch].sort((a, b) => Number(a?.turn) - Number(b?.turn))
        for (const item of sorted) {
          const t = Number(item?.turn)
          if (!Number.isInteger(t) || t < cursor || t > head) continue
          if (t > maxTurn) maxTurn = t
          if (out.length < TIDY_WINDOW) out.push(item)
        }
        cursor = maxTurn >= cursor ? maxTurn + 1 : to + 1
      } else {
        cursor = to + 1
      }
    }
    return out.sort((a, b) => Number(a.turn) - Number(b.turn))
  }

  async function assertRetryStillValid(gameId, schema, head, baselineKey, to, vTo) {
    const turnView = await tavern.getTurn({ gameId, turn: to }).catch(() => null)
    if (!turnView || turnView.textVersion !== vTo) throw tidyError('precondition', '剧情已经变化，这次没有写入')
    const latest = await store.readSnapshot(gameId, head, schema)
    const latestKey = latest ? `${latest.recordTurn}:${latest.hash}` : 'none'
    if (latestKey !== baselineKey) throw tidyError('precondition', '状态在整理期间被改动，这次整理没有写入')
  }

  async function executeTidy(gameId, { trigger, head, signal, info }) {
    const meta = await store.readMeta(gameId)
    const schema = meta.schema
    if (!schema.tables.some(isTableTidyable)) return { ok: false, skipped: true, reason: 'no-tables' }
    const snapshotBase = head > 0 ? await store.readSnapshot(gameId, head, schema) : null
    const since = snapshotBase ? snapshotBase.coversThrough : 0
    const window = await collectWindow(gameId, since, head)
    if (!window.length) return { ok: false, skipped: true, reason: 'no-new-story' }
    const from = Number(window[0].turn)
    const to = Number(window[window.length - 1].turn)
    if (!Number.isInteger(to) || to < 1) throw tidyError('precondition', '读不到要整理的轮次')
    info.fromTurn = from
    info.toTurn = to
    const turnView = await tavern.getTurn({ gameId, turn: to })
    if (!turnView || typeof turnView.textVersion !== 'string') {
      throw tidyError('precondition', '要整理的轮次读不到，这次没有写入')
    }
    const vTo = turnView.textVersion
    const baseRows = snapshotBase ? snapshotBase.rows : projectRows({}, schema)
    const baselineKey = snapshotBase ? `${snapshotBase.recordTurn}:${snapshotBase.hash}` : 'none'
    const started = Date.now()
    let prompt = buildTidyPrompt({ schema, rows: baseRows, window, coversThrough: since, from, to })
    let lastFailure = null
    let chosen = null
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (attempt > 1) {
        if (signal?.aborted) throw tidyError('infrastructure', '整理已取消或超时，这次没有写入')
        await assertRetryStillValid(gameId, schema, head, baselineKey, to, vTo)
        prompt = buildTidyPrompt({
          schema, rows: baseRows, window, coversThrough: since, from, to,
          retry: { opsJson: lastFailure?.opsJson, error: lastFailure?.message },
        })
      }
      info.attempts = attempt
      let rawOps = null
      try {
        rawOps = await askState(gameId, prompt, signal)
      } catch (error) {
        if (attempt === 1 && error?.tidyCategory === 'model') {
          lastFailure = { opsJson: null, message: toMessage(error) }
          continue
        }
        throw error
      }
      try {
        const applied = applyOps(baseRows, schema, rawOps, { makeId: (tableId, list) => makeRowId(list) })
        const snapshot = makeSnapshot({ coversThrough: to, rows: applied.rows, updatedAt: nowIso(), schema })
        const bytes = assertSnapshotSize(snapshot)
        chosen = { ops: rawOps, applied, snapshot, bytes }
        break
      } catch (error) {
        if (attempt === 1) {
          lastFailure = { opsJson: safeJson(rawOps), message: toMessage(error) }
          continue
        }
        throw tidyError('model', toMessage(error))
      }
    }
    if (!chosen) throw tidyError('model', '模型交回的状态更新没有通过校验')
    const { ops, applied, snapshot, bytes } = chosen
    // 之前若有比 to 更晚的快照（例如玩家在更晚的轮次改过状态），新快照要落在更晚那份上，
    // 否则读最新快照时还会被旧的那份挡住；coversThrough 仍记真正整理到的 to。
    const saveTurn = snapshotBase ? Math.max(to, snapshotBase.recordTurn) : to
    const saveVersion = snapshotBase && snapshotBase.recordTurn > to ? snapshotBase.textVersion : vTo
    await withWrite(gameId, async () => {
      const latest = await store.readSnapshot(gameId, head, schema)
      const latestKey = latest ? `${latest.recordTurn}:${latest.hash}` : 'none'
      if (latestKey !== baselineKey) throw tidyError('precondition', '状态在整理期间被改动，这次整理没有写入')
      try {
        await store.writeSnapshot(gameId, saveTurn, saveVersion, snapshot)
      } catch (error) {
        throw mapWriteError(error)
      }
    })
    return {
      ok: true,
      from,
      to,
      coversThrough: to,
      ops: ops.length,
      added: applied.added,
      updated: applied.changed,
      removed: applied.removed,
      changed: applied.added + applied.changed + applied.removed,
      attempts: info.attempts,
      rows: countRows(applied.rows, schema),
      recordTurn: saveTurn,
      bytes,
      ms: Date.now() - started,
      trigger,
    }
  }

  async function attemptTidy(gameId, { trigger, head, signal }) {
    if (running.has(gameId)) {
      if (trigger === 'auto') return { ok: false, skipped: true, reason: 'busy' }
      throw new Error('这一局正在整理状态，请稍后再试')
    }
    running.add(gameId)
    const started = Date.now()
    const info = {
      turn: Number.isInteger(head) && head >= 1 ? head : null,
      fromTurn: null,
      toTurn: null,
      attempts: 0,
    }
    let failed = null
    let result = null
    try {
      await publish(gameId, 'tidy-start')
      result = await executeTidy(gameId, { trigger, head, signal, info })
      return result
    } catch (error) {
      failed = error
      throw error
    } finally {
      const elapsedMs = Date.now() - started
      try {
        if (result && result.ok) {
          await recordLastTidy(gameId, {
            at: nowIso(),
            turn: info.turn,
            source: trigger,
            fromTurn: info.fromTurn,
            toTurn: info.toTurn,
            attempts: info.attempts,
            added: result.added || 0,
            updated: result.updated || 0,
            removed: result.removed || 0,
            elapsedMs,
            ok: true,
            error: null,
          })
        } else if (failed) {
          await recordLastTidy(gameId, {
            at: nowIso(),
            turn: info.turn,
            source: trigger,
            fromTurn: info.fromTurn,
            toTurn: info.toTurn,
            attempts: info.attempts,
            added: 0,
            updated: 0,
            removed: 0,
            elapsedMs,
            ok: false,
            error: { category: tidyErrorCategory(failed), message: toMessage(failed) },
          })
        }
      } catch { /* 审计写入失败不影响整理结果 */ }
      running.delete(gameId)
      await publish(gameId, failed ? 'tidy-error' : (result && result.skipped ? 'tidy-skip' : 'tidy-end'))
    }
  }

  async function autoTidy(gameId, { head, signal } = {}) {
    try {
      requireGameId(gameId)
      if (running.has(gameId) || pendingStarts.has(gameId) || pendingWriteCount(gameId) > 0) {
        return { ok: false, skipped: true, reason: 'busy' }
      }
      const meta = await store.readMeta(gameId)
      if (!meta.settings.autoTidy) return { ok: false, skipped: true, reason: 'auto-off' }
      let turn = Number.isInteger(head) && head >= 1 ? head : 0
      if (!turn) {
        const ts = await safeTurnState(gameId)
        turn = ts && Number.isInteger(ts.turn) ? ts.turn : 0
      }
      if (!turn) return { ok: false, skipped: true, reason: 'no-turn' }
      const snapshot = await store.readSnapshot(gameId, turn, meta.schema)
      const since = snapshot ? snapshot.coversThrough : 0
      if (turn - since < meta.settings.tidyEvery) return { ok: false, skipped: true, reason: 'interval' }
      const lastTidy = meta.progress.lastTidy
      const errorTurn = lastTidy && lastTidy.ok === false && lastTidy.source === 'auto' && Number.isInteger(lastTidy.turn)
        ? lastTidy.turn : null
      if (errorTurn !== null && turn - errorTurn < meta.settings.tidyEvery) {
        return { ok: false, skipped: true, reason: 'error-cooldown' }
      }
      return await attemptTidy(gameId, { trigger: 'auto', head: turn, signal })
    } catch (error) {
      logWarn('自动整理失败', toMessage(error))
      return { ok: false, error: toMessage(error) }
    }
  }

  async function runManualTidy(gameId, { head, signal } = {}) {
    requireGameId(gameId)
    pendingStarts.delete(gameId)
    if (running.has(gameId)) throw new Error('这一局正在整理状态，请稍后再试')
    let turn = Number.isInteger(head) && head >= 1 ? head : 0
    if (!turn) {
      const ts = await safeTurnState(gameId)
      turn = ts && Number.isInteger(ts.turn) ? ts.turn : 0
    }
    if (!turn) throw new Error('还没有可以整理的剧情')
    const result = await attemptTidy(gameId, { trigger: 'manual', head: turn, signal })
    if (result?.skipped) {
      if (result.reason === 'no-tables') throw new Error('没有参与整理的状态表；请到设置里启用至少一张表')
      if (result.reason === 'no-new-story') throw new Error('没有新的剧情需要整理')
      throw new Error('这次没有可整理的内容')
    }
    return result
  }

  async function requestTidy(gameId) {
    requireGameId(gameId)
    if (running.has(gameId) || pendingStarts.has(gameId)) throw new Error('这一局正在整理状态，请稍后再试')
    const ts = await currentTurnState(gameId)
    if (!Number.isInteger(ts?.turn) || ts.turn < 1) throw new Error('先开始一局再来整理状态')
    if (ts.generating === true || ts.settling === true || ts.busy === true) {
      throw new Error('这一轮还在生成或结算，请等它写完再整理状态')
    }
    if (typeof tavern.startTask !== 'function') throw new Error('当前酒馆不能从面板启动整理')
    pendingStarts.add(gameId)
    let res
    try {
      res = await tavern.startTask({ gameId, name: 'tidy-now' })
    } catch (error) {
      pendingStarts.delete(gameId)
      throw new Error(toMessage(error))
    }
    return res || { started: true }
  }

  async function recordCompacted(gameId) {
    if (typeof gameId !== 'string' || !gameId) return
    const ts = await safeTurnState(gameId)
    if (!ts) return
    const turn = Number.isInteger(ts.turn) && ts.turn > 0 ? ts.turn : null
    await store.updateMeta(gameId, meta => {
      if (turn !== null) meta.progress.compactedTurn = turn
      meta.progress.compactedAt = nowIso()
      return meta
    }).catch(() => {})
    await publish(gameId, 'compacted')
  }

  async function mutateRow(gameId, tableId, id, mutate, action = '改状态') {
    requireGameId(gameId)
    const result = await withWrite(gameId, async () => {
      let ts
      try { ts = await tavern.getTurnState({ gameId }) } catch { throw new Error('还没有打开可查看的对局') }
      if (!ts || !Number.isInteger(ts.turn) || ts.turn < 1) throw new Error('先开始一局再来改状态')
      if (ts.generating === true || ts.settling === true || ts.busy === true) throw new Error('这一轮还在生成或结算，请等它写完再改')
      if (running.has(gameId)) throw new Error('这一局正在整理状态，请稍后再改')
      const meta = await store.readMeta(gameId)
      const schema = meta.schema
      const table = schema.tables.find(item => item.id === tableId)
      if (!table) throw new Error('找不到这张状态表')
      if (table.hidden === true) throw new Error('这张状态表已隐藏，先恢复再改')
      const base = await store.readSnapshot(gameId, ts.turn, schema)
      if (!base) throw new Error('还没有状态记录，先整理一次再改')
      const rows = clone(base.rows)
      const list = rows[table.id] || (rows[table.id] = [])
      const at = list.findIndex(row => row.id === id)
      if (at < 0) throw new Error('找不到这条状态；可能已被改动，请刷新后再试')
      const nextRow = mutate(list[at], table, schema)
      if (nextRow === null) list.splice(at, 1)
      else list[at] = nextRow
      const snapshot = makeSnapshot({ coversThrough: base.coversThrough, rows, updatedAt: nowIso(), schema })
      assertSnapshotSize(snapshot)
      try {
        await store.writeSnapshot(gameId, ts.turn, ts.textVersion, snapshot)
      } catch (error) {
        throw mapWriteError(error)
      }
      return {
        snapshot: {
          recordTurn: ts.turn,
          coversThrough: snapshot.coversThrough,
          updatedAt: snapshot.updatedAt,
          rows: snapshot.rows,
          rowCount: countRows(snapshot.rows, schema),
        },
      }
    })
    await publish(gameId, 'state-edit')
    return { ok: true, ...result }
  }

  async function updateRow(gameId, { tableId, id, values } = {}) {
    return await mutateRow(gameId, tableId, id, (row, table) => buildUpdatedRow(table, row, values), '改状态')
  }

  async function setPinned(gameId, { tableId, id, pinned } = {}) {
    return await mutateRow(gameId, tableId, id, row => {
      const next = { ...row }
      const nextPinned = typeof pinned === 'boolean' ? pinned : !row.pinned
      if (nextPinned) next.pinned = true
      else delete next.pinned
      return next
    })
  }

  async function clearEdited(gameId, { tableId, id } = {}) {
    return await mutateRow(gameId, tableId, id, row => {
      const next = { ...row }
      delete next.edited
      return next
    })
  }

  async function removeRow(gameId, { tableId, id } = {}) {
    return await mutateRow(gameId, tableId, id, () => null)
  }

  async function saveSchema(gameId, schema) {
    requireGameId(gameId)
    const result = await withWrite(gameId, async () => {
      const ts = await safeTurnState(gameId)
      if (ts && (ts.generating === true || ts.settling === true || ts.busy === true)) {
        throw new Error('这一轮还在生成或结算，请等它写完再改状态表')
      }
      if (running.has(gameId)) throw new Error('这一局正在整理状态，请稍后再改状态表')
      const meta = await store.readMeta(gameId)
      const nextSchema = validateSchema(schema, meta.schema)
      const updated = await store.updateMeta(gameId, current => ({ ...current, schema: nextSchema }))
      return { schema: updated.schema }
    })
    await publish(gameId, 'schema')
    return result
  }

  async function saveSettings(gameId, patch) {
    requireGameId(gameId)
    const updated = await store.updateMeta(gameId, meta => {
      meta.settings = mergeSettings(meta.settings, patch)
      return meta
    })
    await publish(gameId, 'settings')
    return { settings: updated.settings }
  }

  function setMemberName(name) {
    memberName = typeof name === 'string' ? name : ''
  }

  function dispose() {
    lifetime.abort()
    captures.clear()
    pendingStarts.clear()
  }

  return {
    listView,
    renderTurnText,
    autoTidy,
    runManualTidy,
    requestTidy,
    recordCompacted,
    updateRow,
    setPinned,
    clearEdited,
    removeRow,
    saveSchema,
    saveSettings,
    createSubmitTool: () => submitTool,
    setMemberName,
    dispose,
    isRunning: gameId => running.has(gameId),
    _internal: { store, collectWindow, pendingWriteCount },
  }
}
