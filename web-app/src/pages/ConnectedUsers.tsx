
import { useEffect, useState } from "react";
import { adminApi } from "../services/admins";
import { useAdminAuth } from "../hooks/useAdminAuth";
import type { AdminUserResponse } from "../types/admin";

import { Link } from "react-router";

export default function ConnectedUsers() {
  const { admin } = useAdminAuth();

  const [users, setUsers] = useState<AdminUserResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    if (!admin) return;

    adminApi.getUsers(admin.token)
      .then((result) => {
        if (active) setUsers(result);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load users."
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [admin]);

  return (
    <div className="monitor-page">
      <header className="page-header"><div><p className="eyebrow">Monitoring</p><h1>Connected Users</h1><p>People who have accepted your request and shared monitoring access.</p></div></header>

      {loading ? <div className="loading-state" role="status"><span className="spinner" aria-hidden="true" />Loading connected users...</div> : error ? <p role="alert" className="notice error">{error}</p> : users.length === 0 ? (
        <div className="state-box">No users have granted you monitoring access yet.</div>
      ) : (
        <div className="monitor-grid">{users.map((user) => (
          <section key={user.userId} className="panel monitor-card user-card">
            <span className="user-avatar" aria-hidden="true">{user.name.trim().charAt(0).toUpperCase()}</span>
            <div className="user-details"><h2>{user.name}</h2><p>{user.email}</p></div>
           
           <Link   className="monitor-link"
            to={`/users/${user.userId}/sessions`}>
            View sessions
          </Link>
          </section>
        ))}</div>
      )}
    </div>
  );
}
