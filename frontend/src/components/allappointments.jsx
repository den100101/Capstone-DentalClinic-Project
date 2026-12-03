import "../styles/allappointments.css";
import StatusMessage from "./statusMessage";
import Pagination from "./pagination";
import usePagination from "../utils/usePagination";
import {
  readJson,
  reviewAppointment,
  deleteAppointmentAndPatient,
  confirmAppointmentDelete,
} from "../utils/api";
import { useState, useEffect } from "react";

function AllAppointments({ setAppointmentTotal, selectedPatient }) {
  const API_URL = import.meta.env.VITE_API_URL;
  const [appointments, setAppointments] = useState([]);
  const [openStatusModal, setOpenStatusModal] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  // The row whose action is running, so it can't be clicked twice (which
  // would email the patient twice).
  const [busyId, setBusyId] = useState(null);
  const { page, totalPages, pageItems, setPage } = usePagination(appointments);

  function showStatus(message) {
    setStatusMessage(message);
    setOpenStatusModal(true);
  }

  async function getAppointments(patient = "") {
    try {
      const res = await fetch(
        `${API_URL}/get_appointments?patient=${encodeURIComponent(patient)}`,
        {
          method: "GET",
          credentials: "include",
        },
      );
      const response = await readJson(res);
      if (!res.ok) {
        setStatusMessage(response.message || "Failed to load appointments.");
        return;
      }
      setAppointments(response.appointments ?? []);
      setAppointmentTotal(response.appointment_total ?? 0);
      // A new patient filter starts on the first page.
      setPage(1);
    } catch (error) {
      setStatusMessage(error.message);
    }
  }

  useEffect(() => {
    getAppointments(selectedPatient);
  }, [selectedPatient]);

  // Confirm or decline; the row stays in the list with its new status.
  async function ReviewAppointment(action, appointment) {
    setBusyId(appointment.id);

    try {
      const result = await reviewAppointment(action, appointment);

      if (result.updated) {
        const newStatus = action === "confirm" ? "Confirmed" : "Declined";
        setAppointments((prev) =>
          prev.map((item) =>
            item.id === appointment.id ? { ...item, status: newStatus } : item,
          ),
        );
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
        setAppointments((prev) =>
          prev.filter((item) => item.id !== appointment.id),
        );
        setAppointmentTotal((prev) => prev - 1);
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
      <div className="all-appointment-table-container">
        <table className="all-appointment-table">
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
            {pageItems.map((appointment) => (
              <tr key={appointment.id}>
                <td>{appointment.patient_name}</td>
                <td>{appointment.appointment_date}</td>
                <td>{appointment.appointment_time}</td>
                <td>{appointment.reason_for_visit}</td>
                <td>{appointment.status}</td>
                <td className="all-appointment-buttons-container">
                  <div>
                    <button
                      className="all-appointment-buttons confirm"
                      disabled={
                        appointment.status !== "Pending" ||
                        busyId === appointment.id
                      }
                      onClick={() => ReviewAppointment("confirm", appointment)}
                    >
                      {appointment.status === "Confirmed"
                        ? "Confirmed"
                        : "Confirm"}
                    </button>
                  </div>
                  <div>
                    <button
                      className="all-appointment-buttons decline"
                      disabled={
                        appointment.status !== "Pending" ||
                        busyId === appointment.id
                      }
                      onClick={() => ReviewAppointment("decline", appointment)}
                    >
                      {appointment.status === "Declined"
                        ? "Declined"
                        : "Decline"}
                    </button>
                  </div>
                  <div>
                    <button
                      className="all-appointment-buttons decline"
                      disabled={busyId === appointment.id}
                      onClick={() => DeleteAppointment(appointment)}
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

export default AllAppointments;
