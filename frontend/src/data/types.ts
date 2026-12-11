/** 工作台的记录、分页结果与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  /** 列表主行上展示的动作，以及退役交班单等从属单据上的动作。 */
  actions: string[]
  actionTargets: Record<string, string>
  hold?: { action: string; source: string; match_field: string; source_status: string; message: string } | null
  /** 退役交班单：主单退役后，下一班逐条办结旧安排时的从属单据字段。 */
  handover?: ModuleHandoverMeta | null
  /** 监测台账：主单与从属单据合并成一条可核对的实际记录。 */
  ledger?: ModuleLedgerMeta | null
  metrics: string[]
}

export type ModuleHandoverMeta = {
  /** 在主单上触发退役、生成交班单的动作名。 */
  retireAction: string
  /** 从属单据参与主体关联时使用的字段。 */
  fields: string[]
  /** 交班单只读地展示、用于核对来源主单的字段。 */
  subjectFields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  /** 未领样方被交回器具时的办结状态与动作。 */
  reclaimStatus: string
  reclaimAction: string
  /** 已领复查继续按旧义务收尾时的状态与动作。 */
  keepStatus: string
  keepAction: string
}

export type ModuleLedgerMeta = {
  fields: string[]
  /** 台账里「本班实办」一栏的取值说明。 */
  outcomeField: string
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
  /** 当前筛选条件下的状态计数，供列表分页时仍能显示全量统计。 */
  counts?: Record<string, number>
  /** 分页之外的总条数（未筛选时与 total 相同）。 */
  totalAll?: number
}

export type ActionResult = {
  ok: boolean
  message: string
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}
