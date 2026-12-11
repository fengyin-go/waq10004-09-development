<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
      <label class="filter-item page-size">
        <span>每页</span>
        <select v-model.number="pageSize" data-testid="page-size" @change="changePageSize">
          <option :value="25">25</option>
          <option :value="50">50</option>
          <option :value="100">100</option>
        </select>
      </label>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div class="pager" data-testid="pager">
      <button class="btn ghost" data-testid="page-prev" type="button" :disabled="page <= 1" @click="goPage(page - 1)">上一页</button>
      <span data-testid="page-info">第 {{ page }} / {{ pageCount }} 页 · 共 {{ total }} 条</span>
      <button class="btn ghost" data-testid="page-next" type="button" :disabled="page >= pageCount" @click="goPage(page + 1)">下一页</button>
    </div>

    <section v-if="meta.handover" class="sub-panel" data-testid="handover-panel">
      <header class="sub-head">
        <h3>退役交班单</h3>
        <p class="page-desc">样地退役后，下一班凭交班单分清已领复查与未领取的样方申请，逐条结束旧安排。</p>
      </header>
      <div class="table-scroll"><table class="data-table">
        <thead>
          <tr>
            <th v-for="column in meta.handover.fields" :key="column">{{ column }}</th>
            <th>当前状态</th>
            <th>可执行动作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="item in handovers"
            :key="`handover-${item.id}`"
            :data-testid="`handover-${item.id}`"
            :data-status="String(item.status)"
          >
            <td v-for="column in meta.handover.fields" :key="column">{{ item[column] || '—' }}</td>
            <td>{{ item.status }}</td>
            <td class="row-actions">
              <button
                v-for="action in handoverActions(item)"
                :key="action"
                class="link"
                type="button"
                :data-testid="`handover-action-${item.id}-${action}`"
                :disabled="item.status !== meta.handover.statuses[0]"
                @click="runHandover(action, item)"
              >
                {{ action }}
              </button>
            </td>
          </tr>
          <tr v-if="!handovers.length">
            <td :colspan="meta.handover.fields.length + 2" class="empty-state">
              还没有退役交班单，办理样地退役后生成
            </td>
          </tr>
        </tbody>
      </table></div>
    </section>

    <section v-if="meta.ledger" class="sub-panel" data-testid="ledger-panel">
      <header class="sub-head">
        <h3>监测台账</h3>
        <p class="page-desc">按监测样地号核对本班实办：实际归还的器具、继续收尾的旧义务与已结束年度的领取都留痕。</p>
        <label class="filter-item">
          <span>按旧监测样地号核对领取</span>
          <input v-model="ledgerQuery" data-testid="ledger-query" placeholder="如 PLOT-0003" />
        </label>
      </header>
      <div class="table-scroll"><table class="data-table">
        <thead>
          <tr>
            <th v-for="column in meta.ledger.fields" :key="column">{{ column }}</th>
            <th>当前状态</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="item in ledgers"
            :key="`ledger-${item.id}`"
            :data-testid="`ledger-${item.id}`"
            :data-status="String(item.status)"
          >
            <td v-for="column in meta.ledger.fields" :key="column">{{ item[column] || '—' }}</td>
            <td>{{ item.status }}</td>
          </tr>
          <tr v-if="!ledgers.length">
            <td :colspan="meta.ledger.fields.length + 1" class="empty-state">
              台账暂无可核对记录
            </td>
          </tr>
        </tbody>
      </table></div>
    </section>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
      <span v-if="noticeMessage" class="notice-text" data-testid="notice">{{ noticeMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  createEntry,
  downloadEntries,
  listEntries,
  listHandovers,
  listLedger,
  lookupPickups,
  moduleMeta,
  runAction as applyAction,
  runHandoverAction,
} from '@/api/local-service'
import type { EntryRow } from '@/data/types'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const page = ref(1)
const pageCount = ref(1)
const pageSize = ref(50)
const statusCounts = ref<Record<string, number>>({})
const handovers = ref<EntryRow[]>([])
const ledgerRows = ref<EntryRow[]>([])
const ledgerQuery = ref('')
const errorMessage = ref('')
const noticeMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})

const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  {
    label: meta.metrics[1],
    value: statusCounts.value[meta.statuses[1]] ?? 0,
  },
  {
    label: meta.metrics[2],
    value:
      statusCounts.value[meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1]] ?? 0,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: statusCounts.value[status] ?? 0,
  })),
)
const ledgers = computed(() => {
  const key = ledgerQuery.value.trim()
  if (!key) return ledgerRows.value
  return lookupPickups(key)
})

function handoverActions(item: EntryRow): string[] {
  const rule = meta.handover
  if (!rule) return []
  // 未领取的申请没有在途器具，只能交回关单；已领取的可交回或继续收尾。
  if (String(item['领取状态']) === '未领取') return [rule.reclaimAction]
  return rule.actions
}

function resetFilters() {
  filters.value = {}
  page.value = 1
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    page.value = 1
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

function changePageSize() {
  page.value = 1
  void reload()
}

function goPage(target: number) {
  page.value = Math.min(Math.max(1, target), pageCount.value)
  void reload()
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  noticeMessage.value = ''
  // 先把第一个定时任务交给浏览器：按钮按压反馈立即上屏，2600 条清单的重写入不挡在它前面。
  await new Promise<void>((resolve) => window.setTimeout(resolve, 0))
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    noticeMessage.value = result.message
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

async function runHandover(action: string, item: EntryRow) {
  errorMessage.value = ''
  noticeMessage.value = ''
  await new Promise<void>((resolve) => window.setTimeout(resolve, 0))
  try {
    const result = runHandoverAction(Number(item.id), action)
    if (!result.ok) throw new Error(result.message)
    noticeMessage.value = result.message
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '交班单办理失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value, page.value, pageSize.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
    page.value = payload.page
    pageCount.value = Math.max(1, Math.ceil(payload.total / Math.max(1, payload.size)))
    statusCounts.value = payload.counts ?? {}
    if (meta.handover) {
      handovers.value = listHandovers()
    }
    if (meta.ledger) {
      ledgerRows.value = listLedger()
    }
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(reload)
</script>

<style scoped>
.page-size select {
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px;
  font: inherit;
}
.pager {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 10px;
  font-size: 12px;
  color: var(--muted);
}
.sub-panel {
  margin-top: 26px;
  border-top: 2px solid var(--border);
  padding-top: 14px;
}
.sub-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
}
.sub-head h3 {
  margin: 0;
  font-size: 18px;
}
.sub-head .page-desc {
  flex: 1 1 320px;
  margin: 0;
}
.notice-text {
  color: #175849;
}
</style>
