import type { EntryRow } from '@/data/types'

export const MODULE = 'quadrat'
export const ENTITY = '植被样方'
export const NAME = '植被样方'
export const OPERATION_TERM = "确认记录"
export const FIELDS = ["样方编号", "植被类型", "盖度", "登记编号", "负责人", "生效版本", "监测样地号", "领取状态", "器具状态", "现场员", "附注"]
export const REQUIRED_FIELDS = ["样方编号", "植被类型", "盖度"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认记录": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export const PICKUP_STATUSES = ["已领取", "未领取"]
export const EQUIPMENT_STATUSES = ["在库", "已出库", "已交回", "继续锁住"]

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
