using AspNetLearning.Data;
using AspNetLearning.Contracts;
using AspNetLearning.Extensions;
using AspNetLearning.Models;
using AspNetLearning.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using System.Linq.Expressions;

namespace AspNetLearning.Hubs;

/// <summary>登入會員共用的公開聊天室，每條連線對應一個房間。</summary>
[Authorize]
public sealed class ChatHub(AppDbContext dbContext, ChatSendLimiter sendLimiter, ChatRoomPresence presence) : Hub
{
    private const string Lobby = "lobby";
    private const string Tech = "tech";
    private static readonly object RoomKey = new();
    private static readonly object TypingMemberKey = new();
    private static readonly object TypingUpdatedAtKey = new();
    private string Room => (string)Context.Items[RoomKey]!;

    /// <summary>連線後加入指定房間；斷線時 SignalR 會自動移除群組成員。</summary>
    public override async Task OnConnectedAsync()
    {
        string? requestedRoom = Context.GetHttpContext()?.Request.Query["room"].ToString();
        string room = requestedRoom switch
        {
            null or "" or Lobby => Lobby,
            Tech => Tech,
            _ => throw new HubException("找不到指定的聊天室。")
        };
        if (Context.User is null || !Context.User.TryGetUserId(out int userId))
        {
            throw new HubException("找不到登入會員。");
        }

        await Groups.AddToGroupAsync(Context.ConnectionId, room);
        Context.Items[RoomKey] = room;
        ChatOnlineCount count = presence.Join(room, userId);
        await Clients.Group(room).SendAsync("OnlineCountChanged", count);
        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        await StopTyping();

        if (Context.Items.TryGetValue(RoomKey, out var joinedRoom) && joinedRoom is string room &&
            Context.User is not null && Context.User.TryGetUserId(out int userId) &&
            presence.Leave(room, userId) is ChatOnlineCount count)
        {
            await Clients.Group(room).SendAsync("OnlineCountChanged", count);
        }

        await base.OnDisconnectedAsync(exception);
    }

    /// <summary>只對同房的其他連線更新輸入狀態。</summary>
    public async Task StartTyping()
    {
        if (Context.User is null || !Context.User.TryGetUserId(out int userId)) return;

        long now = Environment.TickCount64;
        if (Context.Items.TryGetValue(TypingUpdatedAtKey, out var previous) &&
            previous is long updatedAt && now - updatedAt < 1000)
        {
            return;
        }

        if (!Context.Items.TryGetValue(TypingMemberKey, out var member) || member is not ChatTypingMember typingMember)
        {
            string? nickname = await dbContext.Users
                .Where(user => user.Id == userId)
                .Select(user => user.Nickname)
                .SingleOrDefaultAsync(Context.ConnectionAborted);
            typingMember = new ChatTypingMember(Context.ConnectionId, userId, nickname);
            Context.Items[TypingMemberKey] = typingMember;
        }

        Context.Items[TypingUpdatedAtKey] = now;
        await Clients.OthersInGroup(Room).SendAsync("TypingStarted", typingMember);
    }

    /// <summary>清除目前連線的輸入提示，同一會員其他分頁的提示仍可保留。</summary>
    public Task StopTyping()
    {
        if (!Context.Items.Remove(TypingUpdatedAtKey)) return Task.CompletedTask;

        return Clients.OthersInGroup(Room).SendAsync("TypingStopped", Context.ConnectionId);
    }

    /// <summary>讀取最近 50 則訊息，供初次進入與確認補收終點。</summary>
    public Task<List<ChatMessageResponse>> GetRecentMessages() => GetMessagesAsync(null);

    /// <summary>以目前最舊訊息的 Id 為游標，讀取更早的最多 50 則訊息。</summary>
    public Task<List<ChatMessageResponse>> GetOlderMessages(long beforeId)
    {
        if (beforeId <= 0) throw new HubException("訊息游標必須大於 0。");
        return GetMessagesAsync(beforeId);
    }

    /// <summary>依 Id 由小到大補收，單次最多 50 則。</summary>
    public Task<List<ChatMessageResponse>> GetNewerMessages(long afterId, long throughId)
    {
        if (afterId < 0 || throughId <= afterId) throw new HubException("訊息游標範圍不正確。");

        return VisibleMessages()
            .Where(message => message.Id > afterId && message.Id <= throughId)
            .OrderBy(message => message.Id)
            .Take(50)
            .Select(ToResponse)
            .ToListAsync();
    }

    private async Task<List<ChatMessageResponse>> GetMessagesAsync(long? beforeId)
    {
        // null 代表最新一頁；否則只查 Id 更小的訊息，避免新訊息使分頁位移。
        List<ChatMessageResponse> recent = await VisibleMessages()
            .Where(message => beforeId == null || message.Id < beforeId)
            .OrderByDescending(message => message.Id)
            .Take(50)
            .Select(ToResponse)
            .ToListAsync();
        recent.Reverse();
        return recent;
    }

    // 讀取、編輯及刪除共用房間條件；群組只負責廣播範圍。
    private IQueryable<ChatMessage> VisibleMessages()
    {
        string room = Room;
        return dbContext.ChatMessages.AsNoTracking().Where(message => message.Room == room && !message.IsDeleted);
    }

    // 查歷史、重連補收與即時廣播共用這份格式，引用不必另外向前端查詢。
    private static readonly Expression<Func<ChatMessage, ChatMessageResponse>> ToResponse =
        message => new ChatMessageResponse(
            message.Id, message.UserId, message.Author.Nickname, message.Content, message.CreatedAtUtc,
            message.ReplyToMessage == null || message.ReplyToMessage.Room != message.Room ? null : new ChatReplyPreview(
                message.ReplyToMessage.Id,
                message.ReplyToMessage.IsDeleted ? null : message.ReplyToMessage.UserId,
                message.ReplyToMessage.IsDeleted ? null : message.ReplyToMessage.Author.Nickname,
                message.ReplyToMessage.IsDeleted ? null : message.ReplyToMessage.Content,
                message.ReplyToMessage.IsDeleted ? 0 : message.ReplyToMessage.EditVersion),
            message.EditVersion);

    /// <summary>傳送一般聊天訊息。</summary>
    public Task SendMessage(string content) => SaveAndBroadcastAsync(content, null);

    /// <summary>回覆聊天室內已存在的訊息。</summary>
    public Task SendReply(string content, long replyToMessageId) => SaveAndBroadcastAsync(content, replyToMessageId);

    /// <summary>只更新自己的可見訊息，並廣播目前的內容版本。</summary>
    public async Task EditMessage(long messageId, string content)
    {
        string text = ValidateContent(content);
        if (Context.User is null || !Context.User.TryGetUserId(out int userId))
        {
            throw new HubException("請先登入再編輯訊息。");
        }

        var cancellationToken = Context.ConnectionAborted;
        var ownedMessage = VisibleMessages().Where(message => message.Id == messageId && message.UserId == userId);
        ChatMessageEdit? previous = await ownedMessage.Select(ToEdit).SingleOrDefaultAsync(cancellationToken);
        if (previous is null)
        {
            throw new HubException("找不到可編輯的訊息。");
        }

        int nextVersion = previous.EditVersion + 1;
        var revision = new ChatMessageRevision
        {
            MessageId = messageId,
            Version = previous.EditVersion,
            Content = previous.Content,
            ReplacedAtUtc = DateTime.UtcNow
        };
        // 開啟的 Npgsql 重試策略需要把整筆交易當成一個可重試操作。
        await dbContext.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            await using var transaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);
            // 版本與刪除狀態都要再次比對，避免存入剛被另一分頁改掉的舊版本。
            int updated = await ownedMessage.Where(message => message.EditVersion == previous.EditVersion)
                .ExecuteUpdateAsync(setters => setters
                    .SetProperty(message => message.Content, text)
                    .SetProperty(message => message.EditVersion, nextVersion), cancellationToken);
            if (updated == 0)
            {
                throw new HubException("訊息已更新或刪除，請確認後再試。");
            }

            dbContext.ChatMessageRevisions.Add(revision);
            try
            {
                await dbContext.SaveChangesAsync(cancellationToken);
                await transaction.CommitAsync(cancellationToken);
            }
            finally
            {
                dbContext.Entry(revision).State = EntityState.Detached;
            }
        });

        await Clients.Group(Room).SendAsync("MessageEdited", new ChatMessageEdit(messageId, text, nextVersion));
    }

    private static readonly Expression<Func<ChatMessage, ChatMessageEdit>> ToEdit =
        message => new ChatMessageEdit(message.Id, message.Content, message.EditVersion);

    /// <summary>只有作者可分頁查看未刪除訊息的編輯歷史。</summary>
    public async Task<ChatMessageHistoryPage> GetMessageEditHistory(long messageId, int? beforeVersion)
    {
        if (messageId <= 0 || beforeVersion is <= 0)
        {
            throw new HubException("編輯歷史游標不正確。");
        }
        if (Context.User is null || !Context.User.TryGetUserId(out int userId))
        {
            throw new HubException("請先登入再查看編輯歷史。");
        }

        const int pageSize = 20;
        var revisions = await (
            from revision in dbContext.ChatMessageRevisions
            join message in VisibleMessages() on revision.MessageId equals message.Id
            where message.Id == messageId && message.UserId == userId &&
                (beforeVersion == null || revision.Version < beforeVersion)
            orderby revision.Version descending
            select new ChatMessageRevisionResponse(revision.Version, revision.Content, revision.ReplacedAtUtc))
            .Take(pageSize + 1).ToListAsync(Context.ConnectionAborted);
        var page = revisions.Take(pageSize).ToArray();
        return new ChatMessageHistoryPage(page, revisions.Count > pageSize ? page[^1].Version : null);
    }

    /// <summary>刪除自己的訊息，再通知仍在線的聊天室。</summary>
    public async Task DeleteMessage(long messageId)
    {
        if (Context.User is null || !Context.User.TryGetUserId(out int userId))
        {
            throw new HubException("請先登入再刪除訊息。");
        }

        var cancellationToken = Context.ConnectionAborted;
        await dbContext.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            await using var transaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);
            // 先鎖定並隱藏原訊息，再在同一筆交易清除歷史。
            int deleted = await VisibleMessages()
                .Where(message => message.Id == messageId && message.UserId == userId)
                .ExecuteUpdateAsync(setters => setters
                    .SetProperty(message => message.IsDeleted, true)
                    .SetProperty(message => message.Content, "")
                    .SetProperty(message => message.ReplyToMessageId, (long?)null),
                    cancellationToken);
            if (deleted == 0)
            {
                throw new HubException("找不到可刪除的訊息。");
            }

            await dbContext.ChatMessageRevisions.Where(revision => revision.MessageId == messageId)
                .ExecuteDeleteAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
        });

        await Clients.Group(Room).SendAsync("MessageDeleted", messageId);
    }

    /// <summary>重連時確認已載入的訊息或引用原文是否還存在。</summary>
    public async Task<long[]> GetMissingMessageIds(long[]? messageIds)
    {
        long[] ids = ValidateMessageIds(messageIds);
        List<long> existing = await VisibleMessages().Where(message => ids.Contains(message.Id))
            .Select(message => message.Id).ToListAsync(Context.ConnectionAborted);
        return ids.Except(existing).ToArray();
    }

    /// <summary>用同一批查詢核對刪除與編輯，包含只在引用中出現的原訊息。</summary>
    public async Task<ChatMessageChanges> GetMessageChanges(long[]? messageIds)
    {
        long[] ids = ValidateMessageIds(messageIds);
        var current = await VisibleMessages().Where(message => ids.Contains(message.Id))
            .Select(message => new { message.Id, message.EditVersion, Content = message.EditVersion > 0 ? message.Content : "" })
            .ToListAsync(Context.ConnectionAborted);
        return new ChatMessageChanges(
            ids.Except(current.Select(message => message.Id)).ToArray(),
            current.Where(message => message.EditVersion > 0)
                .Select(message => new ChatMessageEdit(message.Id, message.Content, message.EditVersion)).ToArray());
    }

    private static long[] ValidateMessageIds(long[]? messageIds)
    {
        if (messageIds is null || messageIds.Length is < 1 or > 50 || messageIds.Any(id => id <= 0))
        {
            throw new HubException("請提供 1 到 50 個有效的訊息 Id。");
        }

        return messageIds;
    }

    private static string ValidateContent(string? content)
    {
        string text = content?.Trim() ?? "";
        if (text.Length is < 1 or > 500)
        {
            throw new HubException("訊息必須介於 1 到 500 個字元。");
        }
        return text;
    }

    private async Task SaveAndBroadcastAsync(string content, long? replyToMessageId)
    {
        string text = ValidateContent(content);
        if (Context.User is null || !Context.User.TryGetUserId(out int userId))
        {
            throw new HubException("請先登入再傳送訊息。");
        }

        if (replyToMessageId is long targetId &&
            (targetId <= 0 || !await VisibleMessages().AnyAsync(message => message.Id == targetId)))
        {
            throw new HubException("找不到要回覆的訊息。");
        }

        if (!sendLimiter.TryAcquire(userId))
        {
            throw new HubException("CHAT_RATE_LIMIT");
        }

        var message = new ChatMessage
        {
            Room = Room,
            UserId = userId,
            ReplyToMessageId = replyToMessageId,
            Content = text,
            CreatedAtUtc = DateTime.UtcNow
        };
        dbContext.ChatMessages.Add(message);
        await dbContext.SaveChangesAsync();
        ChatMessageResponse? response = await VisibleMessages()
            .Where(saved => saved.Id == message.Id).Select(ToResponse).SingleOrDefaultAsync();
        if (response is not null)
        {
            await Clients.Group(Room).SendAsync("MessageReceived", response);
        }
    }
}
