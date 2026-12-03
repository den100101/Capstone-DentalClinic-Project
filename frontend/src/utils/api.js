// Shared calls for the admin pages. The appointment tables (All, Pending,
// Confirmed, Declined) use them so each table handles confirm, decline,
// delete and email the same way.

const API_URL = import.meta.env.VITE_API_URL;

// Parse a JSON reply. Returns {} for an empty or non-JSON body (for example an
// HTML error page), so callers can fall back to their own message.
export async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

// Search by patient name for the admin search boxes. /search_patients answers
// with one row per appointment, so a patient with three appointments came up
// three times; keep one row per patient. Never throws; returns [] on errors.
export async function searchPatientsByName(query) {
  try {
    const response = await fetch(
      `${API_URL}/search_patients?q=${encodeURIComponent(query)}`,
      { credentials: "include" },
    );
    const data = await readJson(response);

    if (!response.ok || !Array.isArray(data)) return [];

    const seen = new Set();
    return data.filter((row) => {
      if (seen.has(row.patient_id)) return false;
      seen.add(row.patient_id);
      return true;
    });
  } catch {
    return [];
  }
}

// POST one of the email routes (/send_mail, /send_declined_email,
// /send_reminder_mail) about one appointment. Never throws.
// Returns { ok, message }.
export async function sendAppointmentEmail(path, patientId, appointmentId) {
  try {
    const response = await fetch(`${API_URL}${path}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        patient_id: patientId,
        appointment_id: appointmentId,
      }),
    });
    const data = await readJson(response);

    return { ok: response.ok, message: data.message || "" };
  } catch {
    return { ok: false, message: "" };
  }
}

const REVIEW_ACTIONS = {
  confirm: {
    path: "confirm_appointment",
    emailPath: "/send_mail",
    pastTense: "confirmed",
  },
  decline: {
    path: "decline_appointments",
    emailPath: "/send_declined_email",
    pastTense: "declined",
  },
};

// Confirm or decline a pending appointment, then email the patient about that
// same appointment. Returns { updated, message }.
export async function reviewAppointment(action, appointment) {
  const { path, emailPath, pastTense } = REVIEW_ACTIONS[action];

  const response = await fetch(`${API_URL}/${path}/${appointment.id}`, {
    method: "PATCH",
    credentials: "include",
  });
  const data = await readJson(response);

  if (!response.ok) {
    return {
      updated: false,
      message: data.message || `The appointment could not be ${pastTense}.`,
    };
  }

  const email = await sendAppointmentEmail(
    emailPath,
    appointment.patient_id,
    appointment.id,
  );

  return {
    updated: true,
    message: email.ok
      ? `Appointment ${pastTense}. The patient was emailed.`
      : `Appointment ${pastTense}, but the email to the patient failed${
          email.message ? `: ${email.message}` : "."
        }`,
  };
}

// Delete an appointment, then try to remove the patient record too. The
// backend keeps patients who have other appointments, payments or dental
// records and answers 409; the appointment itself is still deleted then.
// Returns { deleted, message }.
export async function deleteAppointmentAndPatient(appointment) {
  const response = await fetch(
    `${API_URL}/delete_appointment/${appointment.id}`,
    {
      method: "DELETE",
      credentials: "include",
    },
  );
  const data = await readJson(response);

  if (!response.ok) {
    return {
      deleted: false,
      message: data.message || "The appointment could not be deleted.",
    };
  }

  const patientResponse = await fetch(
    `${API_URL}/delete_patients/${appointment.patient_id}`,
    {
      method: "DELETE",
      credentials: "include",
    },
  );

  if (patientResponse.ok) {
    return {
      deleted: true,
      message: "Appointment and patient record deleted.",
    };
  }

  if (patientResponse.status === 409) {
    return {
      deleted: true,
      message:
        "Appointment deleted. The patient record was kept because the " +
        "patient has other appointments, payments or dental records.",
    };
  }

  const patientData = await readJson(patientResponse);
  return {
    deleted: true,
    message:
      "Appointment deleted, but the patient record could not be removed" +
      (patientData.message ? `: ${patientData.message}` : "."),
  };
}

// Ask before deleting, because it cannot be undone.
export function confirmAppointmentDelete(appointment) {
  return window.confirm(
    `Delete ${appointment.patient_name}'s appointment on ` +
      `${appointment.appointment_date} at ${appointment.appointment_time}?\n\n` +
      "If the patient has no other appointments, payments or dental " +
      "records, their patient record is deleted too. This cannot be undone.",
  );
}
