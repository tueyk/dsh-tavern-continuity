// dsh-tavern-continuity（场记）宿主侧入口。
// 只用 DSH Tavern 的公开插件接口（ctx.tavern），不改宿主、不读宿主文件。
import { createMemoryService } from './lib/service.mjs'
import { PLUGIN } from './lib/model.mjs'
import { STATEKEEPER_SYSTEM } from './lib/prompts.mjs'

export const name = PLUGIN
export const inject = ['tavern']

const HANDLER_PREFIX = `${PLUGIN}/`

function warn(...args) {
  try { console.warn('[dsh-tavern-continuity]', ...args) } catch { /* ignore */ }
}

export function apply(ctx) {
  const tavern = ctx?.tavern
  if (!tavern || typeof tavern !== 'object' || Number(tavern.apiVersion) < 2) return
  const essentials = [
    'readGameData', 'saveGameData', 'readTurnData', 'saveTurnData',
    'getTurn', 'getHistory', 'getTurnState', 'handle',
  ]
  if (!essentials.every(method => typeof tavern[method] === 'function')) return

  const service = createMemoryService(tavern)
  service.reportGateAtLoad?.().catch(error => warn('读取压缩模式失败:', error?.message || error))

  // 常驻成员「场记员」：固定系统提示词与一个 state_submit 工具；缺 member 时退回一次性 runTask 带工具。
  let memberReady = false
  if (typeof tavern.member === 'function') {
    try {
      tavern.member({
        name: 'statekeeper',
        title: '场记员',
        system: STATEKEEPER_SYSTEM,
        tools: [service.createSubmitTool()],
      })
      service.setMemberName('statekeeper')
      memberReady = true
    } catch (error) {
      warn('注册场记员失败，整理改用一次性后台任务:', error?.message || error)
    }
  }

  const registerHandle = (path, fn) => {
    try {
      tavern.handle(HANDLER_PREFIX + path, fn)
    } catch (error) {
      warn('注册处理函数失败:', path, error?.message || error)
    }
  }

  registerHandle('list', async args => {
    return await service.listView(args?.gameId)
  })
  registerHandle('update', async args => {
    return await service.updateRow(args?.gameId, args || {})
  })
  registerHandle('set-pin', async args => {
    return await service.setPinned(args?.gameId, args || {})
  })
  registerHandle('unpin-edit', async args => {
    return await service.clearEdited(args?.gameId, args || {})
  })
  registerHandle('remove', async args => {
    return await service.removeRow(args?.gameId, args || {})
  })
  registerHandle('schema', async args => {
    return await service.saveSchema(args?.gameId, args?.schema)
  })
  registerHandle('settings', async args => {
    return await service.saveSettings(args?.gameId, args?.patch)
  })
  registerHandle('tidy', async args => {
    return await service.requestTidy(args?.gameId)
  })
  registerHandle('summary-save', async args => {
    return await service.saveSummary(args?.gameId, args || {})
  })
  registerHandle('summary-remove', async args => {
    return await service.removeSummary(args?.gameId, args || {})
  })
  registerHandle('summary-backfill-info', async args => {
    return await service.summaryBackfillInfo(args?.gameId)
  })
  registerHandle('summary-backfill', async args => {
    return await service.requestSummaryBackfill(args?.gameId)
  })

  // 每轮正文请求：按当前结构全量渲染状态，受预算限制；出错时不注入，正文照常。
  if (typeof tavern.turnSection === 'function') {
    try {
      tavern.turnSection({
        name: 'state',
        text: async ({ gameId, turn }) => await service.renderTurnText(gameId, turn),
      })
    } catch (error) {
      warn('注册状态注入失败:', error?.message || error)
    }
  }

  // 自动整理：每轮结算后检查间隔；不满足条件直接返回，不调模型。
  if (typeof tavern.settlementTask === 'function') {
    try {
      tavern.settlementTask({
        name: 'auto-tidy',
        title: '整理状态',
        phase: 'after',
        ...(memberReady ? { member: 'statekeeper' } : {}),
        async run({ gameId, turn, signal }) {
          try {
            await service.autoTidy(gameId, { head: turn, signal })
          } catch (error) {
            warn('自动整理任务异常:', error?.message || error)
          }
        },
      })
    } catch (error) {
      warn('注册自动整理任务失败:', error?.message || error)
    }
  }

  // 手动整理：面板按钮和宿主「插件任务」入口都走这里。
  if (typeof tavern.manualTask === 'function') {
    try {
      tavern.manualTask({
        name: 'tidy-now',
        title: '立即整理状态',
        description: '把上次整理之后的新剧情里发生的变化收进状态表，并补本窗纪要',
        ...(memberReady ? { member: 'statekeeper' } : {}),
        async run({ gameId, turn, signal }) {
          await service.runManualTidy(gameId, { head: turn, signal })
        },
      })
    } catch (error) {
      warn('注册手动整理任务失败:', error?.message || error)
    }
  }

  // 手动补齐纪要：只在面板确认后由玩家触发，补当前剧情线缺少的轮次。
  if (typeof tavern.manualTask === 'function') {
    try {
      tavern.manualTask({
        name: 'backfill-summaries',
        title: '补齐纪要',
        description: '补齐当前剧情线上还没有场记纪要的轮次',
        ...(memberReady ? { member: 'statekeeper' } : {}),
        async run({ gameId, turn, signal }) {
          try {
            await service.runManualSummaryBackfill(gameId, { head: turn, signal })
          } catch (error) {
            warn('补齐纪要任务异常:', error?.message || error)
            throw error
          }
        },
      })
    } catch (error) {
      warn('注册补齐纪要任务失败:', error?.message || error)
    }
  }

  if (typeof ctx.effect === 'function') {
    try {
      ctx.effect(() => async () => {
        service.dispose()
      }, 'dsh-tavern-continuity: stop started work')
    } catch { /* ignore */ }
  }
}
