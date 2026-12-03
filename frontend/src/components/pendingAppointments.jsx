import { useState, useEffect } from "react";
import StatusMessage from "./statusMessage";
import Pagination from "./pagination";
import usePagination from "../utils/usePagination";
import {
  readJson,
  reviewAppointment,
  deleteAppointmentAndPatient,
  confirmAppointmentDelete,
} from "../utils/api";
import "../styles/pending-appointments.css";

function PendingAppointments({ setTotal }) {
  const API_URL = import.meta.env.VITE_API_URL;
  const [statusMessage, setStatusMessage] = useState("");
  const [pendingAppointments, setPendingAppointments] = useState([]);
  const [openStatusModal, setOpenStatusModal] = useState(false);
  // The row whose action is running, so it can't be clicked twice (which
  // would email the patient twice).
  const [busyId, setBusyId] = useState(null);
  const { page, totalPages, pageItems, setPage } =
    usePagination(pendingAppointments);

  function showStatus(message) {
    setStatusMessage(message);
    setOpenStatusModal(true);
  }

  async function GetPendingAppointments() {
    try {
      const response = await fetch(`${API_URL}/get_pending_appointments`, {
        method: "GET",
        credentials: "include",
      });
      const data = await readJson(response);

      if (!response.ok) {
        showStatus(data.message || "Failed to load pending appointments.");
        return;
      }

      setPendingAppointments(data.pending_appointments ?? []);
      setTotal(data.pending_count ?? 0);
    } catch {
      showStatus("Failed to load pending appointments.");
    }
  }

  useEffect(() => {
    GetPendingAppointments();
  }, []);

  // Confirm or decline; either way the row leaves the Pending list.
  async function ReviewAppointment(action, appointment) {
    setBusyId(appointment.id);

    try {
      const result = await reviewAppointment(action, appointment);

      if (result.updated) {
        setPendingAppointments((prev) =>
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

  async function DeleteAppointment(appointment) {
    if (!confirmAppointmentDelete(appointment)) return;

    setBusyId(appointment.id);

    try {
      const result = await deleteAppointmentAndPatient(appointment);

      if (result.deleted) {
        setPendingAppointments((prev) =>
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
      <div className="pending-appointment-table-container">
        <table className="pending-appointment-table">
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
            {pageItems.map((pendings) => (
              <tr key={pendings.id}>
                <td>{pendings.patient_name}</td>
                <td>{pendings.appointment_date}</td>
                <td>{pendings.appointment_time}</td>
                <td>{pendings.reason_for_visit}</td>
                <td>{pendings.status}</td>
                <td>
                  <div className="pending-appointments-buttons-container">
                    <div>
                      <button
                        className="pending-appointment-buttons confirm"
                        disabled={
                          pendings.status !== "Pending" ||
                          busyId === pendings.id
                        }
                        onClick={() => ReviewAppointment("confirm", pendings)}
                      >
                        {pendings.status === "Confirmed"
                          ? "Confirmed"
                          : "Confirm"}
                      </button>
                    </div>
                    <div>
                      <button
                        className="pending-appointment-buttons decline"
                        disabled={busyId === pendings.id}
                        onClick={() => ReviewAppointment("decline", pendings)}
                      >
                        {pendings.status === "Declined"
                          ? "Declined"
                          : "Decline"}
                      </button>
                    </div>
                    <div>
                      <button
                        className="pending-appointment-buttons delete"
                        disabled={busyId === pendings.id}
                        onClick={() => DeleteAppointment(pendings)}
                      >
                        Delete
                      </button>
                    </div>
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

export default PendingAppointments;
