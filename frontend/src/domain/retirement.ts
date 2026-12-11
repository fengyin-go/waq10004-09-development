import type { EntryRow } from '@/data/types'

// 退役交班单是监测样地退役时生成的从属单据：下一班凭它逐条结束旧安排。
// 这里只放纯函数与常量，读写落盘统一由 local-service 负责。

export const HANDOVER_STORE_KEY = 'plot_handover'

export const HANDOVER_FIELDS = [
  '交班单号',
  '原监测样地号',
  '样方申请号',
  '复查编号',
  '事项',
  '领取状态',
  '原单状态',
  '领取依据',
  '现场员',
  '当班处理',
  '器具状态',
  '发生时间',
  '附注',
]

export const HANDOVER_STATUS = {
  todo: '待办',
  returned: '已交回器具',
  keep: '继续收尾',
} as const

export const HANDOVER_STATUSES = [
  HANDOVER_STATUS.todo,
  HANDOVER_STATUS.returned,
  HANDOVER_STATUS.keep,
]

export const HANDOVER_RETURN_ACTION = '交回器具并关单'
export const HANDOVER_KEEP_ACTION = '继续收尾'
export const HANDOVER_ACTIONS = [HANDOVER_RETURN_ACTION, HANDOVER_KEEP_ACTION]

// 台账口径：主单、交班单与历史领取依据合并成一张可核对的表。
export const LEDGER_FIELDS = [
  '监测样地号',
  '事项',
  '原单号',
  '原单状态',
  '领取状态',
  '领取依据',
  '本班实办',
  '器具状态',
  '交班单号',
  '发生时间',
]

export type QuadratPickup = '已领取' | '未领取'

export type HandoverItem = {
  action: string
  status: string
  handling: string
  equipment: string
}

export function nowStamp(date = new Date()): string {
  const pad = (value: number, size = 2) => String(value).padStart(size, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}

/** 取出用于核对的历史编号（旧监测样地号在退役后仍然有效）。 */
export function plotNumbers(plot: EntryRow): string[] {
  return [text(plot['样地编号']), text(plot['登记编号'])].filter(Boolean)
}

/**
 * 判断一条样方申请是否挂在这块样地上。
 * 优先用显式登记样地号；没有显式字段时，再用登记编号与旧监测样地号做同号核对。
 * 只做整号比对，避免把无关的样方编号尾号误认成同一块地。
 */
export function linkedQuadrat(quadrat: EntryRow, plot: EntryRow): boolean {
  const explicit = text(quadrat['监测样地号']) || text(quadrat['样地编号'])
  const numbers = plotNumbers(plot)
  if (explicit) {
    return numbers.includes(explicit)
  }
  const candidates = [text(quadrat['登记编号']), text(quadrat['样方编号'])].filter(Boolean)
  return candidates.some((candidate) => numbers.includes(candidate))
}

/** 各种叫法归一到「已领取 / 未领取」两态，交班单的区分口径始终一致。 */
export function pickupOf(quadrat: EntryRow): QuadratPickup {
  const explicit = text(quadrat['领取状态'])
  if (explicit) {
    if (/未领|未取|未接|待领/.test(explicit)) return '未领取'
    if (/已领|已取|已接/.test(explicit)) return '已领取'
  }
  // 其次看器具是否真的出库；再次看现场员是否签字领走。
  const equipment = text(quadrat['器具状态'])
  if (equipment && /已交回|在库|未领|待领|未出库|库存/.test(equipment)) return '未领取'
  if (equipment) return '已领取'
  if (text(quadrat['现场员'])) return '已领取'
  return quadrat.status === '已确认' ? '已领取' : '未领取'
}

export function itemOf(quadrat: EntryRow, pickup: QuadratPickup): string {
  // 交班单先按「已领接件 / 未领样方」分栏，再标明是不是已完成的复查。
  if (pickup === '未领取') return '未领样方申请'
  return quadrat.status === '已确认' ? '已领接件·复查' : '已领接件·样方申请'
}

function initialEquipment(quadrat: EntryRow, pickup: QuadratPickup): string {
  if (pickup === '未领取') return '在库'
  return text(quadrat['器具状态']) || '使用中'
}

/** 把退役时的领取依据拍照，之后样方状态再变也能还原。 */
export function pickupEvidence(quadrat: EntryRow, pickup: QuadratPickup): string {
  const receipt = text(quadrat['登记编号']) || text(quadrat['样方编号'])
  const worker = text(quadrat['现场员'])
  if (pickup === '未领取') {
    return `未领取：样方申请 ${text(quadrat['样方编号'])} 未出库`
  }
  const equipment = text(quadrat['器具状态'])
  if (equipment) return `已领取：${equipment}（回执 ${receipt}）`
  if (worker) return `已领取：采样箱交 ${worker}（回执 ${receipt}）`
  return `已领取：回执 ${receipt}`
}

export function buildHandovers(
  plot: EntryRow,
  quadrats: EntryRow[],
  nextId: number,
  stamp: string,
): EntryRow[] {
  const number = text(plot['样地编号']) || text(plot['登记编号'])
  const result: EntryRow[] = []
  let id = nextId
  for (const quadrat of quadrats) {
    const pickup = pickupOf(quadrat)
    const item = itemOf(quadrat, pickup)
    const worker = text(quadrat['现场员']) || text(plot['负责人'])
    const handoverNumber = `HANDOVER-${String(plot.id).padStart(4, '0')}-${String(quadrat.id).padStart(4, '0')}`
    result.push({
      id: id++,
      status: HANDOVER_STATUS.todo,
      pending: true,
      abnormal: false,
      '交班单号': handoverNumber,
      '原监测样地号': number,
      '样方申请号': text(quadrat['样方编号']) || text(quadrat['登记编号']),
      '复查编号': item === '已领接件·复查' ? text(quadrat['登记编号']) || text(quadrat['样方编号']) : '',
      '事项': item,
      '领取状态': pickup,
      '原单状态': quadrat.status,
      '领取依据': pickupEvidence(quadrat, pickup),
      '现场员': worker,
      '当班处理': '',
      '器具状态': initialEquipment(quadrat, pickup),
      '发生时间': stamp,
      '附注': text(quadrat['附注']),
    })
  }
  return result
}

/** 交班单允许的下一手：交回器具并关单，或在旧义务下继续锁住器具收尾。 */
export function handoverTransition(row: EntryRow, action: string): HandoverItem | null {
  if (row.status !== HANDOVER_STATUS.todo) return null
  const picked = text(row['领取状态']) === '已领取'
  if (action === HANDOVER_RETURN_ACTION) {
    return {
      action,
      status: HANDOVER_STATUS.returned,
      handling: picked ? '交回器具并关单' : '未领取，关单',
      equipment: picked ? '已交回' : '在库',
    }
  }
  if (action === HANDOVER_KEEP_ACTION) {
    // 继续收尾只承接已领出的器具；未领取的申请没有在途器具，应先交回关单。
    if (!picked) return null
    return {
      action,
      status: HANDOVER_STATUS.keep,
      handling: '继续收尾（不涉及新采样）',
      equipment: '继续锁住',
    }
  }
  return null
}

export function ledgerFrom(plotRows: EntryRow[], handovers: EntryRow[]): EntryRow[] {
  const byNumber = new Map<string, EntryRow>()
  for (const plot of plotRows) {
    for (const number of plotNumbers(plot)) byNumber.set(number, plot)
  }
  const rows: EntryRow[] = []
  for (const item of handovers) {
    const number = text(item['原监测样地号'])
    const plot = byNumber.get(number)
    rows.push({
      id: Number(item.id),
      status: item.status,
      pending: item.pending,
      abnormal: false,
      '监测样地号': number,
      '事项': text(item['事项']),
      '原单号': text(item['样方申请号']),
      '原单状态': text(item['原单状态']),
      '领取状态': text(item['领取状态']),
      '领取依据': text(item['领取依据']),
      '本班实办': text(item['当班处理']) || '待办',
      '器具状态': text(item['器具状态']),
      '交班单号': text(item['交班单号']),
      '发生时间': text(item['发生时间']),
      '负责人': text(plot?.['负责人']),
    })
  }
  // 样地退役本身也是一条台账：生效前的已确认状态要留痕，便于旧号核对。
  for (const plot of plotRows) {
    if (plot.status !== '已退役') continue
    const number = text(plot['样地编号']) || text(plot['登记编号'])
    const stamp = text(plot['退役时间'])
    rows.push({
      id: 100000 + Number(plot.id),
      status: '已退役',
      pending: false,
      abnormal: false,
      '监测样地号': number,
      '事项': '样地退役',
      '原单号': text(plot['登记编号']) || number,
      '原单状态': text(plot['退役前状态']) || '已确认',
      '领取状态': '—',
      '领取依据': '—',
      '本班实办': '退役生效',
      '器具状态': '—',
      '交班单号': '',
      '发生时间': stamp,
      '负责人': text(plot['负责人']),
    })
  }
  return rows
}
