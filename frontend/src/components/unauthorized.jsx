import { Link } from "react-router-dom";
import "../styles/unauthorized.css";

function Unauthorized() {
  return (
    <div className="unauthorized">
      <h1>401</h1>
      <h2>Unauthorized</h2>
      <p>You are not authorized to access this page.</p>
      <Link to="/" className="unauthorized-home-link">
        Go to the home page
      </Link>
    </div>
  );
}

export default Unauthorized;
