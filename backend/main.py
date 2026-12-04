from flask import request, jsonify, session
from contextlib import contextmanager
import hashlib
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired
import math
import os
import textwrap
from dotenv import load_dotenv
from config import app,db,mail
from models import User,Patient,Appointment,ToothRecord,AppointmentBalance,Notification,Payment,PatientSignature
from schema import ensure_schema
from datetime import datetime, timedelta, timezone
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from flask_mail import Message
import re
from sqlalchemy import text

load_dotenv()

# config.py validates the secret and configures secure session cookies/CORS.
booking_serializer = URLSafeTimedSerializer(app.config["SECRET_KEY"])
BOOKING_TOKEN_SALT = "swiss-public-appointment-booking"
BOOKING_TOKEN_MAX_AGE = 900

PUBLIC_ENDPOINTS = {
    "verify_user", "check_session", "logout",
    "new_patients", "new_appointment", "get_taken_times",
}

@app.before_request
def protect_admin_api_and_validate_origin():
    if request.method == "OPTIONS":
        return None
    origin = request.headers.get("Origin")
    allowed_origins = app.config.get("CORS_ORIGINS", [])
    if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
        if origin and origin.rstrip("/") not in allowed_origins:
            return jsonify({"message": "Request origin is not allowed."}), 403
    if request.endpoint is None or request.endpoint in PUBLIC_ENDPOINTS:
        return None
    user_id = session.get("user_id")
    user = db.session.get(User, user_id) if user_id else None
    if user is None:
        session.clear()
        return jsonify({"message": "Authentication required."}), 401
    return None


def issue_booking_token(patient_id):
    return booking_serializer.dumps({"patient_id": patient_id}, salt=BOOKING_TOKEN_SALT)


def resolve_booking_token(token):
    payload = booking_serializer.loads(token, salt=BOOKING_TOKEN_SALT, max_age=BOOKING_TOKEN_MAX_AGE)
    return payload.get("patient_id")


# Behind a reverse proxy (such as Render's), every request arrives from the
# proxy's address, so all visitors would share one rate-limit bucket. Set
# PROXY_FIX_X_FOR to the number of proxies in front of the app (1 on Render)
# so the limiter sees each visitor's own address from X-Forwarded-For.
try:
    trusted_proxy_count = int(os.getenv("PROXY_FIX_X_FOR", "0"))
except ValueError:
    trusted_proxy_count = 0

if trusted_proxy_count > 0:
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=trusted_proxy_count)

limiter = Limiter(
    app=app,
    key_func=get_remote_address,
    storage_uri=(
        os.getenv("RATELIMIT_STORAGE_URI")
        or os.getenv("REDIS_URL")
        or "memory://"
    )
)


# SHARED HELPERS

# The clinic runs on Philippine time (UTC+8, no daylight saving). Timestamps
# such as Payment.payment_date are stored in UTC, so convert at the edges.
CLINIC_UTC_OFFSET = timedelta(hours=8)

# Bookable time slots; these match the appointment and walk-in forms.
APPOINTMENT_SLOTS = {f"{hour:02d}:00" for hour in range(9, 20)}

# FDI tooth numbers shown on the teeth chart: quadrants 1-4, teeth 1-8.
VALID_TOOTH_NUMBERS = {
    quadrant * 10 + tooth
    for quadrant in range(1, 5)
    for tooth in range(1, 9)
}

EMAIL_PATTERN = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")


def utc_now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def clinic_now():
    return utc_now() + CLINIC_UTC_OFFSET


def clinic_today():
    return clinic_now().date()


def parse_date(value):
    """Parse YYYY-MM-DD (what <input type="date"> sends) and the day-first
    formats older clients sent. Returns a date, or None if invalid."""
    date_text = str(value or "").strip()

    for date_format in ("%Y-%m-%d", "%d/%m/%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(date_text, date_format).date()
        except ValueError:
            continue

    return None


def parse_amount(value):
    """Return a finite, non-negative amount rounded to centavos, or None."""
    try:
        amount = float(value)
    except (TypeError, ValueError):
        return None

    if not math.isfinite(amount) or amount < 0:
        return None

    return round(amount, 2)


def json_body():
    """The request's JSON object, or {} if the body is missing or not an object."""
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def logged_in_user():
    """The admin user whose login session sent this request, or None."""
    user_id = session.get("user_id")
    return db.session.get(User, user_id) if user_id else None


@contextmanager
def appointment_slot_lock(appointment_date, appointment_time):
    """Serialize booking attempts for one slot across all MySQL workers."""
    if db.engine.dialect.name != "mysql":
        # SQLite is used by the automated unit tests. Production uses Aiven MySQL.
        yield True
        return

    lock_connection = db.engine.connect()
    lock_name = "swiss_slot_" + hashlib.sha256(
        f"{appointment_date.isoformat()}_{appointment_time.isoformat()}".encode()
    ).hexdigest()[:48]
    acquired = False

    try:
        result = lock_connection.execute(
            text("SELECT GET_LOCK(:lock_name, 10)"),
            {"lock_name": lock_name},
        ).scalar()
        acquired = result == 1
        yield acquired
    finally:
        try:
            if acquired:
                lock_connection.execute(
                    text("SELECT RELEASE_LOCK(:lock_name)"),
                    {"lock_name": lock_name},
                )
        finally:
            lock_connection.close()


@app.errorhandler(HTTPException)
def handle_http_error(error):
    """Return errors (404, 405, 429, 500, ...) as JSON, because the frontend
    reads every response with response.json()."""
    messages = {
        404: "The requested resource was not found.",
        405: "This request method is not allowed here.",
        429: "Too many requests. Please wait a moment and try again.",
        500: "Something went wrong on the server. Please try again.",
    }

    return jsonify({
        "message": messages.get(error.code, error.description or error.name)
    }), error.code

# LOGIN ROUTES

@app.route("/verify_login", methods=["POST"])
@limiter.limit("10 per minute")
@limiter.limit("50 per day")
def verify_user():
    data = json_body()
    user_name = data.get("user_name")
    password = data.get("password")

    if (
        not isinstance(user_name, str) or not user_name.strip()
        or not isinstance(password, str) or not password
    ):
        return jsonify({
            "message": "Username and password are required"
        }), 400

    user = User.query.filter_by(
        user_name=user_name.strip()
    ).first()

    # One message for both cases, so the response doesn't reveal which
    # usernames exist.
    if not user or not check_password_hash(user.password, password):
        return jsonify({"message": "Invalid username or password"}), 401

    # Start a fresh session for the newly logged-in user.
    session.clear()
    session["user_id"] = user.id
    session.permanent = True

    return jsonify({
        "message": "Login Successful",
        "user": user.to_json()
    }), 200

@app.route("/check_session", methods=["GET"])
def check_session():
    user_id = session.get("user_id")

    if not user_id:
        return jsonify({"logged_in": False}), 401
    
    user = db.session.get(User, user_id)

    if not user:
        session.clear()
        return jsonify({"logged_in": False}), 401
    
    return jsonify({
        "logged_in": True,
        "user": user.to_json()
    }),200

@app.route("/logout", methods=["POST"])
def logout():
    session.clear()
    return jsonify({"message": "Logged out"}), 200


#PATIENT ROUTES

@app.route("/new_patients", methods=["POST"])
@limiter.limit("10 per hour")
def new_patients():
    data = json_body()

    required_fields = [
        "name", "email", "birthdate", "age", "gender",
        "contact_num", "address", "weight", "height"
    ]

    missing_fields = [
        field for field in required_fields
        if data.get(field) is None or str(data.get(field)).strip() == ""
    ]

    if missing_fields:
        return jsonify({
            "message": "Please complete all required patient fields.",
            "missing_fields": missing_fields
        }), 400

    name = " ".join(str(data["name"]).strip().split())
    email = str(data["email"]).strip()
    contact_num = str(data["contact_num"]).strip()
    address = str(data["address"]).strip()
    gender = str(data["gender"]).strip()

    # Column sizes from models.Patient; longer values would fail in MySQL.
    for label, value, limit in (
        ("Name", name, 80),
        ("Email address", email, 80),
        ("Contact number", contact_num, 80),
        ("Address", address, 100),
        ("Gender", gender, 50),
    ):
        if len(value) > limit:
            return jsonify({
                "message": f"{label} must be {limit} characters or fewer."
            }), 400

    if not EMAIL_PATTERN.fullmatch(email):
        return jsonify({
            "message": "Please provide a valid email address."
        }), 400

    if not re.fullmatch(r"\+?[\d\s\-()]+", contact_num):
        return jsonify({
            "message": "Contact number contains invalid characters."
        }), 400

    normalized_contact = re.sub(r"\D", "", contact_num)
    normalized_name = name.casefold()

    if not normalized_contact:
        return jsonify({
            "message": "Please provide a valid contact number."
        }), 400

    birthdate = parse_date(data["birthdate"])

    if birthdate is None:
        return jsonify({
            "message": "Invalid birthdate. Please enter a valid date."
        }), 400

    if birthdate > clinic_today():
        return jsonify({
            "message": "Birthdate cannot be in the future."
        }), 400

    try:
        age = float(data["age"])
        weight = float(data["weight"])
    except (TypeError, ValueError):
        return jsonify({
            "message": "Age and weight must be numbers."
        }), 400

    height = str(data["height"]).strip()

    if not age.is_integer() or not 0 <= age <= 130:
        return jsonify({"message": "Please enter a valid age."}), 400

    if not 0 <= weight <= 700:
        return jsonify({
            "message": "Please enter a valid weight."
        }), 400

    if len(height) > 10:
        return jsonify({
            "message": "Height must be 10 characters or fewer."
        }), 400

    try:
        possible_duplicates = Patient.query.filter(
            db.func.lower(db.func.trim(Patient.name)) == normalized_name
        ).all()

        existing_patient = next(
            (
                patient for patient in possible_duplicates
                if re.sub(r"\D", "", str(patient.contact_num or ""))
                == normalized_contact
            ),
            None
        )

        if not existing_patient:
            # Same name, birthdate and email is the same person too, and the
            # uq_patient_identity constraint would reject a second row.
            existing_patient = Patient.query.filter_by(
                name=name,
                birthdate=birthdate,
                email=email
            ).first()

        if existing_patient:
            if not logged_in_user():
                return jsonify({
                    "message": (
                        "This patient is already registered. Please contact "
                        "the clinic to arrange an appointment using the existing record."
                    ),
                    "existing_patient": True,
                }), 409

            return jsonify({
                "message": "This patient is already registered.",
                "patient": {
                    "id": existing_patient.id,
                    "name": existing_patient.name,
                },
                "existing_patient": True,
            }), 200

        new_patient = Patient(
            name=name,
            email=email,
            birthdate=birthdate,
            age=int(age),
            gender=gender,
            contact_num=contact_num,
            address=address,
            weight=weight,
            height=height
        )

        db.session.add(new_patient)
        db.session.commit()

        response = {
            "message": "Patient created successfully.",
            "existing_patient": False,
        }
        if logged_in_user():
            response["patient"] = {
                "id": new_patient.id,
                "name": new_patient.name,
            }
        else:
            response["booking_token"] = issue_booking_token(new_patient.id)

        return jsonify(response), 201

    except Exception:
        db.session.rollback()
        app.logger.exception("Failed to register patient")
        return jsonify({
            "message": "Failed to register patient."
        }), 500



@app.route("/get_patients", methods=["GET"])
def get_patients():
    patients = Patient.query.all()

    # An empty clinic is not an error; the frontend shows an empty list.
    return jsonify({
        "patients" : [patient.to_json() for patient in patients]
    }), 200

@app.route("/delete_patients/<int:id>", methods=["DELETE"])
def delete_patients(id):
    patient = db.session.get(Patient,id)

    if not patient:
        return jsonify({"message" : "Patient not found"}),404

    # The admin tables call this after deleting an appointment, to remove
    # patients created by a booking request and nothing else. Anyone with
    # other records is kept: those rows need the patient (deleting would
    # fail), and the clinical and payment history must not be lost.
    related_models = (
        Appointment,
        Payment,
        ToothRecord,
        AppointmentBalance,
        PatientSignature,
    )
    has_records = any(
        model.query.filter_by(patient_id=id).first() is not None
        for model in related_models
    )

    if has_records:
        return jsonify({
            "message": (
                "The patient record was kept because the patient has other "
                "appointments, payments or dental records."
            )
        }), 409

    try:
        db.session.delete(patient)
        db.session.commit()
    except Exception:
        db.session.rollback()
        app.logger.exception("Failed to delete patient %s", id)
        return jsonify({"message": "Failed to delete patient."}), 500

    return jsonify({"message" : "Patient deleted successfully"}),200

#SEARCH ROUTE

@app.route("/search_patients", methods=["GET"])
def search_patients():
    query = request.args.get("q", "")

    appointments = (
        Appointment.query
        .join(Patient)
        .filter(Patient.name.ilike(f"%{query}%"))
        .all()
    )

    return jsonify(
        [appointment.to_json() for appointment in appointments]
    ), 200

#TIMESLOT ROUTES
@app.route("/get_todays_appointments", methods=["GET"])
def get_todays_appointments():
    # The server may run in UTC; "today" means today at the clinic.
    today = clinic_today()

    appointments = (
        Appointment.query
        .filter(
            Appointment.appointment_date == today,
            Appointment.status.in_(["Confirmed", "Completed"])
        )
        .order_by(Appointment.appointment_time.asc())
        .all()
    )

    return jsonify({
        "appointments": [appointment.to_json() for appointment in appointments],
        "total": len(appointments)
    }), 200

@app.route("/get_taken_times/<appointment_date>", methods=["GET"])
def get_taken_times(appointment_date):
    selected_date = parse_date(appointment_date)

    if selected_date is None:
        return jsonify({"message": "Invalid date. Use YYYY-MM-DD."}), 400

    appointments = Appointment.query.filter(
        Appointment.appointment_date == selected_date,
        Appointment.status.in_(["Pending", "Confirmed", "Completed"])
    ).all()

    return jsonify({
        "taken_times": [
            appointment.appointment_time.strftime("%H:%M")
            for appointment in appointments
        ]
    }), 200


#APPOINTMENT ROUTES


@app.route("/new_appointment", methods=["POST"])
@limiter.limit("20 per hour")
def new_appointment():
    data = json_body()

    # Confirmed appointments are reserved for staff-created walk-ins.
    walk_in = data.get("status") == "Confirmed"
    if walk_in and not logged_in_user():
        return jsonify({
            "message": "Please log in again to book a walk-in appointment."
        }), 401

    required_fields = [
        "appointment_date",
        "appointment_time",
        "reason_for_visit",
        "patient_id" if walk_in else "booking_token",
    ]

    if any(
        data.get(field) is None or str(data.get(field)).strip() == ""
        for field in required_fields
    ):
        return jsonify({
            "message": "Patient, date, time, and reason are required."
        }), 400

    if walk_in:
        try:
            patient_id = int(data["patient_id"])
        except (TypeError, ValueError):
            return jsonify({"message": "Invalid patient."}), 400
    else:
        try:
            patient_id = resolve_booking_token(str(data["booking_token"]))
        except (BadSignature, SignatureExpired, TypeError, AttributeError):
            return jsonify({"message": "Your booking session expired. Please submit the patient form again."}), 400
        if not isinstance(patient_id, int):
            return jsonify({"message": "Invalid appointment booking token."}), 400

    patient = db.session.get(Patient, patient_id)

    if not patient:
        return jsonify({"message": "Patient not found."}), 404

    appointment_date = parse_date(data["appointment_date"])
    time_slot = str(data["appointment_time"]).strip()

    if appointment_date is None:
        return jsonify({
            "message": "Invalid appointment date or time."
        }), 400

    # The forms block these too, but this endpoint is public.
    if appointment_date < clinic_today():
        return jsonify({
            "message": "Appointment date cannot be in the past."
        }), 400

    if time_slot not in APPOINTMENT_SLOTS:
        return jsonify({
            "message": "Please choose one of the clinic's available time slots."
        }), 400

    appointment_time = datetime.strptime(time_slot, "%H:%M").time()

    reason = str(data["reason_for_visit"]).strip()

    if len(reason) > 80:
        return jsonify({
            "message": "Reason for visit cannot exceed 80 characters."
        }), 400

    status = "Confirmed" if walk_in else "Pending"

    try:
        # MySQL named locks serialize simultaneous requests for the same slot,
        # even when they reach different Render workers.
        with appointment_slot_lock(appointment_date, appointment_time) as lock_acquired:
            if not lock_acquired:
                return jsonify({
                    "message": "This time slot is being booked. Please try again."
                }), 503

            existing = Appointment.query.filter(
                Appointment.appointment_date == appointment_date,
                Appointment.appointment_time == appointment_time,
                Appointment.status.in_(["Pending", "Confirmed", "Completed"])
            ).first()

            if existing:
                return jsonify({
                    "message": "This time slot is already booked."
                }), 409

            appointment = Appointment(
                patient_id=patient.id,
                appointment_date=appointment_date,
                appointment_time=appointment_time,
                reason_for_visit=reason,
                status=status
            )

            db.session.add(appointment)
            db.session.flush()

            # The bell lists requests that need review, which a confirmed
            # walk-in doesn't.
            if not walk_in:
                notification = Notification(
                    message=f"{patient.name} requested an appointment.",
                    notification_type="appointment",
                    appointment_id=appointment.id,
                    is_read=False
                )

                db.session.add(notification)

            db.session.commit()

            return jsonify({
                "message": (
                    "Walk-in appointment booked and confirmed."
                    if walk_in
                    else "Appointment request submitted successfully."
                ),
                "appointment": appointment.to_json()
            }), 201

    except Exception:
        db.session.rollback()
        app.logger.exception("Failed to create appointment")
        return jsonify({
            "message": "Failed to submit appointment request."
        }), 500


@app.route("/delete_appointment/<int:id>", methods=["DELETE"])
def delete_appointment(id):
    appointment =  db.session.get(Appointment,id)

    if not appointment:
        return jsonify({"message" : "Appointment not found!"}),404
    

    db.session.delete(appointment)
    db.session.commit()
    
    return jsonify({"message" : "Appointment deleted succesfully"}),200



@app.route("/get_appointments", methods=["GET"])
def get_appointments():
    patient_id = request.args.get("patient_id", type=int)
    patient_name = request.args.get("patient", "").strip()

    query = Appointment.query

    if patient_id is not None:
        query = query.filter(Appointment.patient_id == patient_id)

    elif patient_name:
        query = query.join(Patient).filter(
            Patient.name.ilike(f"%{patient_name}%")
        )

    appointments = query.order_by(
        Appointment.appointment_date.asc(),
        Appointment.appointment_time.asc()
    ).all()

    # What was paid at each visit, for the Payment column in Appointment History.
    paid_by_appointment = {
        appointment_id: float(total)
        for appointment_id, total in (
            db.session.query(
                Payment.appointment_id,
                db.func.sum(Payment.amount)
            )
            .filter(
                Payment.appointment_id.in_(
                    [appointment.id for appointment in appointments]
                )
            )
            .group_by(Payment.appointment_id)
            .all()
        )
    }

    return jsonify({
        "appointments": [
            {
                **appointment.to_json(),
                "payment_amount": paid_by_appointment.get(appointment.id)
            }
            for appointment in appointments
        ],
        "appointment_total": len(appointments)
    }), 200


@app.route("/confirm_appointment/<int:id>", methods=["PATCH"])
def confirm_appointment(id):
    appointment = db.session.get( Appointment,id)

    if not appointment:
        return jsonify({"message" : "Appointment not found"}), 404
    
    
    if appointment.status != "Pending":
        return jsonify({
            "message": "Appointment has already been processed."
        }), 400
        
    appointment.status = "Confirmed"

    db.session.commit()

    return jsonify({
        "message" : "Appointment confirmed"
    }),200

@app.route("/get_confirmed_appointments", methods=["GET"])
def get_confirmed_appointments():
    confirmed_appointments = Appointment.query.filter_by(status="Confirmed").all()

    # Like the pending and declined lists, an empty list is not an error.
    confirmed_count = len(confirmed_appointments)

    return jsonify({
        "confirmed_appointments": [confirmed_appointment.to_json() for confirmed_appointment in confirmed_appointments],
        "appointment_count" : confirmed_count
    }), 200

@app.route("/get_pending_appointments", methods=["GET"])
def get_pending_appointments():
    pending_appointments = Appointment.query.filter_by(status="Pending").all()

    return jsonify({
        "pending_appointments": [
            appointment.to_json()
            for appointment in pending_appointments
        ],
        "pending_count": len(pending_appointments)
    }), 200

@app.route("/decline_appointments/<int:id>", methods=["PATCH"])
def decline_appointments(id):
    appointment = db.session.get(Appointment,id)

    if not appointment:
        return jsonify({"message" : "Appointment not found"}), 404
    
    if appointment.status != "Pending":
        return jsonify({
            "message": "Appointment has already been processed."
        }), 400
    
    appointment.status = "Declined"

    db.session.commit()

    return jsonify({
        "message" : "Appointment Declined Successfully"
    }),200

@app.route("/get_declined_appointments", methods=["GET"])
def get_declined_appointments():
    declined_appointments = Appointment.query.filter_by(status="Declined").all()

    return jsonify({
        "declined_appointment": [
            appointment.to_json() for appointment in declined_appointments
        ],
        "declined_count": len(declined_appointments)
    }), 200

#TEETH ROUTE

@app.route("/get_tooth_record/<int:patient_id>", methods=["GET"])
def get_tooth_record(patient_id):
    patient = db.session.get(Patient, patient_id)

    if not patient:
        return jsonify({"message": "Patient not found"}), 404

    tooth_records = ToothRecord.query.filter_by(
        patient_id=patient_id
    ).all()

    return jsonify({
        "tooth_records": [record.to_json() for record in tooth_records]
    }), 200

@app.route("/get_tooth_record/<int:patient_id>/<int:tooth_number>", methods=["GET"])
def get_single_tooth_record(patient_id, tooth_number):
    record = ToothRecord.query.filter_by(
        patient_id=patient_id,
        tooth_number=tooth_number
    ).first()

    if not record:
        return jsonify({"record": None}), 200

    return jsonify({
        "record": record.to_json()
    }), 200

@app.route("/add_tooth_record", methods=["POST"])
def add_teeth_record():
    data = json_body()

    if ( data.get("patient_id") is None or
    data.get("tooth_number") is None or
    not data.get("condition") or
    not data.get("treatment") or
    not data.get("notes")):

        return jsonify({
            "message": "Please fill in the condition, treatment, and notes."
        }), 400

    try:
        patient_id = int(data["patient_id"])
        tooth_number = int(data["tooth_number"])
    except (TypeError, ValueError):
        return jsonify({"message": "Invalid patient or tooth number."}), 400

    if tooth_number not in VALID_TOOTH_NUMBERS:
        return jsonify({"message": "Invalid tooth number."}), 400

    condition = str(data["condition"]).strip()
    treatment = str(data["treatment"]).strip()

    if len(condition) > 80 or len(treatment) > 100:
        return jsonify({
            "message": (
                "Condition must be 80 characters or fewer and treatment "
                "100 characters or fewer."
            )
        }), 400

    patient = db.session.get(Patient, patient_id)

    if not patient:
        return jsonify({"message" : "patient not found"}),404

    existing = ToothRecord.query.filter_by(
        patient_id=patient_id,
        tooth_number=tooth_number
    ).first()

    if existing:
        return jsonify({
            "message": "This tooth already has a record."
        }), 409

    try:
        new_record = ToothRecord(
            patient_id = patient_id,
            tooth_number = tooth_number,
            condition = condition,
            treatment = treatment,
            notes = data["notes"],
        )

        db.session.add(new_record)
        db.session.commit()

    except Exception:
        db.session.rollback()
        app.logger.exception("Failed to add tooth record")
        # A real error status, so the frontend doesn't treat it as saved.
        return jsonify({"message": "Failed to save the tooth record."}), 500

    return jsonify({
        "message" : "Tooth record created succesfully!",
        "new_record" : new_record.to_json()
    }),201

@app.route("/update_tooth_record/<int:record_id>", methods=["PATCH"])
def update_tooth_record(record_id):
    record = db.session.get(ToothRecord, record_id)

    if not record:
        return jsonify({"message" : "Tooth record not found"}), 404

    data = json_body()

    if not data:
        return jsonify({"message": "No changes were provided."}), 400

    if len(str(data.get("condition", ""))) > 80 or len(str(data.get("treatment", ""))) > 100:
        return jsonify({
            "message": (
                "Condition must be 80 characters or fewer and treatment "
                "100 characters or fewer."
            )
        }), 400

    if "condition" in data:
        record.condition = data["condition"]

    if "treatment" in data:
        record.treatment = data["treatment"]

    if "notes" in data:
        record.notes = data["notes"]

    try:
        db.session.commit()

        return jsonify({
            "message": "Tooth record updated successfully!",
            "record": record.to_json()
        }), 200

    except Exception:
        db.session.rollback()
        app.logger.exception("Failed to update tooth record %s", record_id)
        return jsonify({"message": "Failed to update the tooth record."}), 500

@app.route("/delete_tooth_record/<int:id>", methods=["DELETE"])
def delete_tooth_records(id):
    tooth_records = db.session.get(ToothRecord, id)

    if not tooth_records:
        return jsonify({"message" : "no records found"}),404

    db.session.delete(tooth_records)
    db.session.commit()

    return jsonify({"message" : "record successfully deleted!"}),200


#PATIENT DOCUMENTS ROUTE

@app.route("/get_appointment_balance/<int:patient_id>", methods=["GET"])
def get_appointment_balance(patient_id):

    appointment_balance = AppointmentBalance.query.filter_by(
        patient_id=patient_id
    ).first()

    if not appointment_balance:
        return jsonify({
            "message": "Appointment balance not found"
        }), 404

    return jsonify(
        appointment_balance.to_json()
    ), 200

@app.route("/update_main_balance/<int:patient_id>", methods=["PATCH"])
def update_main_balance(patient_id):

    data = json_body()

    if "balance" not in data:
        return jsonify({
            "message": "Balance is required"
        }), 400

    # Also rejects NaN and infinity, which MySQL cannot store.
    balance = parse_amount(data["balance"])

    if balance is None:
        return jsonify({
            "message": "Balance must be a valid non-negative amount"
        }), 400

    if not db.session.get(Patient, patient_id):
        return jsonify({"message": "Patient not found"}), 404

    appointment_balance = AppointmentBalance.query.filter_by(
        patient_id=patient_id
    ).first()

    if not appointment_balance:

        appointment_balance = AppointmentBalance(
            patient_id=patient_id,
            balance=balance,
            next_balance=0.0,
            isPaid="unpaid"
        )

        db.session.add(appointment_balance)

    else:
        appointment_balance.balance = balance

    try:
        db.session.commit()
    except Exception:
        db.session.rollback()
        app.logger.exception("Failed to update main balance")
        return jsonify({"message": "Failed to update main balance"}), 500

    return jsonify({
        "message": "Main balance updated successfully",
        "appointment_balance": appointment_balance.to_json()
    }), 200
    

@app.route(
    "/update_required_payment_before_signing/<int:patient_id>",
    methods=["PATCH"]
)
def update_required_payment_before_signing(patient_id):
    data = json_body()

    if "required_payment_before_signing" not in data:
        return jsonify({
            "message": "Required payment amount is missing"
        }), 400

    amount = parse_amount(data["required_payment_before_signing"])

    if amount is None:
        return jsonify({
            "message": "Amount must be a valid non-negative number"
        }), 400

    patient = db.session.get(Patient, patient_id)

    if not patient:
        return jsonify({
            "message": "Patient not found"
        }), 404

    appointment_balance = AppointmentBalance.query.filter_by(
        patient_id=patient_id
    ).first()

    if not appointment_balance:
        appointment_balance = AppointmentBalance(
            patient_id=patient_id,
            balance=0.0,
            next_balance=0.0,
            estimated_treatment_cost=0.0,
            required_payment_before_signing=amount,
            isPaid="unpaid"
        )
        db.session.add(appointment_balance)
    else:
        appointment_balance.required_payment_before_signing = amount

    # A newly set visit payment stays unpaid until the patient signs.
    if amount > 0:
        appointment_balance.isPaid = "unpaid"

    try:
        db.session.commit()
    except Exception:
        db.session.rollback()
        app.logger.exception("Failed to update signing payment requirement")
        return jsonify({
            "message": "Failed to update required payment"
        }), 500

    return jsonify({
        "message": "Required payment before signing updated successfully",
        "required_payment_before_signing":
            appointment_balance.required_payment_before_signing
    }), 200


@app.route("/update_estimated_treatment_cost/<int:patient_id>", methods=["PATCH"])
def update_estimated_treatment_cost(patient_id):

    data = json_body()

    if "estimated_treatment_cost" not in data:
        return jsonify({
            "message": "Estimated treatment cost is required"
        }), 400

    estimated_treatment_cost = parse_amount(data["estimated_treatment_cost"])

    if estimated_treatment_cost is None:
        return jsonify({
            "message": (
                "Estimated treatment cost must be a valid non-negative amount"
            )
        }), 400

    if not db.session.get(Patient, patient_id):
        return jsonify({"message": "Patient not found"}), 404

    appointment_balance = AppointmentBalance.query.filter_by(
        patient_id=patient_id
    ).first()

    if not appointment_balance:
        appointment_balance = AppointmentBalance(
            patient_id=patient_id,
            balance=0.0,
            next_balance=0.0,
            estimated_treatment_cost=estimated_treatment_cost,
            isPaid="unpaid"
        )

        db.session.add(appointment_balance)

    else:
        appointment_balance.estimated_treatment_cost = estimated_treatment_cost

    try:
        db.session.commit()
    except Exception:
        db.session.rollback()
        app.logger.exception("Failed to update estimated treatment cost")
        return jsonify({
            "message": "Failed to update estimated treatment cost"
        }), 500

    return jsonify({
        "message": "Estimated treatment cost updated successfully",
        "appointment_balance": appointment_balance.to_json()
    }), 200
    
    


@app.route("/get_patient_budget/<int:patient_id>", methods=["GET"])
def get_patient_budget(patient_id):
    patient = db.session.get(Patient, patient_id)

    if not patient:
        return jsonify({"message": "Patient not found"}), 404

    appointment_balance = AppointmentBalance.query.filter_by(
        patient_id=patient_id
    ).first()

    if not appointment_balance:
        return jsonify({
            "balance": 0,
            "total_paid": 0,
            "remaining": 0,
            "required_payment": 0,
            "required_payment_before_signing": 0,
            "signing_payment_satisfied": False,
            "payments": []
        }), 200

    payments = Payment.query.filter_by(
        patient_id=patient_id
    ).order_by(Payment.payment_date.desc()).all()

    total_paid = sum(
        float(payment.amount or 0)
        for payment in payments
    )

    balance = float(appointment_balance.balance or 0)
    required_payment = float(
        appointment_balance.required_payment_before_signing or 0
    )

    return jsonify({
        "balance": balance,
        "total_paid": round(total_paid, 2),
        "remaining": balance,
        "required_payment": required_payment,
        "required_payment_before_signing": required_payment,
        "signing_payment_satisfied": total_paid >= required_payment,
        "payments": [
            {
                "id": payment.id,
                "amount": payment.amount,
                "payment_date": (
                    payment.payment_date.isoformat()
                    if payment.payment_date else None
                )
            }
            for payment in payments
        ]
    }), 200


@app.route("/update_next_appointment/<int:patient_id>", methods=["PATCH"])
def update_next_appointment(patient_id):
    data = json_body()

    patient = db.session.get(Patient, patient_id)
    if not patient:
        return jsonify({"message": "Patient not found"}), 404

    required_fields = [
        "next_appointment_date",
        "next_appointment_time",
        "next_balance"
    ]

    for field in required_fields:
        if field not in data:
            return jsonify({
                "message": f"{field} is required"
            }), 400

    try:
        appointment_date = datetime.strptime(
            data["next_appointment_date"], "%Y-%m-%d"
        ).date()

        appointment_time = datetime.strptime(
            data["next_appointment_time"], "%H:%M"
        ).time()

    except (ValueError, TypeError):
        return jsonify({
            "message": "Invalid date, time, or balance"
        }), 400

    next_balance = parse_amount(data["next_balance"])

    if next_balance is None:
        return jsonify({
            "message": "Next balance must be a valid non-negative amount"
        }), 400

    appointment_balance = AppointmentBalance.query.filter_by(
        patient_id=patient_id
    ).first()

    if not appointment_balance:
        appointment_balance = AppointmentBalance(
            patient_id=patient_id,
            next_appointment_date=appointment_date,
            next_appointment_time=appointment_time,
            balance=0.0,
            next_balance=next_balance,
            required_payment_before_signing=0.0,
            isPaid="unpaid"
        )
        db.session.add(appointment_balance)
    else:
        appointment_balance.next_appointment_date = appointment_date
        appointment_balance.next_appointment_time = appointment_time
        appointment_balance.next_balance = next_balance
        appointment_balance.isPaid = "unpaid"

    try:
        db.session.commit()
        return jsonify({
            "message": "Next appointment updated successfully",
            "appointment_balance": appointment_balance.to_json()
        }), 200
    except Exception:
        db.session.rollback()
        app.logger.exception("Failed to update next appointment")
        return jsonify({
            "message": "Failed to update next appointment"
        }), 500



@app.route("/get_monthly_revenue", methods=["GET"])
def get_monthly_revenue():
    # Months and the year are the clinic's, not the server clock's.
    today = clinic_now()
    start_of_year = datetime(today.year, 1, 1)
    start_of_next_year = datetime(today.year + 1, 1, 1)

    # payment_date is stored in UTC, so shift the year's edges to UTC.
    payments = db.session.query(
        Payment.payment_date,
        Payment.amount
    ).filter(
        Payment.payment_date >= start_of_year - CLINIC_UTC_OFFSET,
        Payment.payment_date < start_of_next_year - CLINIC_UTC_OFFSET
    ).all()

    revenue_by_month = [0.0] * 12

    for payment_date, amount in payments:
        clinic_month = (payment_date + CLINIC_UTC_OFFSET).month
        revenue_by_month[clinic_month - 1] += float(amount or 0)

    revenue_by_month = [round(total, 2) for total in revenue_by_month]

    return jsonify({
        "year": today.year,
        # This month's revenue, as before.
        "monthly_revenue": revenue_by_month[today.month - 1],
        # January to December of this year, for the dashboard chart.
        "revenue_by_month": revenue_by_month
    }), 200
    
@app.route("/save_patient_signature/<int:patient_id>", methods=["POST"])
def save_patient_signature(patient_id):
    patient = db.session.get(Patient, patient_id)

    if not patient:
        return jsonify({
            "message": "Patient not found"
        }), 404

    data = json_body()
    signature = data.get("signature")

    if not signature:
        return jsonify({
            "message": "Signature is required"
        }), 400

    try:
        new_signature = PatientSignature(
            patient_id=patient_id,
            signature=signature
        )

        db.session.add(new_signature)
        db.session.commit()

        return jsonify({
            "message": "Patient signature saved successfully",
            "signature_id": new_signature.id
        }), 201

    except Exception:
        db.session.rollback()

        app.logger.exception(
            "Failed to save patient signature for patient %s",
            patient_id
        )

        return jsonify({
            "message": "Failed to save patient signature"
        }), 500



@app.route(
    "/sign_and_complete_appointment/<int:patient_id>",
    methods=["POST"]
)
def sign_and_complete_appointment(patient_id):
    data = json_body()
    signature = data.get("signature")

    if not signature:
        return jsonify({"message": "Signature is required."}), 400

    try:
        appointment_id = int(data.get("appointment_id"))
    except (ValueError, TypeError):
        return jsonify({
            "message": "Please select the appointment to complete."
        }), 400

    patient = db.session.get(Patient, patient_id)

    if not patient:
        return jsonify({"message": "Patient not found."}), 404

    try:
        # Complete the exact appointment the frontend selected.
        appointment = (
            Appointment.query
            .filter_by(id=appointment_id, patient_id=patient_id)
            .with_for_update()
            .first()
        )

        if not appointment:
            return jsonify({
                "message": "Appointment not found for this patient."
            }), 404

        # The clinic confirms the appointment in Pending Appointments first.
        if appointment.status != "Confirmed":
            return jsonify({
                "message": (
                    "Only appointments confirmed by the clinic can be "
                    "signed. This appointment is "
                    f"{appointment.status.lower()}."
                )
            }), 409

        appointment_balance = (
            AppointmentBalance.query
            .filter_by(patient_id=patient_id)
            .with_for_update()
            .first()
        )

        if not appointment_balance:
            return jsonify({
                "message": (
                    "Patient budget was not found. "
                    "Please set up the patient's budget first."
                )
            }), 404

        main_balance = round(float(appointment_balance.balance or 0), 2)

        # The payment the admin set for this visit.
        amount_due = round(
            float(appointment_balance.required_payment_before_signing or 0),
            2
        )

        if amount_due <= 0:
            return jsonify({
                "message": (
                    "Set the payment for this visit in Required Payment "
                    "Before Signing before the patient signs."
                )
            }), 400

        if amount_due > main_balance:
            return jsonify({
                "message": (
                    f"The payment for this visit (₱{amount_due:,.2f}) is "
                    f"more than the main balance (₱{main_balance:,.2f})."
                )
            }), 400

        payment = Payment(
            patient_id=patient_id,
            appointment_id=appointment.id,
            amount=amount_due
        )
        db.session.add(payment)

        # Take this visit's payment off the main balance. The admin sets
        # the payment again for the next visit.
        appointment_balance.balance = round(main_balance - amount_due, 2)
        appointment_balance.required_payment_before_signing = 0.0
        appointment_balance.isPaid = "paid"

        appointment.status = "Completed"

        # Save the signature and notification in the same transaction.
        new_signature = PatientSignature(
            patient_id=patient_id,
            signature=signature
        )
        db.session.add(new_signature)
        db.session.flush()

        notification = Notification(
            message=(
                f"{patient.name} signed and paid ₱{amount_due:,.2f}."
            ),
            notification_type="payment",
            appointment_id=appointment.id,
            is_read=False
        )
        db.session.add(notification)

        db.session.commit()

        return jsonify({
            "message": "Signature saved, payment recorded, and appointment completed.",
            "signature_id": new_signature.id,
            "payment_id": payment.id,
            "amount_paid": amount_due,
            "appointment": appointment.to_json(),
            "appointment_balance": appointment_balance.to_json()
        }), 200

    except Exception:
        db.session.rollback()
        app.logger.exception(
            "Failed to sign and complete appointment for patient %s",
            patient_id
        )
        return jsonify({
            "message": (
                "Unable to save the signature and record the payment."
            )
        }), 500


#NOTIFICATION ROUTES
# The admin notification bell shows at most this many, newest first.
NOTIFICATION_LIST_LIMIT = 50


@app.route("/get_notifications", methods=["GET"])
def get_notifications():
    notifications = (
        Notification.query
        .order_by(Notification.created_at.desc(), Notification.id.desc())
        .limit(NOTIFICATION_LIST_LIMIT)
        .all()
    )

    return jsonify({
        "notifications": [
            notification.to_json()
            for notification in notifications
        ],
        "total_count": Notification.query.count(),
        "unread_count": Notification.query.filter_by(is_read=False).count()
    }), 200


@app.route("/read_notification/<int:id>", methods=["PATCH"])
def read_notification(id):

    notification = db.session.get(Notification, id)

    if not notification:
        return jsonify({
            "message": "Notification not found"
        }), 404

    notification.is_read = True

    db.session.commit()

    return jsonify({
        "message": "Notification marked as read",
        "notification": notification.to_json()
    }), 200


@app.route("/read_all_notifications", methods=["PATCH"])
def read_all_notifications():

    notifications = Notification.query.filter_by(
        is_read=False
    ).all()

    for notification in notifications:
        notification.is_read = True

    db.session.commit()

    return jsonify({
        "message": "All notifications marked as read"
    }), 200
    

@app.route("/delete_notification/<int:id>", methods=["DELETE"])
def delete_notification(id):

    notification = db.session.get(Notification, id)

    if not notification:
        return jsonify({
            "message": "Notification not found"
        }), 404

    db.session.delete(notification)
    db.session.commit()

    return jsonify({
        "message": "Notification deleted successfully"
    }), 200
    

@app.route("/delete_all_notifications", methods=["DELETE"])
def delete_all_notifications():

    Notification.query.delete()

    db.session.commit()

    return jsonify({
        "message": "All notifications deleted successfully"
    }), 200



# DAILY REPORT ROUTE

@app.route("/get_daily_report", methods=["GET"])
def get_daily_report():
    selected_date = request.args.get("date")

    if not selected_date:
        report_date = clinic_today()
    else:
        try:
            report_date = datetime.strptime(
                selected_date, "%Y-%m-%d"
            ).date()
        except ValueError:
            return jsonify({
                "message": "Invalid date. Use YYYY-MM-DD."
            }), 400

    start_utc = datetime.combine(
        report_date, datetime.min.time()
    ) - CLINIC_UTC_OFFSET

    end_utc = start_utc + timedelta(days=1)
    new_patients = Patient.query.filter(
        Patient.created_at >= start_utc,
        Patient.created_at < end_utc
    ).order_by(
        Patient.created_at.asc()
    ).all()
    
    appointments = Appointment.query.filter_by(
        appointment_date=report_date
    ).order_by(
        Appointment.appointment_time.asc()
    ).all()

    pending_count = sum(
        1 for appointment in appointments
        if appointment.status == "Pending"
    )

    confirmed_count = sum(
        1 for appointment in appointments
        if appointment.status == "Confirmed"
    )

    declined_count = sum(
        1 for appointment in appointments
        if appointment.status == "Declined"
    )

    completed_count = sum(
        1 for appointment in appointments
        if appointment.status == "Completed"
    )

    payments = Payment.query.filter(
        Payment.payment_date >= start_utc,
        Payment.payment_date < end_utc
    ).order_by(
        Payment.payment_date.asc()
    ).all()

    total_revenue = sum(
        payment.amount for payment in payments
    )

    
    return jsonify({
        "report_date": report_date.isoformat(),

        "new_patients": {
            "total": len(new_patients),
            "details": [
                {
                    "id": patient.id,
                    "name": patient.name,
                    "email": patient.email,
                    "created_at": (
                        patient.created_at.isoformat()
                        if patient.created_at
                        else None
                    )
                }
                for patient in new_patients
            ]
        },

        "appointments": {
            "total": len(appointments),
            "pending": pending_count,
            "confirmed": confirmed_count,
            "declined": declined_count,
            "completed": completed_count,
            "details": [
                appointment.to_json()
                for appointment in appointments
            ]
        },

        "payments": {
            "transaction_count": len(payments),
            "total_revenue": round(total_revenue, 2),
            "details": [
                {
                    "payment_id": payment.id,
                    "patient_id": payment.patient_id,
                    "patient_name": payment.patient.name,
                    "amount": payment.amount,
                    "payment_date": (
                        payment.payment_date.isoformat()
                    )
                }
                for payment in payments
            ]
        }
    }), 200
    

@app.route("/update_patient_waiver/<int:patient_id>", methods=["PATCH"])
def update_patient_waiver(patient_id):
    patient = db.session.get(Patient, patient_id)

    if not patient:
        return jsonify({"message": "Patient not found"}), 404

    data = json_body()

    # A real boolean: bool("false") would be True.
    if not isinstance(data.get("waiver_signed"), bool):
        return jsonify({"message": "Waiver status is required"}), 400

    # Saved in the patients.waiver_signed column. Before that column
    # existed, this value was set on the object only and never stored.
    patient.waiver_signed = data["waiver_signed"]

    try:
        db.session.commit()
    except Exception:
        db.session.rollback()
        app.logger.exception("Failed to update waiver for patient %s", patient_id)
        return jsonify({"message": "Failed to update waiver status"}), 500

    return jsonify({
        "message": "Waiver status updated successfully",
        "waiver_signed": patient.waiver_signed
    }), 200

    
#MAIL ROUTES

CLINIC_EMAIL_SIGNATURE = """\
Kind regards,

Swiss Dental Clinic
📍 Ledesma Bldg 11 Jordan Street, Parañaque, Philippines, 1719
📞 (02) 828 4130
📧 analizaborras@yahoo.com
"""


def format_email_date(value):
    return f"{value:%B} {value.day}, {value.year}"


def format_email_time(value):
    return value.strftime("%I:%M %p")


def find_email_patient_and_appointment(data):
    """Look up the patient and appointment an email is about.

    The appointment must belong to the patient. When appointment_id is not
    sent (older frontend calls), the patient's latest appointment is used.
    Returns (patient, appointment, error_response).
    """
    try:
        patient_id = int(data.get("patient_id"))
    except (TypeError, ValueError):
        return None, None, (
            jsonify({"message": "A valid patient_id is required."}), 400
        )

    patient = db.session.get(Patient, patient_id)

    if not patient:
        return None, None, (jsonify({"message": "Patient not found."}), 404)

    query = Appointment.query.filter_by(patient_id=patient.id)

    if data.get("appointment_id") is not None:
        try:
            query = query.filter_by(id=int(data["appointment_id"]))
        except (TypeError, ValueError):
            return None, None, (
                jsonify({"message": "Invalid appointment_id."}), 400
            )

    appointment = query.order_by(Appointment.id.desc()).first()

    if not appointment:
        return None, None, (
            jsonify({"message": "Appointment not found for this patient."}),
            404
        )

    return patient, appointment, None


def send_patient_email(subject, patient, body):
    """Send one email. Returns an error response if sending fails, else None."""
    msg = Message(
        subject=subject,
        sender=app.config["MAIL_USERNAME"],
        recipients=[patient.email],
        body=body
    )

    try:
        mail.send(msg)
    except Exception:
        app.logger.exception(
            "Failed to send %r email to patient %s", subject, patient.id
        )
        return jsonify({
            "message": "The email could not be sent. Please try again later."
        }), 502

    return None


@app.route("/send_reminder_mail", methods=["POST"])
def send_reminder_mail():
    patient, appointment, error = find_email_patient_and_appointment(json_body())

    if error:
        return error

    body = textwrap.dedent(f"""\
        Dear {patient.name},

        This is a friendly reminder that you have an upcoming appointment with Swiss Dental Clinic.

        Appointment Details

        Date: {format_email_date(appointment.appointment_date)}
        Time: {format_email_time(appointment.appointment_time)}
        Reason for Visit: {appointment.reason_for_visit}

        Please arrive 10–15 minutes before your scheduled appointment to ensure a smooth check-in process.

        If you are unable to attend or need to reschedule, please let us know as soon as possible so we can accommodate other patients.

        We look forward to seeing you and providing you with excellent dental care.

        Thank you for choosing Swiss Dental Clinic.

        """) + CLINIC_EMAIL_SIGNATURE

    error = send_patient_email("Appointment Reminder", patient, body)

    if error:
        return error

    # JSON, because the frontend reads the reply with response.json().
    return jsonify({"message": "Reminder email sent successfully."}), 200

@app.route("/send_mail", methods=["POST"])
def send_mail():
    patient, appointment, error = find_email_patient_and_appointment(json_body())

    if error:
        return error

    body = textwrap.dedent(f"""\
        Dear {patient.name},

        Thank you for choosing Swiss Dental Clinic.

        Your appointment has been successfully confirmed. Please find the details below:

        Appointment Details

        Patient Name: {patient.name}
        Date: {format_email_date(appointment.appointment_date)}
        Time: {format_email_time(appointment.appointment_time)}
        Reason for Visit: {appointment.reason_for_visit}

        Please arrive 10–15 minutes before your scheduled appointment to allow time for check-in and any necessary paperwork.

        If you need to reschedule or cancel your appointment, please contact us as soon as possible so we can assist you.

        We look forward to providing you with the best possible dental care.

        """) + CLINIC_EMAIL_SIGNATURE

    error = send_patient_email("Appointment Confirmed!", patient, body)

    if error:
        return error

    return jsonify({"message": "Email sent successfully"}), 200

@app.route("/send_declined_email", methods=["POST"])
def send_declined_email():
    patient, appointment, error = find_email_patient_and_appointment(json_body())

    if error:
        return error

    body = textwrap.dedent(f"""\
        Dear {patient.name},

        Thank you for choosing Swiss Dental Clinic.

        We regret to inform you that your appointment request scheduled for {format_email_date(appointment.appointment_date)} at {format_email_time(appointment.appointment_time)} has been declined.

        This may be due to scheduling conflicts or limited appointment availability. We sincerely apologize for any inconvenience this may cause.

        If you would still like to book an appointment, we encourage you to submit a new appointment request with a different preferred date or time. We would be happy to accommodate you whenever possible.

        If you have any questions or need assistance, please don't hesitate to contact us.

        Thank you for your understanding, and we look forward to serving you in the future.

        """) + CLINIC_EMAIL_SIGNATURE

    error = send_patient_email("Appointment Request Update!", patient, body)

    if error:
        return error

    return jsonify({"message": "Email sent successfully"}), 200


# DATABASE SETUP

def upgrade_database_schema():
    """Create missing tables and columns (see schema.py).

    This runs on import, so it also runs under gunicorn in production, not
    only with `python main.py`.
    """
    try:
        with app.app_context():
            ensure_schema()
    except Exception:
        # Let the app start anyway; the cause is in the logs.
        app.logger.exception("Database schema check failed")


upgrade_database_schema()


if __name__ == "__main__":
    app.run(debug=True)
