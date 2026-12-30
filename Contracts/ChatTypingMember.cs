namespace AspNetLearning.Contracts;

/// <summary>聊天室的短暫輸入狀態，只包含識別與顯示資料。</summary>
public sealed record ChatTypingMember(string ConnectionId, int UserId, string? Nickname);
