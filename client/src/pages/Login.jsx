import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(email, password);
      navigate('/');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card card w-100" style={{ maxWidth: '27rem' }}>
        <div className="auth-brand">
          <div className="auth-brand__mark" aria-hidden="true" />
          <h1>ORION</h1>
          <p className="text-muted mb-0">Organizational Intelligence Platform — sign in to continue.</p>
        </div>
        <div className="card-body">
            <h2 className="h5 card-title">Log in</h2>
            {error && <div className="alert alert-danger">{error}</div>}
            <form onSubmit={handleSubmit}>
              <div className="mb-3">
                <label className="form-label" htmlFor="login-email">Email</label>
                <input
                  id="login-email"
                  type="email"
                  className="form-control"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div className="mb-3">
                <label className="form-label" htmlFor="login-password">Password</label>
                <input
                  id="login-password"
                  type="password"
                  className="form-control"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              <button className="btn btn-primary w-100" type="submit" disabled={busy}>
                {busy ? 'Signing in…' : 'Log in'}
              </button>
            </form>
            <p className="mt-3 mb-0 text-muted small">
              Demo: admin@orion.demo / priya@orion.demo — password <code>orion123</code> (after{' '}
              <code>npm run seed</code>). No account yet? <Link to="/register">Register</Link>
            </p>
          </div>
        </div>
    </div>
  );
}
