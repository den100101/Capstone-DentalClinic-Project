import { Link } from "react-router-dom";
import "../styles/unauthorized.css";

// Shown for any URL that doesn't match a route.
function NotFound() {
  return (
    <div className="unauthorized">
      <h1>404</h1>
      <h2>Page not found</h2>
      <p>The page you are looking for does not exist.</p>
      <Link to="/" className="unauthorized-home-link">
        Go to the home page
      </Link>
    </div>
  );
}

export default NotFound;
