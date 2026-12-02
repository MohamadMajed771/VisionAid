
import { NavLink, Outlet, useNavigate } from "react-router";
import { useAdminAuth } from "../hooks/useAdminAuth";

export default function DashboardLayout() {
  const { admin, logout } = useAdminAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/login", { replace: true });
  }

  const links = [
    { to: "/dashboard", label: "Dashboard", icon: "⌂" },
    { to: "/requests", label: "Access Requests", icon: "↗" },
    { to: "/users", label: "Connected Users", icon: "♙" },
  ];

  const brand = (
    <NavLink className="brand" to="/dashboard" aria-label="VisionAid dashboard">
      <span className="brand-mark" aria-hidden="true">V</span>
      <span className="brand-copy"><strong>VisionAid</strong><span>Monitoring portal</span></span>
    </NavLink>
  );

  return (
    <div className="dashboard-shell">
      <aside className="sidebar">
        {brand}
        <nav className="sidebar-nav" aria-label="Main navigation">
          {links.map((link) => <NavLink key={link.to} to={link.to}><span className="nav-icon" aria-hidden="true">{link.icon}</span>{link.label}</NavLink>)}
        </nav>
        <div className="sidebar-footer">
          <div className="admin-meta"><strong>{admin?.name}</strong><span>{admin?.email}</span></div>
          <button className="logout-button" onClick={handleLogout}>Sign out</button>
        </div>
      </aside>
      <div className="content-shell">
        <header className="mobile-header">{brand}<nav className="mobile-nav" aria-label="Mobile navigation">{links.map((link) => <NavLink key={link.to} to={link.to}>{link.label}</NavLink>)}</nav></header>
        <main className="page"><Outlet /></main>
      </div>
    </div>
  );
}
