using AspNetLearning.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.OpenApi;

namespace AspNetLearning.OpenApi;

/// <summary>設定本機學習用的 OpenAPI 規格與互動文件。</summary>
public static class ApiDocumentation
{
    /// <summary>將 JWT、Refresh Token Cookie 與各端點的授權需求加入文件。</summary>
    public static void AddLearningOpenApi(this IServiceCollection services)
    {
        services.AddOpenApi(options =>
        {
            options.AddDocumentTransformer((document, _, _) =>
            {
                document.Info = new OpenApiInfo
                {
                    Title = "AspNetLearning API",
                    Version = "v1",
                    Description = """
                        會員、待辦事項與 Refresh Token API。先註冊或登入，再使用 JWT 呼叫受保護端點。

                        ## 聊天室 SignalR Hub

                        在 `/hubs/chat` 使用登入取得的 Access Token 建立 SignalR 連線。用 `connection.invoke()` 呼叫方法，用 `connection.on()` 接收伺服器事件。

                        支援 `?room=lobby`（大廳）和 `?room=tech`（技術討論）。省略 `room` 時進入大廳。切換房間時以新網址建立連線。查詢、訊息引用、編輯歷史與廣播都限定在連線所屬的房間。

                        ### 前端呼叫

                        | 方法 | 參數 | 結果 |
                        | --- | --- | --- |
                        | `GetRecentMessages` | 無 | 最近最多 50 則訊息，依 Id 升冪排列。 |
                        | `GetOlderMessages` | `beforeId` 為正整數 | Id 小於游標的最近最多 50 則，依 Id 升冪排列。 |
                        | `GetNewerMessages` | `afterId` 不小於 0，`throughId` 大於 `afterId` | 回傳 `afterId < id <= throughId` 的最多 50 則，依 Id 升冪排列，用於重連補收。 |
                        | `GetMissingMessageIds` | `messageIds` 包含 1 至 50 個正整數 Id | 回傳已刪除或不存在的 Id 陣列，用於重連核對訊息與引用。 |
                        | `GetMessageChanges` | `messageIds` 包含 1 至 50 個正整數 Id | 回傳 `missingIds` 與仍可見的已編輯訊息 `edits`，用於重連核對。 |
                        | `SendMessage` | `content` 去除首尾空白後須為 1 至 500 字元 | 無回傳資料。儲存後廣播 `MessageReceived`。 |
                        | `SendReply` | `content` 規則同上，`replyToMessageId` 指向仍可見的訊息 | 無回傳資料。儲存後廣播含引用的 `MessageReceived`。 |
                        | `EditMessage` | `messageId` 為自己的未刪除訊息 Id，`content` 規則同上 | 無回傳資料。儲存後廣播 `MessageEdited`。 |
                        | `GetMessageEditHistory` | 自己的 `messageId`；首次傳 `beforeVersion: null`，下一頁傳回應的 `nextBeforeVersion` | 每頁最多 20 筆舊版本，由新到舊。每筆包含 `version`、`content` 和 `replacedAtUtc`。 |
                        | `DeleteMessage` | `messageId` 為自己的未刪除訊息 Id | 無回傳資料。成功後廣播 `MessageDeleted`。 |

                        同一會員每 10 秒最多傳送 5 則，傳訊和回覆共用限額。超過限額時 `invoke()` 失敗並帶有 `CHAT_RATE_LIMIT`。

                        ### 伺服器廣播

                        - `MessageReceived(message)` 傳回 `id`、`userId`、`nickname`、`content`、`createdAtUtc`、`replyTo` 與 `editVersion`，格式也適用於上述訊息查詢。
                        - `MessageEdited(edit)` 傳回 `id`、`content` 和 `editVersion`，格式也適用於 `GetMessageChanges` 的 `edits`。版本自 0 起算，每次編輯遞增。
                        - `MessageDeleted(messageId)` 傳回已刪除的 Id。回覆正文會保留，引用框顯示「原訊息已刪除」。
                        - `OnlineCountChanged(snapshot)` 傳回目前房間的 `count` 和 `version`。每位會員在同一房間只計一次，前端依版本採用最新結果。

                        只有作者可以讀取已保存的編輯歷史。訊息刪除時會一併清除舊版本。

                        一般訊息的 `replyTo` 為 `null`。有引用時包含原訊息的 `id`、`userId`、`nickname`、`content` 和 `editVersion`。原訊息刪除後，引用保留 `id`，作者與內容皆為 `null`，版本為 0。

                        ### JavaScript 範例

                        ```javascript
                        import { HubConnectionBuilder } from '@microsoft/signalr'

                        const connection = new HubConnectionBuilder()
                          .withUrl('/hubs/chat?room=tech', { accessTokenFactory: () => accessToken })
                          .withAutomaticReconnect()
                          .build()

                        connection.on('MessageReceived', message => console.log(message))
                        connection.on('MessageEdited', edit => console.log(edit))
                        connection.on('MessageDeleted', messageId => console.log(messageId))

                        await connection.start()
                        const messages = await connection.invoke('GetRecentMessages')
                        ```

                        範例適用於已安裝 SignalR 用戶端、透過同源路徑連線的前端。`accessToken` 來自登入回應。若要試用聊天室畫面，可開啟 [本機前端](http://localhost:8181)。
                        """
                };
                document.Components ??= new OpenApiComponents();
                document.Components.SecuritySchemes = new Dictionary<string, IOpenApiSecurityScheme>
                {
                    ["Bearer"] = new OpenApiSecurityScheme
                    {
                        Type = SecuritySchemeType.Http,
                        Scheme = "bearer",
                        BearerFormat = "JWT"
                    },
                    ["RefreshCookie"] = new OpenApiSecurityScheme
                    {
                        Type = SecuritySchemeType.ApiKey,
                        In = ParameterLocation.Cookie,
                        Name = RefreshTokenService.CookieName,
                        Description = "登入後由瀏覽器保存的 HttpOnly Cookie；無法從 JavaScript 讀取。"
                    }
                };
                return Task.CompletedTask;
            });

            options.AddOperationTransformer((operation, context, _) =>
            {
                // 只標記真正受 [Authorize] 保護的端點，登入與註冊保持公開。
                if (context.Description.ActionDescriptor.EndpointMetadata.OfType<IAuthorizeData>().Any())
                {
                    operation.Security ??= [];
                    operation.Security.Add(new OpenApiSecurityRequirement
                    {
                        [new OpenApiSecuritySchemeReference("Bearer", context.Document)] = []
                    });
                }

                if (context.Description.RelativePath == "auth/refresh")
                {
                    operation.Security ??= [];
                    operation.Security.Add(new OpenApiSecurityRequirement
                    {
                        [new OpenApiSecuritySchemeReference("RefreshCookie", context.Document)] = []
                    });
                }

                return Task.CompletedTask;
            });
        });
    }
}
