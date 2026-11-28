
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using VisionAid.Api.Data;
using VisionAid.Api.DTOs.WebRtc;
using Visionaid.Api.Services;

namespace Visionaid.Api.Hubs;

[Authorize]
public class WebRtcHub : Hub
{
    private readonly AppDbContext _context;
    private readonly LiveMonitoringRegistry _registry;

    public WebRtcHub(
        AppDbContext context,
        LiveMonitoringRegistry registry)
    {
        _context = context;
        _registry = registry;
    }

    private bool IsAdmin()
    {
        return Context.User?.IsInRole("Admin") == true;
    }

    private bool IsUser()
    {
        return Context.User?.IsInRole("User") == true;
    }

    private int? GetAuthenticatedId()
    {
        var claim = Context.User?.FindFirstValue(
            ClaimTypes.NameIdentifier);

        return int.TryParse(claim, out var id)
            ? id
            : null;
    }

    // Validates the active Assistance session and caller's access.
    private async Task<int> ValidateSessionAccessAsync(
        int sessionId)
    {
        var authenticatedId = GetAuthenticatedId();

        if (authenticatedId == null)
            throw new HubException("Invalid user identity.");

        var session = await _context.StreamSessions
            .AsNoTracking()
            .FirstOrDefaultAsync(s => s.SessionId == sessionId);

        if (session == null)
            throw new HubException("Monitoring session not found.");

        if (session.EndedAt != null ||
            !string.Equals(
                session.Status,
                "Active",
                StringComparison.OrdinalIgnoreCase))
        {
            throw new HubException(
                "Monitoring session is not active.");
        }

        // The User must own the session.
        if (IsUser())
        {
            if (session.UserId != authenticatedId.Value)
                throw new HubException("Access denied.");

            return session.UserId;
        }

        // Admin must have an accepted access relationship.
        if (IsAdmin())
        {
            var hasAccess = await _context.AdminAccessRequests
                .AsNoTracking()
                .AnyAsync(r =>
                    r.AdminId == authenticatedId.Value &&
                    r.UserId == session.UserId &&
                    r.Status == "Accepted");

            if (!hasAccess)
                throw new HubException("Access denied.");

            return session.UserId;
        }

        throw new HubException("Access denied.");
    }

    // Validates an accepted Admin relationship for a specific User.
    private async Task ValidateAdminAccessAsync(
        int adminId,
        int userId)
    {
        var hasAccess = await _context.AdminAccessRequests
            .AsNoTracking()
            .AnyAsync(r =>
                r.AdminId == adminId &&
                r.UserId == userId &&
                r.Status == "Accepted");

        if (!hasAccess)
            throw new HubException(
                "Admin access has not been accepted.");
    }

    // Enables live consent. Only the owning User can call this.
    public async Task EnableLiveMonitoring(
        int sessionId,
        int adminId)
    {
        if (!IsUser())
            throw new HubException(
                "Only Users can enable live monitoring.");

        var userId = await ValidateSessionAccessAsync(
            sessionId);

        await ValidateAdminAccessAsync(adminId, userId);

        try
        {
            _registry.Enable(
                sessionId,
                userId,
                adminId);
        }
        catch (InvalidOperationException ex)
        {
            throw new HubException(ex.Message);
        }

        await Clients.Caller.SendAsync(
            "LiveMonitoringEnabled",
            sessionId,
            adminId);
    }

    // Revokes live consent and terminates the pairing.
    public async Task DisableLiveMonitoring(
        int sessionId)
    {
        if (!IsUser())
            throw new HubException(
                "Only Users can disable live monitoring.");

        var userId = GetAuthenticatedId();

        if (userId == null)
            throw new HubException("Invalid user identity.");

        var state = _registry.GetSession(sessionId);

        if (state == null || state.UserId != userId.Value)
            throw new HubException(
                "Live monitoring state not found.");

        var disabledState = _registry.Disable(sessionId);

        if (disabledState == null)
            return;

        // Notify the Admin first.
        if (!string.IsNullOrEmpty(
            disabledState.AdminConnectionId))
        {
            await Clients.Client(
                    disabledState.AdminConnectionId)
                .SendAsync(
                    "MonitoringEnded",
                    sessionId);
        }

        // Notify the User's other possible app connection
        // only if we have a registered connection.
        if (!string.IsNullOrEmpty(
            disabledState.UserConnectionId) &&
            disabledState.UserConnectionId !=
                Context.ConnectionId)
        {
            await Clients.Client(
                    disabledState.UserConnectionId)
                .SendAsync(
                    "MonitoringEnded",
                    sessionId);
        }

        await Clients.Caller.SendAsync(
            "LiveMonitoringDisabled",
            sessionId);
    }

    // Joins the one-to-one live monitoring pairing.
    public async Task JoinMonitoring(int sessionId)
    {
        var userId = await ValidateSessionAccessAsync(
            sessionId);

        var role = IsAdmin() ? "Admin" : "User";
        var authenticatedId = GetAuthenticatedId();

        if (authenticatedId == null)
            throw new HubException("Invalid user identity.");

        var state = _registry.GetSession(sessionId);

        if (state == null ||
            !state.LiveConsentEnabled)
        {
            throw new HubException(
                "Live monitoring has not been enabled.");
        }

        if (role == "Admin")
        {
            if (state.AdminId != authenticatedId.Value)
                throw new HubException(
                    "You are not the selected Admin.");

            await ValidateAdminAccessAsync(
                authenticatedId.Value,
                userId);
        }
        else
        {
            if (state.UserId != authenticatedId.Value)
                throw new HubException("Access denied.");
        }

        var connectionState =
            _registry.RegisterConnection(
                sessionId,
                userId,
                state.AdminId,
                role,
                Context.ConnectionId);

        if (connectionState == null)
        {
            throw new HubException(
                "Unable to join live monitoring. " +
                "A peer may already be connected.");
        }

        var peerConnectionId =
            role == "Admin"
                ? connectionState.UserConnectionId
                : connectionState.AdminConnectionId;

        var peerId =
            role == "Admin"
                ? connectionState.UserId
                : connectionState.AdminId;

        // Notify the opposite peer only when connected.
        if (!string.IsNullOrEmpty(peerConnectionId))
        {
            await Clients.Client(peerConnectionId)
                .SendAsync("PeerJoined", peerId);

            await Clients.Caller.SendAsync(
                "PeerJoined",
                peerId);
        }

        await Clients.Caller.SendAsync(
            "MonitoringJoined",
            sessionId);
    }

    // Participant cleanup does not require the session to
    // remain active or Admin permission to remain accepted.
    private LiveMonitoringState ValidateCleanupParticipant(
        int sessionId)
    {
        var state = _registry.GetSession(sessionId);

        if (state == null)
            throw new HubException(
                "Live monitoring state not found.");

        var connectionId = Context.ConnectionId;

        var isParticipant =
            state.UserConnectionId == connectionId ||
            state.AdminConnectionId == connectionId;

        if (!isParticipant)
            throw new HubException(
                "You are not part of this live monitoring connection.");

        return state;
    }

    public async Task LeaveMonitoring(int sessionId)
    {
        var state = ValidateCleanupParticipant(sessionId);

        var peerConnectionId =
            _registry.GetPeerConnectionId(
                sessionId,
                Context.ConnectionId);

        _registry.RemoveConnection(
            Context.ConnectionId);

        if (!string.IsNullOrEmpty(peerConnectionId))
        {
            await Clients.Client(peerConnectionId)
                .SendAsync("PeerLeft", sessionId);
        }

        await Clients.Caller.SendAsync(
            "MonitoringLeft",
            sessionId);
    }

    public async Task EndMonitoring(int sessionId)
    {
        var state = ValidateCleanupParticipant(sessionId);

        var peerConnectionId =
            _registry.GetPeerConnectionId(
                sessionId,
                Context.ConnectionId);

        _registry.RemoveSession(sessionId);

        if (!string.IsNullOrEmpty(peerConnectionId))
        {
            await Clients.Client(peerConnectionId)
                .SendAsync("MonitoringEnded", sessionId);
        }

        await Clients.Caller.SendAsync(
            "MonitoringEnded",
            sessionId);
    }

    // Admin sends the Offer to the specific User.
    public async Task SendOffer(OfferDto offer)
    {
        if (!IsAdmin())
            throw new HubException(
                "Only Admins can send Offers.");

        var userId = await ValidateSessionAccessAsync(
            offer.SessionId);

        var state = _registry.GetSession(
            offer.SessionId);

        if (state == null ||
            !state.LiveConsentEnabled ||
            state.AdminId != GetAuthenticatedId())
        {
            throw new HubException(
                "Live monitoring is not authorized.");
        }

        var targetConnectionId =
            state.UserConnectionId;

        if (string.IsNullOrEmpty(targetConnectionId))
            throw new HubException(
                "User is not connected.");

        if (state.AdminConnectionId !=
            Context.ConnectionId)
        {
            throw new HubException(
                "This connection is not the paired Admin.");
        }

        await Clients.Client(targetConnectionId)
            .SendAsync("OfferReceived", offer);
    }

    // User sends the Answer to the specific Admin.
    public async Task SendAnswer(AnswerDto answer)
{
    if (!IsUser())
        throw new HubException("Only Users can send Answers.");

    var userId = await ValidateSessionAccessAsync(
        answer.SessionId);

    var state = _registry.GetSession(answer.SessionId);

    if (state == null ||
        !state.LiveConsentEnabled ||
        state.UserId != GetAuthenticatedId())
    {
        throw new HubException(
            "Live monitoring is not authorized.");
    }

    // Ensure this is the paired User connection.
    if (state.UserConnectionId != Context.ConnectionId)
    {
        throw new HubException(
            "This connection is not the paired User.");
    }

    // Ensure the selected Admin is still authorized.
    await ValidateAdminAccessAsync(
        state.AdminId,
        userId);

    var targetConnectionId = state.AdminConnectionId;

    if (string.IsNullOrEmpty(targetConnectionId))
        throw new HubException("Admin is not connected.");

    // Send the Answer only to the paired Admin.
    await Clients.Client(targetConnectionId)
        .SendAsync("AnswerReceived", answer);
}
public async Task SendIceCandidate(IceCandidateDto candidate)
{
    await ValidateSessionAccessAsync(candidate.SessionId);

    var state = _registry.GetSession(candidate.SessionId);

    if (state == null ||
        !state.LiveConsentEnabled)
    {
        throw new HubException(
            "Live monitoring is not authorized.");
    }

    var authenticatedId = GetAuthenticatedId();

    if (authenticatedId == null)
        throw new HubException("Invalid user identity.");

    string? targetConnectionId;

    if (IsAdmin())
    {
        // Verify the Admin is the selected Admin.
        if (state.AdminId != authenticatedId.Value ||
            state.AdminConnectionId != Context.ConnectionId)
        {
            throw new HubException(
                "This connection is not the paired Admin.");
        }

        // Recheck accepted access.
        await ValidateAdminAccessAsync(
            authenticatedId.Value,
            state.UserId);

        targetConnectionId = state.UserConnectionId;
    }
    else if (IsUser())
    {
        // Verify the User owns this session and pairing.
        if (state.UserId != authenticatedId.Value ||
            state.UserConnectionId != Context.ConnectionId)
        {
            throw new HubException(
                "This connection is not the paired User.");
        }

        // Recheck that the selected Admin still has access.
        await ValidateAdminAccessAsync(
            state.AdminId,
            state.UserId);

        targetConnectionId = state.AdminConnectionId;
    }
    else
    {
        throw new HubException("Access denied.");
    }

    if (string.IsNullOrEmpty(targetConnectionId))
        throw new HubException("Peer is not connected.");

    // Relay ICE only to the paired peer.
    await Clients.Client(targetConnectionId)
        .SendAsync("IceCandidateReceived", candidate);
}

    // Handles browser close, app/network loss, etc.
    public override async Task OnDisconnectedAsync(
        Exception? exception)
    {
        var state = _registry.GetByConnection(
            Context.ConnectionId);

        if (state != null)
        {
            var peerConnectionId =
                _registry.GetPeerConnectionId(
                    state.SessionId,
                    Context.ConnectionId);

            _registry.RemoveConnection(
                Context.ConnectionId);

            if (!string.IsNullOrEmpty(peerConnectionId))
            {
                try
                {
                    await Clients.Client(peerConnectionId)
                        .SendAsync(
                            "PeerLeft",
                            state.SessionId);
                }
                catch
                {
                    // Peer may already be disconnected.
                }
            }
        }

        await base.OnDisconnectedAsync(exception);
    }
}