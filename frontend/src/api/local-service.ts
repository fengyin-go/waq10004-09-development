import { MODULE_BY_KEY } from '@/data/modules'
import { allRows, listRows, resetRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow, ModuleMeta, OverviewResult, PageResult } from '@/data/types'
import { domainFor } from '@/domain'
import {
  HANDOVER_STORE_KEY,
  HANDOVER_ACTIONS,
  buildHandovers,
  handoverTransition,
  ledgerFrom,
  linkedQuadrat,
  nowStamp,
  plotNumbers,
} from '@/domain/retirement'

// 会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) {
    throw new Error(`没有登记名为 ${key} 的业务模块`)
  }
  return meta
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

export function listEntries(
  key: string,
  filters: Record<string, string> = {},
  page = 1,
  size = 0,
): PageResult {
  const rows = listRows(key)
  const matched = filterRows(rows, filters)
  // size > 0 时只渲染当前页：2600 条的样地清单也不会一次铺满浏览器。
  const pageSize = size > 0 ? Math.floor(size) : matched.length
  const safeSize = Math.max(1, pageSize)
  const totalPages = Math.max(1, Math.ceil(matched.length / safeSize))
  const safePage = Math.min(Math.max(1, Math.floor(page)), totalPages)
  const start = (safePage - 1) * safeSize
  const items = matched.slice(start, start + safeSize)
  const counts: Record<string, number> = {}
  for (const row of matched) counts[String(row.status)] = (counts[String(row.status)] ?? 0) + 1
  return {
    items,
    total: matched.length,
    totalAll: rows.length,
    page: safePage,
    size: safeSize,
    counts,
  }
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}

function numberToken(value: string): string {
  const matched = value.match(/(\d+)\s*$/)
  return matched ? matched[1].replace(/^0+(?=\d)/, '') : ''
}

/** 同号核对：显式编号相同，或编号尾部数字相同，都算同一块地。 */
export function samePlotNumber(left: string, right: string): boolean {
  if (!left || !right) return false
  if (left === right) return true
  const leftToken = numberToken(left)
  return Boolean(leftToken) && leftToken === numberToken(right)
}

function retiredPlotForQuadrat(quadrat: EntryRow): EntryRow | undefined {
  return listRows('plot').find(
    (plot) => plot.status === '已退役' && linkedQuadrat(quadrat, plot),
  )
}

/** 其它模块只认显式登记的样地号，避免仅凭编号尾号误伤无关记录。 */
function retiredPlotForExplicitLink(row: EntryRow): EntryRow | undefined {
  const explicit = [text(row['监测样地号']), text(row['样地编号'])].filter(Boolean)
  if (!explicit.length) return undefined
  return listRows('plot').find(
    (plot) => plot.status === '已退役' && plotNumbers(plot).some((number) => explicit.includes(number)),
  )
}

/**
 * 退役生效后同号地块停止派新活：登记新安排、对原单再次确认/提交都会被拦下。
 * 监测样地自身的退役动作由 retirePlot 校验；核对历史与查看领取依据不受影响。
 */
const POST_RETIRE_ALLOWED = new Set(['确认记录', '提交确认'])

/** 登记前的退役检查：植被样方按同号地块核对，其它模块只认显式样地号。 */
function retiredBlockFor(key: string, values: Record<string, string>): EntryRow | undefined {
  if (key === 'plot') return undefined
  if (key === 'quadrat') {
    // 显式填了样地号就按样地号核对；没填则按样方登记的样地/登记编号核对同号地块。
    const draft = { status: '草稿', pending: true, abnormal: false, ...values } as unknown as EntryRow
    return retiredPlotForQuadrat(draft)
  }
  return retiredPlotForExplicitLink(values as unknown as EntryRow)
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  const missing = domainFor(key).validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  // 退役生效后同号地块停止派新活：不再登记新的样方申请或采样安排。
  const retired = retiredBlockFor(key, values)
  if (retired) {
    const number = text(retired['样地编号']) || text(retired['登记编号'])
    return {
      ok: false,
      message: `监测样地 ${number} 已退役，同号地块停止派新活`,
    }
  }
  const rows = listRows(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  saveRows(key, [...rows, entry])
  return { ok: true, message: `${meta.entity}已登记` }
}

function linkedQuadratRows(plot: EntryRow): EntryRow[] {
  return listRows('quadrat').filter((quadrat) => linkedQuadrat(quadrat, plot))
}

function writeHandovers(rows: EntryRow[]): void {
  saveRows(HANDOVER_STORE_KEY, rows)
}

export function listHandovers(filters: Record<string, string> = {}): EntryRow[] {
  return filterRows(listRows(HANDOVER_STORE_KEY), filters)
}

export function listLedger(filters: Record<string, string> = {}): EntryRow[] {
  return filterRows(ledgerFrom(listRows('plot'), listRows(HANDOVER_STORE_KEY)), filters)
}

/** 凭旧监测样地号还原当时发生的领取：历史交班单与台账都按原号保留。 */
export function lookupPickups(plotNumber: string): EntryRow[] {
  const key = text(plotNumber)
  if (!key) return []
  return listLedger().filter(
    (row) =>
      samePlotNumber(text(row['监测样地号']), key) || text(row['交班单号']) === key || text(row['原单号']) === key,
  )
}
/** 退役时生成交班单：区分已领复查与未领取的样方申请，并把领取依据拍照留存。 */
function retirePlot(index: number, rows: EntryRow[], action: string): ActionResult {
  const meta = moduleMeta('plot')
  const row = rows[index]
  if (row.status !== '已确认') {
    return { ok: false, message: `监测样地当前状态「${row.status}」，只有已确认的样地才能办理退役` }
  }
  const stamp = nowStamp()
  const existing = listRows(HANDOVER_STORE_KEY)
  const quadrats = linkedQuadratRows(row)
  const active = quadrats.filter((quadrat) => quadrat.status !== '已撤回')
  const nextId = Math.max(0, ...existing.map((item) => Number(item.id) || 0)) + 1
  const created = buildHandovers(row, active, nextId, stamp)
  if (created.length) writeHandovers([...existing, ...created])

  const updated: EntryRow = {
    ...row,
    status: '已退役',
    pending: false,
    abnormal: false,
    '退役前状态': row.status,
    '退役时间': stamp,
    '退役交班单': created.map((item) => text(item['交班单号'])).join('、'),
  }
  const next = [...rows]
  next[index] = updated
  saveRows('plot', next)
  return {
    ok: true,
    message: `${meta.entity}已${action}，生成退役交班单 ${created.length} 张`,
  }
}

/** 退役交班单办结：交回器具并关单，或在旧义务下继续锁住器具完成收尾。 */
export function runHandoverAction(id: number, action: string): ActionResult {
  if (!HANDOVER_ACTIONS.includes(action)) {
    return { ok: false, message: `退役交班单没有登记「${action}」这个动作` }
  }
  const handovers = listRows(HANDOVER_STORE_KEY)
  const index = handovers.findIndex((item) => Number(item.id) === Number(id))
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的退役交班单` }
  }
  const transition = handoverTransition(handovers[index], action)
  if (!transition) {
    return {
      ok: false,
      message:
        text(handovers[index]['领取状态']) === '未领取'
          ? '未领取的样方申请没有在途器具，应选择「交回器具并关单」'
          : '该退役交班单已经办结，不能重复处理',
    }
  }
  const updated: EntryRow = {
    ...handovers[index],
    status: transition.status,
    pending: false,
    abnormal: false,
    '当班处理': transition.handling,
    '器具状态': transition.equipment,
    '办结时间': nowStamp(),
  }
  const nextHandovers = [...handovers]
  nextHandovers[index] = updated
  writeHandovers(nextHandovers)

  // 凭旧监测样地号还原当时领件依据：已完成的申请也保留原始领取快照。
  const quadrats = listRows('quadrat')
  const quadratIndex = quadrats.findIndex(
    (quadrat) =>
      text(quadrat['样方编号']) === text(updated['样方申请号']) ||
      text(quadrat['登记编号']) === text(updated['样方申请号']),
  )
  if (quadratIndex >= 0) {
    const quadrat = quadrats[quadratIndex]
    const nextQuadrat: EntryRow = {
      ...quadrat,
      '器具状态': transition.equipment,
      '领取依据': text(quadrat['领取依据']) || text(updated['领取依据']),
      '领取快照': text(quadrat['领取快照']) || text(updated['领取依据']),
      '退役交班单': text(updated['交班单号']),
      '当班处理': transition.handling,
    }
    const nextQuadrats = [...quadrats]
    nextQuadrats[quadratIndex] = nextQuadrat
    saveRows('quadrat', nextQuadrats)
  }
  return { ok: true, message: `退役交班单已${action}，当前状态「${transition.status}」` }
}

/** 退役后原样方单不再产生新的确认/提交；办结只能走退役交班单。 */
function guardedQuadratAction(row: EntryRow, action: string): ActionResult | null {
  if (action !== '确认记录' && action !== '提交确认') return null
  const plot = retiredPlotForQuadrat(row)
  if (!plot) return null
  const number = text(plot['样地编号']) || text(plot['登记编号'])
  return {
    ok: false,
    message: `监测样地 ${number} 已退役，现场退役与领取同时提交时请凭退役交班单办结`,
  }
}

/** 通用退役检查：样地退役生效后，同号地块的其它模块原单不再执行新的确认类动作。 */
function guardedRetiredAction(key: string, row: EntryRow, action: string): ActionResult | null {
  if (key === 'plot' || key === 'quadrat' || POST_RETIRE_ALLOWED.has(action)) return null
  const plot = retiredPlotForExplicitLink(row)
  if (!plot) return null
  const number = text(plot['样地编号']) || text(plot['登记编号'])
  return {
    ok: false,
    message: `监测样地 ${number} 已退役，同号地块停止派新活`,
  }
}

export function runAction(key: string, id: number, action: string): ActionResult {
  const meta = moduleMeta(key)
  const target = domainFor(key).actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  if (key === 'plot') {
    if (action === meta.handover?.retireAction) {
      return retirePlot(index, rows, action)
    }
    if (action === '撤回记录' && rows[index].status === '已退役') {
      return { ok: false, message: '样地退役已生效，不能再撤回原确认记录' }
    }
  }
  if (key === 'quadrat') {
    const blocked = guardedQuadratAction(rows[index], action)
    if (blocked) return blocked
  }
  const retiredBlocked = guardedRetiredAction(key, rows[index], action)
  if (retiredBlocked) return retiredBlocked
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = rows[index][hold.match_field]
    if (!link || listRows(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...rows[index],
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)
  return { ok: true, message: `${meta.entity}已${action}，当前状态「${target}」` }
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  if (key === 'plot') resetRows(HANDOVER_STORE_KEY)
  return listEntries(key)
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const header = ['id', ...meta.fields, 'status']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterRows(listRows(key), filters)) {
    lines.push([row.id, ...meta.fields.map((field) => row[field] ?? ''), row.status].map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: `\uFEFF${lines.join('\n')}` }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = rows[meta.key] ?? []
    return {
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}


export function getOverview() {
  const all = allRows()
  const plots = all['plot'] || []
  const quadrats = all['quadrat'] || []
  const wildlifes = all['wildlife'] || []
  const summaries = all['summary'] || []
  const species = [...new Set(wildlifes.map(w => w['物种名称']).filter(Boolean))]
  return {
    totalPlots: plots.length,
    confirmedPlots: plots.filter(p => p.status === '已确认').length,
    retiredPlots: plots.filter(p => p.status === '已退役').length,
    pendingQuadrats: quadrats.filter(q => q.pending).length,
    speciesCount: species.length,
    summariesCompleted: summaries.filter(s => s.status === '已确认').length,
  }
}
