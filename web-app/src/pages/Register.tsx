
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useAdminAuth } from "../hooks/useAdminAuth";

export default function Register() {
  const { register } = useAdminAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);

    try {
      await register({ name, email, password });
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Registration failed."
      );
    } finally {
      setLoading(false);
    }
  }

  return <main className="auth-page">
    <section className="auth-intro" aria-label="About VisionAid">
      <div className="brand"><span className="brand-mark" aria-hidden="true">V</span><span className="brand-copy"><strong>VisionAid</strong><span>Monitoring portal</span></span></div>
      <h1>Join a safer support network.</h1>
      <p>Create a monitor account, then request permission from the people you support. Access remains controlled by each user.</p>
      <div className="auth-feature"><span aria-hidden="true">✓</span>Permission-based monitoring access</div>
      <div className="auth-feature"><span aria-hidden="true">✓</span>Secure session and image review</div>
    </section>
    <section className="auth-form-side"><div className="auth-card">
      <p className="eyebrow">Monitor registration</p><h2>Create your account</h2><p>Enter your details to get started.</p>
      <form onSubmit={handleSubmit}>
        <div><label htmlFor="name">Full name</label><input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={150} /></div>
        <div><label htmlFor="email">Email address</label><input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required /></div>
        <div><label htmlFor="password">Password</label><input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} maxLength={128} autoComplete="new-password" required /><p className="field-hint">Use at least 8 characters.</p></div>
        <div><label htmlFor="confirmPassword">Confirm password</label><input id="confirmPassword" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" required /></div>
        {error && <p role="alert" className="notice error">{error}</p>}
        <button type="submit" disabled={loading}>{loading ? "Creating account..." : "Create account"}</button>
      </form>
      <p className="auth-switch">Already registered? <Link to="/login">Sign in</Link></p>
    </div></section>
  </main>;
}
