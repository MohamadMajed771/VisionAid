
import { useEffect, useState, type FormEvent } from "react";
import { adminApi } from "../services/admins";
import { useAdminAuth } from "../hooks/useAdminAuth";
import type { AccessRequestResponse } from "../types/admin";
import { formatBeirutDate } from "../utils/date";

export default function AccessRequests() {
  const { admin } = useAdminAuth();

  const [email, setEmail] = useState("");
  const [requests, setRequests] = useState<AccessRequestResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function loadRequests() {
    if (!admin) return;

    const result = await adminApi.getAccessRequests(admin.token);
    setRequests(result);
  }

  useEffect(() => {
    let active = true;

    if (!admin) return;

    adminApi.getAccessRequests(admin.token)
      .then((data) => {
        if (active) setRequests(data);
      })
      .catch((err) => {
        if (active) setError(String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [admin]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!admin) return;

    setError("");
    setMessage("");
    setSubmitting(true);

    try {
      await adminApi.createAccessRequest(admin.token, email.trim());
      setMessage("Monitoring request sent.");
      setEmail("");
      await loadRequests();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Request failed."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <header className="page-header"><div><p className="eyebrow">Permissions</p><h1>Access Requests</h1><p>Ask a VisionAid user for permission to view their assistance sessions.</p></div></header>

      <section className="panel">
        <div className="panel-header"><h2>Request access</h2><p>The user will choose whether to accept or decline your request.</p></div>
        <form onSubmit={handleSubmit} className="form-row">
          <div className="field"><label htmlFor="userEmail">User email address</label><input
            id="userEmail"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="user@example.com"
            required
          /></div>
          <button disabled={submitting}>
            {submitting ? "Sending..." : "Send Request"}
          </button>
        </form>

        {error && <p role="alert" className="notice error">{error}</p>}
        {message && <p role="status" className="notice success">{message}</p>}
      </section>

      <section className="panel">
        <div className="panel-header"><h2>Request history</h2><p>Review the current permission state for every request.</p></div>

        {loading ? (
          <div className="loading-state" role="status"><span className="spinner" aria-hidden="true" />Loading requests...</div>
        ) : requests.length === 0 ? (
          <div className="state-box">No monitoring requests yet.</div>
        ) : (
          <div className="table-wrap"><table>
            <thead>
              <tr>
                <th>User</th>
                <th>Email</th>
                <th>Status</th>
                <th>Requested</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((request) => (
                <tr key={request.requestId}>
                  <td>{request.userName}</td>
                  <td>{request.userEmail}</td>
                  <td><span className={`status-badge ${request.status.toLowerCase()}`}>{request.status}</span></td>
                  <td>
                   {formatBeirutDate(request.requestedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}
