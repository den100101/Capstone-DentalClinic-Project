import Footer from "./components/footer.jsx";
import TermsModal from "./components/termsmodal.jsx";
import PrivacyModal from "./components/privacymodal.jsx";
import "./styles/appointment.css";
import ModalStatus from "./components/modalStatus.jsx";
import { useState, useEffect } from "react";

const API_URL = import.meta.env.VITE_API_URL;

const DATE_PATTERN = "\\d{1,2}/\\d{1,2}/\\d{4}";

const TIME_SLOTS = [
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

// "DD/MM/YYYY" -> "YYYY-MM-DD", or "" if the date is invalid.
function toIsoDate(value) {
  const match = String(value).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return "";
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return "";
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// Today's date in the user's local time zone, as "YYYY-MM-DD".
function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, data };
}

function Appointment() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [birthdate, setBirthdate] = useState("");
  const [age, setAge] = useState("");
  const [gender, setGender] = useState("");
  const [contact, setContact] = useState("");
  const [address, setAddress] = useState("");
  const [weight, setWeight] = useState("");
  const [height, setHeight] = useState("");

  const [appointmentDate, setAppointmentDate] = useState("");
  const [appointmentTime, setAppointmentTime] = useState("");
  const [reasonForVisit, setReasonForVisit] = useState("");

  const [takenTimes, setTakenTimes] = useState([]);
  const [privacyAgreed, setPrivacyAgreed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [appointmentStatus, setAppointmentStatus] = useState("");
  const [openStatus, setOpenStatus] = useState(false);
  const [openTerms, setOpenTerms] = useState(false);
  const [openPrivacy, setOpenPrivacy] = useState(true);

  function showStatus(message) {
    setAppointmentStatus(message);
    setOpenStatus(true);
  }

  // Load the booked time slots whenever a valid appointment date is entered.
  useEffect(() => {
    const iso = toIsoDate(appointmentDate);
    if (!iso) {
      setTakenTimes([]);
      return;
    }

    let ignore = false;

    fetch(`${API_URL}/get_taken_times/${iso}`)
      .then((response) =>
        response.json().then((data) => ({ ok: response.ok, data })),
      )
      .then(({ ok, data }) => {
        if (!ignore && ok) setTakenTimes(data.taken_times ?? []);
      })
      .catch((error) => console.error("Failed to load taken times:", error));

    return () => {
      ignore = true;
    };
  }, [appointmentDate]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;

    const birthdateIso = toIsoDate(birthdate);
    const appointmentDateIso = toIsoDate(appointmentDate);

    console.log("[Appointment date debug]", {
      birthdateInput: birthdate,
      birthdateIso,
      appointmentDateInput: appointmentDate,
      appointmentDateIso,
    });

    if (!birthdateIso) {
      showStatus("Please enter a valid birthdate in DD/MM/YYYY format.");
      return;
    }
    if (!appointmentDateIso) {
      showStatus("Please enter a valid appointment date in DD/MM/YYYY format.");
      return;
    }
    if (appointmentDateIso < localToday()) {
      showStatus("Appointment date cannot be in the past.");
      return;
    }

    setSubmitting(true);

    try {
      // 1. Create (or find) the patient.
      const patient = await postJson(`${API_URL}/new_patients`, {
        name: name.trim(),
        email: email.trim(),
        birthdate: birthdateIso,
        age,
        gender,
        contact_num: contact.trim(),
        address: address.trim(),
        weight,
        height,
      });

      if (!patient.ok) {
        showStatus(patient.data.message || "Failed to register patient.");
        return;
      }

      const patientId = patient.data.patient?.id;
      if (!patientId) {
        showStatus("Patient registration succeeded, but no patient ID was returned.");
        return;
      }

      // 2. Create the appointment request.
      const appointment = await postJson(`${API_URL}/new_appointment`, {
        patient_id: patientId,
        appointment_date: appointmentDateIso,
        appointment_time: appointmentTime,
        reason_for_visit: reasonForVisit.trim(),
        status: "Pending",
      });

      if (!appointment.ok) {
        showStatus(appointment.data.message || "Failed to submit appointment.");
        return;
      }

      // 3. Both succeeded.
      showStatus(
        "Appointment request submitted successfully! The clinic will contact you to confirm your schedule.",
      );
    } catch (error) {
      console.error("Appointment registration failed:", error);
      showStatus(
        "Unable to submit your appointment. Please check your connection and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="appointment-container">
        <div className="appointment-card">
          <div className="clinic-brand">
            <div>
              <img
                src="/Images/MEDICICONRED.png"
                alt="Swiss Dental logo"
                className="swiss-brand-logo"
              />
            </div>
            <div className="clinic-brand-name">
              <h1>Swiss Dental Clinic</h1>
            </div>
          </div>

          <div className="appointment-desc">
            <div className="appointment-desc-header">
              <h1>Appointment Request Form</h1>
            </div>
            <div className="appointment-desc-p">
              <p>
                Please be informed that this is not yet a confirmed booking. Our
                Patient Support Team will contact you shortly to confirm your
                schedule and provide pre-visit instructions. Thank you for
                choosing Swiss Dental.
              </p>
            </div>
          </div>

          <div>
            <form onSubmit={handleSubmit}>
              <div className="appointment-form">
                <div className="left-form">
                  <div className="customer-info">
                    <label htmlFor="name" className="labels">Name:</label>
                    <input
                      id="name"
                      type="text"
                      name="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Enter your full name"
                      autoComplete="name"
                      required
                      className="inputs"
                    />
                  </div>

                  <div className="customer-info">
                    <label htmlFor="email" className="labels">Email Address:</label>
                    <input
                      id="email"
                      type="email"
                      name="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="email@example.com"
                      autoComplete="email"
                      required
                      className="inputs"
                    />
                  </div>

                  <div className="customer-info">
                    <label htmlFor="address" className="labels">Address:</label>
                    <input
                      id="address"
                      type="text"
                      name="address"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="4242 example street"
                      autoComplete="street-address"
                      required
                      className="inputs"
                    />
                  </div>

                  <div className="customer-info">
                    <label htmlFor="reason" className="labels">Reason for visit:</label>
                    <input
                      id="reason"
                      type="text"
                      name="reason"
                      value={reasonForVisit}
                      onChange={(e) => setReasonForVisit(e.target.value)}
                      placeholder="e.g., Routine cleaning, toothache"
                      required
                      className="inputs"
                    />
                  </div>
                </div>

                <div className="right-form">
                  <div className="grouped-inputs">
                    <div className="customer-info">
                      <label htmlFor="age" className="labels">Age:</label>
                      <input
                        id="age"
                        type="number"
                        name="age"
                        min="0"
                        max="130"
                        value={age}
                        onChange={(e) => setAge(e.target.value)}
                        placeholder="Enter your age"
                        required
                        className="inputs short"
                      />
                    </div>
                    <div className="customer-info">
                      <label htmlFor="gender" className="labels">Gender:</label>
                      <select
                        id="gender"
                        name="gender"
                        value={gender}
                        onChange={(e) => setGender(e.target.value)}
                        required
                        className="inputs short"
                      >
                        <option value="">Select Gender</option>
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                      </select>
                    </div>
                  </div>

                  <div className="grouped-inputs">
                    <div className="customer-info">
                      <label htmlFor="birthdate" className="labels">Birthdate:</label>
                      <input
                        id="birthdate"
                        type="text"
                        inputMode="numeric"
                        name="birthdate"
                        value={birthdate}
                        onChange={(e) => setBirthdate(e.target.value)}
                        placeholder="DD/MM/YYYY"
                        pattern={DATE_PATTERN}
                        title="Use DD/MM/YYYY, e.g. 25/12/1990"
                        required
                        className="inputs short"
                      />
                    </div>
                    <div className="customer-info">
                      <label htmlFor="contact-num" className="labels">Contact Number:</label>
                      <input
                        id="contact-num"
                        type="tel"
                        name="contact-num"
                        value={contact}
                        onChange={(e) => setContact(e.target.value)}
                        placeholder="+63 xxx xxx xxxx"
                        autoComplete="tel"
                        required
                        className="inputs short"
                      />
                    </div>
                  </div>

                  <div className="grouped-inputs">
                    <div className="customer-info">
                      <label htmlFor="weight" className="labels">Weight:</label>
                      <input
                        id="weight"
                        type="number"
                        name="weight"
                        min="0"
                        step="0.1"
                        value={weight}
                        onChange={(e) => setWeight(e.target.value)}
                        placeholder="Weight in kg"
                        required
                        className="inputs short"
                      />
                    </div>
                    <div className="customer-info">
                      <label htmlFor="height" className="labels">Height:</label>
                      <input
                        id="height"
                        type="number"
                        name="height"
                        min="0"
                        step="0.1"
                        value={height}
                        onChange={(e) => setHeight(e.target.value)}
                        placeholder="Height in ft e.g. 5.3"
                        required
                        className="inputs short"
                      />
                    </div>
                  </div>

                  <div className="grouped-inputs">
                    <div className="customer-info">
                      <label htmlFor="date" className="labels">Appointment Date:</label>
                      <input
                        id="date"
                        type="text"
                        inputMode="numeric"
                        name="date"
                        value={appointmentDate}
                        onChange={(e) => {
                          setAppointmentDate(e.target.value);
                          setAppointmentTime("");
                        }}
                        placeholder="DD/MM/YYYY"
                        pattern={DATE_PATTERN}
                        title="Use DD/MM/YYYY, e.g. 15/01/2027"
                        required
                        className="inputs short"
                      />
                    </div>
                    <div className="customer-info">
                      <label htmlFor="time" className="labels">Appointment Time:</label>
                      <select
                        id="time"
                        name="time"
                        value={appointmentTime}
                        onChange={(e) => setAppointmentTime(e.target.value)}
                        required
                        className="inputs short"
                      >
                        <option value="">Select a time</option>
                        {TIME_SLOTS.map((slot) => {
                          const taken = takenTimes.includes(slot.value);
                          return (
                            <option key={slot.value} value={slot.value} disabled={taken}>
                              {slot.label}
                              {taken ? " (Unavailable)" : ""}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              <div className="submit-section">
                <div className="data-regulation-container">
                  <div className="data-encrypt">
                    <div className="privacy-consent">
                      <input
                        type="checkbox"
                        id="privacy"
                        checked={privacyAgreed}
                        onChange={(e) => setPrivacyAgreed(e.target.checked)}
                        required
                      />
                      <label htmlFor="privacy">I agree to the Privacy Policy.</label>
                    </div>
                  </div>
                </div>
                <div>
                  <button type="submit" className="submit-button" disabled={submitting}>
                    {submitting ? "Submitting..." : "Submit"}
                  </button>
                </div>
              </div>

              <div className="terms-policy-container">
                <button type="button" className="terms" onClick={() => setOpenTerms(true)}>
                  Terms of Use
                </button>
                <button type="button" className="private" onClick={() => setOpenPrivacy(true)}>
                  Privacy Policy
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>

      {openStatus && (
        <ModalStatus
          appoinmentStatus={appointmentStatus}
          setAppointmentStatus={setAppointmentStatus}
          closeStatus={setOpenStatus}
        />
      )}
      <TermsModal isOpen={openTerms} onClose={() => setOpenTerms(false)} />
      <PrivacyModal
        isOpen={openPrivacy}
        onClose={() => setOpenPrivacy(false)}
        agreed={privacyAgreed}
        setAgreed={setPrivacyAgreed}
      />
      <Footer />
    </>
  );
}

export default Appointment;
