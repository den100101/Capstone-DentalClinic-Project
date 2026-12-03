import { useState, useEffect } from "react";
import "../styles/confirmedAppointments.css";
import StatusMessage from "./statusMessage";
import Pagination from "./pagination";
import usePagination from "../utils/usePagination";
import {
  readJson,
  sendAppointmentEmail,
  deleteAppointmentAndPatient,
  confirmAppointmentDelete,
} from "../utils/api";

function ConfirmedAppointments({ setTotal }) {
  const API_URL = import.meta.env.VITE_API_URL;
  const [confirmedAppointments, setConfirmedAppointments] = useState([]);
  const [statusMessage, setStatusMessage] = useState("");
  const [openStatusModal, setOpenStatusModal] = useState(false);
  // The row whose action is running, so a reminder can't be sent twice.
  const [busyId, setBusyId] = useState(null);
  const { page, totalPages, pageItems, setPage } =
    usePagination(confirmedAppointments);

  function showStatus(message) {
    setStatusMessage(message);
    setOpenStatusModal(true);
  }

  async function getConfirmedAppointments() {
    try {
      const response = await fetch(`${API_URL}/get_confirmed_appointments`, {
        method: "GET",
        credentials: "include",
      });
      const data = await readJson(response);

      if (!response.ok) {
        showStatus(data.message || "Failed to load confirmed appointments.");
        return;
      }

      setConfirmedAppointments(data.confirmed_appointments ?? []);
      setTotal(data.appointment_count ?? 0);
    } catch {
      showStatus("Failed to load confirmed appointments.");
    }
  }

  useEffect(() => {
    getConfirmedAppointments();
  }, []);

  async function SendReminderMail(appointment) {
    setBusyId(appointment.id);

    const result = await sendAppointmentEmail(
      "/send_reminder_mail",
      appointment.patient_id,
      appointment.id,
    );

    setBusyId(null);
    showStatus(
      result.ok
        ? "Reminder email sent successfully!"
        : result.message || "Reminder mail failed to send",
    );
  }

  async function DeleteAppointment(appointment) {
    if (!confirmAppointmentDelete(appointment)) return;

    setBusyId(appointment.id);

    try {
      const result = await deleteAppointmentAndPatient(appointment);

      if (result.deleted) {
        setConfirmedAppointments((prev) =>
          prev.filter((item) => item.id !== appointment.id),
        );
        setTotal((prev) => prev - 1);
      }

      showStatus(result.message);
    } catch {
      showStatus("Something went wrong. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <div className="confirmed-table-container">
        <table className="confirmed-table">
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
            {pageItems.map((appointments) => {
              return (
                <tr key={appointments.id}>
                  <td>{appointments.patient_name}</td>
                  <td>{appointments.appointment_date}</td>
                  <td>{appointments.appointment_time}</td>
                  <td>{appointments.reason_for_visit}</td>
                  <td>{appointments.status}</td>
                  <td className="confirmed-appointment-buttons-container">
                    <button
                      className="confirmed-appointment-buttons send"
                      disabled={busyId === appointments.id}
                      onClick={() => SendReminderMail(appointments)}
                    >
                      Send Reminder
                    </button>
                    <button
                      className="confirmed-appointment-buttons delete"
                      disabled={busyId === appointments.id}
                      onClick={() => DeleteAppointment(appointments)}
                    >
                      Delete Appointment
                    </button>
                  </td>
                </tr>
              );
            })}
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

export default ConfirmedAppointments;
