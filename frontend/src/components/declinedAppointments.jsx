import { useState, useEffect } from "react";
import StatusMessage from "./statusMessage";
import Pagination from "./pagination";
import usePagination from "../utils/usePagination";
import useBusyRows from "../utils/useBusyRows";
import {
  readJson,
  deleteAppointmentAndPatient,
  confirmAppointmentDelete,
} from "../utils/api";
import "../styles/declined-appointments.css";

function DeclinedAppointments({ setTotal }) {
  const API_URL = import.meta.env.VITE_API_URL;
  const [declinedAppointments, setDeclinedAppointments] = useState([]);
  const [openStatusModal, setOpenStatusModal] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const { isBusy, startBusy, endBusy } = useBusyRows();
  const { page, totalPages, pageItems, setPage } =
    usePagination(declinedAppointments);

  function showStatus(message) {
    setStatusMessage(message);
    setOpenStatusModal(true);
  }

  async function GetDeclinedAppointments() {
    try {
      const response = await fetch(`${API_URL}/get_declined_appointments`, {
        method: "GET",
        credentials: "include",
      });
      const data = await readJson(response);
      if (!response.ok) {
        showStatus(data.message || "Failed to load declined appointments.");
        return;
      }
      setDeclinedAppointments(data.declined_appointment ?? []);
      setTotal(data.declined_count ?? 0);
    } catch {
      showStatus("Failed to load declined appointments.");
    }
  }

  useEffect(() => {
    // Loading server data updates component state after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    GetDeclinedAppointments();
  // Fetch the initial declined appointment list once on mount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function DeleteAppointment(appointment) {
    if (isBusy(appointment.id)) return;
    if (!confirmAppointmentDelete(appointment)) return;

    startBusy(appointment.id);

    try {
      const result = await deleteAppointmentAndPatient(appointment);

      if (result.deleted) {
        setDeclinedAppointments((prev) =>
          prev.filter((item) => item.id !== appointment.id),
        );
        setTotal((prev) => prev - 1);
      }

      showStatus(result.message);
    } catch {
      showStatus("Something went wrong. Please try again.");
    } finally {
      endBusy(appointment.id);
    }
  }

  return (
    <>
      <div className="declined-table-container">
        <table className="declined-table">
          <thead>
            <tr>
              <th>Patient</th>
              <th>Date</th>
              <th>Time</th>
              <th>Reason</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {pageItems.map((declined) => (
              <tr key={declined.id}>
                <td>{declined.patient_name}</td>
                <td>{declined.appointment_date}</td>
                <td>{declined.appointment_time}</td>
                <td>{declined.reason_for_visit}</td>
                <td>{declined.status}</td>
                <td>
                  <div>
                    <button
                      className="declined-appointment-button"
                      disabled={isBusy(declined.id)}
                      onClick={() => DeleteAppointment(declined)}
                    >
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Pagination
          page={page}
          totalPages={totalPages}
          onPageChange={setPage}
        />
      </div>
      {openStatusModal && (
        <StatusMessage
          statusMessage={statusMessage}
          closeModal={setOpenStatusModal}
        />
      )}
    </>
  );
}

export default DeclinedAppointments;
