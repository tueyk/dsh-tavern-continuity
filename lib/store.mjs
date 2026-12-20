// dsh-tavern-continuity：整局数据（结构、设置、进度）和按轮状态快照的存取。
import { createHash } from 'node:crypto'
import {
  SNAPSHOT_VERSION, defaultSchema, normalizeSchemaStored, normalizeSettings, normalizeProgress, projectRows,
} from './model.mjs'

export function snapshotHash(snapshot) {
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex')
}

export function normalizeMeta(raw) {
  const value = raw && typeof raw === 'object' ? raw : {}
  return {
    v: 1,
    schema: value.schema === undefined ? defaultSchema() : normalizeSchemaStored(value.schema),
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

  async function readSnapshot(gameId, turn, schema) {
    const at = Number.isInteger(Number(turn)) && Number(turn) >= 1 ? Math.trunc(Number(turn)) : 1
    const record = await tavern.readTurnData({ gameId, turn: at }).catch(() => null)
    if (!record || typeof record !== 'object' || !record.data || record.data.v !== SNAPSHOT_VERSION) return null
    const raw = record.data
    const rows = projectRows(raw.rows, schema)
    const fallbackCover = Number.isInteger(record.turn) ? record.turn : 0
    const coversThrough = Number.isInteger(raw.coversThrough) && raw.coversThrough >= 0 ? raw.coversThrough : fallbackCover
    const updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : null
    const snapshot = { v: SNAPSHOT_VERSION, coversThrough, updatedAt, rows }
    return {
      recordTurn: record.turn,
      textVersion: record.textVersion,
      coversThrough,
      updatedAt,
      rows,
      snapshot,
      hash: snapshotHash(snapshot),
    }
  }

  async function writeSnapshot(gameId, turn, textVersion, snapshot) {
    const args = { gameId, turn, data: snapshot }
    if (typeof textVersion === 'string' && textVersion) args.textVersion = textVersion
    return await tavern.saveTurnData(args)
  }

  return { readMeta, updateMeta, readSnapshot, writeSnapshot, now }
}
