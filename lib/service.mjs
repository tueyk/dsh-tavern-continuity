// dsh-tavern-continuity：宿主侧的状态存取、整理、注入文本和压缩配合逻辑。
import { randomBytes } from 'node:crypto'
import {
  TIDY_WINDOW, projectRows, makeSnapshot, assertSnapshotSize,
  countRows, renderStateText, buildUpdatedRow, applyOps, validateSchema, mergeSettings, isTableTidyable,
  SUMMARY_BATCH, validateSummarySet, validateSummaryDraft, normalizeStoredSummary, renderSummaryText,
} from './model.mjs'
import { createStore } from './store.mjs'
import {
  STATE_SUBMIT_DESCRIPTION, STATE_SUBMIT_PARAMETERS, buildTidyPrompt, buildSummaryBackfillPrompt,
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

const MODE_LABELS = Object.freeze({
  manual: '手动', rounds: '每 N 轮', percent: '达到 X%', off: '关闭',
})

function modeLabel(mode) {
  return MODE_LABELS[mode] || '未能确认'
}

export function createMemoryService(tavern, options = {}) {
  const now = typeof options.now === 'function' ? options.now : () => new Date()
  const nowIso = () => now().toISOString()
  const store = createStore(tavern, { now })
  const running = new Set()
  const runningKinds = new Map()
  const pendingStarts = new Set()
  const pendingBackfillStarts = new Set()
  const backfillProgress = new Map()
  const captures = new Map()
  const writeQueues = new Map()
  const pendingWrites = new Map()
  const lifetime = new AbortController()
  let memberName = ''
  let lastGateLog = ''

  /**
   * 读取酒馆压缩模式并换算成场记运行门槛。只以剧情前台的压缩模式判断，
   * 后台书记会话的压缩只用于提示，不参与运行判定（见 07_QA 答复）。
   */
  async function readGate({ report = false } = {}) {
    let gate
    if (tavern?.capabilities?.contextCompaction !== 1 || typeof tavern.getContextCompaction !== 'function') {
      gate = {
        running: false, code: 'unsupported',
        message: '当前酒馆不支持查询上下文压缩模式，场记未运行。',
        foregroundMode: null, foregroundLabel: '未能确认', backgroundMode: null, backgroundLabel: '未能确认',
        backgroundActive: false, hint: '',
      }
    } else {
      try {
        const info = await tavern.getContextCompaction()
        const fgMode = typeof info?.foreground?.mode === 'string' ? info.foreground.mode : null
        const bgMode = typeof info?.background?.mode === 'string' ? info.background.mode : null
        if (!fgMode || !MODE_LABELS[fgMode]) {
          gate = {
            running: false, code: 'unknown',
            message: '未能确认酒馆当前的压缩模式，场记未运行。',
            foregroundMode: null, foregroundLabel: '未能确认', backgroundMode: bgMode, backgroundLabel: modeLabel(bgMode),
            backgroundActive: false, hint: '',
          }
        } else if (fgMode !== 'off') {
          gate = {
            running: false, code: 'mode',
            message: `酒馆压缩模式为「${modeLabel(fgMode)}」，场记只在「关闭」时运行。`,
            foregroundMode: fgMode, foregroundLabel: modeLabel(fgMode), backgroundMode: bgMode, backgroundLabel: modeLabel(bgMode),
            backgroundActive: false, hint: '',
          }
        } else {
          const backgroundActive = Boolean(bgMode && MODE_LABELS[bgMode] && bgMode !== 'off')
          gate = {
            running: true, code: 'ok',
            message: '酒馆压缩模式为关闭，场记运行中。',
            foregroundMode: 'off', foregroundLabel: modeLabel('off'), backgroundMode: bgMode, backgroundLabel: modeLabel(bgMode),
            backgroundActive,
            hint: backgroundActive
              ? `提示：剧情后台压缩仍是「${modeLabel(bgMode)}」，后台书记会话仍可能生成摘要；如需都不生成，请把前台和后台都设为关闭。`
              : '',
          }
        }
      } catch {
        gate = {
          running: false, code: 'query-failed',
          message: '暂时读不到酒馆的压缩模式，场记未运行。',
          foregroundMode: null, foregroundLabel: '未能确认', backgroundMode: null, backgroundLabel: '未能确认',
          backgroundActive: false, hint: '',
        }
      }
    }
    if (report) {
      const key = `${gate.code}:${gate.foregroundMode || ''}:${gate.backgroundMode || ''}`
      if (key !== lastGateLog) {
        lastGateLog = key
        if (!gate.running) logWarn(gate.message)
      }
    }
    return gate
  }

  async function requireGate() {
    const gate = await readGate({ report: true })
    if (!gate.running) throw new Error(gate.message)
    return gate
  }

  async function reportGateAtLoad() {
    await readGate({ report: true })
  }

  function normalizeSummaries(raw) {
    return (Array.isArray(raw) ? raw : [])
      .map(entry => normalizeStoredSummary(entry, entry?.round))
      .filter(Boolean)
      .sort((a, b) => a.round - b.round)
  }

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
          busy: running.has(gameId) || pendingStarts.has(gameId) || pendingBackfillStarts.has(gameId)
            || pendingWriteCount(gameId) > 0,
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
        if (args.summaries !== undefined && !Array.isArray(args.summaries)) {
          return { ok: false, error: 'state_submit 的 summaries 必须是数组；没有需要生成的纪要请交回空数组' }
        }
        slot.submitted = true
        slot.ops = args.ops
        slot.summaries = Array.isArray(args.summaries) ? args.summaries : []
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
    const slot = { submitted: false, ops: null, summaries: [] }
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
    return { ops: slot.ops, summaries: Array.isArray(slot.summaries) ? slot.summaries : [] }
  }

  async function listView(gameId) {
    requireGameId(gameId)
    const gate = await readGate({ report: true })
    const ts = await safeTurnState(gameId)
    const turn = Number.isInteger(ts?.turn) && ts.turn > 0 ? ts.turn : 0
    const backfillRunning = runningKinds.get(gameId) === 'backfill' || pendingBackfillStarts.has(gameId)
    const tidyRunning = runningKinds.get(gameId) === 'tidy' || pendingStarts.has(gameId)
    if (!gate.running) {
      return {
        gameId,
        running: false,
        gate,
        turn,
        textVersion: ts?.textVersion ?? null,
        generating: ts?.generating === true,
        settling: ts?.settling === true,
        busy: false,
        tidyRunning: false,
        backfillRunning: false,
        canEdit: false,
        schema: null,
        settings: null,
        progress: { lastTidy: null },
        snapshot: null,
        summaries: [],
        summaryCount: 0,
        backfillProgress: null,
      }
    }
    if (!ts) throw new Error('还没有打开可查看的对局')
    const meta = await store.readMeta(gameId)
    const snapshot = turn ? await store.readSnapshot(gameId, turn, meta.schema) : null
    const progress = meta.progress
    const summaries = turn ? normalizeSummaries(await store.readSummaries(gameId, turn)) : []
    const busy = ts?.busy === true || running.has(gameId) || pendingStarts.has(gameId)
      || pendingBackfillStarts.has(gameId) || pendingWriteCount(gameId) > 0
    return {
      gameId,
      running: true,
      gate,
      turn,
      textVersion: ts?.textVersion ?? null,
      generating: ts?.generating === true,
      settling: ts?.settling === true,
      busy,
      tidyRunning,
      backfillRunning,
      canEdit: turn >= 1 && ts?.generating !== true && ts?.settling !== true && ts?.busy !== true
        && !running.has(gameId) && !pendingStarts.has(gameId) && !pendingBackfillStarts.has(gameId)
        && pendingWriteCount(gameId) === 0,
      schema: meta.schema,
      settings: meta.settings,
      progress: {
        lastTidy: progress.lastTidy || null,
      },
      summaries,
      summaryCount: summaries.length,
      backfillProgress: backfillProgress.get(gameId) || null,
      snapshot: snapshot ? {
        recordTurn: snapshot.recordTurn,
        coversThrough: snapshot.coversThrough,
        updatedAt: snapshot.updatedAt,
        rows: snapshot.rows,
        rowCount: countRows(snapshot.rows, meta.schema),
        summaryCount: summaries.length,
      } : null,
    }
  }

  async function renderTurnText(gameId, turn) {
    try {
      const gate = await readGate()
      if (!gate.running) return ''
      const meta = await store.readMeta(gameId)
      const snapshot = await store.readSnapshot(gameId, turn, meta.schema)
      const summaries = normalizeSummaries(await store.readSummaries(gameId, turn))
      const parts = []
      if (snapshot) {
        const stateText = renderStateText(snapshot, meta.schema, meta.settings.stateBudget).text
        if (stateText) parts.push(stateText)
      }
      const summaryText = renderSummaryText(summaries)
      if (summaryText) parts.push(summaryText)
      return parts.join('\n\n')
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

  async function collectAllTurns(gameId, head) {
    const out = []
    const seen = new Set()
    let cursor = 1
    while (cursor <= head) {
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
          if (!seen.has(t)) { seen.add(t); out.push(item) }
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
    const gate = await readGate({ report: true })
    if (!gate.running) throw tidyError('precondition', gate.message)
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
    const windowTurns = [...new Set(window.map(item => Number(item.turn)))].sort((a, b) => a - b)
    const windowVersions = new Map()
    for (const round of windowTurns) {
      const view = await tavern.getTurn({ gameId, turn: round }).catch(() => null)
      if (!view || typeof view.textVersion !== 'string') {
        throw tidyError('precondition', '要整理的轮次读不到，这次没有写入')
      }
      windowVersions.set(round, view.textVersion)
    }
    const vTo = windowVersions.get(to)
    const baseRows = snapshotBase ? snapshotBase.rows : projectRows({}, schema)
    const existingSummaries = normalizeSummaries(await store.readSummaries(gameId, head))
    const existingSummaryRounds = new Set(existingSummaries.map(entry => entry.round))
    const needSummaryRounds = windowTurns.filter(round => !existingSummaryRounds.has(round))
    const baselineKey = snapshotBase ? `${snapshotBase.recordTurn}:${snapshotBase.hash}` : 'none'
    const started = Date.now()
    let prompt = buildTidyPrompt({
      schema, rows: baseRows, window, coversThrough: since, from, to, needSummaryRounds,
    })
    let lastFailure = null
    let chosen = null
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (attempt > 1) {
        if (signal?.aborted) throw tidyError('infrastructure', '整理已取消或超时，这次没有写入')
        await assertRetryStillValid(gameId, schema, head, baselineKey, to, vTo)
        const gateAfterRetry = await readGate()
        if (!gateAfterRetry.running) throw tidyError('precondition', gateAfterRetry.message)
        prompt = buildTidyPrompt({
          schema, rows: baseRows, window, coversThrough: since, from, to,
          needSummaryRounds,
          retry: { responseJson: lastFailure?.responseJson, error: lastFailure?.message },
        })
      }
      info.attempts = attempt
      let raw = null
      try {
        raw = await askState(gameId, prompt, signal)
      } catch (error) {
        if (attempt === 1 && error?.tidyCategory === 'model') {
          lastFailure = { responseJson: null, message: toMessage(error) }
          continue
        }
        throw error
      }
      try {
        const applied = applyOps(baseRows, schema, raw.ops, { makeId: (tableId, list) => makeRowId(list) })
        const summaries = validateSummarySet(raw.summaries, needSummaryRounds)
        const snapshot = makeSnapshot({
          coversThrough: to, rows: applied.rows, updatedAt: nowIso(), schema,
          summaryCount: existingSummaries.length + summaries.length,
        })
        const bytes = assertSnapshotSize(snapshot)
        chosen = { ops: raw.ops, applied, snapshot, bytes, summaries }
        break
      } catch (error) {
        if (attempt === 1) {
          lastFailure = {
            responseJson: safeJson({ ops: raw?.ops, summaries: raw?.summaries }),
            message: toMessage(error),
          }
          continue
        }
        throw tidyError('model', toMessage(error))
      }
    }
    if (!chosen) throw tidyError('model', '模型交回的状态更新没有通过校验')
    const { ops, applied, snapshot, bytes, summaries } = chosen
    // 之前若有比 to 更晚的快照（例如玩家在更晚的轮次改过状态），新快照要落在更晚那份上，
    // 否则读最新快照时还会被旧的那份挡住；coversThrough 仍记真正整理到的 to。
    const saveTurn = snapshotBase ? Math.max(to, snapshotBase.recordTurn) : to
    const saveVersion = snapshotBase && snapshotBase.recordTurn > to ? snapshotBase.textVersion : vTo
    let summariesWritten = 0
    await withWrite(gameId, async () => {
      const latest = await store.readSnapshot(gameId, head, schema)
      const latestKey = latest ? `${latest.recordTurn}:${latest.hash}` : 'none'
      if (latestKey !== baselineKey) throw tidyError('precondition', '状态在整理期间被改动，这次整理没有写入')
      try {
        for (const summary of summaries) {
          const gateBeforeWrite = await readGate()
          if (!gateBeforeWrite.running) throw tidyError('precondition', gateBeforeWrite.message)
          const existingAtRound = await store.readExactRecord(gameId, summary.round)
          if (existingAtRound?.data?.summary && typeof existingAtRound.data.summary === 'object') continue
          await store.writeSummary(gameId, summary.round, windowVersions.get(summary.round), {
            round: summary.round,
            overview: summary.overview,
            text: summary.text,
            edited: false,
            updatedAt: nowIso(),
          })
          summariesWritten++
        }
        const gateBeforeSnapshot = await readGate()
        if (!gateBeforeSnapshot.running) throw tidyError('precondition', gateBeforeSnapshot.message)
        snapshot.summaryCount = normalizeSummaries(await store.readSummaries(gameId, head)).length
        assertSnapshotSize(snapshot)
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
      summaries: { added: summariesWritten, total: snapshot.summaryCount },
      recordTurn: saveTurn,
      bytes,
      ms: Date.now() - started,
      trigger,
    }
  }

  async function attemptTidy(gameId, { trigger, head, signal }) {
    if (running.has(gameId)) {
      if (trigger === 'auto') return { ok: false, skipped: true, reason: 'busy' }
      throw new Error('这一局正在整理或补齐纪要，请稍后再试')
    }
    running.add(gameId)
    runningKinds.set(gameId, 'tidy')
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
      runningKinds.delete(gameId)
      await publish(gameId, failed ? 'tidy-error' : (result && result.skipped ? 'tidy-skip' : 'tidy-end'))
    }
  }

  async function autoTidy(gameId, { head, signal } = {}) {
    try {
      requireGameId(gameId)
      const gate = await readGate({ report: true })
      if (!gate.running) return { ok: false, skipped: true, reason: 'gate', gate }
      if (running.has(gameId) || pendingStarts.has(gameId) || pendingBackfillStarts.has(gameId) || pendingWriteCount(gameId) > 0) {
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
    await requireGate()
    pendingStarts.delete(gameId)
    if (running.has(gameId) || pendingBackfillStarts.has(gameId)) throw new Error('这一局正在整理或补齐纪要，请稍后再试')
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
    await requireGate()
    if (running.has(gameId) || pendingStarts.has(gameId) || pendingBackfillStarts.has(gameId)) {
      throw new Error('这一局正在整理或补齐纪要，请稍后再试')
    }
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

  async function assertSummaryEditable(gameId, ts, action = '改纪要') {
    if (ts.generating === true || ts.settling === true || ts.busy === true) {
      throw new Error('这一轮还在生成或结算，请等它写完再改')
    }
    if (running.has(gameId) || pendingStarts.has(gameId) || pendingBackfillStarts.has(gameId)) {
      throw new Error(`这一局正在整理或补齐纪要，请稍后再${action}`)
    }
  }

  async function syncSummaryCountLocked(gameId, head, meta) {
    const summaries = normalizeSummaries(await store.readSummaries(gameId, head))
    const latest = await store.readSnapshot(gameId, head, meta.schema)
    if (!latest || latest.summaryCount === summaries.length) return summaries.length
    await store.writeSnapshot(gameId, latest.recordTurn, latest.textVersion, {
      ...latest.snapshot, summaryCount: summaries.length,
    })
    return summaries.length
  }

  async function saveSummary(gameId, { round, overview, text, isNew = false } = {}) {
    requireGameId(gameId)
    await requireGate()
    const result = await withWrite(gameId, async () => {
      await requireGate()
      const ts = await currentTurnState(gameId)
      await assertSummaryEditable(gameId, ts, '改纪要')
      const roundNumber = Number(round)
      if (!Number.isInteger(roundNumber) || roundNumber < 1 || roundNumber > ts.turn) {
        throw new Error(`请填写当前对局第 1–${ts.turn} 轮里的轮次`)
      }
      const turnView = await tavern.getTurn({ gameId, turn: roundNumber }).catch(() => null)
      if (!turnView || typeof turnView.textVersion !== 'string') throw new Error('这一轮的正文读不到，不能写纪要')
      const existing = normalizeSummaries(await store.readSummaries(gameId, ts.turn))
        .find(entry => entry.round === roundNumber)
      if (isNew && existing) throw new Error(`第 ${roundNumber} 轮已经有纪要，不能重复新增`)
      if (!isNew && !existing) throw new Error(`第 ${roundNumber} 轮还没有纪要；请用新增纪要`)
      const clean = validateSummaryDraft({ overview, text }, { label: `第 ${roundNumber} 轮纪要` })
      const summary = { round: roundNumber, ...clean, edited: true, updatedAt: nowIso() }
      await store.writeSummary(gameId, roundNumber, turnView.textVersion, summary)
      const meta = await store.readMeta(gameId)
      const count = await syncSummaryCountLocked(gameId, ts.turn, meta)
      return { summary, count }
    })
    await publish(gameId, 'summary-edit')
    return { ok: true, ...result }
  }

  async function removeSummary(gameId, { round } = {}) {
    requireGameId(gameId)
    await requireGate()
    const result = await withWrite(gameId, async () => {
      await requireGate()
      const ts = await currentTurnState(gameId)
      await assertSummaryEditable(gameId, ts, '删纪要')
      const roundNumber = Number(round)
      if (!Number.isInteger(roundNumber) || roundNumber < 1 || roundNumber > ts.turn) {
        throw new Error('要删除的纪要轮次不存在')
      }
      const existing = normalizeSummaries(await store.readSummaries(gameId, ts.turn)).find(entry => entry.round === roundNumber)
      if (!existing) throw new Error('这一轮还没有纪要')
      const turnView = await tavern.getTurn({ gameId, turn: roundNumber }).catch(() => null)
      if (!turnView || typeof turnView.textVersion !== 'string') throw new Error('这一轮的正文读不到，不能删纪要')
      await store.removeSummary(gameId, roundNumber, turnView.textVersion)
      const meta = await store.readMeta(gameId)
      const count = await syncSummaryCountLocked(gameId, ts.turn, meta)
      return { round: roundNumber, count }
    })
    await publish(gameId, 'summary-remove')
    return { ok: true, ...result }
  }

  async function summaryBackfillInfo(gameId) {
    requireGameId(gameId)
    await requireGate()
    const ts = await currentTurnState(gameId)
    const turn = Number.isInteger(ts.turn) && ts.turn > 0 ? ts.turn : 0
    if (!turn) throw new Error('还没有可补齐的剧情')
    const existing = new Set(normalizeSummaries(await store.readSummaries(gameId, turn)).map(entry => entry.round))
    const turns = await collectAllTurns(gameId, turn)
    const rounds = turns.map(item => Number(item.turn)).filter(round => Number.isInteger(round) && !existing.has(round))
    return {
      totalTurns: turns.length,
      missing: rounds.length,
      rounds,
      batches: rounds.length ? Math.ceil(rounds.length / SUMMARY_BATCH) : 0,
      batchSize: SUMMARY_BATCH,
    }
  }

  async function requestSummaryBackfill(gameId) {
    requireGameId(gameId)
    await requireGate()
    if (running.has(gameId) || pendingStarts.has(gameId) || pendingBackfillStarts.has(gameId)) {
      throw new Error('这一局正在整理或补齐纪要，请稍后再试')
    }
    const ts = await currentTurnState(gameId)
    if (!Number.isInteger(ts.turn) || ts.turn < 1) throw new Error('先开始一局再补齐纪要')
    if (ts.generating === true || ts.settling === true || ts.busy === true) {
      throw new Error('这一轮还在生成或结算，请等它写完再补齐纪要')
    }
    if (typeof tavern.startTask !== 'function') throw new Error('当前酒馆不能从面板启动补齐纪要')
    pendingBackfillStarts.add(gameId)
    try {
      await tavern.startTask({ gameId, name: 'backfill-summaries' })
    } catch (error) {
      pendingBackfillStarts.delete(gameId)
      throw new Error(toMessage(error))
    }
    return { started: true }
  }

  async function runManualSummaryBackfill(gameId, { head, signal } = {}) {
    requireGameId(gameId)
    await requireGate()
    pendingBackfillStarts.delete(gameId)
    if (running.has(gameId)) throw new Error('这一局正在整理或补齐纪要，请稍后再试')
    let turn = Number.isInteger(head) && head >= 1 ? head : 0
    if (!turn) {
      const ts = await safeTurnState(gameId)
      turn = ts && Number.isInteger(ts.turn) ? ts.turn : 0
    }
    if (!turn) throw new Error('还没有可补齐的剧情')
    const ts = await currentTurnState(gameId)
    if (ts.generating === true || ts.settling === true || ts.busy === true) {
      throw new Error('这一轮还在生成或结算，请等它写完再补齐纪要')
    }
    running.add(gameId)
    runningKinds.set(gameId, 'backfill')
    let wrote = 0
    try {
      const meta = await store.readMeta(gameId)
      const existing = new Set(normalizeSummaries(await store.readSummaries(gameId, turn)).map(entry => entry.round))
      const turns = await collectAllTurns(gameId, turn)
      const missing = turns.filter(item => !existing.has(Number(item.turn)))
      const total = missing.length
      const batches = total ? Math.ceil(total / SUMMARY_BATCH) : 0
      backfillProgress.set(gameId, { done: 0, total, batches })
      await publish(gameId, 'backfill-start')
      if (!total) return { ok: true, skipped: true, reason: 'nothing', total: 0 }
      const snapshotForPrompt = await store.readSnapshot(gameId, turn, meta.schema)
      const coversThrough = snapshotForPrompt?.coversThrough ?? 0
      for (let offset = 0; offset < total; offset += SUMMARY_BATCH) {
        if (signal?.aborted) throw new Error('补齐纪要已取消')
        const gateNow = await readGate({ report: true })
        if (!gateNow.running) throw new Error(gateNow.message)
        const batch = missing.slice(offset, offset + SUMMARY_BATCH)
        const rounds = batch.map(item => Number(item.turn)).sort((a, b) => a - b)
        const from = rounds[0]
        const to = rounds[rounds.length - 1]
        const versions = new Map()
        for (const round of rounds) {
          const view = await tavern.getTurn({ gameId, turn: round }).catch(() => null)
          if (!view || typeof view.textVersion !== 'string') throw new Error('这一轮的正文读不到，不能补纪要')
          versions.set(round, view.textVersion)
        }
        const prompt = buildSummaryBackfillPrompt({ window: batch, coversThrough, from, to })
        const raw = await askState(gameId, prompt, signal)
        const summaries = validateSummarySet(raw.summaries, rounds, { label: '补齐纪要' })
        await withWrite(gameId, async () => {
          for (const summary of summaries) {
            const gateBeforeWrite = await readGate()
            if (!gateBeforeWrite.running) throw new Error(gateBeforeWrite.message)
            const existingAtRound = await store.readExactRecord(gameId, summary.round)
            if (existingAtRound?.data?.summary && typeof existingAtRound.data.summary === 'object') continue
            await store.writeSummary(gameId, summary.round, versions.get(summary.round), {
              round: summary.round,
              overview: summary.overview,
              text: summary.text,
              edited: false,
              updatedAt: nowIso(),
            })
            wrote++
          }
        })
        backfillProgress.set(gameId, {
          done: Math.min(total, offset + batch.length),
          total,
          batches,
        })
        await publish(gameId, 'backfill')
      }
      try {
        await withWrite(gameId, async () => {
          await syncSummaryCountLocked(gameId, turn, await store.readMeta(gameId))
        })
      } catch (error) {
        logWarn('更新纪要计数失败', toMessage(error))
      }
      return { ok: true, total, added: wrote, batches }
    } catch (error) {
      if (wrote) {
        try {
          await withWrite(gameId, async () => {
            await syncSummaryCountLocked(gameId, turn, await store.readMeta(gameId))
          })
        } catch { /* 计数同步不影响已写出的纪要 */ }
      }
      throw error
    } finally {
      running.delete(gameId)
      runningKinds.delete(gameId)
      pendingBackfillStarts.delete(gameId)
      backfillProgress.delete(gameId)
      await publish(gameId, 'backfill-end')
    }
  }

  async function mutateRow(gameId, tableId, id, mutate, action = '改状态') {
    requireGameId(gameId)
    await requireGate()
    const result = await withWrite(gameId, async () => {
      await requireGate()
      let ts
      try { ts = await tavern.getTurnState({ gameId }) } catch { throw new Error('还没有打开可查看的对局') }
      if (!ts || !Number.isInteger(ts.turn) || ts.turn < 1) throw new Error('先开始一局再来改状态')
      if (ts.generating === true || ts.settling === true || ts.busy === true) throw new Error('这一轮还在生成或结算，请等它写完再改')
      if (running.has(gameId) || pendingStarts.has(gameId) || pendingBackfillStarts.has(gameId)) {
        throw new Error('这一局正在整理或补齐纪要，请稍后再改')
      }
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
      const snapshot = makeSnapshot({
        coversThrough: base.coversThrough, rows, updatedAt: nowIso(), schema, summaryCount: base.summaryCount,
      })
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
          summaryCount: snapshot.summaryCount,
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
    await requireGate()
    const result = await withWrite(gameId, async () => {
      await requireGate()
      const ts = await safeTurnState(gameId)
      if (ts && (ts.generating === true || ts.settling === true || ts.busy === true)) {
        throw new Error('这一轮还在生成或结算，请等它写完再改状态表')
      }
      if (running.has(gameId)) throw new Error('这一局正在整理或补齐纪要，请稍后再改状态表')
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
    await requireGate()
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
    pendingBackfillStarts.clear()
    backfillProgress.clear()
  }

  return {
    listView,
    renderTurnText,
    autoTidy,
    runManualTidy,
    requestTidy,
    reportGateAtLoad,
    saveSummary,
    removeSummary,
    summaryBackfillInfo,
    requestSummaryBackfill,
    runManualSummaryBackfill,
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
    _internal: { store, collectWindow, collectAllTurns, pendingWriteCount },
  }
}
