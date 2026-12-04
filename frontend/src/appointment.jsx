import Footer from "./components/footer.jsx";
import TermsModal from "./components/termsmodal.jsx";
import PrivacyModal from "./components/privacymodal.jsx";
import "./styles/appointment.css";
import ModalStatus from "./components/modalStatus.jsx";
import { useState, useEffect } from "react";
import { TIME_SLOTS, toIsoDate, localToday } from "./utils/dates";

const API_URL = import.meta.env.VITE_API_URL;

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, data };
}

function parseHeightInFeet(value) {
  const raw = String(value).trim();
  const feetAndInches = raw.match(/^(\\d+)\\s*'\\s*(\\d{1,2})\\s*(?:"|″)?$/);

  if (feetAndInches) {
    const feet = Number(feetAndInches[1]);
    const inches = Number(feetAndInches[2]);

    if (inches > 11) return null;
    return feet + inches / 12;
  }

  const decimalFeet = Number(raw);
  return Number.isFinite(decimalFeet) && decimalFeet >= 0 ? decimalFeet : null;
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
  const [otherReason, setOtherReason] = useState("");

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

  // Clear the form after a booking, so it isn't sent twice and the next
  // person on the same device doesn't see these details.
  function resetForm() {
    setName("");
    setEmail("");
    setBirthdate("");
    setAge("");
    setGender("");
    setContact("");
    setAddress("");
    setWeight("");
    setHeight("");
    setAppointmentDate("");
    setAppointmentTime("");
    setReasonForVisit("");
    setOtherReason("");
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

    if (!birthdateIso) {
      showStatus("Please enter a valid birthdate.");
      return;
    }
    if (birthdateIso > localToday()) {
      showStatus("Birthdate cannot be in the future.");
      return;
    }
    if (!appointmentDateIso) {
      showStatus("Please enter a valid appointment date.");
      return;
    }
    if (appointmentDateIso < localToday()) {
      showStatus("Appointment date cannot be in the past.");
      return;
    }

    const heightInFeet = parseHeightInFeet(height);
    if (heightInFeet === null || heightInFeet > 300) {
      showStatus('Please enter a valid height, such as 5\'3".');
      return;
    }

    const finalReason = reasonForVisit === "Others" ? otherReason.trim() : reasonForVisit;
    if (!finalReason) {
      showStatus("Please select or enter a reason for visit.");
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
        height: heightInFeet,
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
        reason_for_visit: finalReason,
        status: "Pending",
      });

      if (!appointment.ok) {
        showStatus(appointment.data.message || "Failed to submit appointment.");
        return;
      }

      // 3. Both succeeded.
      resetForm();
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
                      maxLength={80}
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
                      maxLength={80}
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
                      maxLength={100}
                      required
                      className="inputs"
                    />
                  </div>

                  <div className="customer-info">
                    <label htmlFor="reason" className="labels">Reason for visit:</label>
                    <select
                      id="reason"
                      name="reason"
                      value={reasonForVisit}
                      onChange={(e) => {
                        setReasonForVisit(e.target.value);
                        setOtherReason("");
                      }}
                      required
                      className="inputs"
                    >
                      <option value="">Select Reason for Visit</option>
                      <option value="Routine Dental Check-up">Routine Dental Check-up</option>
                      <option value="Toothache / Tooth Pain">Toothache / Tooth Pain</option>
                      <option value="Teeth Cleaning">Teeth Cleaning</option>
                      <option value="Tooth Extraction">Tooth Extraction</option>
                      <option value="Tooth Filling">Tooth Filling</option>
                      <option value="Gum Problem">Gum Problem</option>
                      <option value="Orthodontic Consultation">Orthodontic Consultation</option>
                      <option value="Denture Consultation">Denture Consultation</option>
                      <option value="Cosmetic Dentistry">Cosmetic Dentistry</option>
                      <option value="Others">Others</option>
                    </select>
                    {reasonForVisit === "Others" && (
                      <input
                        id="other-reason"
                        type="text"
                        name="otherReason"
                        value={otherReason}
                        onChange={(e) => setOtherReason(e.target.value)}
                        placeholder="Please specify your reason"
                        maxLength={80}
                        required
                        className="inputs"
                      />
                    )}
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
                        type="date"
                        name="birthdate"
                        value={birthdate}
                        onChange={(e) => setBirthdate(e.target.value)}
                        max={localToday()}
                        autoComplete="bday"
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
                        maxLength={80}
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
                        max="700"
                        step="any"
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
                        type="text"
                        name="height"
                        value={height}
                        onChange={(e) => setHeight(e.target.value)}
                        placeholder={'e.g. 5\'3"'}
                        maxLength={10}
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
                        type="date"
                        name="date"
                        value={appointmentDate}
                        onChange={(e) => {
                          setAppointmentDate(e.target.value);
                          setAppointmentTime("");
                          // Don't show the previous date's booked slots
                          // while the new date's are loading.
                          setTakenTimes([]);
                        }}
                        min={localToday()}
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
