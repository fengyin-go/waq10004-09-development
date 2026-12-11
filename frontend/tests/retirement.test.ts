import { describe, it, expect, beforeEach } from 'vitest'
import {
  createEntry,
  listEntries,
  listHandovers,
  listLedger,
  lookupPickups,
  runAction,
  runHandoverAction,
} from '@/api/local-service'
import { resetRows } from '@/data/local-store'
import { MODULES } from '@/data/modules'

// 退役状态流转与退役交班单的端到端约束。
function resetAll() {
  MODULES.forEach((m) => resetRows(m.key))
  resetRows('plot_handover')
}

function seedQuadrat(values: Record<string, string>) {
  const result = createEntry('quadrat', {
    样方编号: 'QUAD-0003',
    植被类型: '针叶林',
    盖度: '80%',
    监测样地号: 'PLOT-0003',
    ...values,
  })
  expect(result.ok).toBe(true)
  const rows = listEntries('quadrat').items
  return rows[rows.length - 1]
}

describe('监测样地退役流转', () => {
  beforeEach(resetAll)

  it('已确认样地办理退役后生成退役交班单，并区分已领复查与未领取申请', () => {
    const picked = seedQuadrat({
      样方编号: 'QUAD-0003',
      登记编号: 'QUAD-0003',
      领取状态: '已领取',
      器具状态: '已出库',
      现场员: '李现场',
    })
    // 已完成的复查：先确认记录，退役时按「已领接件·复查」进入交班单。
    expect(runAction('quadrat', Number(picked.id), '确认记录').ok).toBe(true)
    seedQuadrat({
      样方编号: 'QUAD-0004',
      登记编号: 'QUAD-0004',
      领取状态: '未领取',
      器具状态: '在库',
    })

    const result = runAction('plot', 3, '办理退役')
    expect(result.ok).toBe(true)

    const plot = listEntries('plot').items.find((row) => Number(row.id) === 3)
    expect(plot?.status).toBe('已退役')

    const handovers = listHandovers()
    expect(handovers.length).toBeGreaterThanOrEqual(2)
    const items = handovers.map((row) => String(row['事项']))
    expect(items).toContain('已领接件·复查')
    expect(items).toContain('未领样方申请')
    // 领取状态与器具实际去向一一对应：未领取的不可能带着在途采样箱。
    handovers.forEach((row) => {
      expect(row.status).toBe('待办')
      if (row['领取状态'] === '未领取') expect(row['器具状态']).toBe('在库')
      if (row['领取状态'] === '已领取') expect(row['领取依据']).toContain('已领取')
    })
  })

  it('只有已确认的样地能办理退役', () => {
    const result = runAction('plot', 1, '办理退役')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('只有已确认')
  })

  it('退役生效后同号地块停止派新活', () => {
    runAction('plot', 3, '办理退役')
    const fresh = createEntry('quadrat', {
      样方编号: 'QUAD-9999',
      植被类型: '阔叶林',
      盖度: '60%',
      登记编号: 'PLOT-0003',
    })
    expect(fresh.ok).toBe(false)
    expect(fresh.message).toContain('已退役')
  })

  it('未领取申请只能交回关单，已领取的可在旧义务下继续锁住器具收尾', () => {
    seedQuadrat({ 样方编号: 'QUAD-0003', 登记编号: 'QUAD-0003', 领取状态: '已领取', 器具状态: '已出库', 现场员: '李现场' })
    seedQuadrat({ 样方编号: 'QUAD-0004', 登记编号: 'QUAD-0004', 领取状态: '未领取', 器具状态: '在库' })
    runAction('plot', 3, '办理退役')

    const all = listHandovers()
    const picked = all.find((row) => String(row['样方申请号']) === 'QUAD-0003')!
    const unpicked = all.find((row) => String(row['样方申请号']) === 'QUAD-0004')!
    const pickedRow = picked
    const unpickedRow = unpicked

    const badReclaim = runHandoverAction(Number(unpickedRow.id), '继续收尾')
    expect(badReclaim.ok).toBe(false)

    const returned = runHandoverAction(Number(unpickedRow.id), '交回器具并关单')
    expect(returned.ok).toBe(true)
    const kept = runHandoverAction(Number(pickedRow.id), '继续收尾')
    expect(kept.ok).toBe(true)

    const after = listHandovers()
    expect(after.find((row) => Number(row.id) === Number(unpickedRow.id))?.status).toBe('已交回器具')
    const keptRow = after.find((row) => Number(row.id) === Number(pickedRow.id))
    expect(keptRow?.status).toBe('继续收尾')
    expect(keptRow?.['器具状态']).toBe('继续锁住')
  })

  it('办结后台账显示实际归还或继续收尾的那一件', () => {
    seedQuadrat({ 样方编号: 'QUAD-0003', 登记编号: 'QUAD-0003', 领取状态: '已领取', 器具状态: '已出库', 现场员: '李现场' })
    seedQuadrat({ 样方编号: 'QUAD-0004', 登记编号: 'QUAD-0004', 领取状态: '未领取', 器具状态: '在库' })
    runAction('plot', 3, '办理退役')
    const all = listHandovers()
    const unpicked = all.find((row) => String(row['样方申请号']) === 'QUAD-0004')!
    const picked = all.find((row) => String(row['样方申请号']) === 'QUAD-0003')!

    runHandoverAction(Number(unpicked.id), '交回器具并关单')
    runHandoverAction(Number(picked.id), '继续收尾')

    const ledger = listLedger()
    const returned = ledger.find((row) => Number(row.id) === Number(unpicked.id))
    const kept = ledger.find((row) => Number(row.id) === Number(picked.id))
    expect(returned?.['本班实办']).toContain('未领取')
    expect(returned?.['器具状态']).toBe('在库')
    expect(kept?.['本班实办']).toContain('继续收尾')
    expect(kept?.['器具状态']).toBe('继续锁住')
  })

  it('已结束的年度采样仍能凭旧监测样地号核对当年领取', () => {
    seedQuadrat({ 样方编号: 'QUAD-0003', 登记编号: 'QUAD-0003', 领取状态: '已领取', 器具状态: '已出库', 现场员: '李现场' })
    runAction('plot', 3, '办理退役')
    runHandoverAction(Number(listHandovers()[0].id), '交回器具并关单')

    const restored = lookupPickups('PLOT-0003')
    expect(restored.length).toBeGreaterThan(0)
    expect(restored.some((row) => String(row['事项']).includes('复查') || String(row['事项']).includes('样方'))).toBe(true)
    expect(restored.every((row) => String(row['监测样地号']) === 'PLOT-0003')).toBe(true)
  })

  it('退役后原样方单不再继续确认，也不能撤回已退役样地', () => {
    const quadrat = seedQuadrat({ 样方编号: 'QUAD-0003', 登记编号: 'QUAD-0003', 领取状态: '已领取', 器具状态: '已出库' })
    runAction('plot', 3, '办理退役')
    const blocked = runAction('quadrat', Number(quadrat.id), '确认记录')
    expect(blocked.ok).toBe(false)
    const withdraw = runAction('plot', 3, '撤回记录')
    expect(withdraw.ok).toBe(false)
  })
})

describe('2600 条清单的分页与动作', () => {
  beforeEach(resetAll)

  it('大清单按页返回并保留全量状态计数', () => {
    const rows = listEntries('plot', {}, 1, 50)
    expect(rows.items.length).toBeLessThanOrEqual(50)
    expect(rows.total).toBe(3)
    expect(rows.counts?.['已确认']).toBe(1)
  })

  it('撤回后状态只影响目标记录', () => {
    const result = runAction('plot', 3, '撤回记录')
    expect(result.ok).toBe(true)
    const row = listEntries('plot').items.find((item) => Number(item.id) === 3)
    expect(row?.status).toBe('已撤回')
    expect(row?.abnormal).toBe(true)
  })
})
