# 第三十一課：編輯自己的聊天室訊息

訊息作者可以按「編輯」修改內容。儲存會保留訊息 Id、原發送時間和既有回覆。原訊息顯示「已編輯」，引用原文的區塊也會更新。

```mermaid
flowchart TD
    A["作者儲存編輯"] --> B["同一條 UPDATE 檢查作者、儲存新文字、版本加一"]
    B --> C["Hub 廣播 MessageEdited"]
    C --> D["在線分頁收到新版本"]
    E["離線分頁重連"] --> F["補收新訊息後，分批查已載入的訊息和引用"]
    F --> G["GetMessageChanges 回傳已編輯的內容與版本"]
    D --> H["版本較新才更新原訊息與引用"]
    G --> H
```

## 程式碼閱讀順序

1. [ChatHub.cs](../Hubs/ChatHub.cs) 的 `EditMessage` 用 `ExecuteUpdateAsync` 同時更新內容和 `EditVersion`。所有既有訊息從版本 0 開始。Laravel Query Builder 可用條件式 `where()` 搭配 `increment('edit_version', 1, ['content' => $text])`。
2. [chatHistory.ts](../frontend/src/services/chatHistory.ts) 的 `rememberChatEdit` 保留每個 Id 的最新版本。若版本 2 先抵達，版本 1 晚到時就會被忽略。`applyChatEdits` 用同一份內容更新原訊息和引用。已刪除的引用維持「原訊息已刪除」。
3. [ChatPanel.vue](../frontend/src/components/ChatPanel.vue) 同時處理即時廣播和重連取得的版本。補收仍用 Id 找新訊息，內容更新則靠同一個 Id 的版本號。

## 雙分頁驗證

1. A 發一則新訊息，B 引用並回覆。確認編輯按鈕只在 A 的原訊息和 B 自己的回覆上出現。
2. A 編輯原訊息，確認兩頁的原文和引用同步更新，原訊息顯示「已編輯」，B 的回覆正文保持原樣。
3. 將 B 切到 Offline，等聊天室顯示未連線或重新連線中。A 再編輯一次。B 切回連線，必要時按「重新連線」。確認 B 會更新到最新文字，再重新整理確認結果仍在。

如何保存已被取代的版本，請看[第三十二課](32-chat-message-edit-history.md)。
