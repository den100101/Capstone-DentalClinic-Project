import { useState, useEffect, useCallback } from "react";
import StatusMessage from "./statusMessage";
import Pagination from "./pagination";
import usePagination from "../utils/usePagination";
import useBusyRows from "../utils/useBusyRows";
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
  const { isBusy, startBusy, endBusy } = useBusyRows();
  const { page, totalPages, pageItems, setPage } =
    usePagination(pendingAppointments);

  const showStatus = useCallback((message) => {
    setStatusMessage(message);
    setOpenStatusModal(true);
  }, []);

  const GetPendingAppointments = useCallback(async () => {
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
  }, [API_URL, setTotal, showStatus]);

  useEffect(() => {
    // Loading server data updates component state after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    GetPendingAppointments();
  }, [GetPendingAppointments]);

  // Confirm or decline; either way the row leaves the Pending list.
  async function ReviewAppointment(action, appointment) {
    if (isBusy(appointment.id)) return;
    startBusy(appointment.id);

    try {
      const result = await reviewAppointment(action, appointment);

      if (result.updated) {
        setPendingAppointments((prev) =>
          prev.filter((item) => item.id !== appointment.id),
        );
        setTotal((prev) => prev - 1);
      } else if (result.outdated) {
        // Already handled elsewhere: show the server's current list.
        await GetPendingAppointments();
      }

      showStatus(result.message);
    } catch {
      showStatus("Something went wrong. Please try again.");
    } finally {
      endBusy(appointment.id);
    }
  }

  async function DeleteAppointment(appointment) {
    if (isBusy(appointment.id)) return;
    if (!confirmAppointmentDelete(appointment)) return;

    startBusy(appointment.id);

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
      endBusy(appointment.id);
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
                          isBusy(pendings.id)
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
                        disabled={isBusy(pendings.id)}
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
                        disabled={isBusy(pendings.id)}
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
