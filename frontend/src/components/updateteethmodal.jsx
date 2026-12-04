import "../styles/teethmodal.css";
import { useState } from "react";

const TREATMENT_OPTIONS = ["Dental Cleaning","Tooth Filling","Tooth Extraction","Root Canal Treatment","Dental Crown","Dental Bridge","Dentures","Braces / Orthodontic Treatment","Teeth Whitening","Gum Treatment","Fluoride Treatment","Others"];

function UpdateTeethModal({ closeModal, record, onRecordUpdated }) {
  const API_URL = import.meta.env.VITE_API_URL;

  const [condition, setCondition] = useState(record.condition);
  const [treatment, setTreatment] = useState(
    TREATMENT_OPTIONS.includes(record.treatment) ? record.treatment : "Others",
  );
  const [otherTreatment, setOtherTreatment] = useState(
    TREATMENT_OPTIONS.includes(record.treatment) ? "" : record.treatment,
  );
  const [notes, setNotes] = useState(record.notes);
  const [message, setMessage] = useState("");

  async function UpdateRecord(e) {
    e.preventDefault();
    const finalTreatment = treatment === "Others" ? otherTreatment.trim() : treatment;
    if (!finalTreatment) {
      setMessage("Please select or enter a treatment.");
      return;
    }

    const response = await fetch(
      `${API_URL}/update_tooth_record/${record.id}`,
      {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          condition,
          treatment: finalTreatment,
          notes,
        }),
      },
    );

    const data = await response.json();

    setMessage(data.message);

    if (response.ok) {
      onRecordUpdated();
      closeModal(false);
    }
  }

  return (
    <div className="teeth-modal-background">
      <div className="teeth-modal-container">
        <div className="teeth-modal-header">
          <h1>Update Tooth Record</h1>
          <h2>Tooth {record.tooth_number}</h2>
        </div>

        <form onSubmit={UpdateRecord}>
          <div className="tooth-inputs">
            <label>Condition</label>

            <input
              value={condition}
              onChange={(e) => setCondition(e.target.value)}
            />
          </div>

          <div className="tooth-inputs">
            <label>Treatment</label>

            <select
              value={treatment}
              onChange={(e) => {
                setTreatment(e.target.value);
                setOtherTreatment("");
              }}
              required
            >
              <option value="">Select Treatment</option>
              <option value="Dental Cleaning">Dental Cleaning</option>
              <option value="Tooth Filling">Tooth Filling</option>
              <option value="Tooth Extraction">Tooth Extraction</option>
              <option value="Root Canal Treatment">Root Canal Treatment</option>
              <option value="Dental Crown">Dental Crown</option>
              <option value="Dental Bridge">Dental Bridge</option>
              <option value="Dentures">Dentures</option>
              <option value="Braces / Orthodontic Treatment">Braces / Orthodontic Treatment</option>
              <option value="Teeth Whitening">Teeth Whitening</option>
              <option value="Gum Treatment">Gum Treatment</option>
              <option value="Fluoride Treatment">Fluoride Treatment</option>
              <option value="Others">Others</option>
            </select>
            {treatment === "Others" && (
              <input
                value={otherTreatment}
                onChange={(e) => setOtherTreatment(e.target.value)}
                placeholder="Please specify treatment"
                maxLength={100}
                required
              />
            )}
          </div>

          <div className="tooth-inputs">
            <label>Notes</label>

            <input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          {message && <p className="teeth-message">{message}</p>}

          <div className="teeth-button-modal-container">
            <button type="submit" className="teeth-buttons add">
              Update Record
            </button>

            <button
              type="button"
              className="teeth-buttons close"
              onClick={() => closeModal(false)}
            >
              Close
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default UpdateTeethModal;
