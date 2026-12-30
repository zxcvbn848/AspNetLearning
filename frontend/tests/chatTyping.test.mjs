import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ref } from 'vue'
import { useChatTyping } from '../src/composables/useChatTyping.ts'

test('輸入提示依會員顯示，個別分頁可更新、停止及逾時', ({ mock }) => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const typing = useChatTyping(ref(1), () => {})
  const first = { connectionId: 'first-tab', userId: 2, nickname: '小華' }
  const second = { ...first, connectionId: 'second-tab' }
  typing.receive({ connectionId: 'own-tab', userId: 1, nickname: '自己' })
  typing.receive(first)
  typing.receive(second)
  assert.equal(typing.label.value, '小華 正在輸入…')
  typing.remove(first.connectionId)
  assert.equal(typing.label.value, '小華 正在輸入…')

  mock.timers.tick(4_000)
  typing.receive(second)
  mock.timers.tick(1_000)
  assert.equal(typing.label.value, '小華 正在輸入…')
  mock.timers.tick(4_000)
  assert.equal(typing.label.value, '')

  typing.receive(first)
  typing.reset()
  assert.equal(typing.label.value, '')
})

test('連續輸入共用一次通知，清空只停止一次', () => {
  const events = []
  const typing = useChatTyping(ref(1), method => events.push(method))
  typing.input('你')
  typing.input('你好')
  typing.input(' ')
  typing.stop()
  assert.deepEqual(events, ['StartTyping', 'StopTyping'])
})
