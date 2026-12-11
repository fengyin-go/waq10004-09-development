import type { EntryRow } from '@/data/types'

export const MODULE = 'plot'
export const ENTITY = '监测样地'
export const NAME = '监测样地'
export const OPERATION_TERM = "确认记录"
export const FIELDS = ["样地编号", "样地类型", "所在区域", "登记编号", "负责人", "生效版本", "退役交班单", "附注"]
export const REQUIRED_FIELDS = ["样地编号", "样地类型", "所在区域"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回", "已退役"]
export const ACTION_RULES: Record<string, string> = {"确认记录": "已确认", "提交确认": "待确认", "撤回记录": "已撤回", "办理退役": "已退役"}

/** 退役动作只对已经生效的确认记录开放。 */
export const RETIRE_ACTION = "办理退役"
export const RETIRE_STATUS = "已退役"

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
