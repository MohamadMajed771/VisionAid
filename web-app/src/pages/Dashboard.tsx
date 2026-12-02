
import { Link } from "react-router";
import { useAdminAuth } from "../hooks/useAdminAuth";

export default function Dashboard() {
  const { admin } = useAdminAuth();

  return (
    <div>
      <header className="page-header"><div><p className="eyebrow">Overview</p><h1>Welcome, {admin?.name}</h1><p>Manage permission requests and support the users connected to your account.</p></div></header>

      <div className="cards">
        <section className="panel dashboard-card">
          <span className="card-icon" aria-hidden="true">↗</span><h2>Access Requests</h2>
          <p>Request monitoring permission using a user's email.</p>
          <Link className="text-link" to="/requests">Manage requests →</Link>
        </section>

        <section className="panel dashboard-card">
          <span className="card-icon" aria-hidden="true">♙</span><h2>Connected Users</h2>
          <p>View accepted users and their sessions.</p>
          <Link className="text-link" to="/users">View users →</Link>
        </section>
      </div>
    </div>
  );
}
