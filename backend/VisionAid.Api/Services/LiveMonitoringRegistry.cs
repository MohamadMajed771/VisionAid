namespace Visionaid.Api.Services;

public class LiveMonitoringState
{
    public int SessionId { get; set; }
    public int UserId { get; set; }

    public int? AdminId { get; set; }

    public string? UserConnectionId { get; set; }
    public string? AdminConnectionId { get; set; }

    public Guid? PairingId { get; set; }

    public bool LiveConsentEnabled { get; set; }
}

public class LiveMonitoringRegistry
{
    private readonly object _lock = new();

    private readonly Dictionary<int, LiveMonitoringState> _sessions = new();

    // =========================================================
    // GET SESSION
    // =========================================================

    public LiveMonitoringState? GetSession(int sessionId)
    {
        lock (_lock)
        {
            return _sessions.TryGetValue(sessionId, out var state)
                ? Copy(state)
                : null;
        }
    }

    // =========================================================
    // REGISTER MOBILE AVAILABILITY
    // =========================================================

    public LiveMonitoringState RegisterAvailability(
        int sessionId,
        int userId)
    {
        lock (_lock)
        {
            if (_sessions.TryGetValue(sessionId, out var existing))
            {
                // A session cannot be taken over by another User.
                if (existing.UserId != userId)
                {
                    throw new InvalidOperationException(
                        "Monitoring session ownership mismatch.");
                }

                // Availability already exists.
                existing.LiveConsentEnabled = true;

                return Copy(existing);
            }

            var state = new LiveMonitoringState
            {
                SessionId = sessionId,
                UserId = userId,

                AdminId = null,
                UserConnectionId = null,
                AdminConnectionId = null,
                PairingId = null,

                LiveConsentEnabled = true
            };

            _sessions[sessionId] = state;

            return Copy(state);
        }
    }

    // =========================================================
    // REGISTER MOBILE CONNECTION
    // =========================================================

    public LiveMonitoringState? RegisterUserConnection(
        int sessionId,
        int userId,
        string connectionId)
    {
        lock (_lock)
        {
            if (!_sessions.TryGetValue(sessionId, out var state))
                return null;

            if (!state.LiveConsentEnabled)
                return null;

            if (state.UserId != userId)
                return null;

            // Prevent another mobile connection from taking over
            // the currently registered connection.
            if (state.UserConnectionId != null &&
                state.UserConnectionId != connectionId)
            {
                return null;
            }

            state.UserConnectionId = connectionId;

            return Copy(state);
        }
    }

    // =========================================================
    // PAIR ADMIN WITH AVAILABLE MOBILE
    // =========================================================

    public LiveMonitoringState? PairAdmin(
        int sessionId,
        int userId,
        int adminId)
    {
        lock (_lock)
        {
            if (!_sessions.TryGetValue(sessionId, out var state))
                return null;

            if (!state.LiveConsentEnabled)
                return null;

            if (state.UserId != userId)
                return null;

            // Only one Admin may be paired at a time.
            if (state.AdminId != null)
                return null;

            // The mobile must be connected for a live pairing.
            if (state.UserConnectionId == null)
                return null;

            state.AdminId = adminId;
            state.AdminConnectionId = null;

            // Every Admin pairing receives a unique identifier.
            state.PairingId = Guid.NewGuid();

            return Copy(state);
        }
    }

    // =========================================================
    // REGISTER ADMIN CONNECTION
    // =========================================================

    public LiveMonitoringState? RegisterAdminConnection(
        int sessionId,
        int userId,
        int adminId,
        string connectionId,
        Guid pairingId)
    {
        lock (_lock)
        {
            if (!_sessions.TryGetValue(sessionId, out var state))
                return null;

            if (!state.LiveConsentEnabled)
                return null;

            if (state.UserId != userId ||
                state.AdminId != adminId ||
                state.PairingId != pairingId)
            {
                return null;
            }

            // Only one Admin connection can be paired.
            if (state.AdminConnectionId != null &&
                state.AdminConnectionId != connectionId)
            {
                return null;
            }

            state.AdminConnectionId = connectionId;

            return Copy(state);
        }
    }

    // =========================================================
    // GET STATE BY CONNECTION
    // =========================================================

    public LiveMonitoringState? GetByConnection(
        string connectionId)
    {
        lock (_lock)
        {
            var state = _sessions.Values.FirstOrDefault(s =>
                s.UserConnectionId == connectionId ||
                s.AdminConnectionId == connectionId);

            return state == null
                ? null
                : Copy(state);
        }
    }

    // =========================================================
    // GET PEER CONNECTION
    // =========================================================

    public string? GetPeerConnectionId(
        int sessionId,
        string connectionId)
    {
        lock (_lock)
        {
            if (!_sessions.TryGetValue(sessionId, out var state))
                return null;

            if (!state.LiveConsentEnabled)
                return null;

            if (state.UserConnectionId == connectionId)
            {
                return state.AdminConnectionId;
            }

            if (state.AdminConnectionId == connectionId)
            {
                return state.UserConnectionId;
            }

            return null;
        }
    }

    // =========================================================
    // REMOVE ADMIN PAIRING ONLY
    // =========================================================

    public LiveMonitoringState? RemoveAdminPairing(
        int sessionId,
        int adminId,
        string? connectionId = null)
    {
        lock (_lock)
        {
            if (!_sessions.TryGetValue(sessionId, out var state))
                return null;

            if (state.AdminId != adminId)
                return null;

            // If a connection ID was supplied, make sure this
            // cleanup belongs to the current Admin connection.
            if (connectionId != null &&
                state.AdminConnectionId != connectionId)
            {
                return null;
            }

            state.AdminId = null;
            state.AdminConnectionId = null;
            state.PairingId = null;

            // Mobile availability intentionally remains active.
            return Copy(state);
        }
    }

    // =========================================================
    // REMOVE CONNECTION
    // =========================================================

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

            // Mobile disconnected: remove the entire availability
            // and any Admin pairing.
            if (state.UserConnectionId == connectionId)
            {
                state.UserConnectionId = null;
                state.AdminConnectionId = null;
                state.AdminId = null;
                state.PairingId = null;
                state.LiveConsentEnabled = false;

                _sessions.Remove(state.SessionId);

                return Copy(state);
            }

            // Admin disconnected: remove only Admin pairing.
            if (state.AdminConnectionId == connectionId)
            {
                state.AdminConnectionId = null;
                state.AdminId = null;
                state.PairingId = null;

                // The mobile stays available for another Admin.
                return Copy(state);
            }

            return null;
        }
    }

    // =========================================================
    // DISABLE LIVE SHARING / REMOVE AVAILABILITY
    // =========================================================

    public LiveMonitoringState? Disable(int sessionId)
    {
        lock (_lock)
        {
            if (!_sessions.TryGetValue(sessionId, out var state))
                return null;

            state.LiveConsentEnabled = false;

            // Clear all pairing information.
            state.AdminId = null;
            state.AdminConnectionId = null;
            state.PairingId = null;
            state.UserConnectionId = null;

            _sessions.Remove(sessionId);

            return Copy(state);
        }
    }

    // =========================================================
    // REMOVE ENTIRE SESSION
    // =========================================================

    public LiveMonitoringState? RemoveSession(int sessionId)
    {
        lock (_lock)
        {
            if (!_sessions.TryGetValue(sessionId, out var state))
                return null;

            state.LiveConsentEnabled = false;

            state.AdminId = null;
            state.AdminConnectionId = null;
            state.UserConnectionId = null;
            state.PairingId = null;

            _sessions.Remove(sessionId);

            return Copy(state);
        }
    }

    // =========================================================
    // COPY STATE
    // =========================================================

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

            PairingId = state.PairingId,

            LiveConsentEnabled = state.LiveConsentEnabled
        };
    }
}