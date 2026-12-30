import { computed, reactive, type Ref } from 'vue'

const refreshInterval = 2_000
const expiryDelay = 5_000

export interface TypingMember {
  connectionId: string
  userId: number
  nickname: string | null
}

export function useChatTyping(
  currentUserId: Ref<number | null>,
  send: (method: 'StartTyping' | 'StopTyping') => void,
) {
  const activeConnections = reactive(new Map<string, TypingMember>())
  const expiryTimers = new Map<string, ReturnType<typeof setTimeout>>()
  let lastBroadcastAt: number | undefined

  const label = computed(() => {
    if (currentUserId.value === null) return ''

    const members = new Map<number, string>()
    for (const { userId, nickname } of activeConnections.values()) {
      if (userId !== currentUserId.value) members.set(userId, nickname || `會員 #${userId}`)
    }

    const names = [...members.values()]
    if (names.length > 2) return `${names.length} 人正在輸入…`
    return names.length ? `${names.join('、')} 正在輸入…` : ''
  })

  function remove(connectionId: string): void {
    clearTimeout(expiryTimers.get(connectionId))
    expiryTimers.delete(connectionId)
    activeConnections.delete(connectionId)
  }

  function receive(member: TypingMember): void {
    clearTimeout(expiryTimers.get(member.connectionId))
    activeConnections.set(member.connectionId, member)
    expiryTimers.set(member.connectionId, setTimeout(() => remove(member.connectionId), expiryDelay))
  }

  function stop(): void {
    if (lastBroadcastAt === undefined) return
    lastBroadcastAt = undefined
    send('StopTyping')
  }

  function input(text: string): void {
    if (!text.trim()) {
      stop()
      return
    }

    const now = performance.now()
    if (lastBroadcastAt !== undefined && now - lastBroadcastAt < refreshInterval) return
    lastBroadcastAt = now
    send('StartTyping')
  }

  function reset(): void {
    for (const timer of expiryTimers.values()) clearTimeout(timer)
    expiryTimers.clear()
    activeConnections.clear()
    lastBroadcastAt = undefined
  }

  return { label, input, stop, receive, remove, reset }
}
