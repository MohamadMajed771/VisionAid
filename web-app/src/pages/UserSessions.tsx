import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { useAdminAuth } from "../hooks/useAdminAuth";
import { adminApi } from "../services/admins";
import { formatBeirutDate } from "../utils/date";
import type { SessionResponse } from "../types/admin";
import { useMonitoringSignaling } from "../hooks/useMonitoringSignaling";
import WebVideoTest from "../components/WebVideoTest";

export default function UserSessions() {
  const { userId } = useParams();
  const { admin } = useAdminAuth();
  const selectedUserId = Number(userId);
  const [sessions, setSessions] = useState<SessionResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const validUserId = Number.isInteger(selectedUserId) && selectedUserId > 0;
  const monitoring = useMonitoringSignaling(admin?.token ?? null, validUserId ? selectedUserId : null);

  useEffect(() => {
    if (!admin || !validUserId) return;
    let cancelled = false;
    async function loadSessions() {
      try {
        const result = await adminApi.getUserSessions(admin!.token, selectedUserId);
        if (!cancelled) setSessions(result);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load sessions.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadSessions();
    return () => { cancelled = true; };
  }, [admin, selectedUserId, validUserId]);

  if (!validUserId) return <p role="alert" className="notice error">Invalid user ID.</p>;

  return <section className="monitor-page">
    <Link className="monitor-back" to="/users">← Back to connected users</Link>
    <header className="page-header"><div><p className="eyebrow">Session monitoring</p><h1>User Sessions</h1><p>Review assistance history and connect to an active session when available.</p></div></header>
    <p role="status" className="notice">Connection service: {monitoring.status}</p>
    {monitoring.peerReady && <p role="status" className="notice success">Mobile peer ready. Media not connected yet.</p>}
    {loading && <div className="loading-state" role="status"><span className="spinner" aria-hidden="true" />Loading sessions...</div>}
    {error && <p role="alert" className="notice error">{error}</p>}
    {!loading && !error && <>
      <div className="summary-line"><strong>{sessions.length} {sessions.length === 1 ? "session" : "sessions"}</strong><span>Mobile availability is checked when you connect</span></div>
      {sessions.length === 0 && <div className="state-box">This user has no sessions yet.</div>}
      <div className="session-list">{sessions.map((session) => <article key={session.sessionId} className="panel monitor-card session-card">
        <div className="session-card-header"><h3>Session #{session.sessionId}</h3><span className={`status-badge ${session.status.toLowerCase()}`}>{session.status}</span></div>
        <div className="session-card-body">
          <dl className="session-meta"><div className="meta-item"><dt>Started</dt><dd>{formatBeirutDate(session.startedAt)}</dd></div><div className="meta-item"><dt>Ended</dt><dd>{formatBeirutDate(session.endedAt)}</dd></div></dl>
          <div className="session-actions">
            <Link className="monitor-link" to={`/users/${selectedUserId}/sessions/${session.sessionId}`}>View Frame History</Link>
            {session.status.toLowerCase() === "active" && <div className="monitor-live-actions">
              {monitoring.liveSessionId !== session.sessionId && <button disabled={!monitoring.ready || monitoring.busy || monitoring.liveSessionId !== null} onClick={() => void monitoring.join(session.sessionId)}>Connect Live</button>}
            </div>}
          </div>
          {monitoring.liveSessionId === session.sessionId && <div className="live-panel">
            <div className="connection-states"><span className={`connection-state ${monitoring.ready ? "connected" : ""}`}>Signaling: {monitoring.ready ? "Connected" : "Disconnected"}</span><span className={`connection-state ${monitoring.peerReady ? "ready" : ""}`}>Mobile peer: {monitoring.peerReady ? "Ready" : "Waiting"}</span></div>
            {monitoring.connection && monitoring.peerReady && monitoring.pairingId ? <WebVideoTest key={monitoring.pairingId} connection={monitoring.connection} sessionId={session.sessionId} pairingId={monitoring.pairingId} onDisconnect={monitoring.end} disconnecting={monitoring.busy} /> : <div className="state-box">Waiting for the mobile participant...</div>}
          </div>}
        </div>
      </article>)}</div>
    </>}
  </section>;
}
