from datetime import date, datetime, time, timedelta

from sqlalchemy import inspect, text
from werkzeug.security import generate_password_hash

import main
from models import (
    Appointment,
    AppointmentBalance,
    Notification,
    Patient,
    PatientSignature,
    Payment,
    ToothRecord,
    User,
)
from schema import ensure_schema

db = main.db


# HELPERS

def add_patient(**overrides):
    values = {
        "name": "Juan Dela Cruz",
        "email": "juan@example.com",
        "birthdate": date(1990, 5, 17),
        "age": 35,
        "gender": "Male",
        "contact_num": "+63 912 345 6789",
        "address": "1 Example Street",
        "weight": 70,
        "height": 5.6,
    }
    values.update(overrides)
    patient = Patient(**values)
    db.session.add(patient)
    db.session.commit()
    return patient


def add_appointment(patient, day, slot="10:00", status="Pending"):
    appointment = Appointment(
        patient_id=patient.id,
        appointment_date=day,
        appointment_time=datetime.strptime(slot, "%H:%M").time(),
        reason_for_visit="Cleaning",
        status=status,
    )
    db.session.add(appointment)
    db.session.commit()
    return appointment


def patient_payload(**overrides):
    payload = {
        "name": "Maria Santos",
        "email": "maria@example.com",
        "birthdate": "1992-03-04",
        "age": 33,
        "gender": "Female",
        "contact_num": "0917 000 1111",
        "address": "2 Example Street",
        "weight": 55,
        "height": 5.2,
    }
    payload.update(overrides)
    return payload


def freeze_utc(monkeypatch, moment):
    monkeypatch.setattr(main, "utc_now", lambda: moment)


def log_in_admin(client):
    if not User.query.filter_by(user_name="admin").first():
        db.session.add(User(
            user_name="admin",
            password=generate_password_hash("correct-password"),
        ))
        db.session.commit()

    response = client.post("/verify_login", json={
        "user_name": "admin", "password": "correct-password"
    })
    assert response.status_code == 200


# WAIVER

def test_waiver_status_is_saved(client):
    patient = add_patient()

    response = client.patch(
        f"/update_patient_waiver/{patient.id}", json={"waiver_signed": True}
    )
    assert response.status_code == 200

    patients = client.get("/get_patients").get_json()["patients"]
    assert patients[0]["waiver_signed"] is True


def test_waiver_status_must_be_a_boolean(client):
    patient = add_patient()

    response = client.patch(
        f"/update_patient_waiver/{patient.id}", json={"waiver_signed": "false"}
    )

    assert response.status_code == 400
    assert db.session.get(Patient, patient.id).waiver_signed is False


def test_schema_upgrade_adds_missing_columns(app):
    # Recreate two tables the way databases from older versions have them.
    with db.engine.begin() as connection:
        connection.execute(text("DROP TABLE patients"))
        connection.execute(text("DROP TABLE payment"))
        connection.execute(text(
            "CREATE TABLE patients (id INTEGER PRIMARY KEY, name VARCHAR(80))"
        ))
        connection.execute(text(
            "CREATE TABLE payment (id INTEGER PRIMARY KEY, amount FLOAT)"
        ))

    ensure_schema()
    ensure_schema()  # running it again is harmless

    inspector = inspect(db.engine)
    patient_columns = {c["name"] for c in inspector.get_columns("patients")}
    payment_columns = {c["name"] for c in inspector.get_columns("payment")}
    assert "waiver_signed" in patient_columns
    assert "appointment_id" in payment_columns


# EMAILS

def test_reminder_email_returns_json_for_the_selected_appointment(
    client, sent_emails
):
    patient = add_patient()
    first = add_appointment(patient, date(2027, 1, 15), "09:00", "Confirmed")
    add_appointment(patient, date(2027, 2, 20), "14:00", "Pending")

    response = client.post("/send_reminder_mail", json={
        "patient_id": patient.id,
        "appointment_id": first.id,
    })

    assert response.status_code == 200
    assert response.get_json()["message"] == "Reminder email sent successfully."
    body = sent_emails[0].body
    assert "Date: January 15, 2027" in body
    assert "Time: 09:00 AM" in body
    assert body.startswith("Dear Juan Dela Cruz,")
    assert not any(line.startswith(" ") for line in body.splitlines())


def test_confirmation_email_uses_the_given_appointment(client, sent_emails):
    patient = add_patient()
    confirmed = add_appointment(patient, date(2027, 1, 15), "09:00", "Confirmed")
    add_appointment(patient, date(2027, 2, 20), "14:00", "Pending")

    response = client.post("/send_mail", json={
        "patient_id": patient.id,
        "appointment_id": confirmed.id,
    })

    assert response.status_code == 200
    assert "Date: January 15, 2027" in sent_emails[0].body


def test_email_without_appointment_id_uses_latest_appointment(
    client, sent_emails
):
    patient = add_patient()
    add_appointment(patient, date(2027, 1, 15), "09:00")
    add_appointment(patient, date(2027, 2, 20), "14:00")

    response = client.post("/send_declined_email", json={"patient_id": patient.id})

    assert response.status_code == 200
    assert "February 20, 2027 at 02:00 PM" in sent_emails[0].body


def test_email_for_another_patients_appointment_is_rejected(
    client, sent_emails
):
    patient = add_patient()
    other = add_patient(name="Other Person", email="other@example.com")
    others_appointment = add_appointment(other, date(2027, 1, 15))

    response = client.post("/send_mail", json={
        "patient_id": patient.id,
        "appointment_id": others_appointment.id,
    })

    assert response.status_code == 404
    assert sent_emails == []


def test_email_for_unknown_patient_returns_json_404(client, sent_emails):
    response = client.post("/send_reminder_mail", json={
        "patient_id": 999,
        "appointment_id": 1,
    })

    assert response.status_code == 404
    assert response.get_json()["message"] == "Patient not found."


def test_email_send_failure_returns_json_error(client, monkeypatch):
    patient = add_patient()
    add_appointment(patient, date(2027, 1, 15))

    def fail(message):
        raise OSError("SMTP server unavailable")

    monkeypatch.setattr(main.mail, "send", fail)

    response = client.post("/send_mail", json={"patient_id": patient.id})

    assert response.status_code == 502
    assert "could not be sent" in response.get_json()["message"]


# PATIENT REGISTRATION

def test_new_patient_is_created(anonymous_client):
    response = anonymous_client.post("/new_patients", json=patient_payload())

    assert response.status_code == 201
    assert response.get_json()["booking_token"]


def test_new_patient_rejects_invalid_values(anonymous_client):
    future = (main.clinic_today() + timedelta(days=1)).isoformat()
    invalid_payloads = [
        patient_payload(age="abc"),
        patient_payload(age=200),
        patient_payload(age=30.5),
        patient_payload(weight="nan"),
        patient_payload(height="x" * 11),
        patient_payload(birthdate=future),
        patient_payload(birthdate="not a date"),
        patient_payload(email="not-an-email"),
        patient_payload(name="x" * 81),
        patient_payload(address="x" * 101),
    ]

    for payload in invalid_payloads:
        response = anonymous_client.post("/new_patients", json=payload)
        assert response.status_code == 400, payload

    assert Patient.query.count() == 0


def test_public_registration_does_not_reveal_existing_patient(anonymous_client):
    add_patient()

    response = anonymous_client.post("/new_patients", json=patient_payload(
        name="juan  dela cruz",
        contact_num="+63-912-345-6789",
    ))

    data = response.get_json()
    assert response.status_code == 409
    assert data["existing_patient"] is True
    assert "patient" not in data
    assert "booking_token" not in data


def test_authenticated_walkin_can_reuse_existing_patient(client):
    patient = add_patient()

    response = client.post("/new_patients", json=patient_payload(
        name="Juan Dela Cruz",
        email="juan@example.com",
        birthdate="1990-05-17",
        contact_num="0999 999 9999",
    ))

    assert response.status_code == 200
    assert response.get_json()["patient"]["id"] == patient.id


def test_mysql_appointment_slot_lock_is_released(app, monkeypatch):
    class FakeResult:
        def scalar(self):
            return 1

    class FakeConnection:
        def __init__(self):
            self.statements = []
            self.closed = False

        def execute(self, statement, parameters):
            self.statements.append(str(statement))
            return FakeResult()

        def close(self):
            self.closed = True

    connection = FakeConnection()
    monkeypatch.setattr(main.db.engine.dialect, "name", "mysql")
    monkeypatch.setattr(main.db.engine, "connect", lambda: connection)

    with app.app_context():
        with main.appointment_slot_lock(date(2027, 1, 15), time(10, 0)) as acquired:
            assert acquired is True

    assert any("GET_LOCK" in statement for statement in connection.statements)
    assert any("RELEASE_LOCK" in statement for statement in connection.statements)
    assert connection.closed is True


def test_mysql_appointment_slot_lock_reports_timeout(app, monkeypatch):
    class FakeResult:
        def scalar(self):
            return 0

    class FakeConnection:
        def __init__(self):
            self.statements = []
            self.closed = False

        def execute(self, statement, parameters):
            self.statements.append(str(statement))
            return FakeResult()

        def close(self):
            self.closed = True

    connection = FakeConnection()
    monkeypatch.setattr(main.db.engine.dialect, "name", "mysql")
    monkeypatch.setattr(main.db.engine, "connect", lambda: connection)

    with app.app_context():
        with main.appointment_slot_lock(date(2027, 1, 15), time(10, 0)) as acquired:
            assert acquired is False

    assert any("GET_LOCK" in statement for statement in connection.statements)
    assert not any("RELEASE_LOCK" in statement for statement in connection.statements)
    assert connection.closed is True


# APPOINTMENT REQUESTS

def test_new_appointment_validates_date_and_time_slot(client, anonymous_client):
    patient = add_patient()
    next_week = (main.clinic_today() + timedelta(days=7)).isoformat()
    yesterday = (main.clinic_today() - timedelta(days=1)).isoformat()

    registration = anonymous_client.post("/new_patients", json=patient_payload(
        name="Public Booking Test",
        email="public-booking@example.com",
        contact_num="09170002222",
    ))
    token = registration.get_json()["booking_token"]

    def book(day, slot):
        return client.post("/new_appointment", json={
            "booking_token": token,
            "appointment_date": day,
            "appointment_time": slot,
            "reason_for_visit": "Cleaning",
        })

    assert book(yesterday, "10:00").status_code == 400
    assert book(next_week, "09:30").status_code == 400
    assert book(next_week, "20:00").status_code == 400
    assert book(next_week, "10:00").status_code == 201
    assert book(next_week, "10:00").status_code == 409


def test_new_appointment_rejects_invalid_booking_token(anonymous_client):
    response = anonymous_client.post("/new_appointment", json={
        "booking_token": "invalid-token",
        "appointment_date": "2027-01-15",
        "appointment_time": "10:00",
        "reason_for_visit": "Cleaning",
    })

    assert response.status_code == 400


def test_taken_times_validates_the_date(client):
    patient = add_patient()
    add_appointment(patient, date(2027, 1, 15), "11:00")

    assert client.get("/get_taken_times/not-a-date").status_code == 400

    response = client.get("/get_taken_times/2027-01-15")
    assert response.status_code == 200
    assert response.get_json()["taken_times"] == ["11:00"]


# DELETING PATIENTS

def test_patient_with_appointments_is_kept(client):
    patient = add_patient()
    add_appointment(patient, date(2027, 1, 15))

    response = client.delete(f"/delete_patients/{patient.id}")

    assert response.status_code == 409
    assert db.session.get(Patient, patient.id) is not None


def test_patient_with_dental_or_payment_records_is_kept(client):
    with_tooth = add_patient()
    db.session.add(ToothRecord(
        patient_id=with_tooth.id, tooth_number=11,
        condition="Cavity", treatment="Filling", notes="x",
    ))
    with_balance = add_patient(name="Balance Only", email="b@example.com")
    db.session.add(AppointmentBalance(patient_id=with_balance.id, balance=100))
    with_signature = add_patient(name="Signed Only", email="s@example.com")
    db.session.add(PatientSignature(patient_id=with_signature.id, signature="x"))
    db.session.commit()

    for patient in (with_tooth, with_balance, with_signature):
        response = client.delete(f"/delete_patients/{patient.id}")
        assert response.status_code == 409

    assert Patient.query.count() == 3


def test_patient_without_any_records_is_deleted(client):
    patient = add_patient()

    response = client.delete(f"/delete_patients/{patient.id}")

    assert response.status_code == 200
    assert Patient.query.count() == 0


# LISTS

def test_empty_lists_are_not_errors(client):
    patients = client.get("/get_patients")
    confirmed = client.get("/get_confirmed_appointments")

    assert patients.status_code == 200
    assert patients.get_json()["patients"] == []
    assert confirmed.status_code == 200
    assert confirmed.get_json()["confirmed_appointments"] == []
    assert confirmed.get_json()["appointment_count"] == 0


# NOTIFICATIONS

def add_notification(message, created_at, is_read=False):
    notification = Notification(
        message=message,
        notification_type="appointment",
        is_read=is_read,
        created_at=created_at,
    )
    db.session.add(notification)
    db.session.commit()
    return notification


def test_notifications_are_listed_newest_first_with_counts(client):
    add_notification("older", datetime(2026, 12, 1, 8, 0), is_read=True)
    add_notification("newer", datetime(2026, 12, 2, 8, 0))

    response = client.get("/get_notifications")

    assert response.status_code == 200
    data = response.get_json()
    assert [item["message"] for item in data["notifications"]] == [
        "newer",
        "older",
    ]
    assert data["total_count"] == 2
    assert data["unread_count"] == 1


def test_notification_list_is_limited_but_counts_are_not(client):
    extra = 3
    for number in range(main.NOTIFICATION_LIST_LIMIT + extra):
        add_notification(
            f"request {number}",
            datetime(2026, 12, 1) + timedelta(minutes=number),
        )

    data = client.get("/get_notifications").get_json()

    assert len(data["notifications"]) == main.NOTIFICATION_LIST_LIMIT
    assert data["notifications"][0]["message"] == (
        f"request {main.NOTIFICATION_LIST_LIMIT + extra - 1}"
    )
    assert data["total_count"] == main.NOTIFICATION_LIST_LIMIT + extra
    assert data["unread_count"] == main.NOTIFICATION_LIST_LIMIT + extra


def test_appointment_request_adds_an_unread_notification(client, anonymous_client):
    patient = add_patient()
    next_week = (main.clinic_today() + timedelta(days=7)).isoformat()

    registration = anonymous_client.post("/new_patients", json=patient_payload(
        name="Notification Booking Test",
        email="notification-booking@example.com",
        contact_num="09170003333",
    ))
    assert registration.status_code == 201
    anonymous_client.post("/new_appointment", json={
        "booking_token": registration.get_json()["booking_token"],
        "appointment_date": next_week,
        "appointment_time": "10:00",
        "reason_for_visit": "Cleaning",
    })

    data = client.get("/get_notifications").get_json()
    assert data["unread_count"] == 1
    assert data["notifications"][0]["notification_type"] == "appointment"


def walk_in_payload(patient):
    return {
        "patient_id": patient.id,
        "appointment_date": (
            main.clinic_today() + timedelta(days=7)
        ).isoformat(),
        "appointment_time": "10:00",
        "reason_for_visit": "Cleaning",
        "status": "Confirmed",
    }


def test_admin_walk_in_is_confirmed_without_a_notification(client):
    patient = add_patient()
    log_in_admin(client)

    response = client.post("/new_appointment", json=walk_in_payload(patient))

    assert response.status_code == 201
    assert response.get_json()["appointment"]["status"] == "Confirmed"
    assert Appointment.query.one().status == "Confirmed"
    assert Notification.query.count() == 0


def test_confirmed_booking_needs_an_admin_session(app):
    patient = add_patient()
    anonymous = app.test_client()

    response = anonymous.post("/new_appointment", json=walk_in_payload(patient))

    assert response.status_code == 401
    assert "log in" in response.get_json()["message"]
    assert Appointment.query.count() == 0


def test_signed_visit_adds_a_payment_notification(client):
    patient = add_patient()
    appointment = add_appointment(
        patient, main.clinic_today(), status="Confirmed"
    )
    db.session.add(AppointmentBalance(
        patient_id=patient.id,
        balance=1000,
        required_payment_before_signing=250,
    ))
    db.session.commit()

    response = client.post(
        f"/sign_and_complete_appointment/{patient.id}",
        json={"signature": "data:image/png;base64,AAAA",
              "appointment_id": appointment.id},
    )

    assert response.status_code == 200
    notification = Notification.query.one()
    assert notification.notification_type == "payment"
    assert notification.appointment_id == appointment.id
    assert Payment.query.one().amount == 250
    assert AppointmentBalance.query.one().balance == 750


# CLINIC TIME ZONE

def test_todays_appointments_use_the_clinic_date(client, monkeypatch):
    # 18:00 UTC on 3 December is 02:00 on 4 December in the Philippines.
    freeze_utc(monkeypatch, datetime(2026, 12, 3, 18, 0))
    patient = add_patient()
    add_appointment(patient, date(2026, 12, 3), "10:00", "Confirmed")
    add_appointment(patient, date(2026, 12, 4), "11:00", "Confirmed")

    data = client.get("/get_todays_appointments").get_json()

    assert [a["appointment_date"] for a in data["appointments"]] == ["2026-12-04"]


def test_monthly_revenue_uses_the_clinic_month(client, monkeypatch):
    freeze_utc(monkeypatch, datetime(2026, 12, 3, 4, 0))
    patient = add_patient()
    db.session.add_all([
        # 1 December, 01:00 in the Philippines: December revenue.
        Payment(patient_id=patient.id, amount=500,
                payment_date=datetime(2026, 11, 30, 17, 0)),
        # 30 November, 23:00 in the Philippines: November revenue.
        Payment(patient_id=patient.id, amount=200,
                payment_date=datetime(2026, 11, 30, 15, 0)),
    ])
    db.session.commit()

    data = client.get("/get_monthly_revenue").get_json()

    assert data["monthly_revenue"] == 500


def test_revenue_by_month_covers_the_clinic_year(client, monkeypatch):
    freeze_utc(monkeypatch, datetime(2026, 12, 3, 4, 0))
    patient = add_patient()
    db.session.add_all([
        Payment(patient_id=patient.id, amount=100,
                payment_date=datetime(2026, 2, 10, 2, 0)),
        Payment(patient_id=patient.id, amount=50.25,
                payment_date=datetime(2026, 2, 20, 2, 0)),
        # 1 January 2026, 07:00 in the Philippines: this year.
        Payment(patient_id=patient.id, amount=300,
                payment_date=datetime(2025, 12, 31, 23, 0)),
        # 31 December 2025, 23:00 in the Philippines: last year.
        Payment(patient_id=patient.id, amount=999,
                payment_date=datetime(2025, 12, 31, 15, 0)),
    ])
    db.session.commit()

    data = client.get("/get_monthly_revenue").get_json()

    assert data["year"] == 2026
    assert len(data["revenue_by_month"]) == 12
    assert data["revenue_by_month"][0] == 300
    assert data["revenue_by_month"][1] == 150.25
    assert sum(data["revenue_by_month"]) == 450.25
    assert data["monthly_revenue"] == 0


# LOGIN AND ERRORS

def test_login_does_not_reveal_which_usernames_exist(client):
    unknown_user = client.post("/verify_login", json={
        "user_name": "nobody", "password": "x"
    })
    wrong_password = client.post("/verify_login", json={
        "user_name": "admin", "password": "wrong"
    })
    correct = client.post("/verify_login", json={
        "user_name": "admin", "password": "correct-password"
    })

    assert unknown_user.status_code == wrong_password.status_code == 401
    assert unknown_user.get_json() == wrong_password.get_json()
    assert correct.status_code == 200


def test_login_rate_limit_returns_json(client):
    main.limiter.enabled = True
    main.limiter.reset()
    try:
        for _ in range(10):
            response = client.post("/verify_login", json={
                "user_name": "nobody", "password": "x"
            })
            assert response.status_code == 401

        response = client.post("/verify_login", json={
            "user_name": "nobody", "password": "x"
        })
    finally:
        main.limiter.enabled = False
        main.limiter.reset()

    assert response.status_code == 429
    assert "Too many requests" in response.get_json()["message"]


def test_unknown_route_returns_json_404(client):
    response = client.get("/no_such_route")

    assert response.status_code == 404
    assert response.get_json()["message"]


# TOOTH RECORDS AND AMOUNTS

def test_tooth_record_validation(client):
    patient = add_patient()
    record = {
        "patient_id": patient.id,
        "tooth_number": 11,
        "condition": "Cavity",
        "treatment": "Filling",
        "notes": "Upper right central incisor",
    }

    assert client.post(
        "/add_tooth_record", json={**record, "notes": ""}
    ).status_code == 400
    assert client.post(
        "/add_tooth_record", json={**record, "tooth_number": 99}
    ).status_code == 400
    assert client.post("/add_tooth_record", json=record).status_code == 201
    assert client.post("/add_tooth_record", json=record).status_code == 409


def test_balance_updates_reject_invalid_amounts(client):
    patient = add_patient()

    assert client.patch(
        f"/update_main_balance/{patient.id}", json={"balance": "nan"}
    ).status_code == 400
    assert client.patch(
        "/update_main_balance/999", json={"balance": 100}
    ).status_code == 404
    assert client.patch(
        f"/update_estimated_treatment_cost/{patient.id}",
        json={"estimated_treatment_cost": "inf"},
    ).status_code == 400

    response = client.patch(
        f"/update_main_balance/{patient.id}", json={"balance": "1500.555"}
    )
    assert response.status_code == 200
    assert response.get_json()["appointment_balance"]["balance"] == 1500.56


def test_admin_api_requires_a_valid_session(app):
    anonymous = app.test_client()
    response = anonymous.get("/get_patients")
    assert response.status_code == 401
    assert response.get_json()["message"] == "Authentication required."


def test_public_booking_token_cannot_be_forged(client):
    response = client.post("/new_appointment", json={
        "booking_token": "not-a-valid-token",
        "appointment_date": (main.clinic_today() + timedelta(days=7)).isoformat(),
        "appointment_time": "10:00",
        "reason_for_visit": "Cleaning",
    })
    assert response.status_code == 400
    assert Appointment.query.count() == 0
