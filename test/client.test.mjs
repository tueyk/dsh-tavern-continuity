import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const CLIENT_FILE = new URL('../client.js', import.meta.url)

test('client.js 注册模块、面板与结构清洁', () => {
  let definition = null
  const window = {
    __ModuleLoader__: { load(def) { definition = def } },
  }
  const React = {
    createElement(...args) { return args },
    useState(value) { return [value, () => {}] },
    useEffect() {},
    useCallback(fn) { return fn },
  }
  const sandbox = {
    window,
    console,
    Math,
    Date,
    JSON,
    Map,
    Set,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Error,
    Promise,
    RegExp,
  }
  vm.runInNewContext(readFileSync(CLIENT_FILE, 'utf8'), sandbox, { filename: 'client.js' })
  assert.ok(definition, 'client.js 应调用 __ModuleLoader__.load')
  const loaded = definition.factory(id => {
    if (id === 'react') return React
    throw new Error('Unexpected require: ' + id)
  })
  assert.equal(loaded.name, 'dsh-tavern-continuity')
  assert.equal(loaded.inject.length, 1)
  assert.equal(loaded.inject[0], 'tavernUi')

  let panel = null
  loaded.apply({
    tavernUi: {
      apiVersion: 13,
      registerPanel(def) { panel = def },
    },
  })
  assert.ok(panel)
  assert.equal(panel.id, 'state')
  assert.equal(panel.title, '场记')

  const clean = loaded.__test.cleanSchemaDraft({
    tables: [
      {
        id: 'hero', title: ' 主角 ', single: true, isNew: true,
        enabled: false, hidden: false, note: ' 记主角 ', addRule: ' 新 ', setRule: ' 改 ', removeRule: ' 删 ',
        columns: [{ key: 'identity', label: ' 身份 ', hidden: true, isNew: true }],
      },
      { id: 'factions', title: '势力', single: false, hidden: true, isNew: true, columns: [{ key: 'name', label: '名称', isNew: true }] },
    ],
  })
  assert.equal(JSON.stringify(clean), JSON.stringify({
    tables: [
      {
        id: 'hero', title: '主角', single: true, enabled: false, hidden: false,
        note: '记主角', addRule: '新', setRule: '改', removeRule: '删',
        columns: [{ key: 'identity', label: '身份', hidden: true }],
      },
      {
        id: 'factions', title: '势力', single: false, enabled: true, hidden: true,
        note: '', addRule: '', setRule: '', removeRule: '',
        columns: [{ key: 'name', label: '名称', hidden: false }],
      },
    ],
  }))
})
