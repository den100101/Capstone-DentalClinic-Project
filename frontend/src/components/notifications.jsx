import { useEffect, useState } from "react";
import "../styles/notifications.css";
import { readJson } from "../utils/api";
import { parseServerTimestamp } from "../utils/dates";

// Title and admin tab for each notification_type the backend creates.
const NOTIFICATION_TYPES = {
  appointment: { title: "New Appointment Request", tab: "Appointments" },
  payment: { title: "Payment Received", tab: "Patients" },
};
const OTHER_TYPE = { title: "Notification", tab: "Appointments" };

function notificationType(notification) {
  return NOTIFICATION_TYPES[notification.notification_type] ?? OTHER_TYPE;
}

function formatTimestamp(value) {
  const date = parseServerTimestamp(value);
  return date ? date.toLocaleString() : "";
}

function Notifications({ API_URL, setActiveComponent }) {
  // The newest notifications (the backend sends at most 50).
  const [notifications, setNotifications] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);

  async function fetchNotifications() {
    try {
      const response = await fetch(`${API_URL}/get_notifications`, {
        credentials: "include",
      });
      const data = await readJson(response);

      // On an error (for example a rate limit), keep showing the last list.
      if (response.ok) {
        const items = data.notifications ?? [];
        setNotifications(items);
        setTotalCount(data.total_count ?? items.length);
        setUnreadCount(data.unread_count ?? 0);
      }
    } catch (error) {
      console.error("Error fetching notifications:", error);
    }
  }

  useEffect(() => {
    // The polling callback fetches notifications and updates state on response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchNotifications();

    const interval = setInterval(() => {
      fetchNotifications();
    }, 30000);

    return () => clearInterval(interval);
  // The polling timer owns this initial fetch and its recurring refreshes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleNotificationClick(notification) {
    try {
      if (!notification.is_read) {
        const response = await fetch(
          `${API_URL}/read_notification/${notification.id}`,
          {
            method: "PATCH",
            credentials: "include",
          },
        );

        if (response.ok) {
          setNotifications((prev) =>
            prev.map((item) =>
              item.id === notification.id ? { ...item, is_read: true } : item,
            ),
          );

          setUnreadCount((prev) => Math.max(prev - 1, 0));
        }
      }
    } catch (error) {
      console.error("Error marking notification as read:", error);
    }

    setActiveComponent(notificationType(notification).tab);
    setShowNotifications(false);
  }

  async function handleDeleteNotification(e, notification) {
    e.stopPropagation();

    try {
      const response = await fetch(
        `${API_URL}/delete_notification/${notification.id}`,
        {
          method: "DELETE",
          credentials: "include",
        },
      );

      if (response.ok) {
        setNotifications((prev) =>
          prev.filter((item) => item.id !== notification.id),
        );
        setTotalCount((prev) => Math.max(prev - 1, 0));

        if (!notification.is_read) {
          setUnreadCount((prev) => Math.max(prev - 1, 0));
        }
      }
    } catch (error) {
      console.error("Error deleting notification:", error);
    }
  }

  async function handleDeleteAll() {
    const confirmed = window.confirm(
      `Delete all ${totalCount} notifications? This cannot be undone.`,
    );
    if (!confirmed) return;

    try {
      const response = await fetch(`${API_URL}/delete_all_notifications`, {
        method: "DELETE",
        credentials: "include",
      });

      if (response.ok) {
        setNotifications([]);
        setTotalCount(0);
        setUnreadCount(0);
      }
    } catch (error) {
      console.error("Error deleting all notifications:", error);
    }
  }

  async function handleReadAll() {
    try {
      const response = await fetch(`${API_URL}/read_all_notifications`, {
        method: "PATCH",
        credentials: "include",
      });

      if (response.ok) {
        setNotifications((prev) =>
          prev.map((notification) => ({
            ...notification,
            is_read: true,
          })),
        );

        setUnreadCount(0);
      }
    } catch (error) {
      console.error("Error marking notifications as read:", error);
    }
  }

  return (
    <div className="notification-container">
      <button
        className="notification-button"
        onClick={() => setShowNotifications(!showNotifications)}
      >
        <img
          src="/Images/notify.png"
          alt="notification-icon"
          className="notify-icon"
        />

        {unreadCount > 0 && (
          <span className="notification-badge">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {showNotifications && (
        <div className="notification-dropdown">
          <div className="notification-header">
            <h2>Notifications</h2>

            <span>{totalCount} total</span>
          </div>

          {notifications.length > 0 && (
            <div className="notification-actions">
              {unreadCount > 0 && (
                <button onClick={handleReadAll}>Mark all as read</button>
              )}

              <button onClick={handleDeleteAll}>Delete all</button>
            </div>
          )}

          <div className="notification-list">
            {notifications.length === 0 ? (
              <div className="no-notifications">
                <p>No notifications</p>
              </div>
            ) : (
              notifications.map((notification) => (
                <div
                  key={notification.id}
                  className={
                    notification.is_read
                      ? "notification-item read"
                      : "notification-item"
                  }
                  onClick={() => handleNotificationClick(notification)}
                >
                  {!notification.is_read && (
                    <div className="notification-dot"></div>
                  )}

                  <div className="notification-content">
                    <h3>{notificationType(notification).title}</h3>

                    <p>{notification.message}</p>

                    <span>{formatTimestamp(notification.created_at)}</span>
                  </div>

                  <button
                    className="notification-delete"
                    onClick={(e) => handleDeleteNotification(e, notification)}
                  >
                    Delete
                  </button>
                </div>
              ))
            )}
          </div>

          {notifications.length > 0 && (
            <div className="notification-footer">
              <button
                onClick={() => {
                  setActiveComponent("Appointments");
                  setShowNotifications(false);
                }}
              >
                View All Appointments
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default Notifications;
