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

/* 面板：更轻的层级、更松的间距 */
.tm-panel {
  gap: 12px; padding: 14px 12px 28px;
  font-size: 13px; line-height: 1.6;
}
.tm-card {
  gap: 9px; padding: 12px 13px; border-radius: 12px;
  box-shadow: 0 1px 0 color-mix(in srgb, currentColor 3%, transparent);
}
.tm-head { align-items: center; gap: 10px; }
.tm-title-row { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }
.tm-title { font-size: 15px; letter-spacing: 0.01em; }
.tm-pill {
  display: inline-flex; align-items: center; padding: 1px 8px;
  border-radius: 999px; border: 1px solid var(--tm-border);
  font-size: 11px; font-weight: 500; line-height: 1.6; white-space: nowrap;
  color: var(--tm-muted);
}
.tm-pill-ok {
  color: var(--tm-ok);
  border-color: color-mix(in srgb, var(--tm-ok) 35%, transparent);
  background: color-mix(in srgb, var(--tm-ok) 9%, transparent);
}
.tm-status-line {
  display: flex; flex-wrap: wrap; gap: 2px 14px;
  font-size: 12px; color: var(--tm-muted);
}
.tm-status-line > span { white-space: nowrap; }
.tm-meta { font-size: 12px; line-height: 1.55; }
.tm-hint { font-size: 11.5px; color: var(--tm-muted); line-height: 1.55; }
.tm-warn-text { color: var(--tm-warn); }
.tm-primary-actions { margin-top: 2px; }
.tm-actions { gap: 8px; }
.tm-btn { min-height: 30px; padding: 4px 11px; border-radius: 8px; font-size: 12px; }
.tm-btn.tm-sm { min-height: 26px; padding: 2px 8px; font-size: 11.5px; }
.tm-btn.tm-primary {
  background: color-mix(in srgb, var(--tm-accent) 14%, transparent);
}
.tm-btn.tm-ghost {
  border-color: transparent; background: transparent; color: var(--tm-muted);
}
.tm-btn.tm-ghost:hover:not(:disabled) {
  color: var(--tm-ink); background: var(--tm-input); border-color: var(--tm-border);
}
.tm-btn.tm-danger {
  color: var(--tm-err); background: transparent; border-color: transparent;
}
.tm-btn.tm-danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--tm-err) 8%, transparent);
  border-color: color-mix(in srgb, var(--tm-err) 35%, transparent);
}
.tm-btn:focus-visible, .tm-input:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--tm-accent) 45%, transparent);
  outline-offset: 1px;
}
.tm-section {
  gap: 9px; padding: 11px 12px; border-radius: 12px;
  border: 1px solid var(--tm-border); background: var(--tm-surface);
}
.tm-section-head { padding: 0; align-items: center; gap: 10px; flex-wrap: wrap; }
.tm-section-title { font-size: 13.5px; }
.tm-count { font-size: 11.5px; white-space: nowrap; }
.tm-empty {
  padding: 12px 10px; border-radius: 9px; text-align: center;
  font-size: 12px; color: var(--tm-muted); background: transparent;
}
.tm-rows { gap: 7px; }
.tm-row {
  padding: 9px 10px; border-radius: 9px; gap: 5px;
  background: var(--tm-bg); border-color: var(--tm-border);
}
.tm-row-top { align-items: flex-start; gap: 8px; }
.tm-row-index {
  width: 20px; height: 20px; flex: 0 0 20px;
  display: inline-flex; align-items: center; justify-content: center;
  border-radius: 999px; font-size: 10.5px; color: var(--tm-muted);
  background: var(--tm-surface);
}
.tm-fields { gap: 4px 12px; line-height: 1.65; }
.tm-field-text { overflow-wrap: anywhere; }
.tm-flag { padding: 1px 7px; font-size: 10.5px; }
.tm-edit { gap: 8px; padding: 10px; border-radius: 9px; background: var(--tm-bg); }
.tm-edit-title { font-size: 12px; font-weight: 600; }
.tm-field { gap: 3px; }
.tm-label { font-size: 11.5px; color: var(--tm-muted); }
.tm-input { padding: 6px 9px; border-radius: 8px; font-size: 12.5px; line-height: 1.5; }
.tm-input.tm-short { width: 150px; max-width: 100%; }
.tm-grid { gap: 10px 14px; }
.tm-grid > label { gap: 3px; font-size: 11.5px; }
.tm-notice { padding: 8px 10px; border-radius: 9px; font-size: 12px; line-height: 1.55; }
.tm-settings { gap: 14px; padding: 13px; border-radius: 12px; }
.tm-settings-block { display: flex; flex-direction: column; gap: 9px; }
.tm-settings-block + .tm-settings-block { padding-top: 13px; border-top: 1px solid var(--tm-border); }
.tm-settings h4 { font-size: 13px; }
.tm-settings .tm-table-def { display: block; padding: 0; border-radius: 9px; background: var(--tm-bg); overflow: hidden; }
.tm-table-summary {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 9px 11px; cursor: pointer; list-style: none;
  font-size: 12.5px; font-weight: 600;
}
.tm-table-summary::-webkit-details-marker { display: none; }
.tm-table-summary::after {
  content: '展开'; font-weight: 400; font-size: 11px; color: var(--tm-muted);
}
details[open].tm-table-def > .tm-table-summary::after { content: '收起'; }
.tm-table-title { overflow-wrap: anywhere; }
.tm-table-summary-main { display: flex; align-items: center; gap: 8px; min-width: 0; flex-wrap: wrap; }
.tm-table-body {
  display: flex; flex-direction: column; gap: 9px;
  padding: 10px 11px 11px; border-top: 1px solid var(--tm-border);
}
.tm-summary { padding: 10px 11px; gap: 7px; }
.tm-summary-head { align-items: flex-start; gap: 8px; }
.tm-summary-title { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.tm-round { font-size: 11px; color: var(--tm-muted); line-height: 1.5; }
.tm-summary-overview { font-size: 13px; font-weight: 600; line-height: 1.55; overflow-wrap: anywhere; }
.tm-summary-body {
  margin-top: 1px; padding-top: 7px; border-top: 1px dashed var(--tm-border);
  font-size: 12.5px; line-height: 1.8; white-space: pre-wrap; overflow-wrap: anywhere;
}
.tm-summary-actions { padding-top: 1px; justify-content: flex-end; }
.tm-tabs {
  display: flex; gap: 2px; padding: 3px;
  border: 1px solid var(--tm-border); border-radius: 9px; background: var(--tm-bg);
}
.tm-tab {
  flex: 1; min-width: 0; min-height: 28px; padding: 6px 8px;
  border: 0; border-radius: 7px; background: transparent;
  color: var(--tm-muted); font: inherit; font-size: 12px; font-weight: 500;
  cursor: pointer;
}
.tm-tab:hover:not(:disabled) { color: var(--tm-ink); }
.tm-tab:focus-visible { outline: 2px solid color-mix(in srgb, var(--tm-accent) 45%, transparent); outline-offset: 1px; }
.tm-tab.tm-active { color: var(--tm-ink); background: var(--tm-input); font-weight: 600; }
.tm-tab:disabled { opacity: 0.45; cursor: not-allowed; }
.tm-tab-body { display: flex; flex-direction: column; gap: 9px; }
.tm-content-list { display: flex; flex-direction: column; gap: 12px; }
.tm-table-content { display: flex; flex-direction: column; gap: 8px; }
.tm-section .tm-table-def {
  display: block; padding: 0; overflow: hidden;
  border: 1px solid var(--tm-border); border-radius: 9px; background: var(--tm-bg);
}
.tm-field-chip {
  appearance: none; display: inline-flex; align-items: baseline; gap: 2px;
  max-width: 100%; margin: 0; padding: 2px 7px;
  border: 1px solid transparent; border-radius: 6px; background: transparent;
  color: var(--tm-ink); font: inherit; font-size: 12.5px; line-height: 1.55;
  text-align: left; white-space: pre-wrap; overflow-wrap: anywhere; cursor: pointer;
}
.tm-field-chip:hover:not(:disabled) { background: var(--tm-input); border-color: var(--tm-border); }
.tm-field-chip:disabled { opacity: 1; cursor: default; }
.tm-field-chip.tm-field-chip-active {
  background: color-mix(in srgb, var(--tm-accent) 8%, transparent);
  border-color: color-mix(in srgb, var(--tm-accent) 35%, transparent);
}
.tm-field-empty { color: var(--tm-muted); }
.tm-gate-card { max-width: 560px; }
.tm-gate-text { font-size: 13px; line-height: 1.7; }
.tm-settings .tm-check { font-size: 12.5px; }
.tm-settings .tm-col-row { align-items: flex-end; gap: 8px 10px; }
.tm-settings .tm-col-row .tm-field { flex: 1 1 130px; }
.tm-settings .tm-grid > label.tm-rule-field { flex: 1 1 220px; }
@media (max-width: 520px) {
  .tm-panel { padding-left: 10px; padding-right: 10px; }
  .tm-card, .tm-section { padding-left: 11px; padding-right: 11px; }
}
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

    const TIDY_ERROR_LABEL = {
      model: '整理结果未通过检查',
      infrastructure: '整理过程中断',
      precondition: '内容已发生变化',
    }
    const MODE_LABEL = {
      manual: '手动',
      rounds: '每 N 轮',
      percent: '达到 X%',
      off: '关闭',
    }
    const modeLabel = value => MODE_LABEL[value] || '未能确认'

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
      const [busy, setBusy] = useState('')
      const settingsSig = JSON.stringify(data.settings || null)
      useEffect(() => { setSettings({ ...(data.settings || {}) }) }, [settingsSig])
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
          onNotice?.({ type: 'ok', text: '整理设置已保存' })
          await onChanged?.()
        } catch (error) {
          onNotice?.({ type: 'error', text: messageOf(error) })
        } finally { setBusy('') }
      }
      return h('div', { className: 'tm-settings' },
        h('div', { className: 'tm-settings-block' },
          h('h4', null, '整理设置'),
          h('label', { className: 'tm-check' },
            h('input', {
              type: 'checkbox', checked: Boolean(settings.autoTidy), disabled: !!busy,
              onChange: event => setSettings(prev => ({ ...prev, autoTidy: event.target.checked })),
            }),
            '自动整理'),
          h('p', { className: 'tm-hint' }, '开启后自动整理；关闭后仅支持手动整理。'),
          h('div', { className: 'tm-grid' },
            h('label', null, '自动整理间隔（4–30 轮）',
              h('input', {
                className: 'tm-input tm-short', type: 'number', min: 4, max: 30, value: settings.tidyEvery ?? 8,
                onChange: event => setSettings(prev => ({ ...prev, tidyEvery: event.target.value })),
              })),
            h('label', null, '每轮状态字数上限（200–4000）',
              h('input', {
                className: 'tm-input tm-short', type: 'number', min: 200, max: 4000, step: 100, value: settings.stateBudget ?? 1200,
                onChange: event => setSettings(prev => ({ ...prev, stateBudget: event.target.value })),
              }))),
          h('div', { className: 'tm-actions' },
            h('button', { type: 'button', className: 'tm-btn tm-primary tm-sm', disabled: !!busy, onClick: saveSettings },
              busy === 'settings' ? '保存中…' : '保存设置')))
      )
    }

    function TableArea({ ui, gameId, data, busy, action, runAction, content, onClearEdit }) {
      const [tab, setTab] = useState('content')
      const [schema, setSchema] = useState(() => clone(data.schema || { tables: [] }))
      const schemaSig = JSON.stringify(data.schema || null)
      useEffect(() => { setSchema(clone(data.schema || { tables: [] })) }, [schemaSig])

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
          table.columns.push({ key: `col_${randomPart()}`, label: '新字段', hidden: false, isNew: true })
          return next
        })
      }
      const addTable = () => {
        setSchema(prev => {
          const next = clone(prev)
          if (next.tables.length >= 20) return prev
          next.tables.push({
            id: `t_${randomPart()}`,
            title: '新建表',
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
      const saveSchema = label => {
        onClearEdit?.()
        return runAction('schema', () => call(ui, 'schema', {
          gameId, schema: cleanSchemaDraft(schema),
        }), label)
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
      const tabButton = (id, label) => h('button', {
        type: 'button', role: 'tab', 'aria-selected': tab === id,
        className: `tm-tab${tab === id ? ' tm-active' : ''}`, disabled: !!action,
        onClick: () => { onClearEdit?.(); setTab(id) },
      }, label)
      const ruleField = (table, tableIndex, field, label, placeholder) => h('label', { className: 'tm-field tm-rule-field' }, label,
        h('textarea', {
          className: 'tm-input', rows: 2, maxLength: 500, value: table[field] || '', disabled: !!busy,
          placeholder, onChange: event => patchTable(tableIndex, { [field]: event.target.value }),
        }))

      return h('div', { className: 'tm-table-content' },
        h('div', { className: 'tm-section-head' },
          h('h4', { className: 'tm-section-title' }, '状态表'),
          h('span', { className: 'tm-count' }, `${tables.length} 张表`)),
        h('div', { className: 'tm-tabs', role: 'tablist', 'aria-label': '状态表页面' },
          tabButton('content', '内容'),
          tabButton('schema', '表设置'),
          tabButton('prompts', '提示词')),
        tab === 'content' ? content : null,
        tab === 'schema' ? h('div', { className: 'tm-tab-body' },
          visibleTables.map(({ table, index: tableIndex }) => {
            const columns = table.columns || []
            const visibleColumnCount = columns.filter(column => column.hidden !== true).length
            return h('details', { className: 'tm-table-def', key: `${tableIndex}:${table.id}` },
              h('summary', { className: 'tm-table-summary' },
                h('span', { className: 'tm-table-summary-main' },
                  h('span', { className: 'tm-table-title' }, table.title),
                  h('span', { className: 'tm-count' }, `${columns.length} 个字段${table.enabled === false ? ' · 已停用' : ''}`))),
              h('div', { className: 'tm-table-body' },
                h('div', { className: 'tm-col-row' },
                  h('label', { className: 'tm-field', style: { flex: '1 1 150px' } }, '表名称',
                    h('input', {
                      className: 'tm-input', value: table.title || '', disabled: !!busy,
                      onChange: event => patchTable(tableIndex, { title: event.target.value }),
                    })),
                  h('label', { className: 'tm-check' },
                    h('input', {
                      type: 'checkbox', checked: Boolean(table.single), disabled: (!table.isNew) || !!busy,
                      onChange: event => patchTable(tableIndex, { single: event.target.checked }),
                    }), '仅保留一条'),
                  h('label', { className: 'tm-check' },
                    h('input', {
                      type: 'checkbox', checked: table.enabled !== false, disabled: !!busy,
                      onChange: event => patchTable(tableIndex, { enabled: event.target.checked }),
                    }), '自动整理'),
                  h('button', {
                    type: 'button', className: 'tm-btn tm-ghost tm-sm', disabled: !!busy,
                    onClick: () => patchTable(tableIndex, { hidden: true }),
                  }, '隐藏')),
                columns.map((column, columnIndex) => column.hidden === true ? null : h('div', { className: 'tm-col-row', key: `${columnIndex}:${column.key}` },
                  h('label', { className: 'tm-field', style: { flex: '1 1 150px' } }, '字段名称',
                    h('input', {
                      className: 'tm-input', value: column.label || '', disabled: !!busy,
                      onChange: event => patchColumn(tableIndex, columnIndex, { label: event.target.value }),
                    })),
                  h('button', {
                    type: 'button', className: 'tm-btn tm-ghost tm-sm', disabled: !!busy || visibleColumnCount <= 1,
                    onClick: () => patchColumn(tableIndex, columnIndex, { hidden: true }),
                  }, '隐藏'))),
                h('div', { className: 'tm-actions' },
                  h('button', { type: 'button', className: 'tm-btn tm-ghost tm-sm', disabled: !!busy || columns.length >= 20, onClick: () => addColumn(tableIndex) }, '新增字段')))
            )
          }),
          (hiddenTables.length || hiddenColumns.length)
            ? h('details', { className: 'tm-table-def' },
              h('summary', { className: 'tm-table-summary' },
                h('span', { className: 'tm-table-summary-main' },
                  h('span', { className: 'tm-table-title' }, '已隐藏'),
                  h('span', { className: 'tm-count' }, `${hiddenTables.length + hiddenColumns.length} 项`))),
              h('div', { className: 'tm-table-body' },
                hiddenTables.map(({ table, index: tableIndex }) => h('div', { className: 'tm-col-row', key: `hidden-table:${tableIndex}:${table.id}` },
                  h('span', { className: 'tm-field-text' }, `表：${table.title}`),
                  h('button', { type: 'button', className: 'tm-btn tm-sm', disabled: !!busy, onClick: () => patchTable(tableIndex, { hidden: false }) }, '恢复'))),
                hiddenColumns.map(({ table, tableIndex, column, columnIndex }) => h('div', { className: 'tm-col-row', key: `hidden-col:${tableIndex}:${columnIndex}:${column.key}` },
                  h('span', { className: 'tm-field-text' }, `${table.title} · ${column.label}`),
                  h('button', { type: 'button', className: 'tm-btn tm-sm', disabled: !!busy, onClick: () => patchColumn(tableIndex, columnIndex, { hidden: false }) }, '恢复')))))
            : null,
          h('div', { className: 'tm-actions' },
            h('button', { type: 'button', className: 'tm-btn tm-ghost tm-sm', disabled: !!busy || schema.tables.length >= 20, onClick: addTable }, '新增表'),
            h('button', { type: 'button', className: 'tm-btn tm-primary tm-sm', disabled: !!busy, onClick: () => saveSchema('表设置已保存') },
              action === 'schema' ? '保存中…' : '保存表设置'))) : null,
        tab === 'prompts' ? h('div', { className: 'tm-tab-body' },
          visibleTables.map(({ table, index: tableIndex }) => h('details', { className: 'tm-table-def', key: `prompt:${tableIndex}:${table.id}` },
            h('summary', { className: 'tm-table-summary' },
              h('span', { className: 'tm-table-summary-main' },
                h('span', { className: 'tm-table-title' }, table.title))),
            h('div', { className: 'tm-table-body' },
              h('div', { className: 'tm-grid' },
                ruleField(table, tableIndex, 'note', '表说明', '本表记录与不记录的内容'),
                ruleField(table, tableIndex, 'addRule', '新增规则', '新增条目的条件与时机'),
                ruleField(table, tableIndex, 'setRule', '修改规则', '修改条目的条件与时机'),
                ruleField(table, tableIndex, 'removeRule', '删除规则', '删除条目的条件与时机'))))),
          h('p', { className: 'tm-hint' }, '每项最多 500 字。'),
          h('div', { className: 'tm-actions' },
            h('button', { type: 'button', className: 'tm-btn tm-primary tm-sm', disabled: !!busy, onClick: () => saveSchema('提示词已保存') },
              action === 'schema' ? '保存中…' : '保存提示词'))) : null
      )
    }

    function TableSection({ table, rows, canEdit, editing, action, onStartEdit, onEditField, onCancelEdit, onSaveEdit, onPin, onUnpinEdit, onDelete }) {
      const disabled = !canEdit || !!action
      const visibleColumns = (table.columns || []).filter(column => column.hidden !== true)
      return h('section', { className: 'tm-section' },
        h('div', { className: 'tm-section-head' },
          h('h4', { className: 'tm-section-title' }, table.title),
          h('span', { className: 'tm-count' }, `${(rows || []).length} 条${table.enabled === false ? ' · 已停用' : ''}`)),
        !(rows && rows.length)
          ? h('div', { className: 'tm-empty' }, '暂无记录。')
          : h('div', { className: 'tm-rows' }, rows.map((row, index) => {
            const isEditing = editing && editing.tableId === table.id && editing.id === row.id
            const editingColumn = isEditing
              ? visibleColumns.find(column => column.key === editing.fieldKey)
              : null
            return h('div', { className: 'tm-row', key: row.id },
              h('div', { className: 'tm-row-top' },
                h('span', { className: 'tm-row-index' }, String(index + 1)),
                h('span', { className: 'tm-flags' },
                  row.pinned ? h('span', { className: 'tm-flag tm-flag-pin' }, '已固定') : null,
                  row.edited ? h('span', { className: 'tm-flag tm-flag-edit' }, '已修改') : null)),
              h('div', { className: 'tm-fields' },
                visibleColumns.map(column => {
                  const active = isEditing && editingColumn?.key === column.key
                  const value = active ? editing.values?.[column.key] ?? '' : row.values?.[column.key] ?? ''
                  return h('button', {
                    type: 'button', key: column.key,
                    className: `tm-field-chip${active ? ' tm-field-chip-active' : ''}`,
                    disabled: disabled || (!!editing && !active),
                    title: canEdit && !editing ? '点击可编辑' : undefined,
                    onClick: () => onStartEdit(table, row, column.key),
                  },
                    h('span', { className: 'tm-label-inline' }, `${column.label}：`),
                    value ? value : h('span', { className: 'tm-field-empty' }, '未填写'))
                })),
              isEditing && editingColumn
                ? h('div', { className: 'tm-edit' },
                  h('div', { className: 'tm-edit-title' }, `编辑字段「${editingColumn.label}」`),
                  h('textarea', {
                    className: 'tm-input', rows: 3, value: editing.values?.[editingColumn.key] ?? '',
                    placeholder: '未填写', disabled: !!action,
                    onChange: event => onEditField(editingColumn.key, event.target.value),
                  }),
                  h('div', { className: 'tm-actions' },
                    h('button', { type: 'button', className: 'tm-btn tm-primary tm-sm', disabled: !!action, onClick: onSaveEdit }, action === 'save' ? '保存中…' : '保存'),
                    h('button', { type: 'button', className: 'tm-btn tm-ghost tm-sm', disabled: !!action, onClick: onCancelEdit }, '取消')))
                : null,
              !isEditing
                ? h('div', { className: 'tm-actions' },
                  h('button', { type: 'button', className: 'tm-btn tm-ghost tm-sm', disabled, onClick: () => onPin(table, row) }, row.pinned ? '取消固定' : '固定'),
                  row.edited ? h('button', { type: 'button', className: 'tm-btn tm-ghost tm-sm', disabled, onClick: () => onUnpinEdit(table, row) }, '允许自动更新') : null,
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
      const [openSummary, setOpenSummary] = useState(null)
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
        setData(null); setError(''); setLoading(true); setNotice(null); setEditing(null); setSummaryEdit(null); setOpenSummary(null); setShowSettings(false)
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

      if (loading) return h('div', { className: 'tm-panel' }, h('div', { className: 'tm-empty' }, '正在读取…'))
      if (error) return h('div', { className: 'tm-panel' }, h('div', { className: 'tm-notice tm-error' }, error))
      if (!data) return h('div', { className: 'tm-panel' }, h('div', { className: 'tm-empty' }, '尚未打开对局。'))
      if (data.running === false) {
        const gate = data.gate || {}
        const pausedText = gate.code === 'mode'
          ? `当前压缩模式为「${gate.foregroundLabel || modeLabel(gate.foregroundMode)}」，场记暂未运行。`
          : '暂时无法读取压缩设置，场记暂未运行。'
        return h('div', { className: 'tm-panel' },
          h('div', { className: 'tm-card tm-gate-card' },
            h('div', { className: 'tm-head' },
              h('div', { className: 'tm-title-row' },
                h('h3', { className: 'tm-title' }, '场记'),
                h('span', { className: 'tm-pill' }, '未运行')),
              h('button', { type: 'button', className: 'tm-btn tm-sm', onClick: () => reload(false) }, '重新检查')),
            h('div', { className: 'tm-gate-text' }, pausedText),
            h('div', { className: 'tm-hint' }, gate.code === 'mode'
              ? '将剧情前台的压缩模式改为「关闭」后，场记将自动恢复运行。'
              : '稍后将自动重试，也可点击「重新检查」。')))
      }
      if (!data.schema || !data.settings) return h('div', { className: 'tm-panel' }, h('div', { className: 'tm-empty' }, '暂时无法读取设置。'))

      const snapshot = data.snapshot
      const rowsByTable = snapshot?.rows || {}
      const summaries = Array.isArray(data.summaries) ? data.summaries : []
      const tidyThrough = snapshot?.coversThrough ?? 0
      const autoText = data.settings.autoTidy ? `每 ${data.settings.tidyEvery} 轮` : '关闭'
      const canEdit = data.canEdit !== false && !action
      const busy = data.busy || data.generating || data.settling || data.tidyRunning || data.backfillRunning || !!action
      const lastTidy = data.progress?.lastTidy || null
      const lastTidyStale = Boolean(lastTidy && Number.isInteger(lastTidy.toTurn) && lastTidy.toTurn > data.turn)
      const lastTidyShown = lastTidy && !lastTidyStale ? lastTidy : null
      const lastTidySummary = lastTidyShown && lastTidyShown.ok
        ? `上次整理：第 ${lastTidyShown.fromTurn ?? '?'}–${lastTidyShown.toTurn ?? '?'} 轮`
        : ''
      const lastTidyError = lastTidyShown && !lastTidyShown.ok
        ? (TIDY_ERROR_LABEL[lastTidyShown.error?.category] || '请稍后再试')
        : ''
      const visibleTables = (data.schema.tables || []).filter(table => table.hidden !== true)
      const tablesWithRows = visibleTables.filter(table => (rowsByTable[table.id] || []).length > 0)
      const activeEditing = editing && tablesWithRows.some(table => table.id === editing.tableId
        && (rowsByTable[table.id] || []).some(row => row.id === editing.id))
        ? editing : null

      const startEdit = (table, row, fieldKey) => {
        if (busy || activeEditing) return
        const values = {}
        for (const column of table.columns) {
          if (column.hidden === true) continue
          values[column.key] = row.values?.[column.key] || ''
        }
        setEditing({ tableId: table.id, id: row.id, fieldKey, values })
        setNotice(null)
      }
      const editField = (key, value) => {
        setEditing(prev => prev ? { ...prev, values: { ...prev.values, [key]: value } } : prev)
      }
      const saveEdit = async () => {
        if (!editing || action) return
        const done = await runAction('save', () => call(ui, 'update', {
          gameId, tableId: editing.tableId, id: editing.id, values: editing.values,
        }), '已保存')
        if (done) setEditing(null)
      }
      const pin = (table, row) => runAction('pin', () => call(ui, 'set-pin', {
        gameId, tableId: table.id, id: row.id, pinned: !row.pinned,
      }), row.pinned ? '已取消固定' : '已固定')
      const unpinEdit = (table, row) => runAction('unpin', () => call(ui, 'unpin-edit', {
        gameId, tableId: table.id, id: row.id,
      }), '已恢复自动更新')
      const remove = (table, row) => {
        if (busy) return
        if (typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(`确定删除「${table.title}」中的这条状态吗？删除后可通过回退找回。`)) return
        runAction('remove', () => call(ui, 'remove', { gameId, tableId: table.id, id: row.id }), '已删除')
      }
      const tidy = () => runAction('tidy', () => call(ui, 'tidy', { gameId }), '已开始整理')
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
        }), '已保存')
        if (done) setSummaryEdit(null)
      }
      const removeSummary = summary => {
        if (busy) return
        if (typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(`确定删除第 ${summary.round} 轮的纪要吗？`)) return
        runAction('summary-remove', () => call(ui, 'summary-remove', { gameId, round: summary.round }), '已删除')
      }
      const backfillSummaries = async () => {
        if (action || busy) return
        setAction('backfill-info'); setNotice(null)
        try {
          const info = await call(ui, 'summary-backfill-info', { gameId })
          if (!info.missing) {
            setNotice({ type: 'ok', text: '没有需要补齐的纪要。' })
            return
          }
          const prompt = `将分 ${info.batches} 次补齐缺少的 ${info.missing} 轮纪要，是否继续？`
          const ok = typeof window !== 'undefined' && typeof window.confirm === 'function' ? window.confirm(prompt) : true
          if (!ok) return
          await call(ui, 'summary-backfill', { gameId })
          setNotice({ type: 'ok', text: '已开始补齐纪要' })
        } catch (err) {
          setNotice({ type: 'error', text: messageOf(err) })
        } finally {
          setAction('')
          await reload(true)
        }
      }

      const dataContent = (!snapshot || ((snapshot.rowCount || 0) === 0))
        ? h('div', { className: 'tm-empty' }, '暂无状态记录。')
        : visibleTables.length === 0
          ? h('div', { className: 'tm-empty' }, '状态表已全部隐藏，可在「表设置」中恢复。')
          : tablesWithRows.length === 0
            ? h('div', { className: 'tm-empty' }, '暂无状态记录。')
            : h('div', { className: 'tm-content-list' }, tablesWithRows.map(table => h(TableSection, {
              key: table.id,
              table,
              rows: rowsByTable[table.id] || [],
              canEdit,
              editing: activeEditing,
              action,
              onStartEdit: startEdit,
              onEditField: editField,
              onCancelEdit: () => setEditing(null),
              onSaveEdit: saveEdit,
              onPin: pin,
              onUnpinEdit: unpinEdit,
              onDelete: remove,
            })))

      return h('div', { className: 'tm-panel' },
        h('div', { className: 'tm-card' },
          h('div', { className: 'tm-head' },
            h('div', { className: 'tm-title-row' },
              h('h3', { className: 'tm-title' }, '场记'),
              h('span', { className: 'tm-pill tm-pill-ok' }, '运行中')),
            h('button', { type: 'button', className: 'tm-btn tm-sm', disabled: !!action, onClick: () => setShowSettings(v => !v) },
              showSettings ? '收起设置' : '整理设置')),
          h('div', { className: 'tm-status-line' },
            h('span', null, tidyThrough ? `已记录到第 ${tidyThrough} 轮` : '尚未记录'),
            h('span', null, `自动整理：${autoText}`)),
          lastTidySummary ? h('div', { className: 'tm-meta' }, lastTidySummary) : null,
          data.gate?.backgroundActive
            ? h('div', { className: 'tm-hint tm-warn-text' }, '后台压缩尚未关闭，仍可能生成摘要。')
            : null,
          h('div', { className: 'tm-actions tm-primary-actions' },
            h('button', {
              type: 'button', className: 'tm-btn tm-primary', disabled: busy || !data.turn || !data.canEdit,
              onClick: tidy,
            }, action === 'tidy' || data.tidyRunning ? '正在整理…' : '立即整理'),
            data.generating || data.settling ? h('span', { className: 'tm-hint' }, '正在生成，请稍候。') : null),
          lastTidyError
            ? h('div', { className: 'tm-notice tm-error' }, h('span', null, `上次整理未保存：${lastTidyError}。`))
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

        h('section', { className: 'tm-section' },
          h('div', { className: 'tm-section-head' },
            h('h4', { className: 'tm-section-title' }, '剧情纪要'),
            h('span', { className: 'tm-count' }, `共 ${summaries.length} 条`)),
          h('div', { className: 'tm-actions' },
            h('button', {
              type: 'button', className: 'tm-btn tm-ghost tm-sm', disabled: busy || !canEdit || !!summaryEdit, onClick: startSummaryAdd,
            }, '新增纪要'),
            h('button', {
              type: 'button', className: 'tm-btn tm-primary tm-sm', disabled: busy || !canEdit || !data.turn || !!summaryEdit, onClick: backfillSummaries,
            }, data.backfillRunning || action === 'backfill-info' ? '正在补齐…' : '补齐纪要')),
          data.backfillRunning
            ? h('div', { className: 'tm-meta' }, data.backfillProgress
              ? `正在补齐：已完成 ${data.backfillProgress.done} / 共 ${data.backfillProgress.total} 轮`
              : '正在补齐…')
            : null,
          summaryEdit
            ? h('div', { className: 'tm-edit' },
              h('div', { className: 'tm-edit-title' }, summaryEdit.isNew ? '新增纪要' : `编辑第 ${summaryEdit.round} 轮纪要`),
              summaryEdit.isNew
                ? h('label', { className: 'tm-field' }, h('span', { className: 'tm-label' }, `轮次（1–${data.turn || '?'}）`),
                  h('input', {
                    className: 'tm-input tm-short', type: 'number', min: 1, max: data.turn || 1, value: summaryEdit.round, disabled: !!action,
                    onChange: event => setSummaryEdit(prev => prev ? ({ ...prev, round: event.target.value }) : prev),
                  }))
                : null,
              h('label', { className: 'tm-field' }, h('span', { className: 'tm-label' }, '概要'),
                h('input', {
                  className: 'tm-input', value: summaryEdit.overview, placeholder: '30 字以内', disabled: !!action,
                  onChange: event => setSummaryEdit(prev => prev ? ({ ...prev, overview: event.target.value }) : prev),
                })),
              h('label', { className: 'tm-field' }, h('span', { className: 'tm-label' }, '正文'),
                h('textarea', {
                  className: 'tm-input', rows: 5, value: summaryEdit.text, placeholder: '240–480 字', disabled: !!action,
                  onChange: event => setSummaryEdit(prev => prev ? ({ ...prev, text: event.target.value }) : prev),
                })),
              h('div', { className: 'tm-actions' },
                h('button', { type: 'button', className: 'tm-btn tm-primary tm-sm', disabled: !!action, onClick: saveSummaryEdit },
                  action === 'summary-save' ? '保存中…' : '保存'),
                h('button', { type: 'button', className: 'tm-btn tm-ghost tm-sm', disabled: !!action, onClick: () => setSummaryEdit(null) }, '取消')))
            : null,
          !summaries.length
            ? h('div', { className: 'tm-empty' }, '暂无纪要。')
            : h('div', { className: 'tm-rows' }, summaries.map(summary => {
              const opened = openSummary === summary.round
              return h('div', { className: 'tm-row tm-summary', key: summary.round },
                h('div', { className: 'tm-row-top tm-summary-head' },
                  h('div', { className: 'tm-summary-title' },
                    h('span', { className: 'tm-round' }, `第 ${summary.round} 轮`),
                    h('span', { className: 'tm-summary-overview' }, summary.overview)),
                  summary.edited ? h('span', { className: 'tm-flag tm-flag-edit' }, '已修改') : null),
                opened ? h('div', { className: 'tm-summary-body' }, summary.text) : null,
                h('div', { className: 'tm-actions tm-summary-actions' },
                  h('button', { type: 'button', className: 'tm-btn tm-ghost tm-sm', onClick: () => setOpenSummary(opened ? null : summary.round) }, opened ? '收起' : '展开'),
                  h('button', { type: 'button', className: 'tm-btn tm-ghost tm-sm', disabled: busy || !canEdit || !!summaryEdit, onClick: () => startSummaryEdit(summary) }, '编辑'),
                  h('button', { type: 'button', className: 'tm-btn tm-danger tm-sm', disabled: busy || !canEdit || !!summaryEdit, onClick: () => removeSummary(summary) }, '删除')))
            }))),

        h(TableArea, {
          ui, gameId, data, busy, action, runAction, content: dataContent,
          onClearEdit: () => setEditing(null),
        }))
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
