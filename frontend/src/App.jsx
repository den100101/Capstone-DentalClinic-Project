import { Routes, Route, useLocation } from "react-router-dom";
import { useState, useEffect } from "react";
import Navigation from "./components/navigation";
import Home from "./home";
import About from "./about";
import Services from "./services";
import Article from "./article";
import ContactUs from "./contactus";
import Appointment from "./appointment";
import Admin from "./admin";
import Unauthorized from "./components/unauthorized";
import NotFound from "./components/notfound";

function App() {
  const API_URL = import.meta.env.VITE_API_URL;
  // null until /check_session answers, so a logged-in admin opening /admin
  // doesn't see the 401 page while the check is still running.
  const [isLoggedin, setIsLoggedin] = useState(null);
  const location = useLocation();

  async function checkSession() {
    let loggedIn = false;

    try {
      const response = await fetch(`${API_URL}/check_session`, {
        method: "GET",
        credentials: "include",
      });
      const data = await response.json();
      loggedIn = response.ok && Boolean(data.logged_in);
    } catch {
      // A network error or a non-JSON reply counts as logged out.
    }

    // Keep the result of a login or logout made while the check was running.
    setIsLoggedin((current) => current ?? loggedIn);
  }

  useEffect(() => {
    // The session result is applied after the asynchronous request completes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    checkSession();
  // Session check intentionally runs once when the application mounts.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function adminPage() {
    if (isLoggedin === null) return null;

    return isLoggedin ? (
      <Admin setIsLoggedin={setIsLoggedin} />
    ) : (
      <Unauthorized />
    );
  }

  return (
    <>
      {location.pathname !== "/admin" && (
        <Navigation isLoggedin={isLoggedin} setIsLoggedin={setIsLoggedin} />
      )}

      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/about" element={<About />} />
        <Route path="/services" element={<Services />} />
        <Route path="/article" element={<Article />} />
        <Route path="/contactus" element={<ContactUs />} />
        <Route path="/appointment" element={<Appointment />} />
        <Route path="/admin" element={adminPage()} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  );
}

export default App;
