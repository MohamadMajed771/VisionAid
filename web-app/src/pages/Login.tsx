
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useAdminAuth } from "../hooks/useAdminAuth";

export default function Login() {
  const { login } = useAdminAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      await login({ email, password });
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Login failed."
      );
    } finally {
      setLoading(false);
    }
  }

  return <main className="auth-page">
    <section className="auth-intro" aria-label="About VisionAid">
      <div className="brand"><span className="brand-mark" aria-hidden="true">V</span><span className="brand-copy"><strong>VisionAid</strong><span>Monitoring portal</span></span></div>
      <h1>Assist with confidence, wherever you are.</h1>
      <p>A secure workspace for authorized monitors to review sessions, inspect analyzed frames, and provide live support.</p>
      <div className="auth-feature"><span aria-hidden="true">✓</span>Protected access to user monitoring data</div>
      <div className="auth-feature"><span aria-hidden="true">✓</span>Clear session history and live connection tools</div>
    </section>
    <section className="auth-form-side">
      <div className="auth-card">
        <p className="eyebrow">Monitor portal</p><h2>Welcome back</h2><p>Sign in to continue to your dashboard.</p>
        <form onSubmit={handleSubmit}>
          <div><label htmlFor="email">Email address</label><input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="monitor@example.com" required /></div>
          <div><label htmlFor="password">Password</label><input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></div>
          {error && <p role="alert" className="notice error">{error}</p>}
          <button type="submit" disabled={loading}>{loading ? "Signing in..." : "Sign in"}</button>
        </form>
        <p className="auth-switch">New to VisionAid? <Link to="/register">Create an account</Link></p>
      </div>
    </section>
  </main>;
}
