namespace AspNetLearning.Services;

public sealed record ChatOnlineCount(int Count, long Version);

/// <summary>追蹤目前伺服器程序中各房間的連線數，按會員去重。</summary>
public sealed class ChatRoomPresence
{
    private readonly object _gate = new();
    private readonly Dictionary<string, Dictionary<int, int>> _rooms = new();
    private long _version;

    public ChatOnlineCount Join(string room, int userId)
    {
        lock (_gate)
        {
            if (!_rooms.TryGetValue(room, out var members))
            {
                members = new Dictionary<int, int>();
                _rooms.Add(room, members);
            }

            members[userId] = members.GetValueOrDefault(userId) + 1;
            return new ChatOnlineCount(members.Count, ++_version);
        }
    }

    public ChatOnlineCount? Leave(string room, int userId)
    {
        lock (_gate)
        {
            if (!_rooms.TryGetValue(room, out var members) || !members.TryGetValue(userId, out int connections))
            {
                return null;
            }

            if (connections > 1)
            {
                members[userId] = connections - 1;
            }
            else
            {
                members.Remove(userId);
                if (members.Count == 0) _rooms.Remove(room);
            }

            return new ChatOnlineCount(members.Count, ++_version);
        }
    }
}
