import "../styles/login.css";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

function Login({ closeModal, setIsLoggedin }) {
  const API_URL = import.meta.env.VITE_API_URL;
  const [showPassword, setShowPassword] = useState(true);
  const [user_name, setUser_name] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();

  async function handleLogin(e) {
    e.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setMessage("");

    try {
      const response = await fetch(`${API_URL}/verify_login`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          user_name,
          password,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (response.ok) {
        setIsLoggedin(true);
        closeModal(false);
        navigate("/admin");
        return;
      }

      setMessage(data.message || "Login failed. Please try again.");
    } catch {
      setMessage("Unable to reach the server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="login-background">
        <div className="login-card">
          <div className="swiss-logo-section">
            <img
              src="/Images/SwissLogo.png"
              alt="swisslogo"
              className="login-swiss-logo"
            />
          </div>
          <div className="login-header-section">
            <div className="login-header">
              <h1>Log In</h1>
            </div>
            <div className="login-header-p">
              <p>
                This login page is only for swiss dental clinic admins, if you
                want to make an appointment just proceed to appointment booking
                section.
              </p>
            </div>
          </div>

          <form onSubmit={handleLogin}>
            <div className="login-input-section">
              <div className="input-section">
                <label htmlFor="login-user" className="login-labels">
                  Username
                </label>
                <input
                  type="text"
                  id="login-user"
                  name="login-user"
                  autoComplete="username"
                  className="login-input"
                  placeholder="Enter your username"
                  value={user_name}
                  onChange={(e) => setUser_name(e.target.value)}
                />
                <img
                  src="/Images/user.png"
                  alt="user-icon"
                  className="input-icon"
                />
              </div>
              <div className="input-section">
                <label htmlFor="login-password" className="login-labels">
                  Password
                </label>
                <input
                  type={showPassword ? "password" : "text"}
                  id="login-password"
                  name="login-password"
                  autoComplete="current-password"
                  className="login-input"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <img
                  src="/Images/padlock.png"
                  alt="user-icon"
                  className="input-icon"
                />
                <img
                  src={showPassword ? "/Images/view.png" : "/Images/hide.png"}
                  onClick={() => setShowPassword(!showPassword)}
                  alt="showpassword-icon"
                  className="showpass-icon"
                />
              </div>
              <div className="login-message">
                <p>{message}</p>
              </div>
              <div className="login-buttons">
                <div>
                  <button
                    type="submit"
                    className="modal-login-button"
                    disabled={submitting}
                  >
                    {submitting ? "Logging in..." : "Login"}
                  </button>
                </div>
                <div>
                  <button
                    type="button"
                    className="close-login-button"
                    onClick={() => closeModal(false)}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

export default Login;
