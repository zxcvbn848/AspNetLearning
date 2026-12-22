namespace AspNetLearning.Models;

/// <summary>一個在編輯交易中被新版本取代的訊息版本。</summary>
public sealed class ChatMessageRevision
{
    public long MessageId { get; init; }
    public int Version { get; init; }
    public required string Content { get; init; }
    public DateTime ReplacedAtUtc { get; init; }
}
