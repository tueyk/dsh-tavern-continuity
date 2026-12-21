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
.tm-settings .tm-grid > label.tm-rule-field { flex: 1 1 220px; }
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

    const TIDY_ERROR_LABEL = {
      model: '模型交回的内容没通过校验',
      infrastructure: '整理过程中断',
      precondition: '剧情或状态已变化',
    }

    function cleanSchemaDraft(draft) {
      return {
        tables: (draft?.tables || []).map(table => ({
          id: String(table.id || '').trim(),
          title: String(table.title || '').trim(),
          single: Boolean(table.single),
          enabled: table.enabled !== false,
          hidden: table.hidden === true,
          note: String(table.note || '').trim(),
          addRule: String(table.addRule || '').trim(),
          setRule: String(table.setRule || '').trim(),
          removeRule: String(table.removeRule || '').trim(),
          columns: (table.columns || []).map(column => ({
            key: String(column.key || '').trim(),
            label: String(column.label || '').trim(),
            hidden: column.hidden === true,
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
          if (!table || (table.columns || []).length >= 20) return prev
          table.columns = table.columns || []
          table.columns.push({ key: `col_${randomPart()}`, label: '新列', hidden: false, isNew: true })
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
            enabled: true,
            hidden: false,
            note: '',
            addRule: '',
            setRule: '',
            removeRule: '',
            columns: [
              { key: 'name', label: '名称', hidden: false, isNew: true },
              { key: 'note', label: '备注', hidden: false, isNew: true },
            ],
            isNew: true,
          })
          return next
        })
      }

      const tables = (schema.tables || []).map((table, index) => ({ table, index }))
      const visibleTables = tables.filter(item => item.table.hidden !== true)
      const hiddenTables = tables.filter(item => item.table.hidden === true)
      const hiddenColumns = []
      tables.forEach(({ table, index }) => {
        (table.columns || []).forEach((column, columnIndex) => {
          if (column.hidden === true) hiddenColumns.push({ table, tableIndex: index, column, columnIndex })
        })
      })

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
        h('p', { className: 'tm-hint' }, '可改表名、列名与说明规则；表可切换是否参与整理、隐藏或恢复；列可增列、隐藏或恢复（列 key 不变）。表和列不提供彻底删除，隐藏的数据保留在快照里，可随时恢复。隐藏的表和列不显示、不注入、不参与整理。'),
        visibleTables.map(({ table, index: tableIndex }) => {
          const columns = table.columns || []
          const visibleColumnCount = columns.filter(column => column.hidden !== true).length
          const ruleField = (field, label, placeholder) => h('label', { className: 'tm-field tm-rule-field' }, label,
            h('textarea', {
              className: 'tm-input', rows: 2, maxLength: 500, value: table[field] || '', disabled: !!busy,
              placeholder, onChange: event => patchTable(tableIndex, { [field]: event.target.value }),
            }))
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
              h('label', { className: 'tm-check' },
                h('input', {
                  type: 'checkbox', checked: table.enabled !== false, disabled: !!busy,
                  onChange: event => patchTable(tableIndex, { enabled: event.target.checked }),
                }), '参与整理'),
              h('button', {
                type: 'button', className: 'tm-btn tm-sm', disabled: !!busy,
                onClick: () => patchTable(tableIndex, { hidden: true }),
              }, '隐藏表')),
            h('div', { className: 'tm-grid' },
              ruleField('note', '表说明（这张表记什么、不记什么）', '例如：只记会影响剧情的人物与关系，不记路人和一次性物品'),
              ruleField('addRule', '新增规则（何时新增条目）', '例如：人物首次见面并互通姓名时新增'),
              ruleField('setRule', '修改规则（何时修改条目）', '例如：关系或当前状态发生明确变化时更新'),
              ruleField('removeRule', '删除规则（何时删除条目）', '例如：人物确认死亡或彻底离场时删除')),
            h('p', { className: 'tm-hint' }, '以上四项每项最多 500 字，只用于整理，不会放进每轮正文提示。停用的表不参与整理；停用期间其他表推进了整理的话，这些轮次不会补。'),
            columns.map((column, columnIndex) => column.hidden === true ? null : h('div', { className: 'tm-col-row', key: `${columnIndex}:${column.key}` },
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
                type: 'button', className: 'tm-btn tm-sm', disabled: !!busy || visibleColumnCount <= 1,
                onClick: () => patchColumn(tableIndex, columnIndex, { hidden: true }),
              }, '隐藏列'))),
            h('div', { className: 'tm-actions' },
              h('button', { type: 'button', className: 'tm-btn tm-sm', disabled: !!busy || columns.length >= 20, onClick: () => addColumn(tableIndex) }, '加一列')))
        }),
        (hiddenTables.length || hiddenColumns.length)
          ? h('div', { className: 'tm-table-def' },
            h('h4', null, '已隐藏'),
            h('p', { className: 'tm-hint' }, '隐藏的表和列不显示、不注入、不参与整理，数据保留在快照里，可恢复。'),
            hiddenTables.map(({ table, index: tableIndex }) => h('div', { className: 'tm-col-row', key: `hidden-table:${tableIndex}:${table.id}` },
              h('span', { className: 'tm-field-text' }, `表：${table.title}（${table.id}）`),
              h('button', { type: 'button', className: 'tm-btn tm-sm', disabled: !!busy, onClick: () => patchTable(tableIndex, { hidden: false }) }, '恢复表'))),
            hiddenColumns.map(({ table, tableIndex, column, columnIndex }) => h('div', { className: 'tm-col-row', key: `hidden-col:${tableIndex}:${columnIndex}:${column.key}` },
              h('span', { className: 'tm-field-text' }, `列：${table.title} · ${column.label}（${column.key}）`),
              h('button', { type: 'button', className: 'tm-btn tm-sm', disabled: !!busy, onClick: () => patchColumn(tableIndex, columnIndex, { hidden: false }) }, '恢复列'))))
          : null,
        h('div', { className: 'tm-actions' },
          h('button', { type: 'button', className: 'tm-btn tm-sm', disabled: !!busy || schema.tables.length >= 20, onClick: addTable }, '添加自定义表'),
          h('button', { type: 'button', className: 'tm-btn tm-primary tm-sm', disabled: !!busy, onClick: saveSchema },
            busy === 'schema' ? '保存中…' : '保存状态表结构')))
    }

    function TableSection({ table, rows, canEdit, editing, action, onStartEdit, onEditField, onCancelEdit, onSaveEdit, onPin, onUnpinEdit, onDelete }) {
      const disabled = !canEdit || !!action
      const visibleColumns = (table.columns || []).filter(column => column.hidden !== true)
      return h('section', { className: 'tm-section' },
        h('div', { className: 'tm-section-head' },
          h('h4', { className: 'tm-section-title' }, table.title),
          h('span', { className: 'tm-count' }, `${(rows || []).length} 条${table.enabled === false ? ' · 不参与整理' : ''}`)),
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
                  visibleColumns.map(column => h('label', { className: 'tm-field', key: column.key },
                    h('span', { className: 'tm-label' }, column.label),
                    h('textarea', {
                      className: 'tm-input', rows: 2, value: editing.values?.[column.key] ?? '', disabled: !!action,
                      onChange: event => onEditField(column.key, event.target.value),
                    }))),
                  h('div', { className: 'tm-actions' },
                    h('button', { type: 'button', className: 'tm-btn tm-primary tm-sm', disabled: !!action, onClick: onSaveEdit }, action === 'save' ? '保存中…' : '保存'),
                    h('button', { type: 'button', className: 'tm-btn tm-sm', disabled: !!action, onClick: onCancelEdit }, '取消')))
                : h('div', { className: 'tm-fields' },
                  visibleColumns.filter(column => row.values?.[column.key]).map(column => h('span', { className: 'tm-field-text', key: column.key },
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
      const [summaryEdit, setSummaryEdit] = useState(null)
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
        setData(null); setError(''); setLoading(true); setNotice(null); setEditing(null); setSummaryEdit(null); setShowSettings(false)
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
        const timer = setInterval(() => {
          if (!alive || !gameId) return
          call(ui, 'list', { gameId })
            .then(next => { if (alive) setData(next) })
            .catch(() => {})
        }, 10000)
        return () => { alive = false; clearInterval(timer); try { stop?.() } catch { /* ignore */ } }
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
      if (data.running === false) {
        const gate = data.gate || {}
        return h('div', { className: 'tm-panel' },
          h('div', { className: 'tm-card' },
            h('div', { className: 'tm-head' }, h('h3', { className: 'tm-title' }, '场记')),
            h('div', { className: 'tm-notice tm-error' }, h('span', null, gate.message || '场记当前未运行。')),
            h('div', { className: 'tm-meta' }, `当前压缩模式：${gate.foregroundLabel || gate.foregroundMode || '未能确认'}`),
            gate.backgroundMode ? h('div', { className: 'tm-meta' }, `剧情后台压缩：${gate.backgroundLabel || gate.backgroundMode}`) : null,
            gate.hint ? h('div', { className: 'tm-notice' }, h('span', null, gate.hint)) : null,
            h('div', { className: 'tm-hint' }, '场记只在酒馆压缩模式为「关闭」时运行；修改设置后，下一轮或稍等面板自动刷新时生效。')))
      }
      if (!data.schema || !data.settings) return h('div', { className: 'tm-panel' }, h('div', { className: 'tm-empty' }, '暂时读不到场记设置。'))

      const snapshot = data.snapshot
      const rowsByTable = snapshot?.rows || {}
      const summaries = Array.isArray(data.summaries) ? data.summaries : []
      const tidyThrough = snapshot?.coversThrough ?? 0
      const autoText = data.settings.autoTidy ? `开（每 ${data.settings.tidyEvery} 轮）` : '关'
      const canEdit = data.canEdit !== false && !action
      const busy = data.busy || data.generating || data.settling || data.tidyRunning || data.backfillRunning || !!action
      const lastTidy = data.progress?.lastTidy || null
      const lastTidyStale = Boolean(lastTidy && Number.isInteger(lastTidy.toTurn) && lastTidy.toTurn > data.turn)
      const lastTidySource = lastTidy ? (lastTidy.source === 'auto' ? '自动' : '手动') : ''
      const lastTidyCategory = lastTidy && lastTidy.error
        ? (TIDY_ERROR_LABEL[lastTidy.error.category] || '整理失败') : '整理失败'
      const lastTidySummary = !lastTidy ? '' : (
        lastTidy.ok
          ? `上次整理：第 ${lastTidy.fromTurn ?? '?'}–${lastTidy.toTurn ?? '?'} 轮（${lastTidySource}），新增 ${lastTidy.added} / 修改 ${lastTidy.updated} / 删除 ${lastTidy.removed}${lastTidy.attempts > 1 ? '，含 1 次纠错重试' : ''}${lastTidyStale ? '（回退前的记录）' : ''}`
          : `上次整理：失败（${lastTidySource}，${lastTidyCategory}）${lastTidyStale ? '（回退前的记录）' : ''}`
      )
      const visibleTables = (data.schema.tables || []).filter(table => table.hidden !== true)

      const startEdit = (table, row) => {
        if (busy) return
        const values = {}
        for (const column of table.columns) {
          if (column.hidden === true) continue
          values[column.key] = row.values?.[column.key] || ''
        }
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
      const startSummaryAdd = () => {
        if (busy) return
        setSummaryEdit({ isNew: true, round: '', overview: '', text: '' })
        setNotice(null)
      }
      const startSummaryEdit = summary => {
        if (busy) return
        setSummaryEdit({ isNew: false, round: summary.round, overview: summary.overview || '', text: summary.text || '' })
        setNotice(null)
      }
      const saveSummaryEdit = async () => {
        if (!summaryEdit || action) return
        const done = await runAction('summary-save', () => call(ui, 'summary-save', {
          gameId,
          round: Number(summaryEdit.round),
          overview: summaryEdit.overview,
          text: summaryEdit.text,
          isNew: summaryEdit.isNew === true,
        }), '纪要已保存。')
        if (done) setSummaryEdit(null)
      }
      const removeSummary = summary => {
        if (busy) return
        if (typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(`删除第 ${summary.round} 轮的场记纪要？`)) return
        runAction('summary-remove', () => call(ui, 'summary-remove', { gameId, round: summary.round }), '纪要已删除。')
      }
      const backfillSummaries = async () => {
        if (action || busy) return
        setAction('backfill-info'); setNotice(null)
        try {
          const info = await call(ui, 'summary-backfill-info', { gameId })
          if (!info.missing) {
            setNotice({ type: 'ok', text: '当前剧情线没有缺少的场记纪要。' })
            return
          }
          const prompt = `将补齐 ${info.missing} 轮纪要，分 ${info.batches} 批，每批一次后台模型调用。确认开始？`
          const ok = typeof window !== 'undefined' && typeof window.confirm === 'function' ? window.confirm(prompt) : true
          if (!ok) return
          await call(ui, 'summary-backfill', { gameId })
          setNotice({ type: 'ok', text: '已开始补齐纪要，完成后会自动刷新。' })
        } catch (err) {
          setNotice({ type: 'error', text: messageOf(err) })
        } finally {
          setAction('')
          await reload(true)
        }
      }

      return h('div', { className: 'tm-panel' },
        h('div', { className: 'tm-card' },
          h('div', { className: 'tm-head' },
            h('h3', { className: 'tm-title' }, '场记'),
            h('div', { className: 'tm-actions' },
              h('button', { type: 'button', className: 'tm-btn tm-sm', disabled: !!action, onClick: () => setShowSettings(v => !v) },
                showSettings ? '收起设置与状态表' : '设置与状态表'))),
          h('div', { className: 'tm-meta' },
            `整理至第 ${tidyThrough} 轮`,
            ` · 压缩模式：${data.gate?.foregroundLabel || '关闭'}`,
            ` · 自动整理：${autoText}`),
          lastTidySummary ? h('div', { className: 'tm-meta' }, lastTidySummary) : null,
          h('div', { className: 'tm-hint' }, data.gate?.hint || '压缩模式为关闭时，场记自行维护并注入剧情纪要；不读取酒馆自带摘要。'),
          h('div', { className: 'tm-actions' },
            h('button', {
              type: 'button', className: 'tm-btn tm-primary', disabled: busy || !data.turn || !data.canEdit,
              onClick: tidy,
            }, action === 'tidy' || data.tidyRunning ? '正在整理…' : '立即整理状态'),
            data.generating || data.settling ? h('span', { className: 'tm-hint' }, '这一轮还在生成或结算，请等它写完。') : null),
          lastTidy && !lastTidy.ok && lastTidy.error
            ? h('div', { className: 'tm-notice tm-error' },
              h('span', null, `上次整理未写入：${lastTidy.error.message}${lastTidy.at ? `（${formatClock(lastTidy.at)}）` : ''}`))
            : null,
          notice
            ? h('div', { className: `tm-notice tm-${notice.type === 'error' ? 'error' : 'ok'}` },
              h('span', null, notice.text),
              h('button', { type: 'button', 'aria-label': '关闭提示', onClick: () => setNotice(null) }, '×'))
            : null),

        h('section', { className: 'tm-section' },
          h('div', { className: 'tm-section-head' },
            h('h4', { className: 'tm-section-title' }, '剧情纪要'),
            h('span', { className: 'tm-count' }, `${summaries.length} 条 · 每轮一条 · 注入最近 15 条`)),
          h('div', { className: 'tm-actions' },
            h('button', {
              type: 'button', className: 'tm-btn tm-sm', disabled: busy || !canEdit || !!summaryEdit, onClick: startSummaryAdd,
            }, '手动新增纪要'),
            h('button', {
              type: 'button', className: 'tm-btn tm-primary tm-sm', disabled: busy || !canEdit || !data.turn || !!summaryEdit, onClick: backfillSummaries,
            }, data.backfillRunning || action === 'backfill-info' ? '正在补齐…' : '补齐纪要'),
            h('span', { className: 'tm-hint' }, '补齐只补缺少的轮次，不覆盖已有纪要。')),
          data.backfillRunning
            ? h('div', { className: 'tm-meta' }, data.backfillProgress
              ? `补齐中：已完成 ${data.backfillProgress.done} / ${data.backfillProgress.total} 轮`
              : '正在补齐纪要…')
            : null,
          summaryEdit
            ? h('div', { className: 'tm-edit' },
              summaryEdit.isNew
                ? h('label', { className: 'tm-field' }, h('span', { className: 'tm-label' }, `覆盖轮次（1–${data.turn || '?'}）`),
                  h('input', {
                    className: 'tm-input tm-short', type: 'number', min: 1, max: data.turn || 1, value: summaryEdit.round, disabled: !!action,
                    onChange: event => setSummaryEdit(prev => prev ? ({ ...prev, round: event.target.value }) : prev),
                  }))
                : h('div', { className: 'tm-meta' }, `覆盖第 ${summaryEdit.round} 轮`),
              h('label', { className: 'tm-field' }, h('span', { className: 'tm-label' }, '概览（不超过 30 字）'),
                h('input', {
                  className: 'tm-input', value: summaryEdit.overview, disabled: !!action,
                  onChange: event => setSummaryEdit(prev => prev ? ({ ...prev, overview: event.target.value }) : prev),
                })),
              h('label', { className: 'tm-field' }, h('span', { className: 'tm-label' }, '纪要正文（240–480 字）'),
                h('textarea', {
                  className: 'tm-input', rows: 5, value: summaryEdit.text, disabled: !!action,
                  onChange: event => setSummaryEdit(prev => prev ? ({ ...prev, text: event.target.value }) : prev),
                })),
              h('div', { className: 'tm-actions' },
                h('button', { type: 'button', className: 'tm-btn tm-primary tm-sm', disabled: !!action, onClick: saveSummaryEdit },
                  action === 'summary-save' ? '保存中…' : '保存纪要'),
                h('button', { type: 'button', className: 'tm-btn tm-sm', disabled: !!action, onClick: () => setSummaryEdit(null) }, '取消')))
            : null,
          !summaries.length
            ? h('div', { className: 'tm-empty' }, '还没有场记纪要；整理或等自动整理后会出现，也可以手动新增或补齐。')
            : h('div', { className: 'tm-rows' }, summaries.map(summary => h('div', { className: 'tm-row', key: summary.round },
              h('div', { className: 'tm-row-top' },
                h('span', { className: 'tm-row-id' }, `第 ${summary.round} 轮`),
                summary.edited ? h('span', { className: 'tm-flags' }, h('span', { className: 'tm-flag tm-flag-edit' }, '玩家改过')) : null),
              h('div', { className: 'tm-meta' }, `概要：${summary.overview}`),
              h('div', { className: 'tm-field-text' }, summary.text),
              h('div', { className: 'tm-actions' },
                h('button', { type: 'button', className: 'tm-btn tm-sm', disabled: busy || !canEdit || !!summaryEdit, onClick: () => startSummaryEdit(summary) }, '编辑'),
                h('button', { type: 'button', className: 'tm-btn tm-danger tm-sm', disabled: busy || !canEdit || !!summaryEdit, onClick: () => removeSummary(summary) }, '删除')))))),

        showSettings
          ? h(SettingsPanel, {
            ui, gameId, data,
            onChanged: () => reload(true),
            onNotice: setNotice,
          })
          : null,

        (!snapshot || ((snapshot.rowCount || 0) === 0))
          ? h('div', { className: 'tm-empty' },
            '还没有状态记录：点上方“立即整理状态”，开启自动整理后也会每过设定轮数整理一次。')
          : visibleTables.length === 0
            ? h('div', { className: 'tm-empty' }, '状态表都已隐藏，可在「设置与状态表」里恢复。')
            : visibleTables.map(table => h(TableSection, {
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
