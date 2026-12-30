<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { ChatHistoryPage } from '../services/chatHistory'

const props = defineProps<{
  messageId: number
  connected: boolean
  fetchPage: (messageId: number, beforeVersion: number | null) => Promise<ChatHistoryPage>
}>()
const emit = defineEmits<{ close: [] }>()

const historyDialog = ref<HTMLDialogElement | null>(null)
const revisions = ref<ChatHistoryPage['revisions']>([])
const nextBeforeVersion = ref<number | null>(null)
const loadingRevisions = ref(false)
const revisionError = ref('')

async function loadRevisions(): Promise<void> {
  if (loadingRevisions.value || !props.connected || !historyDialog.value?.open) return

  loadingRevisions.value = true
  revisionError.value = ''
  try {
    const page = await props.fetchPage(props.messageId, nextBeforeVersion.value)
    // 關閉或切換房間後，這次開啟的視窗不再接受回應。
    if (!historyDialog.value?.open) return
    revisions.value.push(...page.revisions)
    nextBeforeVersion.value = page.nextBeforeVersion
  } catch {
    if (historyDialog.value?.open) revisionError.value = '編輯歷史載入失敗，請再試一次。'
  } finally {
    loadingRevisions.value = false
  }
}

onMounted(() => {
  historyDialog.value?.showModal()
  void loadRevisions()
})

onBeforeUnmount(() => { historyDialog.value?.close() })
</script>

<template>
  <dialog ref="historyDialog" class="edit-dialog" aria-labelledby="chat-history-title" @close="emit('close')">
    <div class="edit-form">
      <h2 id="chat-history-title">編輯歷史</h2>
      <p v-if="revisionError" class="edit-error" role="alert">{{ revisionError }}</p>
      <p v-else-if="loadingRevisions" role="status">載入中…</p>
      <p v-else-if="revisions.length === 0">沒有已保存的舊版本。</p>
      <ol v-if="revisions.length" class="chat-revision-list">
        <li v-for="revision in revisions" :key="revision.version">
          <div class="chat-revision-meta">
            <strong>{{ revision.version === 0 ? '原始版本' : `版本 ${revision.version}` }}</strong>
            <time :datetime="revision.replacedAtUtc">
              {{ new Date(revision.replacedAtUtc).toLocaleString('zh-TW') }} 已編輯
            </time>
          </div>
          <p>{{ revision.content }}</p>
        </li>
      </ol>
      <div class="dialog-actions">
        <button v-if="revisionError || nextBeforeVersion !== null" type="button" class="secondary-button"
          :disabled="loadingRevisions || !connected" @click="loadRevisions">
          {{ revisionError ? '再試一次' : '載入更早版本' }}
        </button>
        <form method="dialog"><button type="submit" class="secondary-button" autofocus>關閉</button></form>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.chat-revision-list { display: grid; gap: 12px; margin: 0; padding: 0; list-style: none; }
.chat-revision-list li { padding: 12px; border: 1px solid var(--border); border-radius: 10px; }
.chat-revision-list p { margin: 8px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.chat-revision-meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 10px; color: var(--muted); font-size: .85rem; }
</style>
