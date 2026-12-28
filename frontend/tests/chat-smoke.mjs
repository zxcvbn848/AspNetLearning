import assert from 'node:assert/strict'
import { HubConnectionBuilder } from '@microsoft/signalr'
import { applyChatEdits, filterDeletedChatMessages, loadChatGap, syncChatChanges } from '../src/services/chatHistory.ts'

const baseUrl = process.env.API_BASE_URL ?? 'http://app:8080'
const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}`

async function register(email, nickname) {
  const password = 'Learning123!'
  const registered = await fetch(`${baseUrl}/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, nickname }),
  })
  assert.equal(registered.status, 201)
  const login = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  assert.equal(login.status, 200)
  return (await login.json()).accessToken
}

function connect(token, received, room) {
  const url = new URL('/hubs/chat', baseUrl)
  if (room) url.searchParams.set('room', room)
  const hub = new HubConnectionBuilder().withUrl(url.href, {
    accessTokenFactory: () => token,
  }).build()
  hub.on('MessageReceived', message => received.push(message))
  return hub
}

async function waitFor(received, count) {
  const deadline = Date.now() + 2000
  while (received.length < count) {
    assert.ok(Date.now() < deadline, '等待聊天室廣播逾時')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

const unauthorized = await fetch(`${baseUrl}/hubs/chat/negotiate?negotiateVersion=1`, { method: 'POST' })
assert.equal(unauthorized.status, 401)
const firstToken = await register(`chat-first-${unique}@example.com`, '小明')
const secondToken = await register(`chat-second-${unique}@example.com`)
const renamed = await fetch(`${baseUrl}/auth/me/nickname`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secondToken}` },
  body: JSON.stringify({ nickname: '  小華  ' }),
})
assert.equal(renamed.status, 200)
assert.equal((await renamed.json()).nickname, '小華')
const firstReceived = []
const secondReceived = []
const first = connect(firstToken, firstReceived)
const second = connect(secondToken, secondReceived)

try {
  const techCounts = []
  const lobbyCounts = []
  const techTab = connect(firstToken, [], 'tech')
  const sameMember = connect(firstToken, [], 'tech')
  const otherMember = connect(secondToken, [], 'tech')
  const lobbyTab = connect(firstToken, [], 'lobby')
  techTab.on('OnlineCountChanged', snapshot => techCounts.push(snapshot))
  lobbyTab.on('OnlineCountChanged', snapshot => lobbyCounts.push(snapshot))
  const techTyping = []
  const senderTyping = []
  const lobbyTyping = []
  const typingStops = []
  techTab.on('TypingStarted', member => techTyping.push(member))
  otherMember.on('TypingStarted', member => senderTyping.push(member))
  lobbyTab.on('TypingStarted', member => lobbyTyping.push(member))
  techTab.on('TypingStopped', connectionId => typingStops.push(connectionId))
  try {
    await lobbyTab.start()
    await waitFor(lobbyCounts, 1)
    await techTab.start()
    await waitFor(techCounts, 1)
    await sameMember.start()
    await waitFor(techCounts, 2)
    await otherMember.start()
    await waitFor(techCounts, 3)
    await otherMember.invoke('StartTyping')
    await otherMember.invoke('StartTyping')
    await waitFor(techTyping, 1)
    assert.deepEqual(Object.keys(techTyping[0]).sort(), ['connectionId', 'nickname', 'userId'])
    assert.equal(techTyping[0].nickname, '小華')
    await otherMember.invoke('StopTyping')
    await waitFor(typingStops, 1)
    assert.equal(typingStops[0], techTyping[0].connectionId)
    assert.equal(techTyping.length, 1)
    assert.equal(senderTyping.length, 0)
    assert.equal(lobbyTyping.length, 0)
    await otherMember.invoke('StartTyping')
    await waitFor(techTyping, 2)
    await sameMember.stop()
    await waitFor(techCounts, 4)
    await otherMember.stop()
    await waitFor(typingStops, 2)
    assert.equal(typingStops[1], techTyping[1].connectionId)
    await waitFor(techCounts, 5)
    await otherMember.start()
    await waitFor(techCounts, 6)
    assert.deepEqual(techCounts.map(snapshot => snapshot.count), [1, 1, 2, 2, 1, 2])
    assert.ok(techCounts.every((snapshot, index) => index === 0 || snapshot.version > techCounts[index - 1].version))
    assert.equal(lobbyCounts.length, 1)
  } finally {
    await Promise.all([techTab.stop(), sameMember.stop(), otherMember.stop(), lobbyTab.stop()])
  }

  await Promise.all([first.start(), second.start()])
  const before = await first.invoke('GetRecentMessages')
  await assert.rejects(first.invoke('SendMessage', '   '))
  await assert.rejects(first.invoke('SendMessage', 'x'.repeat(501)))
  assert.equal((await first.invoke('GetRecentMessages')).length, before.length)

  const text = `  你好 ${unique}  `
  await first.invoke('SendMessage', text)
  await Promise.all([waitFor(firstReceived, 1), waitFor(secondReceived, 1)])
  assert.equal(firstReceived[0].content, text.trim())
  assert.equal(firstReceived[0].nickname, '小明')
  assert.equal(secondReceived[0].id, firstReceived[0].id)
  assert.ok(!('email' in firstReceived[0]))
  assert.equal(firstReceived[0].replyTo, null)

  const original = firstReceived[0]
  const quote = { id: original.id, userId: original.userId, nickname: '小明', content: text.trim(), editVersion: 0 }
  await assert.rejects(second.invoke('SendReply', '無效回覆', 0), /找不到要回覆的訊息/)
  await assert.rejects(second.invoke('SendReply', '無效回覆', Number.MAX_SAFE_INTEGER), /找不到要回覆的訊息/)
  await second.invoke('SendReply', `暱稱測試 ${unique}`, original.id)
  await Promise.all([waitFor(firstReceived, 2), waitFor(secondReceived, 2)])
  assert.equal(firstReceived[1].nickname, '小華')
  assert.deepEqual(firstReceived[1].replyTo, quote)
  assert.deepEqual(secondReceived[1].replyTo, quote)

  const history = await second.invoke('GetRecentMessages')
  assert.ok(history.some(message => message.id === firstReceived[0].id))
  assert.equal(history.find(message => message.id === firstReceived[0].id).nickname, '小明')
  assert.deepEqual(history.find(message => message.id === firstReceived[1].id)?.replyTo, quote)
  await second.stop()
  // 另一個分頁離線時送超過 50 則，驗證整段跨頁補收。
  const afterId = history.at(-1).id
  // 多位會員各送最多五則，保持正式限流規則，也能快速建立 51 則測試資料。
  for (let start = 0; start < 51; start += 5) {
    const sender = connect(await register(`chat-seed-${start}-${unique}@example.com`), [])
    await sender.start()
    try {
      for (let index = start; index < Math.min(start + 5, 51); index++) {
        const content = `分頁測試 ${unique} ${index}`
        if (index === 0) await sender.invoke('SendReply', content, original.id)
        else await sender.invoke('SendMessage', content)
      }
    } finally {
      await sender.stop()
    }
  }
  await waitFor(firstReceived, 53)
  const expected = firstReceived.slice(2)
  const reconnected = connect(secondToken, [])
  await reconnected.start()
  try {
    const recent = await reconnected.invoke('GetRecentMessages')
    const throughId = recent.at(-1).id
    await first.invoke('SendMessage', `補收期間的新訊息 ${unique}`)
    const recovered = []
    const pageSizes = []
    await loadChatGap(afterId, throughId,
      (cursor, end) => reconnected.invoke('GetNewerMessages', cursor, end),
      async page => { pageSizes.push(page.length); recovered.push(...page) },
      () => true)
    assert.deepEqual(pageSizes, [50, 1])
    assert.deepEqual(recovered.map(message => message.id), expected.map(message => message.id))
    assert.deepEqual(recovered[0].replyTo, quote)
    await assert.rejects(reconnected.invoke('GetNewerMessages', throughId, throughId))
  } finally {
    await reconnected.stop()
  }
  const latest = await first.invoke('GetRecentMessages')
  assert.equal(latest.length, 50)
  const older = await first.invoke('GetOlderMessages', latest[0].id)
  assert.ok(older.length > 0 && older.length <= 50)
  assert.ok(older.every(message => message.id < latest[0].id))
  assert.deepEqual(older.find(message => message.content === `分頁測試 ${unique} 0`)?.replyTo, quote)
  assert.ok(older.every((message, index) => index === 0 || older[index - 1].id < message.id))
  assert.deepEqual(await first.invoke('GetOlderMessages', 1), [])
  await assert.rejects(first.invoke('GetOlderMessages', 0))
  // 新訊息不會改變既定游標之前的資料。
  await first.invoke('SendMessage', `分頁期間的新訊息 ${unique}`)
  assert.deepEqual(await first.invoke('GetOlderMessages', latest[0].id), older)

  const limitedToken = await register(`chat-limit-${unique}@example.com`)
  const tabA = connect(limitedToken, [])
  const tabB = connect(limitedToken, [])
  try {
    await Promise.all([tabA.start(), tabB.start()])
    const prefix = `限流測試 ${unique} `
    const initialBroadcastCount = firstReceived.length
    await tabA.invoke('SendMessage', prefix + '0')
    await tabB.invoke('SendReply', prefix + '1', original.id)
    const results = await Promise.allSettled([
      tabA.invoke('SendMessage', prefix + '2'),
      tabB.invoke('SendReply', prefix + '3', original.id),
      tabA.invoke('SendMessage', prefix + '4'),
      tabB.invoke('SendReply', prefix + '5', original.id),
    ])
    const denied = results.filter(result => result.status === 'rejected')
    assert.equal(denied.length, 1)
    assert.match(denied[0].reason.message, /CHAT_RATE_LIMIT$/)
    await assert.rejects(tabB.invoke('SendMessage', prefix + 'blocked'), /CHAT_RATE_LIMIT$/)

    const otherUserMessage = `另一會員 ${unique}`
    await first.invoke('SendMessage', otherUserMessage)
    await waitFor(firstReceived, initialBroadcastCount + 6)
    const accepted = [prefix + '0', prefix + '1',
      ...results.flatMap((result, index) => result.status === 'fulfilled' ? [prefix + (index + 2)] : [])].sort()
    const broadcastContents = firstReceived.map(message => message.content)
    assert.ok(broadcastContents.includes(otherUserMessage))
    assert.deepEqual(broadcastContents.filter(content => content.startsWith(prefix)).sort(), accepted)

    const persisted = await tabA.invoke('GetRecentMessages')
    assert.deepEqual(persisted.map(message => message.content).filter(content => content.startsWith(prefix)).sort(), accepted)

    await new Promise(resolve => setTimeout(resolve, 10_000))
    await tabB.invoke('SendMessage', prefix + 'retry')
    await waitFor(firstReceived, initialBroadcastCount + 7)
    assert.equal(firstReceived.at(-1).content, prefix + 'retry')
  } finally {
    await Promise.all([tabA.stop(), tabB.stop()])
  }

  const firstDeleted = []
  const secondDeleted = []
  first.on('MessageDeleted', id => firstDeleted.push(id))
  second.on('MessageDeleted', id => secondDeleted.push(id))
  const offline = connect(secondToken, [])
  const offlineDeleted = []
  const offlineEdits = []
  offline.on('MessageDeleted', id => offlineDeleted.push(id))
  offline.on('MessageEdited', edit => offlineEdits.push(edit))
  await offline.start()
  let snapshot
  try {
    const recent = await offline.invoke('GetRecentMessages')
    const earlier = await offline.invoke('GetOlderMessages', recent[0].id)
    // 模擬原文不在畫面，但已經載入引用它的回覆。
    snapshot = [...earlier, ...recent].filter(message => message.id !== original.id)
  } finally {
    await offline.stop()
  }
  const reply = snapshot.find(message => message.content === `分頁測試 ${unique} 0`)
  const visible = snapshot.find(message => message.content === `分頁期間的新訊息 ${unique}`)
  assert.deepEqual(reply?.replyTo, quote)
  assert.ok(visible)

  await second.start()
  const firstEdits = []
  const secondEdits = []
  first.on('MessageEdited', edit => firstEdits.push(edit))
  second.on('MessageEdited', edit => secondEdits.push(edit))
  await assert.rejects(second.invoke('EditMessage', original.id, '無權編輯'), /找不到可編輯的訊息/)
  await assert.rejects(first.invoke('EditMessage', original.id, ' '.repeat(3)), /訊息必須介於/)
  await assert.rejects(first.invoke('EditMessage', original.id, 'x'.repeat(501)), /訊息必須介於/)
  const edit = { id: original.id, content: `已編輯 ${unique}`, editVersion: 1 }
  const visibleEdit = { id: visible.id, content: `畫面上已編輯 ${unique}`, editVersion: 1 }
  await first.invoke('EditMessage', original.id, '  ' + edit.content + '  ')
  await first.invoke('EditMessage', visible.id, visibleEdit.content)
  await Promise.all([waitFor(firstEdits, 2), waitFor(secondEdits, 2)])
  assert.deepEqual(firstEdits, [edit, visibleEdit])
  assert.deepEqual(secondEdits, [edit, visibleEdit])
  const editHistory = await first.invoke('GetMessageEditHistory', original.id, null)
  assert.equal(editHistory.nextBeforeVersion, null)
  assert.equal(editHistory.revisions.length, 1)
  assert.equal(editHistory.revisions[0].version, 0)
  assert.equal(editHistory.revisions[0].content, text.trim())
  assert.ok(Number.isFinite(Date.parse(editHistory.revisions[0].replacedAtUtc)))
  assert.deepEqual(await second.invoke('GetMessageEditHistory', original.id, null), {
    revisions: [], nextBeforeVersion: null,
  })
  await assert.rejects(first.invoke('GetMessageEditHistory', original.id, 0), /編輯歷史游標不正確/)
  assert.deepEqual(offlineEdits, [])
  await offline.start()
  try {
    await assert.rejects(offline.invoke('GetMessageChanges', []), /請提供 1 到 50 個有效的訊息 Id/)
    await syncChatChanges(snapshot, ids => offline.invoke('GetMessageChanges', ids), ({ edits, missingIds }) => {
      assert.deepEqual(missingIds, [])
      snapshot = applyChatEdits(snapshot, new Map(edits.map(change => [change.id, change])))
    }, () => true)
    assert.deepEqual(snapshot.find(message => message.id === reply.id), { ...reply, replyTo: { ...quote, ...edit } })
    assert.deepEqual(snapshot.find(message => message.id === visible.id), { ...visible, ...visibleEdit })
    const historyAfterEdit = await offline.invoke('GetOlderMessages', reply.id + 1)
    assert.deepEqual(historyAfterEdit.find(message => message.id === reply.id)?.replyTo, { ...quote, ...edit })
  } finally {
    await offline.stop()
  }

  // 共留下 21 筆舊版本，驗證下一頁的游標不會重複第一頁最後一筆。
  for (let version = 2; version <= 21; version++) {
    await first.invoke('EditMessage', visible.id, `版本 ${version}`)
  }
  const page = await first.invoke('GetMessageEditHistory', visible.id, null)
  assert.deepEqual(page.revisions.map(revision => revision.version), Array.from({ length: 20 }, (_, index) => 20 - index))
  assert.equal(page.revisions.at(-1).content, visibleEdit.content)
  assert.equal(page.nextBeforeVersion, 1)
  const lastPage = await first.invoke('GetMessageEditHistory', visible.id, page.nextBeforeVersion)
  assert.deepEqual(lastPage.revisions.map(({ version, content }) => ({ version, content })),
    [{ version: 0, content: visible.content }])
  assert.equal(lastPage.nextBeforeVersion, null)

  await assert.rejects(second.invoke('DeleteMessage', original.id), /找不到可刪除的訊息/)
  await first.invoke('DeleteMessage', original.id)
  await Promise.all([waitFor(firstDeleted, 1), waitFor(secondDeleted, 1)])
  await assert.rejects(first.invoke('DeleteMessage', original.id), /找不到可刪除的訊息/)
  await assert.rejects(second.invoke('SendReply', '已刪除的原訊息', original.id), /找不到要回覆的訊息/)
  await assert.rejects(first.invoke('EditMessage', original.id, '已刪除的原訊息'), /找不到可編輯的訊息/)
  assert.deepEqual(await first.invoke('GetMessageEditHistory', original.id, null), {
    revisions: [], nextBeforeVersion: null,
  })

  const deletedQuote = { id: original.id, userId: null, nickname: null, content: null, editVersion: 0 }
  const afterDeletion = await second.invoke('GetNewerMessages', original.id - 1, firstReceived[1].id)
  assert.deepEqual(afterDeletion.map(message => message.id), [firstReceived[1].id])
  assert.deepEqual(afterDeletion[0], { ...firstReceived[1], replyTo: deletedQuote })
  assert.deepEqual(firstDeleted, [original.id])
  assert.deepEqual(secondDeleted, [original.id])
  await first.invoke('DeleteMessage', visible.id)
  assert.deepEqual(offlineDeleted, [])
  await offline.start()
  try {
    for (const invalid of [[], [0], Array(51).fill(original.id)]) {
      await assert.rejects(offline.invoke('GetMissingMessageIds', invalid), /請提供 1 到 50 個有效的訊息 Id/)
    }
    const batchSizes = []
    const queriedIds = []
    const missingIds = new Set()
    await syncChatChanges(snapshot, async ids => {
      batchSizes.push(ids.length)
      queriedIds.push(...ids)
      return offline.invoke('GetMessageChanges', ids)
    }, ({ missingIds: ids }) => {
      for (const id of ids) missingIds.add(id)
      snapshot = filterDeletedChatMessages(snapshot, missingIds)
    }, () => true)
    assert.ok(batchSizes.length > 1 && batchSizes.every(size => size <= 50))
    assert.equal(queriedIds.length, new Set(queriedIds).size)
    assert.deepEqual(missingIds, new Set([original.id, visible.id]))
    assert.deepEqual(snapshot.find(message => message.id === reply.id), { ...reply, replyTo: deletedQuote })
    assert.ok(!snapshot.some(message => message.id === visible.id))
    const olderAfterDeletion = await offline.invoke('GetOlderMessages', reply.id + 1)
    assert.deepEqual(olderAfterDeletion.find(message => message.id === reply.id), { ...reply, replyTo: deletedQuote })
    assert.ok(!olderAfterDeletion.some(message => message.id === original.id))
  } finally {
    await offline.stop()
  }
  const lobbyText = `大廳 ${unique}`
  await first.invoke('SendMessage', lobbyText)
  const lobbyMessage = (await first.invoke('GetRecentMessages')).find(message => message.content === lobbyText)
  assert.ok(lobbyMessage)
  await first.invoke('EditMessage', lobbyMessage.id, lobbyText + ' 已編輯')

  const techReceived = []
  const techEdited = []
  const techDeleted = []
  const tech = connect(firstToken, techReceived, 'tech')
  tech.on('MessageEdited', edit => techEdited.push(edit))
  tech.on('MessageDeleted', id => techDeleted.push(id))
  await tech.start()
  try {
    // 同一個會員切換房間後也無法對大廳訊息操作。
    assert.ok(!(await tech.invoke('GetRecentMessages')).some(message => message.id === lobbyMessage.id))
    assert.deepEqual(await tech.invoke('GetNewerMessages', lobbyMessage.id - 1, lobbyMessage.id), [])
    assert.deepEqual(await tech.invoke('GetMissingMessageIds', [lobbyMessage.id]), [lobbyMessage.id])
    assert.deepEqual(await tech.invoke('GetMessageChanges', [lobbyMessage.id]), { missingIds: [lobbyMessage.id], edits: [] })
    assert.deepEqual(await tech.invoke('GetMessageEditHistory', lobbyMessage.id, null), { revisions: [], nextBeforeVersion: null })
    await assert.rejects(tech.invoke('SendReply', '跨房間回覆', lobbyMessage.id), /找不到要回覆的訊息/)
    await assert.rejects(tech.invoke('EditMessage', lobbyMessage.id, '跨房間編輯'), /找不到可編輯的訊息/)
    await assert.rejects(tech.invoke('DeleteMessage', lobbyMessage.id), /找不到可刪除的訊息/)

    await first.invoke('SendMessage', lobbyText + ' 在線')
    await first.invoke('EditMessage', lobbyMessage.id, lobbyText + ' 在線編輯')
    const online = (await first.invoke('GetRecentMessages')).find(message => message.content === lobbyText + ' 在線')
    assert.ok(online)
    await first.invoke('DeleteMessage', online.id)

    const techText = `技術討論 ${unique}`
    await tech.invoke('SendMessage', techText)
    await waitFor(techReceived, 1)
    const techMessage = techReceived[0]
    assert.equal(techMessage.content, techText)
    assert.ok((await tech.invoke('GetRecentMessages')).some(message => message.id === techMessage.id))
    assert.ok(!(await first.invoke('GetOlderMessages', techMessage.id + 1)).some(message => message.id === techMessage.id))

    // 讓技術討論的連線離線，大廳各做一次發送、編輯和刪除。
    await tech.stop()
    await first.invoke('EditMessage', lobbyMessage.id, lobbyText + ' 第二次編輯')
    await first.invoke('SendMessage', lobbyText + ' 新訊息')
    const extra = (await first.invoke('GetRecentMessages')).find(message => message.content === lobbyText + ' 新訊息')
    assert.ok(extra)
    await first.invoke('DeleteMessage', extra.id)
    await tech.start()

    await tech.invoke('EditMessage', techMessage.id, techText + ' 已編輯')
    await tech.invoke('DeleteMessage', techMessage.id)
    await Promise.all([waitFor(techEdited, 1), waitFor(techDeleted, 1)])
    assert.deepEqual(techReceived.map(message => message.id), [techMessage.id])
    assert.deepEqual(techEdited.map(edit => edit.id), [techMessage.id])
    assert.deepEqual(techDeleted, [techMessage.id])
    assert.ok(!firstReceived.some(message => message.id === techMessage.id))
    assert.ok(!firstEdits.some(edit => edit.id === techMessage.id))
    assert.ok(!firstDeleted.includes(techMessage.id))
  } finally {
    await tech.stop()
  }

  await second.stop()
  await second.start()
  const lobbyHistory = await second.invoke('GetRecentMessages')
  assert.equal(lobbyHistory.find(message => message.id === lobbyMessage.id)?.content, lobbyText + ' 第二次編輯')

  const unknownRoom = connect(firstToken, [], 'unknown-room')
  try {
    await assert.rejects(async () => {
      await unknownRoom.start()
      await unknownRoom.invoke('GetRecentMessages')
    })
  } finally {
    await unknownRoom.stop()
  }

  console.log('PASS: 認證、回覆、分頁、限流、編輯、刪除、重連、房間隔離、在線人數與輸入提示')
} finally {
  await Promise.all([first.stop(), second.stop()])
}
