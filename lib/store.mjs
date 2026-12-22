// dsh-tavern-continuity：整局数据（结构、设置、进度）和按轮状态快照的存取。
import { createHash } from 'node:crypto'
import {
  SNAPSHOT_VERSION, SCHEMA_DEFAULTS_VERSION, defaultSchema, fillBuiltinPromptDefaults, normalizeSchemaStored, normalizeSettings, normalizeProgress, projectRows,
} from './model.mjs'

export function snapshotHash(snapshot) {
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex')
}

export function normalizeMeta(raw) {
  const value = raw && typeof raw === 'object' ? raw : {}
  const hasStoredSchema = value.schema !== undefined
  const schema = hasStoredSchema ? normalizeSchemaStored(value.schema) : defaultSchema()
  const previousDefaultsVersion = Number.isInteger(value.schemaDefaultsVersion)
    ? value.schemaDefaultsVersion : 0
  const migratedSchema = hasStoredSchema && previousDefaultsVersion < SCHEMA_DEFAULTS_VERSION
    ? fillBuiltinPromptDefaults(schema, { onlyEmpty: true })
    : schema
  return {
    v: 1,
    schema: migratedSchema,
    schemaDefaultsVersion: SCHEMA_DEFAULTS_VERSION,
    settings: normalizeSettings(value.settings),
    progress: normalizeProgress(value.progress),
  }
}

export function createStore(tavern, { now = () => new Date() } = {}) {
  let metaQueue = Promise.resolve()

  async function readMeta(gameId) {
    const raw = await tavern.readGameData({ gameId }).catch(() => null)
    return normalizeMeta(raw)
  }

  function updateMeta(gameId, mutate) {
    const run = metaQueue.then(async () => {
      const meta = await readMeta(gameId)
      const next = await mutate(meta)
      const clean = normalizeMeta(next)
      await tavern.saveGameData({ gameId, data: clean })
      return clean
    })
    metaQueue = run.catch(() => {})
    return run
  }

  const clampTurn = turn => (Number.isInteger(Number(turn)) && Number(turn) >= 1 ? Math.trunc(Number(turn)) : 1)
  const isSnapshotData = data => Boolean(
    data && typeof data === 'object' && data.v === SNAPSHOT_VERSION
    && data.rows && typeof data.rows === 'object' && !Array.isArray(data.rows)
    && Number.isInteger(data.coversThrough) && data.coversThrough >= 0,
  )

  /** 列出当前剧情线上到 turn 为止的本插件按轮记录（含状态快照和纪要）。 */
  async function listRecords(gameId, turn) {
    const requested = Number.isInteger(Number(turn)) && Number(turn) >= 0 ? Math.trunc(Number(turn)) : 0
    if (requested <= 0) return []
    let anchorTurn = null
    let anchorVersion = null
    try {
      const anchor = await tavern.getTurnState({ gameId })
      if (Number.isInteger(anchor?.turn) && anchor.turn >= 0) {
        anchorTurn = anchor.turn
        anchorVersion = anchorTurn === 0 ? null : anchor?.textVersion
      }
    } catch { /* 没有活动对局时退回旧读取路径 */ }
    const ceiling = anchorTurn === null ? requested : Math.min(requested, anchorTurn)
    if (ceiling <= 0) return []
    const records = []
    if (typeof tavern.listTurnData === 'function' && anchorTurn !== null && (anchorTurn === 0 ? anchorVersion === null : typeof anchorVersion === 'string' && anchorVersion)) {
      let cursor
      for (let page = 0; page < 100; page++) {
        // listTurnData 的 turn/textVersion 是当前剧情线的锚点，必须与 getTurnState 一致；
        // 要读的截止轮次放在 to 里。
        const args = {
          gameId, turn: anchorTurn, textVersion: anchorTurn === 0 ? null : anchorVersion,
          from: 1, to: ceiling, limit: 50,
        }
        if (cursor) args.cursor = cursor
        const result = await tavern.listTurnData(args)
        const list = Array.isArray(result?.records) ? result.records : []
        for (const record of list) {
          const t = Number(record?.turn)
          if (!Number.isInteger(t) || t < 1 || t > ceiling || !record.data) continue
          records.push({ turn: t, textVersion: record.textVersion ?? null, data: record.data })
        }
        cursor = result?.nextCursor
        if (!cursor) break
      }
    } else {
      // 旧宿主回退：用 readTurnData 逐条往前找，直到没有更早的记录。
      let atTurn = ceiling
      for (let step = 0; step < 2100 && atTurn >= 1; step++) {
        const record = await tavern.readTurnData({ gameId, turn: atTurn }).catch(() => null)
        if (!record || !record.data) break
        const t = Number(record.turn)
        if (!Number.isInteger(t) || t < 1 || t > ceiling) break
        records.push({ turn: t, textVersion: record.textVersion ?? null, data: record.data })
        atTurn = t - 1
      }
    }
    const byTurn = new Map()
    for (const record of records) byTurn.set(record.turn, record)
    return [...byTurn.values()].sort((a, b) => a.turn - b.turn)
  }

  async function readExactRecord(gameId, turn) {
    const at = clampTurn(turn)
    const record = await tavern.readTurnData({ gameId, turn: at }).catch(() => null)
    if (!record || !record.data || Number(record.turn) !== at) return null
    return { turn: at, textVersion: record.textVersion ?? null, data: record.data }
  }

  async function readSnapshot(gameId, turn, schema) {
    const records = await listRecords(gameId, turn)
    let latest = null
    for (const record of records) {
      if (!isSnapshotData(record.data)) continue
      if (!latest || record.turn > latest.turn) latest = record
    }
    if (!latest) return null
    const raw = latest.data
    const rows = projectRows(raw.rows, schema)
    const fallbackCover = Number.isInteger(latest.turn) ? latest.turn : 0
    const coversThrough = Number.isInteger(raw.coversThrough) && raw.coversThrough >= 0 ? raw.coversThrough : fallbackCover
    const updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : null
    const summaryCount = Number.isInteger(raw.summaryCount) && raw.summaryCount >= 0 ? raw.summaryCount : 0
    const snapshot = { v: SNAPSHOT_VERSION, coversThrough, updatedAt, summaryCount, rows }
    return {
      recordTurn: latest.turn,
      textVersion: latest.textVersion,
      coversThrough,
      updatedAt,
      summaryCount,
      rows,
      summary: raw.summary && typeof raw.summary === 'object' ? raw.summary : null,
      snapshot,
      hash: snapshotHash(snapshot),
    }
  }

  /** 读取当前剧情线上到 turn 为止的全部场记纪要（按轮次升序，未做长度校验）。 */
  async function readSummaries(gameId, turn) {
    const records = await listRecords(gameId, turn)
    const out = []
    for (const record of records) {
      const summary = record.data?.summary
      if (!summary || typeof summary !== 'object' || Array.isArray(summary)) continue
      out.push({ ...summary, round: record.turn })
    }
    return out.sort((a, b) => a.round - b.round)
  }

  async function writeSnapshot(gameId, turn, textVersion, snapshot, { summary } = {}) {
    const at = clampTurn(turn)
    const data = { ...snapshot }
    if (summary !== undefined) data.summary = summary
    else {
      const existing = await readExactRecord(gameId, at)
      if (existing?.data?.summary && typeof existing.data.summary === 'object') data.summary = existing.data.summary
    }
    const args = { gameId, turn: at, data }
    if (typeof textVersion === 'string' && textVersion) args.textVersion = textVersion
    return await tavern.saveTurnData(args)
  }

  async function writeSummary(gameId, round, textVersion, summary) {
    const at = clampTurn(round)
    const existing = await readExactRecord(gameId, at)
    let data
    if (existing && isSnapshotData(existing.data)) data = { ...existing.data, summary }
    else data = { v: SNAPSHOT_VERSION, kind: 'summary', summary }
    const args = { gameId, turn: at, data }
    if (typeof textVersion === 'string' && textVersion) args.textVersion = textVersion
    return await tavern.saveTurnData(args)
  }

  async function removeSummary(gameId, round, textVersion) {
    const at = clampTurn(round)
    const existing = await readExactRecord(gameId, at)
    if (!existing || !existing.data?.summary) return false
    let data
    if (isSnapshotData(existing.data)) {
      const { summary: _removed, ...rest } = existing.data
      data = rest
    } else {
      data = null
    }
    const args = { gameId, turn: at, data }
    if (typeof textVersion === 'string' && textVersion) args.textVersion = textVersion
    await tavern.saveTurnData(args)
    return true
  }

  return {
    readMeta, updateMeta, readSnapshot, readSummaries, readExactRecord,
    writeSnapshot, writeSummary, removeSummary, listRecords, now,
  }
}
