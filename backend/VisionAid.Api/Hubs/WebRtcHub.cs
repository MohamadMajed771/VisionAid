using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using VisionAid.Api.DTOs.WebRtc;
using VisionAid.Api.Models;
using Visionaid.Api.Services;
using VisionAid.Api.Data;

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

    // =========================================================
    // AUTHENTICATION HELPERS
    // =========================================================

    private bool IsAdmin()
    {
        return Context.User?.IsInRole("Admin") == true;
    }

    private bool IsUser()
    {
        return Context.User?.IsInRole("User") == true;
    }

    private int GetAuthenticatedId()
    {
        var id = Context.User?.FindFirst(
            System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;

        if (!int.TryParse(id, out var parsedId))
            throw new HubException("Invalid authenticated user.");

        return parsedId;
    }

    // =========================================================
    // SESSION VALIDATION
    // =========================================================

    private async Task<int> ValidateSessionAccessAsync(
        int sessionId)
    {
        var session = await _context.StreamSessions
            .FirstOrDefaultAsync(s => s.SessionId == sessionId);

        if (session == null)
            throw new HubException("Session not found.");

        if (session.Status != "Active" ||
            session.EndedAt != null)
        {
            throw new HubException("Session is not active.");
        }

        var authenticatedId = GetAuthenticatedId();

        if (IsUser())
        {
            if (session.UserId != authenticatedId)
                throw new HubException("Access denied.");

            return session.UserId;
        }

        if (IsAdmin())
        {
            var hasAccess = await _context.AdminAccessRequests
                .AnyAsync(a =>
                    a.AdminId == authenticatedId &&
                    a.UserId == session.UserId &&
                    a.Status == "Accepted");

            if (!hasAccess)
                throw new HubException("Access denied.");

            return session.UserId;
        }

        throw new HubException("Unauthorized role.");
    }

    // =========================================================
    // ADMIN PERMISSION VALIDATION
    // =========================================================

    private async Task<bool> ValidateAdminAccessAsync(
        int adminId,
        int userId)
    {
        return await _context.AdminAccessRequests
            .AnyAsync(a =>
                a.AdminId == adminId &&
                a.UserId == userId &&
                a.Status == "Accepted");
    }

    // =========================================================
    // REGISTER MOBILE AVAILABILITY
    // =========================================================

    public async Task RegisterAvailability(int sessionId)
    {
        if (!IsUser())
            throw new HubException(
                "Only the mobile User can register availability.");

        var userId = GetAuthenticatedId();

        var validatedUserId =
            await ValidateSessionAccessAsync(sessionId);

        if (validatedUserId != userId)
            throw new HubException("Session ownership mismatch.");

        var state = _registry.RegisterAvailability(
            sessionId,
            userId);

        var registeredState =
            _registry.RegisterUserConnection(
                sessionId,
                userId,
                Context.ConnectionId);

        if (registeredState == null)
            throw new HubException(
                "Could not register mobile availability.");

        await Clients.Caller.SendAsync(
            "AvailabilityRegistered",
            sessionId);

        await Clients.Caller.SendAsync(
            "MonitoringJoined",
            sessionId);
    }

    // =========================================================
    // ADMIN JOINS AVAILABLE MOBILE
    // =========================================================

    public async Task JoinMonitoring(int sessionId)
    {
        if (!IsAdmin())
            throw new HubException(
                "Only an Admin can join monitoring.");

        var adminId = GetAuthenticatedId();

        var userId =
            await ValidateSessionAccessAsync(sessionId);

        var state = _registry.GetSession(sessionId);

        if (state == null ||
            !state.LiveConsentEnabled)
        {
            throw new HubException(
                "Mobile is not available for monitoring.");
        }

        if (state.UserConnectionId == null)
        {
            throw new HubException(
                "Mobile is not connected.");
        }

        if (state.AdminId != null ||
            state.AdminConnectionId != null)
        {
            throw new HubException(
                "Another Admin is already monitoring.");
        }

        // Verify accepted permission before pairing.
        var hasAccess =
            await ValidateAdminAccessAsync(adminId, userId);

        if (!hasAccess)
            throw new HubException(
                "Live monitoring permission is not available.");

        // Create temporary Admin pairing.
        var pairedState = _registry.PairAdmin(
            sessionId,
            userId,
            adminId);

        if (pairedState == null ||
            pairedState.PairingId == null)
        {
            throw new HubException(
                "Could not establish Admin pairing.");
        }

        var pairingId = pairedState.PairingId.Value;

        // Register Admin connection against this exact pairing.
        var connectedState =
            _registry.RegisterAdminConnection(
                sessionId,
                userId,
                adminId,
                Context.ConnectionId,
                pairingId);

        if (connectedState == null)
        {
            _registry.RemoveAdminPairing(
                sessionId,
                adminId);

            throw new HubException(
                "Could not connect Admin.");
        }

        // Notify both sides of the pairing.
        await Clients.Client(
            connectedState.UserConnectionId!)
            .SendAsync(
                "PeerJoined",
                sessionId,
                adminId,
                pairingId);

        await Clients.Caller.SendAsync(
            "MonitoringJoined",
            sessionId,
            userId,
            pairingId);

        await Clients.Caller.SendAsync(
            "PeerJoined",
            sessionId,
            userId,
            pairingId);
    }

    // =========================================================
    // END ADMIN MONITORING
    // ADMIN LEAVES, MOBILE REMAINS AVAILABLE
    // =========================================================

    public async Task EndMonitoring(
        int sessionId,
        Guid pairingId)
    {
        if (!IsAdmin())
            throw new HubException(
                "Only an Admin can end their monitoring connection.");

        var adminId = GetAuthenticatedId();

        var state = _registry.GetSession(sessionId);

        if (state == null)
            return;

        if (state.AdminId != adminId ||
            state.AdminConnectionId != Context.ConnectionId ||
            state.PairingId != pairingId)
        {
            throw new HubException(
                "Invalid or expired monitoring pairing.");
        }

        var userConnectionId = state.UserConnectionId;

        // Remove only the Admin pairing.
        var removed = _registry.RemoveAdminPairing(
            sessionId,
        adminId,
        Context.ConnectionId);

        if (removed == null)
            return;

        if (userConnectionId != null)
        {
            await Clients.Client(userConnectionId)
                .SendAsync(
                    "MonitoringEnded",
                    sessionId,
                    pairingId,
                    adminId);
        }

        await Clients.Caller.SendAsync(
            "MonitoringEnded",
            sessionId,
            pairingId,
            adminId);
    }

    // =========================================================
    // MOBILE DISABLES LIVE SHARING
    // =========================================================

    public async Task DisableLiveMonitoring(int sessionId)
    {
        if (!IsUser())
            throw new HubException(
                "Only the mobile User can disable live monitoring.");

        var userId = GetAuthenticatedId();

        await ValidateSessionAccessAsync(sessionId);

        var state = _registry.GetSession(sessionId);

        if (state == null || state.UserId != userId)
            return;

        var adminConnectionId = state.AdminConnectionId;
        var adminId = state.AdminId;
        var pairingId = state.PairingId;

        // Remove availability and the entire pairing.
        var removed = _registry.Disable(sessionId);

        if (removed == null)
            return;

        if (adminConnectionId != null)
        {
            await Clients.Client(adminConnectionId)
                .SendAsync(
                    "MonitoringEnded",
                    sessionId,
                    pairingId,
                    adminId);
        }

        await Clients.Caller.SendAsync(
            "LiveMonitoringDisabled",
            sessionId,
            pairingId,
            adminId);
    }

    // =========================================================
    // LEAVE MONITORING
    // =========================================================

    public async Task LeaveMonitoring(
        int sessionId,
        Guid? pairingId = null)
    {
        var authenticatedId = GetAuthenticatedId();

        var state = _registry.GetSession(sessionId);

        if (state == null)
            return;

        // ADMIN: leave only current pairing.
        if (IsAdmin())
        {
            if (state.AdminId != authenticatedId ||
                state.AdminConnectionId != Context.ConnectionId ||
                state.PairingId != pairingId)
            {
                throw new HubException(
                    "Invalid or expired monitoring pairing.");
            }

            await EndMonitoring(
                sessionId,
                pairingId!.Value);

            return;
        }

        // USER: leaving live monitoring removes availability.
        if (IsUser())
        {
            if (state.UserId != authenticatedId ||
                state.UserConnectionId != Context.ConnectionId)
            {
                throw new HubException("Access denied.");
            }

            await DisableLiveMonitoring(sessionId);
            return;
        }

        throw new HubException("Unauthorized role.");
    }

    // =========================================================
    // SEND OFFER
    // ADMIN -> USER
    // =========================================================

    public async Task SendOffer(OfferDto offer)
    {
        if (!IsAdmin())
            throw new HubException(
                "Only an Admin can send an offer.");

        var adminId = GetAuthenticatedId();

        var userId =
            await ValidateSessionAccessAsync(offer.SessionId);

        var state = _registry.GetSession(offer.SessionId);

        if (state == null ||
            !state.LiveConsentEnabled)
        {
            throw new HubException(
                "Monitoring is not available.");
        }

        if (state.AdminId != adminId ||
            state.AdminConnectionId != Context.ConnectionId ||
            state.PairingId != offer.PairingId)
        {
            throw new HubException(
                "Invalid or expired pairing.");
        }

        if (state.UserConnectionId == null)
            throw new HubException(
                "Mobile is not connected.");

        var hasAccess =
            await ValidateAdminAccessAsync(adminId, userId);

        if (!hasAccess)
        {
            await CleanupRevokedAdminAsync(
                offer.SessionId,
                adminId,
                offer.PairingId);

            throw new HubException(
                "Live monitoring permission has been revoked.");
        }

        await Clients.Client(state.UserConnectionId)
            .SendAsync("OfferReceived", offer);
    }

    // =========================================================
    // SEND ANSWER
    // USER -> ADMIN
    // =========================================================

    public async Task SendAnswer(AnswerDto answer)
    {
        if (!IsUser())
            throw new HubException(
                "Only the mobile User can send an answer.");

        var userId = GetAuthenticatedId();

        await ValidateSessionAccessAsync(answer.SessionId);

        var state = _registry.GetSession(answer.SessionId);

        if (state == null ||
            !state.LiveConsentEnabled ||
            state.UserId != userId ||
            state.UserConnectionId != Context.ConnectionId)
        {
            throw new HubException(
                "Invalid monitoring session.");
        }

        if (state.AdminId == null ||
            state.AdminConnectionId == null ||
            state.PairingId != answer.PairingId)
        {
            throw new HubException(
                "No valid Admin pairing exists.");
        }

        var hasAccess =
            await ValidateAdminAccessAsync(
                state.AdminId.Value,
                userId);

        if (!hasAccess)
        {
            await CleanupRevokedAdminAsync(
                answer.SessionId,
                state.AdminId.Value,
                answer.PairingId);

            throw new HubException(
                "Live monitoring permission has been revoked.");
        }

        await Clients.Client(state.AdminConnectionId)
            .SendAsync("AnswerReceived", answer);
    }

    // =========================================================
    // SEND ICE CANDIDATE
    // USER <-> ADMIN
    // =========================================================

    public async Task SendIceCandidate(
        IceCandidateDto candidate)
    {
        var authenticatedId = GetAuthenticatedId();

        var userId =
            await ValidateSessionAccessAsync(candidate.SessionId);

        var state = _registry.GetSession(candidate.SessionId);

        if (state == null ||
            !state.LiveConsentEnabled ||
            state.PairingId != candidate.PairingId)
        {
            throw new HubException(
                "Invalid or expired pairing.");
        }

        string? targetConnectionId;

        if (IsAdmin())
        {
            if (state.AdminId != authenticatedId ||
                state.AdminConnectionId != Context.ConnectionId)
            {
                throw new HubException(
                    "Invalid Admin connection.");
            }

            targetConnectionId = state.UserConnectionId;
        }
        else if (IsUser())
        {
            if (state.UserId != authenticatedId ||
                state.UserConnectionId != Context.ConnectionId)
            {
                throw new HubException(
                    "Invalid mobile connection.");
            }

            targetConnectionId = state.AdminConnectionId;
        }
        else
        {
            throw new HubException(
                "Unauthorized role.");
        }

        if (state.AdminId == null)
            throw new HubException(
                "No Admin is paired.");

        var hasAccess =
            await ValidateAdminAccessAsync(
                state.AdminId.Value,
                userId);

        if (!hasAccess)
        {
            await CleanupRevokedAdminAsync(
                candidate.SessionId,
                state.AdminId.Value,
                candidate.PairingId);

            throw new HubException(
                "Live monitoring permission has been revoked.");
        }

        if (targetConnectionId == null)
            throw new HubException(
                "Peer is not connected.");

        await Clients.Client(targetConnectionId)
            .SendAsync("IceCandidateReceived", candidate);
    }

    // =========================================================
    // CLEANUP WHEN ADMIN ACCESS IS REVOKED
    // =========================================================

    private async Task CleanupRevokedAdminAsync(
        int sessionId,
        int adminId,
        Guid? pairingId)
    {
        var state = _registry.GetSession(sessionId);

        if (state == null ||
            state.AdminId != adminId ||
            state.PairingId != pairingId)
        {
            return;
        }

        var userConnectionId = state.UserConnectionId;
        var adminConnectionId = state.AdminConnectionId;

        _registry.RemoveAdminPairing(
            sessionId,
            adminId);

        if (userConnectionId != null)
        {
            await Clients.Client(userConnectionId)
                .SendAsync(
                    "MonitoringEnded",
                    sessionId,
                    pairingId,
                    adminId);
        }

        if (adminConnectionId != null)
        {
            await Clients.Client(adminConnectionId)
                .SendAsync(
                    "MonitoringEnded",
                    sessionId,
                    pairingId,
                    adminId);
        }
    }

    // =========================================================
    // REMOVE ENTIRE SESSION
    // =========================================================

    public async Task EndAssistance(int sessionId)
    {
        if (!IsUser())
            throw new HubException(
                "Only the mobile User can end Assistance.");

        var userId = GetAuthenticatedId();

        await ValidateSessionAccessAsync(sessionId);

        var state = _registry.GetSession(sessionId);

        if (state == null || state.UserId != userId)
            return;

        var adminConnectionId = state.AdminConnectionId;
        var adminId = state.AdminId;
        var pairingId = state.PairingId;

        _registry.RemoveSession(sessionId);

        if (adminConnectionId != null)
        {
            await Clients.Client(adminConnectionId)
                .SendAsync(
                    "MonitoringEnded",
                    sessionId,
                    pairingId,
                    adminId);
        }

        await Clients.Caller.SendAsync(
            "AssistanceEnded",
            sessionId,
            pairingId);
    }

    // =========================================================
    // DISCONNECT CLEANUP
    // =========================================================

    public override async Task OnDisconnectedAsync(
        Exception? exception)
    {
        // Capture the state BEFORE removal, because the Registry
        // clears fields when removing a connection.
        var before = _registry.GetByConnection(
            Context.ConnectionId);

        if (before != null)
        {
            var sessionId = before.SessionId;
            var pairingId = before.PairingId;

            var peerConnectionId =
                _registry.GetPeerConnectionId(
                    sessionId,
                    Context.ConnectionId);

            var wasUser =
                before.UserConnectionId ==
                Context.ConnectionId;

            var wasAdmin =
                before.AdminConnectionId ==
                Context.ConnectionId;

            var removed =
                _registry.RemoveConnection(
                    Context.ConnectionId);

            if (removed != null && peerConnectionId != null)
            {
                if (wasUser)
                {
                    // User disconnected: availability is removed.
                    await Clients.Client(peerConnectionId)
                        .SendAsync(
                            "MonitoringEnded",
                            sessionId,
                            pairingId,
                            before.AdminId);
                }
                else if (wasAdmin)
                {
                    // Admin disconnected: availability remains.
                    await Clients.Client(peerConnectionId)
                        .SendAsync(
                            "PeerLeft",
                            sessionId,
                            pairingId,
                            before.AdminId);
                }
            }

            if (wasUser)
            {
                await Clients.Caller.SendAsync(
                    "AvailabilityRemoved",
                    sessionId,
                    pairingId);
            }
        }

        await base.OnDisconnectedAsync(exception);
    }
}