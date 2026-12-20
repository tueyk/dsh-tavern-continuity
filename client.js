// dsh-tavern-continuity（场记）浏览器端面板。
// 所有数据读写都经宿主插件接口（callHost），出错只影响本插件区域，不影响正文。
window.__ModuleLoader__.load({
  id: 'dsh-tavern-continuity',
  factory: require => {
    const React = require('react')
    const { useState, useEffect, useCallback } = React
    const h = React.createElement

    const PLUGIN = 'dsh-tavern-continuity'
    const PANEL_ID = 'state'
    const STYLE_ID = 'dsh-tavern-continuity-styles'
    const BUILTIN_IDS = ['hero', 'characters', 'items', 'skills', 'quests']

    const CSS = `
.tm-panel, .tm-settings {
  --tm-accent: var(--dsh-tavern-accent, var(--dsw-alias-brand-primary, #3b6fd8));
  --tm-ink: var(--dsw-alias-label-primary, inherit);
  --tm-muted: var(--dsw-alias-label-secondary, color-mix(in srgb, currentColor 66%, transparent));
  --tm-bg: var(--dsw-alias-bg-base, transparent);
  --tm-surface: var(--dsw-alias-bg-layer-1, color-mix(in srgb, currentColor 4%, transparent));
  --tm-input: var(--dsw-specific-input-major, var(--dsw-alias-bg-base, color-mix(in srgb, currentColor 5%, transparent)));
  --tm-border: var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 18%, transparent));
  --tm-ok: var(--dsw-alias-state-success-primary, #248a68);
  --tm-err: var(--dsh-tavern-accent-error, var(--dsw-static-red-500, #c64545));
  --tm-warn: #c47f17;
  color: var(--tm-ink);
  box-sizing: border-box;
}
.tm-panel *, .tm-settings * { box-sizing: border-box; }
.tm-panel {
  display: flex; flex-direction: column; gap: 10px;
  height: 100%; min-height: 0; padding: 10px 10px 24px;
  overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain;
  font-size: 13px; line-height: 1.55;
}
.tm-card {
  display: flex; flex-direction: column; gap: 8px;
  padding: 10px 11px; border-radius: 10px;
  border: 1px solid var(--tm-border); background: var(--tm-surface);
}
.tm-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.tm-title { margin: 0; font-size: 14px; font-weight: 700; }
.tm-meta { font-size: 12px; color: var(--tm-muted); line-height: 1.6; }
.tm-hint { margin: 0; font-size: 11.5px; color: var(--tm-muted); line-height: 1.55; }
.tm-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.tm-btn {
  appearance: none; display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  min-height: 28px; padding: 4px 10px; border-radius: 7px;
  border: 1px solid var(--tm-border); background: var(--tm-input); color: var(--tm-ink);
  font: inherit; font-size: 12px; font-weight: 500; line-height: 1.3; cursor: pointer;
}
.tm-btn:hover:not(:disabled) { border-color: var(--tm-accent); }
.tm-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.tm-btn.tm-primary { color: var(--tm-accent); border-color: color-mix(in srgb, var(--tm-accent) 45%, transparent); background: color-mix(in srgb, var(--tm-accent) 12%, transparent); font-weight: 600; }
.tm-btn.tm-danger { color: var(--tm-err); border-color: color-mix(in srgb, var(--tm-err) 40%, transparent); }
.tm-btn.tm-sm { min-height: 24px; padding: 2px 7px; font-size: 11.5px; }
.tm-notice {
  display: flex; justify-content: space-between; gap: 8px; align-items: flex-start;
  padding: 7px 9px; border-radius: 8px; border: 1px solid var(--tm-border); background: var(--tm-surface);
  font-size: 12px; line-height: 1.5;
}
.tm-notice.tm-ok { color: var(--tm-ok); border-color: color-mix(in srgb, var(--tm-ok) 40%, transparent); }
.tm-notice.tm-error { color: var(--tm-err); border-color: color-mix(in srgb, var(--tm-err) 40%, transparent); }
.tm-notice button { border: 0; background: transparent; color: inherit; cursor: pointer; font-size: 15px; line-height: 1; padding: 0 2px; }
.tm-section { display: flex; flex-direction: column; gap: 6px; }
.tm-section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 2px 2px 0; }
.tm-section-title { margin: 0; font-size: 13px; font-weight: 700; }
.tm-count { font-size: 11.5px; color: var(--tm-muted); }
.tm-empty { padding: 8px 9px; border: 1px dashed var(--tm-border); border-radius: 8px; color: var(--tm-muted); font-size: 12px; }
.tm-rows { display: flex; flex-direction: column; gap: 6px; }
.tm-row { padding: 8px 9px; border: 1px solid var(--tm-border); border-radius: 8px; background: var(--tm-surface); display: flex; flex-direction: column; gap: 5px; }
.tm-row-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.tm-row-id { font-size: 10.5px; color: var(--tm-muted); font-family: ui-monospace, monospace; }
.tm-flags { display: inline-flex; gap: 4px; flex-wrap: wrap; }
.tm-flag { display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 999px; font-size: 10.5px; border: 1px solid var(--tm-border); color: var(--tm-muted); }
.tm-flag-pin { color: var(--tm-accent); border-color: color-mix(in srgb, var(--tm-accent) 45%, transparent); }
.tm-flag-edit { color: var(--tm-warn); border-color: color-mix(in srgb, var(--tm-warn) 45%, transparent); }
.tm-fields { display: flex; flex-wrap: wrap; gap: 3px 10px; font-size: 12.5px; }
.tm-field-text { word-break: break-word; }
.tm-label-inline { color: var(--tm-muted); }
.tm-edit { display: flex; flex-direction: column; gap: 6px; }
.tm-field { display: flex; flex-direction: column; gap: 2px; }
.tm-label { font-size: 11.5px; color: var(--tm-muted); }
.tm-input {
  width: 100%; min-width: 0; border-radius: 7px; border: 1px solid var(--tm-border);
  background: var(--tm-input); color: var(--tm-ink); font: inherit; font-size: 12.5px; line-height: 1.45;
  padding: 5px 8px; resize: vertical;
}
.tm-input:focus { outline: none; border-color: var(--tm-accent); }
.tm-input.tm-short { width: 130px; }
.tm-grid { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: flex-end; }
.tm-grid > label { display: flex; flex-direction: column; gap: 2px; font-size: 11.5px; color: var(--tm-muted); }
.tm-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; }
.tm-settings { display: flex; flex-direction: column; gap: 10px; padding: 10px; border: 1px solid var(--tm-border); border-radius: 10px; background: var(--tm-surface); }
.tm-settings h4 { margin: 0; font-size: 12.5px; font-weight: 700; }
.tm-settings .tm-table-def { display: flex; flex-direction: column; gap: 6px; padding: 8px; border: 1px solid var(--tm-border); border-radius: 8px; }
.tm-settings .tm-col-row { display: flex; align-items: flex-end; gap: 6px; flex-wrap: wrap; }
.tm-settings .tm-col-row .tm-field { flex: 1 1 120px; }
`

    function ensureStyles() {
      try {
        if (typeof document === 'undefined') return
        if (document.getElementById(STYLE_ID)) return
        const style = document.createElement('style')
        style.id = STYLE_ID
        style.textContent = CSS
        document.head.appendChild(style)
      } catch { /* ignore */ }
    }

    const clone = value => JSON.parse(JSON.stringify(value))
    const call = (ui, path, args) => ui.callHost(`${PLUGIN}/${path}`, args)
    const messageOf = error => String(error?.message || error || '操作失败')
    const randomPart = () => Math.random().toString(36).slice(2, 8)

    function formatClock(value) {
      if (!value) return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return ''
      return date.toLocaleString()
    }

    function cleanSchemaDraft(draft) {
      return {
        tables: (draft?.tables || []).map(table => ({
          id: String(table.id || '').trim(),
          title: String(table.title || '').trim(),
          single: Boolean(table.single),
          columns: (table.columns || []).map(column => ({
            key: String(column.key || '').trim(),
            label: String(column.label || '').trim(),
          })),
        })),
      }
    }

    function SettingsPanel({ ui, gameId, data, onChanged, onNotice }) {
      const [settings, setSettings] = useState(() => ({ ...(data.settings || {}) }))
      const [schema, setSchema] = useState(() => clone(data.schema || { tables: [] }))
      const [busy, setBusy] = useState('')
      const schemaSig = JSON.stringify(data.schema || null)
      const settingsSig = JSON.stringify(data.settings || null)

      useEffect(() => { setSettings({ ...(data.settings || {}) }) }, [settingsSig])
      useEffect(() => { setSchema(clone(data.schema || { tables: [] })) }, [schemaSig])

      const notice = (type, text) => onNotice?.({ type, text })

      const saveSettings = async () => {
        if (busy) return
        setBusy('settings')
        onNotice?.(null)
        try {
          await call(ui, 'settings', {
            gameId,
            patch: {
              autoTidy: Boolean(settings.autoTidy),
              tidyEvery: Number(settings.tidyEvery),
              stateBudget: Number(settings.stateBudget),
            },
          })
          notice('ok', '设置已保存。')
          await onChanged?.()
        } catch (error) {
          notice('error', messageOf(error))
        } finally { setBusy('') }
      }

      const saveSchema = async () => {
        if (busy) return
        setBusy('schema')
        onNotice?.(null)
        try {
          await call(ui, 'schema', { gameId, schema: cleanSchemaDraft(schema) })
          notice('ok', '状态表结构已保存。')
          await onChanged?.()
        } catch (error) {
          notice('error', messageOf(error))
        } finally { setBusy('') }
      }

      const patchTable = (index, patch) => {
        setSchema(prev => {
          const next = clone(prev)
          next.tables[index] = { ...next.tables[index], ...patch }
          return next
        })
      }
      const patchColumn = (tableIndex, columnIndex, patch) => {
        setSchema(prev => {
          const next = clone(prev)
          const table = next.tables[tableIndex]
          table.columns[columnIndex] = { ...table.columns[columnIndex], ...patch }
          return next
        })
      }
      const addColumn = tableIndex => {
        setSchema(prev => {
          const next = clone(prev)
          const table = next.tables[tableIndex]
          if (table.columns.length >= 20) return prev
          table.columns.push({ key: `col_${randomPart()}`, label: '新列', isNew: true })
          return next
        })
      }
      const removeColumn = (tableIndex, columnIndex) => {
        setSchema(prev => {
          const next = clone(prev)
          const table = next.tables[tableIndex]
          if (table.columns.length <= 1) return prev
          table.columns.splice(columnIndex, 1)
          return next
        })
      }
      const addTable = () => {
        setSchema(prev => {
          const next = clone(prev)
          if (next.tables.length >= 20) return prev
          next.tables.push({
            id: `t_${randomPart()}`,
            title: '自定义表',
            single: false,
            columns: [
              { key: 'name', label: '名称', isNew: true },
              { key: 'note', label: '备注', isNew: true },
            ],
            isNew: true,
          })
          return next
        })
      }
      const removeTable = tableIndex => {
        setSchema(prev => {
          const next = clone(prev)
          const table = next.tables[tableIndex]
          if (!table || BUILTIN_IDS.includes(table.id)) return prev
          next.tables.splice(tableIndex, 1)
          return next
        })
      }

      return h('div', { className: 'tm-settings' },
        h('h4', null, '整理设置'),
        h('label', { className: 'tm-check' },
          h('input', {
            type: 'checkbox', checked: Boolean(settings.autoTidy), disabled: !!busy,
            onChange: event => setSettings(prev => ({ ...prev, autoTidy: event.target.checked })),
          }),
          '自动整理'),
        h('p', { className: 'tm-hint' }, '开启后每过设定轮数，用一次后台模型整理状态；关闭后只有点“立即整理状态”才会整理。'),
        h('div', { className: 'tm-grid' },
          h('label', null, '每几轮整理一次（4–30）',
            h('input', {
              className: 'tm-input tm-short', type: 'number', min: 4, max: 30, value: settings.tidyEvery ?? 8,
              onChange: event => setSettings(prev => ({ ...prev, tidyEvery: event.target.value })),
            })),
          h('label', null, '每轮最多显示多少字状态（200–4000）',
            h('input', {
              className: 'tm-input tm-short', type: 'number', min: 200, max: 4000, step: 100, value: settings.stateBudget ?? 1200,
              onChange: event => setSettings(prev => ({ ...prev, stateBudget: event.target.value })),
            }))),
        h('div', { className: 'tm-actions' },
          h('button', { type: 'button', className: 'tm-btn tm-primary tm-sm', disabled: !!busy, onClick: saveSettings },
            busy === 'settings' ? '保存中…' : '保存设置')),

        h('h4', null, '状态表结构'),
        h('p', { className: 'tm-hint' }, '可改表名、增删列；新建的自定义表可改 id 与单条/多条，保存后固定。删除列或表会在下次保存状态时从快照里去掉，旧快照不改。'),
        schema.tables.map((table, tableIndex) => {
          const builtin = BUILTIN_IDS.includes(table.id)
          return h('div', { className: 'tm-table-def', key: `${tableIndex}:${table.id}` },
            h('div', { className: 'tm-col-row' },
              h('label', { className: 'tm-field', style: { flex: '1 1 120px' } }, '表 id',
                h('input', {
                  className: 'tm-input', value: table.id || '', readOnly: !table.isNew, disabled: !table.isNew || !!busy,
                  onChange: event => patchTable(tableIndex, { id: event.target.value }),
                })),
              h('label', { className: 'tm-field', style: { flex: '2 1 160px' } }, '表名',
                h('input', {
                  className: 'tm-input', value: table.title || '', disabled: !!busy,
                  onChange: event => patchTable(tableIndex, { title: event.target.value }),
                })),
              h('label', { className: 'tm-check' },
                h('input', {
                  type: 'checkbox', checked: Boolean(table.single), disabled: (!table.isNew) || !!busy,
                  onChange: event => patchTable(tableIndex, { single: event.target.checked }),
                }), '单条'),
              !builtin
                ? h('button', { type: 'button', className: 'tm-btn tm-danger tm-sm', disabled: !!busy, onClick: () => removeTable(tableIndex) }, '删除表')
                : null),
            (table.columns || []).map((column, columnIndex) => h('div', { className: 'tm-col-row', key: `${columnIndex}:${column.key}` },
              h('label', { className: 'tm-field', style: { flex: '1 1 120px' } }, '列 key',
                h('input', {
                  className: 'tm-input', value: column.key || '', readOnly: !column.isNew, disabled: !column.isNew || !!busy,
                  onChange: event => patchColumn(tableIndex, columnIndex, { key: event.target.value }),
                })),
              h('label', { className: 'tm-field', style: { flex: '2 1 160px' } }, '列名',
                h('input', {
                  className: 'tm-input', value: column.label || '', disabled: !!busy,
                  onChange: event => patchColumn(tableIndex, columnIndex, { label: event.target.value }),
                })),
              h('button', {
                type: 'button', className: 'tm-btn tm-sm', disabled: !!busy || (table.columns || []).length <= 1,
                onClick: () => removeColumn(tableIndex, columnIndex),
              }, '删列'))),
            h('div', { className: 'tm-actions' },
              h('button', { type: 'button', className: 'tm-btn tm-sm', disabled: !!busy || (table.columns || []).length >= 20, onClick: () => addColumn(tableIndex) }, '加一列')))
        }),
        h('div', { className: 'tm-actions' },
          h('button', { type: 'button', className: 'tm-btn tm-sm', disabled: !!busy || schema.tables.length >= 20, onClick: addTable }, '添加自定义表'),
          h('button', { type: 'button', className: 'tm-btn tm-primary tm-sm', disabled: !!busy, onClick: saveSchema },
            busy === 'schema' ? '保存中…' : '保存状态表结构')))
    }

    function TableSection({ table, rows, canEdit, editing, action, onStartEdit, onEditField, onCancelEdit, onSaveEdit, onPin, onUnpinEdit, onDelete }) {
      const disabled = !canEdit || !!action
      return h('section', { className: 'tm-section' },
        h('div', { className: 'tm-section-head' },
          h('h4', { className: 'tm-section-title' }, table.title),
          h('span', { className: 'tm-count' }, `${(rows || []).length} 条`)),
        !(rows && rows.length)
          ? h('div', { className: 'tm-empty' }, table.single ? '还没有记录' : '暂无条目')
          : h('div', { className: 'tm-rows' }, rows.map(row => {
            const isEditing = editing && editing.tableId === table.id && editing.id === row.id
            return h('div', { className: 'tm-row', key: row.id },
              h('div', { className: 'tm-row-top' },
                h('span', { className: 'tm-row-id' }, row.id),
                h('span', { className: 'tm-flags' },
                  row.pinned ? h('span', { className: 'tm-flag tm-flag-pin' }, '已固定') : null,
                  row.edited ? h('span', { className: 'tm-flag tm-flag-edit' }, '已改过') : null)),
              isEditing
                ? h('div', { className: 'tm-edit' },
                  table.columns.map(column => h('label', { className: 'tm-field', key: column.key },
                    h('span', { className: 'tm-label' }, column.label),
                    h('textarea', {
                      className: 'tm-input', rows: 2, value: editing.values?.[column.key] ?? '', disabled: !!action,
                      onChange: event => onEditField(column.key, event.target.value),
                    }))),
                  h('div', { className: 'tm-actions' },
                    h('button', { type: 'button', className: 'tm-btn tm-primary tm-sm', disabled: !!action, onClick: onSaveEdit }, action === 'save' ? '保存中…' : '保存'),
                    h('button', { type: 'button', className: 'tm-btn tm-sm', disabled: !!action, onClick: onCancelEdit }, '取消')))
                : h('div', { className: 'tm-fields' },
                  table.columns.filter(column => row.values?.[column.key]).map(column => h('span', { className: 'tm-field-text', key: column.key },
                    h('span', { className: 'tm-label-inline' }, `${column.label}：`), row.values[column.key]))),
              !isEditing
                ? h('div', { className: 'tm-actions' },
                  h('button', { type: 'button', className: 'tm-btn tm-sm', disabled, onClick: () => onStartEdit(table, row) }, '编辑'),
                  h('button', { type: 'button', className: 'tm-btn tm-sm', disabled, onClick: () => onPin(table, row) }, row.pinned ? '取消固定' : '固定'),
                  row.edited ? h('button', { type: 'button', className: 'tm-btn tm-sm', disabled, onClick: () => onUnpinEdit(table, row) }, '交还模型维护') : null,
                  h('button', { type: 'button', className: 'tm-btn tm-danger tm-sm', disabled, onClick: () => onDelete(table, row) }, '删除'))
                : null)
          })))
    }

    function Panel({ ui, gameId }) {
      const [data, setData] = useState(null)
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState(null)
      const [action, setAction] = useState('')
      const [editing, setEditing] = useState(null)
      const [showSettings, setShowSettings] = useState(false)

      const reload = useCallback(async (quiet = false) => {
        if (!gameId) return
        try {
          const next = await call(ui, 'list', { gameId })
          setData(next)
          if (!quiet) setError('')
        } catch (err) {
          if (!quiet) setError(messageOf(err))
        }
      }, [ui, gameId])

      useEffect(() => {
        ensureStyles()
        let alive = true
        setData(null); setError(''); setLoading(true); setNotice(null); setEditing(null); setShowSettings(false)
        if (gameId) {
          call(ui, 'list', { gameId })
            .then(next => { if (alive) { setData(next); setLoading(false) } })
            .catch(err => { if (alive) { setError(messageOf(err)); setLoading(false) } })
        } else setLoading(false)
        let stop = null
        try {
          stop = ui.watchState?.(gameId, 'state', () => {
            if (!alive) return
            call(ui, 'list', { gameId })
              .then(next => { if (alive) setData(next) })
              .catch(() => {})
          })
        } catch { /* ignore */ }
        return () => { alive = false; try { stop?.() } catch { /* ignore */ } }
      }, [ui, gameId])

      const runAction = async (name, fn, success) => {
        if (action) return null
        setAction(name); setNotice(null)
        try {
          const result = await fn()
          if (success) setNotice({ type: 'ok', text: success })
          await reload(true)
          return result
        } catch (err) {
          setNotice({ type: 'error', text: messageOf(err) })
          await reload(true)
          return null
        } finally { setAction('') }
      }

      if (loading) return h('div', { className: 'tm-panel' }, h('div', { className: 'tm-empty' }, '正在读取状态…'))
      if (error) return h('div', { className: 'tm-panel' }, h('div', { className: 'tm-notice tm-error' }, error))
      if (!data) return h('div', { className: 'tm-panel' }, h('div', { className: 'tm-empty' }, '还没有可查看的对局'))

      const snapshot = data.snapshot
      const rowsByTable = snapshot?.rows || {}
      const tidyThrough = snapshot?.coversThrough ?? 0
      const autoText = data.settings.autoTidy ? `开（每 ${data.settings.tidyEvery} 轮）` : '关'
      const canEdit = data.canEdit !== false && !action
      const busy = data.busy || data.generating || data.settling || data.tidyRunning || !!action
      const lastError = data.progress?.lastTidyError

      const startEdit = (table, row) => {
        if (busy) return
        const values = {}
        for (const column of table.columns) values[column.key] = row.values?.[column.key] || ''
        setEditing({ tableId: table.id, id: row.id, values })
        setNotice(null)
      }
      const editField = (key, value) => {
        setEditing(prev => prev ? { ...prev, values: { ...prev.values, [key]: value } } : prev)
      }
      const saveEdit = async () => {
        if (!editing || action) return
        const done = await runAction('save', () => call(ui, 'update', {
          gameId, tableId: editing.tableId, id: editing.id, values: editing.values,
        }), '已保存。')
        if (done) setEditing(null)
      }
      const pin = (table, row) => runAction('pin', () => call(ui, 'set-pin', {
        gameId, tableId: table.id, id: row.id, pinned: !row.pinned,
      }), row.pinned ? '已取消固定。' : '已固定；模型不能覆盖或删除。')
      const unpinEdit = (table, row) => runAction('unpin', () => call(ui, 'unpin-edit', {
        gameId, tableId: table.id, id: row.id,
      }), '已交还模型维护。')
      const remove = (table, row) => {
        if (busy) return
        if (typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(`删除「${table.title}」里的这条状态？删除后在这一轮之前回退才能找回。`)) return
        runAction('remove', () => call(ui, 'remove', { gameId, tableId: table.id, id: row.id }), '已删除。')
      }
      const tidy = () => runAction('tidy', () => call(ui, 'tidy', { gameId }), '已开始整理，完成后会自动刷新。')

      return h('div', { className: 'tm-panel' },
        h('div', { className: 'tm-card' },
          h('div', { className: 'tm-head' },
            h('h3', { className: 'tm-title' }, '场记'),
            h('div', { className: 'tm-actions' },
              h('button', { type: 'button', className: 'tm-btn tm-sm', disabled: !!action, onClick: () => setShowSettings(v => !v) },
                showSettings ? '收起设置与状态表' : '设置与状态表'))),
          h('div', { className: 'tm-meta' },
            `整理至第 ${tidyThrough} 轮`,
            data.progress?.compactedTurn > 0 ? ` · 归卷至第 ${data.progress.compactedTurn} 轮` : '',
            ` · 自动整理：${autoText}`),
          h('div', { className: 'tm-hint' }, '上下文压缩与摘要由酒馆自带，本扩展只补充摘要要求并在归卷后记录进度。'),
          h('div', { className: 'tm-actions' },
            h('button', {
              type: 'button', className: 'tm-btn tm-primary', disabled: busy || !data.turn || !data.canEdit,
              onClick: tidy,
            }, action === 'tidy' || data.tidyRunning ? '正在整理…' : '立即整理状态'),
            data.generating || data.settling ? h('span', { className: 'tm-hint' }, '这一轮还在生成或结算，请等它写完。') : null),
          lastError
            ? h('div', { className: 'tm-notice tm-error' },
              h('span', null, `上次整理未写入：${lastError.message}${lastError.at ? `（${formatClock(lastError.at)}）` : ''}`))
            : null,
          notice
            ? h('div', { className: `tm-notice tm-${notice.type === 'error' ? 'error' : 'ok'}` },
              h('span', null, notice.text),
              h('button', { type: 'button', 'aria-label': '关闭提示', onClick: () => setNotice(null) }, '×'))
            : null),

        showSettings
          ? h(SettingsPanel, {
            ui, gameId, data,
            onChanged: () => reload(true),
            onNotice: setNotice,
          })
          : null,

        (!snapshot || !(snapshot.rowCount > 0))
          ? h('div', { className: 'tm-empty' },
            '还没有状态记录：点上方“立即整理状态”，开启自动整理后也会每过设定轮数整理一次。')
          : data.schema.tables.map(table => h(TableSection, {
            key: table.id,
            table,
            rows: rowsByTable[table.id] || [],
            canEdit,
            editing,
            action,
            onStartEdit: startEdit,
            onEditField: editField,
            onCancelEdit: () => setEditing(null),
            onSaveEdit: saveEdit,
            onPin: pin,
            onUnpinEdit: unpinEdit,
            onDelete: remove,
          })))
    }

    return {
      name: PLUGIN,
      inject: ['tavernUi'],
      apply(ctx) {
        const ui = ctx.tavernUi
        if (!ui || Number(ui.apiVersion) < 2) return
        ensureStyles()
        try {
          ui.registerPanel({
            id: PANEL_ID,
            title: '场记',
            render: ({ gameId }) => h(Panel, { ui, gameId }),
          })
        } catch { /* 面板注册失败不影响正文 */ }
      },
      __test: { PANEL_ID, ensureStyles, cleanSchemaDraft, SettingsPanel, TableSection, Panel },
    }
  },
})
