import "../styles/teethmodal.css";
import { useState } from "react";

const TREATMENT_OPTIONS = ["Dental Cleaning","Tooth Filling","Tooth Extraction","Root Canal Treatment","Dental Crown","Dental Bridge","Dentures","Braces / Orthodontic Treatment","Teeth Whitening","Gum Treatment","Fluoride Treatment","Others"];

function TeethModal({ closeModal, patientId, tooth, onRecordAdded }) {
  const API_URL = import.meta.env.VITE_API_URL;
  const [message, setMessage] = useState("");
  const [condition, setCondition] = useState("");
  const [treatment, setTreatment] = useState("");
  const [otherTreatment, setOtherTreatment] = useState("");
  const [notes, setNotes] = useState("");

  async function AddTeethRecord(e) {
    e.preventDefault();
    const finalTreatment = treatment === "Others" ? otherTreatment.trim() : treatment;
    if (!finalTreatment) {
      setMessage("Please select or enter a treatment.");
      return;
    }
    const response = await fetch(`${API_URL}/add_tooth_record`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        patient_id: patientId,
        tooth_number: tooth,
        condition,
        treatment: finalTreatment,
        notes,
      }),
    });

    const data = await response.json();

    setMessage(data.message);

    if (response.ok) {
      onRecordAdded();
      closeModal(false);
    }
  }

  return (
    <>
      <div className="teeth-modal-background">
        <div className="teeth-modal-container">
          <div className="teeth-modal-header">
            <div>
              <h1>Add Teeth Record</h1>
            </div>
            <div>
              <h1>Tooth number {tooth}</h1>
            </div>
          </div>

          <form onSubmit={AddTeethRecord}>
            <div className="teeth-record-inputs">
              <div className="tooth-inputs">
                <div>
                  <label htmlFor="condition">Condition</label>
                </div>
                <div>
                  <input
                    type="text"
                    name="condition"
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                  />
                </div>
              </div>
              <div className="tooth-inputs">
                <div>
                  <label htmlFor="treatment">Treatment</label>
                </div>
                <div>
                  <select
                    name="treatment"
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
                      type="text"
                      name="otherTreatment"
                      value={otherTreatment}
                      onChange={(e) => setOtherTreatment(e.target.value)}
                      placeholder="Please specify treatment"
                      maxLength={100}
                      required
                    />
                  )}
                </div>
              </div>
              <div className="tooth-inputs">
                <div>
                  <label htmlFor="notes">Notes</label>
                </div>
                <div>
                  <input
                    type="text"
                    name="notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>
              </div>
              {message && <p className="teeth-message">{message}</p>}
            </div>
            <div className="teeth-button-modal-container">
              <div>
                <button type="submit" className="teeth-buttons add">
                  Add Record
                </button>
              </div>
              <div>
                <button
                  type="button"
                  className="teeth-buttons close"
                  onClick={() => closeModal(false)}
                >
                  Close
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

export default TeethModal;
