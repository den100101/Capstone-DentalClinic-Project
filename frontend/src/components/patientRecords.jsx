import "../styles/patientsRecords.css";
import { useState, useEffect } from "react";
import TeethChart from "./teethchart";
import PatientAppointmentHistory from "./PatientAppointmentHistory";
import PatientBudget from "./PatientBudget";
import PatientSignature from "./PatientSignature";
import { parseServerTimestamp } from "../utils/dates";
import "../styles/balanceappointment.css";
import StatusMessage from "./statusMessage";

function PatientRecord({ patient, onPatientUpdated }) {
  const API_URL = import.meta.env.VITE_API_URL;

  const [selectedNav, setSelectedNav] = useState("Medical");
  const [toothRecords, setToothRecords] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [appointmentBalance, setAppointmentBalance] = useState(null);
  const [showSignature, setShowSignature] = useState(false);
  const [savingSignature, setSavingSignature] = useState(false);
  const [alertMessage, setAlertMessage] = useState("");

  function showAlert(message) {
    setAlertMessage(message);
  }

  // Physical waiver
  const [waiverSigned, setWaiverSigned] = useState(
    Boolean(patient?.waiver_signed),
  );
  const [updatingWaiver, setUpdatingWaiver] = useState(false);

  const [budget, setBudget] = useState({
    balance: 0,
    total_paid: 0,
    remaining: 0,
    payments: [],
    required_payment_before_signing: 0,
    signing_payment_satisfied: false,
  });

  const [nextDate, setNextDate] = useState("");
  const [nextReason, setNextReason] = useState("");
  const [nextTime, setNextTime] = useState("");
  const [nextBalance, setNextBalance] = useState("");
  const [mainBalance, setMainBalance] = useState("");
  const [requiredPayment, setRequiredPayment] = useState("");
  const [updatingRequiredPayment, setUpdatingRequiredPayment] = useState(false);

  const [loadingBalance, setLoadingBalance] = useState(false);
  const [loadingBudget, setLoadingBudget] = useState(false);
  const [updating, setUpdating] = useState(false);

  const timeSlots = [
    { value: "09:00", label: "09:00 AM" },
    { value: "10:00", label: "10:00 AM" },
    { value: "11:00", label: "11:00 AM" },
    { value: "12:00", label: "12:00 PM" },
    { value: "13:00", label: "01:00 PM" },
    { value: "14:00", label: "02:00 PM" },
    { value: "15:00", label: "03:00 PM" },
    { value: "16:00", label: "04:00 PM" },
    { value: "17:00", label: "05:00 PM" },
    { value: "18:00", label: "06:00 PM" },
    { value: "19:00", label: "07:00 PM" },
  ];

  // Sync waiver status when the selected patient changes.
  useEffect(() => {
    // Keep the local checkbox in sync when the selected patient changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWaiverSigned(Boolean(patient?.waiver_signed));
  }, [patient?.id, patient?.waiver_signed]);

  async function getToothRecords() {
    if (!patient?.id) return;

    try {
      const response = await fetch(
        `${API_URL}/get_tooth_record/${patient.id}`,
        {
          credentials: "include",
        },
      );

      const data = await response.json();

      if (response.ok) {
        setToothRecords(data.tooth_records || []);
      }
    } catch (error) {
      console.error("Failed to fetch tooth records:", error);
    }
  }

  async function getAppointments() {
    if (!patient?.id) return;

    try {
      const response = await fetch(
        `${API_URL}/get_appointments?patient_id=${patient.id}`,
        {
          credentials: "include",
        },
      );

      const data = await response.json();

      if (response.ok) {
        setAppointments(data.appointments || []);
      } else {
        setAppointments([]);
      }
    } catch (error) {
      console.error("Failed to fetch appointments:", error);
      setAppointments([]);
    }
  }

  async function getAppointmentBalance() {
    if (!patient?.id) return;

    setLoadingBalance(true);

    try {
      const response = await fetch(
        `${API_URL}/get_appointment_balance/${patient.id}`,
        {
          credentials: "include",
        },
      );

      const data = await response.json();

      if (response.ok) {
        setAppointmentBalance(data);
        setMainBalance(data.balance ?? "");
        setNextBalance(data.next_balance ?? "");
        setNextDate(data.next_appointment_date ?? "");
        setRequiredPayment(data.required_payment_before_signing ?? "");

        if (data.next_appointment_time) {
          const savedTime = String(data.next_appointment_time).slice(0, 5);

          const matchingTime = timeSlots.find(
            (time) =>
              time.value === savedTime ||
              time.label === data.next_appointment_time,
          );

          setNextTime(matchingTime ? matchingTime.value : "");
        } else {
          setNextTime("");
        }
      } else if (response.status === 404) {
        setAppointmentBalance(null);
        setMainBalance("");
        setNextBalance("");
        setNextDate("");
        setNextTime("");
        setRequiredPayment("");
      }
    } catch (error) {
      console.error("Failed to fetch appointment balance:", error);
    } finally {
      setLoadingBalance(false);
    }
  }

  async function getPatientBudget() {
    if (!patient?.id) return;

    setLoadingBudget(true);

    try {
      const response = await fetch(
        `${API_URL}/get_patient_budget/${patient.id}`,
        {
          credentials: "include",
        },
      );

      const data = await response.json();

      if (response.ok) {
        setBudget({
          balance: Number(data.balance ?? 0),
          total_paid: Number(data.total_paid ?? 0),
          remaining: Number(data.remaining ?? 0),
          payments: data.payments || [],
          required_payment_before_signing: Number(
            data.required_payment_before_signing ?? 0,
          ),
          signing_payment_satisfied: data.signing_payment_satisfied ?? false,
        });

        // Keep the main balance synchronized with the backend.
        setMainBalance(String(data.balance ?? 0));

        setAppointmentBalance((previous) =>
          previous
            ? {
                ...previous,
                balance: Number(data.balance ?? previous.balance ?? 0),
                required_payment_before_signing: Number(
                  data.required_payment_before_signing ??
                    previous.required_payment_before_signing ??
                    0,
                ),
              }
            : previous,
        );

        setRequiredPayment(data.required_payment_before_signing ?? "");
      }
    } catch (error) {
      console.error("Failed to fetch patient budget:", error);
    } finally {
      setLoadingBudget(false);
    }
  }

  useEffect(() => {
    if (!patient?.id) return;

    // These requests populate the selected patient's record after responses arrive.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    getToothRecords();
    getAppointments();
    getAppointmentBalance();
    getPatientBudget();
  // Reload patient record data only when the selected patient changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient?.id]);

  // Update physical waiver status.
  async function updateWaiverStatus(checked) {
    if (!patient?.id || updatingWaiver) return;

    const previousStatus = waiverSigned;

    setWaiverSigned(checked);
    setUpdatingWaiver(true);

    try {
      const response = await fetch(
        `${API_URL}/update_patient_waiver/${patient.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({
            waiver_signed: checked,
          }),
        },
      );

      const data = await response.json();

      if (response.ok) {
        const savedStatus =
          data.waiver_signed !== undefined
            ? Boolean(data.waiver_signed)
            : checked;

        setWaiverSigned(savedStatus);
        onPatientUpdated?.(savedStatus);
      } else {
        setWaiverSigned(previousStatus);
        showAlert(data.message || "Failed to update waiver status.");
      }
    } catch (error) {
      console.error("Failed to update waiver:", error);
      setWaiverSigned(previousStatus);
      showAlert("Something went wrong while updating the waiver.");
    } finally {
      setUpdatingWaiver(false);
    }
  }

  async function updateMainBalance() {
    if (!patient?.id) return;

    if (mainBalance === "" || !Number.isFinite(Number(mainBalance))) {
      showAlert("Please enter a valid main balance.");
      return;
    }

    if (Number(mainBalance) < 0) {
      showAlert("The main balance cannot be negative.");
      return;
    }

    setUpdating(true);

    try {
      const response = await fetch(
        `${API_URL}/update_main_balance/${patient.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({
            balance: Number(mainBalance),
          }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        showAlert(data.message || "Failed to update balance.");
        return;
      }

      setAppointmentBalance(data.appointment_balance);
      setMainBalance(String(data.appointment_balance.balance ?? 0));

      await getPatientBudget();

      showAlert("Main balance updated successfully.");
    } catch (error) {
      console.error("Failed to update main balance:", error);
      showAlert("Something went wrong.");
    } finally {
      setUpdating(false);
    }
  }

  async function updateRequiredPayment() {
    if (!patient?.id || updatingRequiredPayment) return;

    const amount = Number(requiredPayment);

    if (requiredPayment === "" || !Number.isFinite(amount) || amount < 0) {
      showAlert("Please enter a valid required payment amount.");
      return;
    }

    setUpdatingRequiredPayment(true);

    try {
      const response = await fetch(
        `${API_URL}/update_required_payment_before_signing/${patient.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({
            required_payment_before_signing: amount,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        showAlert(data.message || "Failed to update required payment.");
        return;
      }

      // Update only the signing requirement.
      // Do not overwrite the next appointment's separate balance.
      setRequiredPayment(amount);

      setAppointmentBalance((previous) =>
        previous
          ? {
              ...previous,
              required_payment_before_signing: amount,
            }
          : previous,
      );

      await Promise.all([getAppointmentBalance(), getPatientBudget()]);

      showAlert("Required payment updated successfully.");
    } catch (error) {
      console.error("Failed to update required payment:", error);
      showAlert("Unable to update required payment.");
    } finally {
      setUpdatingRequiredPayment(false);
    }
  }

  async function updateNextAppointment() {
    if (!patient?.id) return;

    if (!nextDate) {
      showAlert("Please select an appointment date.");
      return;
    }

    if (!nextTime) {
      showAlert("Please select an appointment time.");
      return;
    }

    // The form has no next-balance field, so send the saved value, or 0 for
    // a patient without one yet. Requiring a value here blocked setting the
    // first next appointment for every new patient.
    const nextBalanceAmount = nextBalance === "" ? 0 : Number(nextBalance);

    if (!Number.isFinite(nextBalanceAmount) || nextBalanceAmount < 0) {
      showAlert("The saved next appointment balance is not valid.");
      return;
    }

    setUpdating(true);

    try {
      const response = await fetch(
        `${API_URL}/update_next_appointment/${patient.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({
            next_appointment_date: nextDate,
            next_appointment_time: nextTime,
            next_balance: nextBalanceAmount,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        showAlert(data.message || "Failed to update next appointment.");
        return;
      }

      setAppointmentBalance(data.appointment_balance);
      setNextDate(data.appointment_balance.next_appointment_date ?? "");
      setNextBalance(data.appointment_balance.next_balance ?? "");

      await getPatientBudget();

      showAlert("Next appointment updated successfully.");
    } catch (error) {
      console.error("Failed to update next appointment:", error);
      showAlert("Something went wrong.");
    } finally {
      setUpdating(false);
    }
  }

  function cancelNextAppointment() {
    if (!appointmentBalance) {
      setNextDate("");
      setNextTime("");
      setNextBalance("");
      return;
    }

    setNextDate(appointmentBalance.next_appointment_date ?? "");

    if (appointmentBalance.next_appointment_time) {
      const savedTime = String(appointmentBalance.next_appointment_time).slice(
        0,
        5,
      );

      const matchingTime = timeSlots.find(
        (time) =>
          time.value === savedTime ||
          time.label === appointmentBalance.next_appointment_time,
      );

      setNextTime(matchingTime ? matchingTime.value : "");
    } else {
      setNextTime("");
    }

    setNextBalance(appointmentBalance.next_balance ?? "");
  }

  function formatAppointmentDate(date) {
    if (!date) return "No appointment";

    const appointmentDate = new Date(`${date}T00:00:00`);

    if (Number.isNaN(appointmentDate.getTime())) {
      return "No appointment";
    }

    return appointmentDate.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }

  function formatCurrency(amount) {
    return `₱${Number(amount || 0).toLocaleString("en-PH", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }

  function formatPaymentDate(date) {
    // payment_date is UTC without a zone; new Date() would read it as local.
    const parsedDate = parseServerTimestamp(date);

    if (!parsedDate) return "—";

    return parsedDate.toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  }

  // appointment_time comes back as "hh:mm AM/PM", so convert it to 24-hour
  // time first; otherwise "02:00 PM" sorts before "10:00 AM".
  function getAppointmentSortKey(appointment) {
    const [, hours = "0", minutes = "00", period = ""] =
      /(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(
        String(appointment.appointment_time || ""),
      ) || [];

    let hour = Number(hours);

    if (period) {
      hour = (hour % 12) + (period.toUpperCase() === "PM" ? 12 : 0);
    }

    return `${appointment.appointment_date || ""} ${String(hour).padStart(
      2,
      "0",
    )}:${minutes}`;
  }

  // The visit being signed: the earliest appointment the clinic confirmed.
  const appointmentToSign =
    appointments
      .filter(
        (appointment) =>
          String(appointment.status).toLowerCase() === "confirmed",
      )
      .sort((a, b) =>
        getAppointmentSortKey(a).localeCompare(getAppointmentSortKey(b)),
      )[0] || null;

  // The payment the admin set for this visit. It is recorded when the
  // patient signs.
  const amountDue = Number(budget.required_payment_before_signing || 0);

  function openSignature() {
    if (!appointmentToSign) {
      showAlert(
        "There is no confirmed appointment to sign. Confirm the patient's appointment in Pending Appointments first.",
      );
      return;
    }

    if (amountDue <= 0) {
      showAlert(
        "Set the payment for this visit in Required Payment Before Signing first.",
      );
      return;
    }

    setShowSignature(true);
  }

  async function handleSaveSignature(signature) {
    if (!patient?.id || !appointmentToSign || savingSignature) return;

    if (!signature) {
      showAlert("Please provide the patient's signature.");
      return;
    }

    setSavingSignature(true);

    try {
      const response = await fetch(
        `${API_URL}/sign_and_complete_appointment/${patient.id}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({
            signature,
            appointment_id: appointmentToSign.id,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        showAlert(
          data.message ||
            "Failed to save the signature and record the payment.",
        );
        return;
      }

      setShowSignature(false);

      await Promise.all([
        getAppointments(),
        getAppointmentBalance(),
        getPatientBudget(),
      ]);

      showAlert(
        `Signature saved and ${formatCurrency(
          data.amount_paid,
        )} recorded. The appointment is now completed.`,
      );
    } catch (error) {
      console.error("Failed to sign and complete appointment:", error);

      showAlert(
        "Unable to confirm the result. Refresh the patient record and check the payment history before trying again.",
      );
    } finally {
      setSavingSignature(false);
    }
  }

  return (
    <>
      {alertMessage && (
        <StatusMessage
          statusMessage={alertMessage}
          closeModal={() => setAlertMessage("")}
        />
      )}
      {/* PATIENT RECORD */}
      <div className="patient-record-container">
        {/* PATIENT HEADER */}
        <div className="patient-record-header">
          <h1>{patient.name}</h1>

          <div className="patient-details">
            <span>{patient.email}</span>
            <span>•</span>
            <span>{patient.contact_num}</span>
          </div>
        </div>

        {/* STATUS CARDS */}
        {selectedNav === "Medical" && (
          <div className="patient-status-cards-container">
            {/* NEXT APPOINTMENT CARD */}
            <div className="patient-status-cards next-appointment">
              <div className="status-cards-content">
                <div className="primary-card-header">Next Appointment</div>

                <div className="card-highlight">
                  {loadingBalance
                    ? "Loading..."
                    : formatAppointmentDate(
                        appointmentBalance?.next_appointment_date,
                      )}
                </div>

                <div className="card-support-detail">
                  {appointmentBalance?.next_appointment_time || "No time set"}
                </div>
              </div>

              <div className="patient-status-icon-container next-appointment">
                <img
                  src="/Images/schedule-blue.png"
                  alt="Schedule"
                  className="patient-record-icons"
                />
              </div>
            </div>

            {/* BALANCE CARD */}
            <div className="patient-status-cards balance">
              <div className="status-cards-content">
                <div className="primary-card-header">Balance Due</div>

                <div className="card-highlight">
                  {loadingBalance
                    ? "Loading..."
                    : formatCurrency(appointmentBalance?.balance ?? 0)}
                </div>

                <div className="card-support-detail">
                  Next payment: {formatCurrency(amountDue)}
                </div>
              </div>

              <div className="patient-status-icon-container balance">
                <img
                  src="/Images/warning-danger.png"
                  alt="Balance warning"
                  className="patient-record-icons"
                />
              </div>
            </div>

            {/* DENTAL STATUS CARD */}
            <div className="patient-status-cards dental-status">
              <div className="status-cards-content">
                <div className="primary-card-header">Dental Status</div>
                <div className="card-highlight">Good</div>
                <div className="card-support-detail">No urgent treatments</div>
              </div>

              <div className="patient-status-icon-container">
                <img
                  src="/Images/dental-filling.png"
                  alt="Dental status"
                  className="patient-record-icons"
                />
              </div>
            </div>
          </div>
        )}

        {/* NAVIGATION */}
        <div className="patient-records-nav-container">
          <div
            className={
              selectedNav === "Medical"
                ? "patient-record-nav active"
                : "patient-record-nav"
            }
            onClick={() => setSelectedNav("Medical")}
          >
            <h1>Medical History</h1>
          </div>

          <div
            className={
              selectedNav === "History"
                ? "patient-record-nav active"
                : "patient-record-nav"
            }
            onClick={() => setSelectedNav("History")}
          >
            <h1>Appointment History</h1>
          </div>

          <div
            className={
              selectedNav === "Balances"
                ? "patient-record-nav active"
                : "patient-record-nav"
            }
            onClick={() => setSelectedNav("Balances")}
          >
            <h1>Balances</h1>
          </div>
        </div>

        {/* MEDICAL HISTORY */}
        {selectedNav === "Medical" && (
          <div className="patient-medical-records-container">
            {/* PHYSICAL WAIVER */}
            <div className="patient-waiver-status">
              <div className="patient-waiver-info">
                <h2>Physical Waiver</h2>
                <p>
                  Confirm whether the patient has signed the physical waiver at
                  the clinic.
                </p>
              </div>

              <label className="patient-waiver-checkbox">
                <input
                  type="checkbox"
                  checked={waiverSigned}
                  disabled={updatingWaiver}
                  onChange={(event) => updateWaiverStatus(event.target.checked)}
                />

                <span>
                  {updatingWaiver
                    ? "Updating..."
                    : waiverSigned
                      ? "Waiver Signed"
                      : "Waiver Not Signed"}
                </span>
              </label>
            </div>

            <TeethChart
              selectedPatient={patient}
              toothRecords={toothRecords}
              refreshRecords={getToothRecords}
            />

            <div className="tooth-records-table-container">
              <h2>Dental Records</h2>

              <table className="tooth-records-table">
                <thead>
                  <tr>
                    <th>Tooth</th>
                    <th>Condition</th>
                    <th>Treatment</th>
                    <th>Notes</th>
                  </tr>
                </thead>

                <tbody>
                  {toothRecords.length > 0 ? (
                    toothRecords.map((record) => (
                      <tr key={record.id}>
                        <td>{record.tooth_number}</td>
                        <td>{record.condition}</td>
                        <td>{record.treatment}</td>
                        <td>{record.notes}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="4">No dental records found.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* APPOINTMENT HISTORY */}
      {selectedNav === "History" && (
        <PatientAppointmentHistory
          patient={patient}
          appointments={appointments}
          appointmentBalance={appointmentBalance}
          timeSlots={timeSlots}
          updateNextAppointment={updateNextAppointment}
          cancelNextAppointment={cancelNextAppointment}
          updating={updating}
          nextDate={nextDate}
          setNextDate={setNextDate}
          nextTime={nextTime}
          setNextTime={setNextTime}
          nextReason={nextReason}
          setNextReason={setNextReason}
        />
      )}

      {/* BALANCES */}
      {selectedNav === "Balances" && (
        <div className="patient-balances-container">
          {/* LEFT - BUDGET */}
          <div className="patient-balances-left">
            <PatientBudget
              patient={patient}
              API_URL={API_URL}
              budget={budget}
              mainBalance={mainBalance}
              setMainBalance={setMainBalance}
              updating={updating}
              updateMainBalance={updateMainBalance}
              loading={loadingBudget}
              requiredPayment={requiredPayment}
              setRequiredPayment={setRequiredPayment}
              updatingRequiredPayment={updatingRequiredPayment}
              updateRequiredPayment={updateRequiredPayment}
              patientId={patient.id}
            />
          </div>

          {/* CENTER - PAYMENT HISTORY */}
          <div className="patient-balances-center">
            <h2>Payment History</h2>

            {loadingBudget ? (
              <p className="patient-no-payments">Loading payment history...</p>
            ) : budget.payments.length > 0 ? (
              <div className="patient-payment-history-table-wrapper">
                <table className="patient-payment-history-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>

                  <tbody>
                    {budget.payments.map((payment) => (
                      <tr key={payment.id}>
                        <td>{formatPaymentDate(payment.payment_date)}</td>
                        <td>{formatCurrency(payment.amount)}</td>
                        <td>
                          <span className="patient-payment-paid">Paid</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="patient-no-payments">No payment history found.</p>
            )}
          </div>

          {/* RIGHT - NEXT APPOINTMENT PAYMENT */}
          <div className="patient-balances-right">
            <div className="modifier-container">
              <h2>Next Appointment Payment</h2>

              <div className="payment-summary">
                <div>
                  <div>
                    <span>Amount Due</span>
                    <strong>{formatCurrency(amountDue)}</strong>
                  </div>
                </div>

                <div>
                  <span>Payment Status</span>
                  <strong>
                    {appointmentBalance?.isPaid === "paid" ? "Paid" : "Unpaid"}
                  </strong>
                </div>
              </div>

              <div className="modifier-actions">
                <button
                  type="button"
                  onClick={openSignature}
                  disabled={
                    updating ||
                    savingSignature ||
                    loadingBalance ||
                    loadingBudget
                  }
                >
                  {savingSignature ? "Saving..." : "Sign & Record Payment"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SIGNATURE MODAL */}
      {showSignature && (
        <PatientSignature
          note={
            appointmentToSign
              ? `Signing records a payment of ${formatCurrency(
                  amountDue,
                )} and completes the appointment on ${formatAppointmentDate(
                  appointmentToSign.appointment_date,
                )} at ${appointmentToSign.appointment_time}.`
              : ""
          }
          onSave={handleSaveSignature}
          onCancel={() => setShowSignature(false)}
        />
      )}
    </>
  );
}

export default PatientRecord;
