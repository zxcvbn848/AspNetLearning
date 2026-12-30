export interface ChatMessageEdit {
  id: number
  content: string
  editVersion: number
}

export interface ChatMessagePreview extends ChatMessageEdit {
  userId: number
  nickname: string | null
}

export interface ChatMessage extends ChatMessagePreview {
  createdAtUtc: string
  replyTo: { id: number; userId: number | null; nickname: string | null; content: string | null; editVersion: number } | null
}

export interface ChatMessageChanges {
  missingIds: number[]
  edits: ChatMessageEdit[]
}

interface ChatRevision {
  version: number
  content: string
  replacedAtUtc: string
}

export interface ChatHistoryPage {
  revisions: ChatRevision[]
  nextBeforeVersion: number | null
}

/** 補收固定範圍；即時廣播不會推進查詢游標。 */
export async function loadChatGap<T extends { id: number }>(
  afterId: number,
  throughId: number,
  fetchPage: (afterId: number, throughId: number) => Promise<T[]>,
  appendPage: (page: T[]) => Promise<void>,
  isCurrent: () => boolean,
): Promise<void> {
  while (afterId < throughId && isCurrent()) {
    const page = await fetchPage(afterId, throughId)
    if (!isCurrent() || page.length === 0) return
    await appendPage(page)
    afterId = page[page.length - 1]!.id
  }
}

/** 移除已刪除的訊息，引用只保留 Id，也適用於較晚抵達的查詢結果。 */
export function filterDeletedChatMessages(
  messages: ChatMessage[],
  deletedIds: ReadonlySet<number>,
): ChatMessage[] {
  return messages.filter(message => !deletedIds.has(message.id))
    .map(message => message.replyTo && deletedIds.has(message.replyTo.id)
      ? { ...message, replyTo: { id: message.replyTo.id, userId: null, nickname: null, content: null, editVersion: 0 } }
      : message)
}

/** 比較同一則訊息的版本，避免較晚抵達的舊廣播或歷史回應覆蓋新內容。 */
export function rememberChatEdit(edits: Map<number, ChatMessageEdit>, edit: ChatMessageEdit): void {
  if (edit.editVersion > (edits.get(edit.id)?.editVersion ?? 0)) edits.set(edit.id, edit)
}

export function applyChatEdits(messages: ChatMessage[], edits: ReadonlyMap<number, ChatMessageEdit>): ChatMessage[] {
  return messages.map(message => {
    const edit = edits.get(message.id)
    const quoteEdit = message.replyTo && edits.get(message.replyTo.id)
    const updated = edit && edit.editVersion > message.editVersion ? { ...message, ...edit } : message
    if (message.replyTo?.content != null && quoteEdit && quoteEdit.editVersion > message.replyTo.editVersion) {
      return { ...updated, replyTo: { ...message.replyTo, ...quoteEdit } }
    }
    return updated
  })
}

/** 把畫面上的訊息與未刪除的引用原文去重後分批查詢。 */
export async function syncChatChanges(
  messages: readonly ChatMessage[],
  fetchChanges: (ids: number[]) => Promise<ChatMessageChanges>,
  applyChanges: (changes: ChatMessageChanges) => void,
  isCurrent: () => boolean,
): Promise<void> {
  const ids = new Set<number>()
  for (const { id, replyTo } of messages) {
    ids.add(id)
    if (replyTo?.content != null) ids.add(replyTo.id)
  }

  const snapshot = [...ids]
  for (let offset = 0; offset < snapshot.length && isCurrent(); offset += 50) {
    const changes = await fetchChanges(snapshot.slice(offset, offset + 50))
    if (!isCurrent()) return
    applyChanges(changes)
  }
}
