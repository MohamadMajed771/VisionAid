
namespace Visionaid.Api.Services;

public class LiveMonitoringState
{
    public int SessionId { get; set; }
    public int UserId { get; set; }
    public int AdminId { get; set; }

    public string? UserConnectionId { get; set; }
    public string? AdminConnectionId { get; set; }

    public bool LiveConsentEnabled { get; set; }
}

public class LiveMonitoringRegistry
{
    private readonly object _lock = new();

    private readonly Dictionary<int, LiveMonitoringState> _sessions = new();

    public LiveMonitoringState? GetSession(int sessionId)
    {
        lock (_lock)
        {
            return _sessions.TryGetValue(sessionId, out var state)
                ? Copy(state)
                : null;
        }
    }

    public LiveMonitoringState Enable(
        int sessionId,
        int userId,
        int adminId)
    {
        lock (_lock)
        {
            if (_sessions.TryGetValue(sessionId, out var existing))
            {
            // Do not allow a different User to take over the session.
                if (existing.UserId != userId)
                    throw new InvalidOperationException(
                        "Monitoring session ownership mismatch.");

                // Do not switch Admin while a pairing is already active.
                if (existing.UserConnectionId != null ||
                    existing.AdminConnectionId != null)
                {
                    if (existing.AdminId != adminId)
                        throw new InvalidOperationException(
                            "Another Admin is already connected.");
                }

                existing.AdminId = adminId;
                existing.LiveConsentEnabled = true;

                return Copy(existing);
            }

            var state = new LiveMonitoringState
            {
                SessionId = sessionId,
                UserId = userId,
                AdminId = adminId,
                LiveConsentEnabled = true
            };

            _sessions[sessionId] = state;

            return Copy(state);
        }
    }

    public LiveMonitoringState? RegisterConnection(
        int sessionId,
        int userId,
        int adminId,
        string role,
        string connectionId)
    {
        lock (_lock)
        {
            if (!_sessions.TryGetValue(sessionId, out var state))
                return null;

            if (!state.LiveConsentEnabled)
                return null;

            if (state.UserId != userId ||
                state.AdminId != adminId)
            {
                return null;
            }

            if (role == "User")
            {
                if (state.UserConnectionId != null &&
                    state.UserConnectionId != connectionId)
                {
                    return null;
                }

                state.UserConnectionId = connectionId;
            }
            else if (role == "Admin")
            {
                if (state.AdminConnectionId != null &&
                    state.AdminConnectionId != connectionId)
                {
                    return null;
                }

                state.AdminConnectionId = connectionId;
            }
            else
            {
                return null;
            }

            return Copy(state);
        }
    }

    public LiveMonitoringState? GetByConnection(
        string connectionId)
    {
        lock (_lock)
        {
            var state = _sessions.Values.FirstOrDefault(s =>
                s.UserConnectionId == connectionId ||
                s.AdminConnectionId == connectionId);

            return state == null ? null : Copy(state);
        }
    }

    public string? GetPeerConnectionId(
        int sessionId,
        string connectionId)
    {
        lock (_lock)
        {
            if (!_sessions.TryGetValue(sessionId, out var state))
                return null;

            if (state.UserConnectionId == connectionId)
                return state.AdminConnectionId;

            if (state.AdminConnectionId == connectionId)
                return state.UserConnectionId;

            return null;
        }
    }

    public LiveMonitoringState? RemoveConnection(
        string connectionId)
    {
        lock (_lock)
        {
            var state = _sessions.Values.FirstOrDefault(s =>
                s.UserConnectionId == connectionId ||
                s.AdminConnectionId == connectionId);

            if (state == null)
                return null;

            if (state.UserConnectionId == connectionId)
                state.UserConnectionId = null;

            if (state.AdminConnectionId == connectionId)
                state.AdminConnectionId = null;

            // A pairing is one-to-one. When either peer leaves,
            // remove the whole live state.
            _sessions.Remove(state.SessionId);

            return Copy(state);
        }
    }

    public LiveMonitoringState? Disable(int sessionId)
    {
        lock (_lock)
        {
            if (!_sessions.TryGetValue(sessionId, out var state))
                return null;

            state.LiveConsentEnabled = false;

            _sessions.Remove(sessionId);

            return Copy(state);
        }
    }

    public LiveMonitoringState? RemoveSession(int sessionId)
    {
        lock (_lock)
        {
            if (!_sessions.TryGetValue(sessionId, out var state))
                return null;

            _sessions.Remove(sessionId);

            return Copy(state);
        }
    }

    private static LiveMonitoringState Copy(
        LiveMonitoringState state)
    {
        return new LiveMonitoringState
        {
            SessionId = state.SessionId,
            UserId = state.UserId,
            AdminId = state.AdminId,
            UserConnectionId = state.UserConnectionId,
            AdminConnectionId = state.AdminConnectionId,
            LiveConsentEnabled = state.LiveConsentEnabled
        };
    }
}
