# 第三十三課：用 SignalR 群組切換聊天室

登入後可在聊天室切換「大廳」與「技術討論」。遷移會把既有訊息歸到大廳，原 ID、引用和編輯歷史都保留。原本的 `/hubs/chat` 網址也會進入大廳。

```mermaid
flowchart TD
    A["下拉選擇技術討論"] --> B["關閉大廳連線，建立 tech 連線"]
    B --> C["Hub 驗證房間，加入 tech 群組"]
    C --> D["歷史與引用透過 Room 欄位篩選"]
    C --> E["新訊息、編輯與刪除廣播送給 tech 群組"]
```

[ChatRooms.vue](../frontend/src/components/ChatRooms.vue) 用房間名稱當元件的 `key`。換房會重新建立 `ChatPanel`，因此訊息、未讀提示和重連游標都屬於同一個房間。若同一房間斷線，SignalR 會用原網址重連並重新加入群組。

[ChatHub.cs](../Hubs/ChatHub.cs) 在連線時記住房間。 `Clients.Group(Room)` 決定哪一組連線收到事件， `VisibleMessages()` 的房間篩選決定歷史、引用和可操作的訊息。Laravel 可用廣播 Channel 搭配 `where('room', $room)` 對照這兩層。

## 雙分頁驗證

1. A 留在大廳，B 切到技術討論。
2. A 發送、編輯或刪除一則測試訊息，確認 B 畫面沒有出現大廳的訊息或更新。B 發送技術討論訊息時，A 也不會收到。
3. B 切回大廳後，確認可以讀到 A 保留的最新文字和既有歷史訊息。
