import { useState, useEffect } from "react";
import "../styles/dashboard.css";
import "../styles/dashboard-cards.css";
import MonthlyRevenueChart from "./revenue";
import Walkin from "./walkin";
import GenerateReport from "./generatereport";
import { readJson } from "../utils/api";

function Dashboard() {
  const API_URL = import.meta.env.VITE_API_URL;
  const [openWalkinModal, setOpenWalkinModal] = useState(false);
  const [todaysAppointments, setTodaysAppointments] = useState([]);
  const [todaysAppointmentsCount, setTodaysAppointmentsCount] = useState(0);
  const [pendingAppointmentsCount, setPendingAppointmentsCount] = useState(0);
  const [openReportModal, setOpenReportModal] = useState(false);
  // This month's revenue, and January to December for the chart.
  const [monthlyRevenue, setMonthlyRevenue] = useState(0);
  const [revenueByMonth, setRevenueByMonth] = useState(() =>
    Array(12).fill(0),
  );
  const [revenueYear, setRevenueYear] = useState(() =>
    new Date().getFullYear(),
  );

  async function GetTodaysAppointment() {
    try {
      const response = await fetch(`${API_URL}/get_todays_appointments`, {
        method: "GET",
        credentials: "include",
      });
      const data = await readJson(response);

      if (!response.ok) {
        alert(data.message || "Failed to load today's appointments.");
        return;
      }

      setTodaysAppointments(data.appointments ?? []);
      setTodaysAppointmentsCount(data.total ?? 0);
    } catch (error) {
      console.error("Error fetching today's appointments:", error);
    }
  }

  async function GetPendingAppointments() {
    try {
      const response = await fetch(`${API_URL}/get_pending_appointments`, {
        method: "GET",
        credentials: "include",
      });
      const data = await readJson(response);

      if (!response.ok) {
        alert(data.message || "Failed to load pending appointments.");
        return;
      }

      setPendingAppointmentsCount(data.pending_count ?? 0);
    } catch (error) {
      console.error("Error fetching pending appointments:", error);
    }
  }

  async function GetMonthlyRevenue() {
    try {
      const response = await fetch(`${API_URL}/get_monthly_revenue`, {
        method: "GET",
        credentials: "include",
      });
      const data = await readJson(response);

      if (!response.ok) {
        alert(data.message || "Failed to load the monthly revenue.");
        return;
      }

      const revenue = Number(data.monthly_revenue) || 0;
      let byMonth = Array(12).fill(0);

      if (
        Array.isArray(data.revenue_by_month) &&
        data.revenue_by_month.length === 12
      ) {
        byMonth = data.revenue_by_month.map((value) => Number(value) || 0);
      } else {
        // A backend without revenue_by_month only sends this month.
        byMonth[new Date().getMonth()] = revenue;
      }

      setMonthlyRevenue(revenue);
      setRevenueByMonth(byMonth);
      if (data.year) setRevenueYear(data.year);
    } catch (error) {
      console.error("Error fetching monthly revenue:", error);
    }
  }

  useEffect(() => {
    // These calls fetch dashboard data and update state after their responses.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    GetTodaysAppointment();
    GetPendingAppointments();
    GetMonthlyRevenue();
  // Load the dashboard snapshot once when the dashboard is mounted.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <div className="dashboard-container">
        <div className="dashboard-header-container">
          <div className="dashboard-header">
            <div>
              <h1>Dashboard</h1>
            </div>
            <div className="dashboard-header-p">
              <p>
                Welcome back, Admin. Here is what's happening today at the
                clinic.
              </p>
            </div>
          </div>
          <div className="dashboard-header-buttons">
            <div
              className="dashboard-buttons generate"
              onClick={() => setOpenReportModal(true)}
            >
              <div>
                <img
                  src="/Images/report.png"
                  alt="report-icon"
                  className="dashboard-icons"
                />
              </div>

              <div>
                <h1>Generate Report</h1>
              </div>
            </div>
            <div
              className="dashboard-buttons add"
              onClick={() => setOpenWalkinModal(true)}
            >
              <div>
                <img
                  src="/Images/add.png"
                  alt="add-icon"
                  className="dashboard-icons"
                />
              </div>
              <div>
                <h1>Walk in Appointment</h1>
              </div>
            </div>
          </div>
        </div>
        {/* DASHBOARD CARDS */}
        <div className="dashboard-cards-container">
          <div className="dashboard-cards">
            <div>
              <img
                src="/Images/revenue.png"
                alt="revenue-icon"
                className="dashboard-card-icons"
              />
            </div>
            <div>
              <h1>Monthly Revenue</h1>
            </div>
            <div>
              <h2 className="dashboard-number">
                ₱{monthlyRevenue.toLocaleString()}
              </h2>
            </div>
          </div>
          <div className="dashboard-cards">
            <div>
              <img
                src="/Images/calendar-black.png"
                alt="calendar-icon"
                className="dashboard-card-icons"
              />
            </div>
            <div>
              <h1>Today's Appointment</h1>
            </div>
            <div>
              <h2 className="dashboard-number">{todaysAppointmentsCount}</h2>
            </div>
          </div>
          <div className="dashboard-cards">
            <div>
              <img
                src="/Images/report.png"
                alt="report-icon"
                className="dashboard-card-icons"
              />
            </div>
            <div>
              <h1>Pending Appointments</h1>
            </div>
            <div>
              <h2 className="dashboard-number">{pendingAppointmentsCount}</h2>
            </div>
          </div>
          <div className="dashboard-cards">
            <div>
              <h1>Staff on Duty</h1>
            </div>
            <div>
              <h1>Dr. Analiza Borras</h1>
            </div>
            <div>
              <h1>Head Dentist</h1>
            </div>
          </div>
        </div>
        <div className="dashboard-statistics">
          <div className="chart-card">
            <h2>Monthly Revenue</h2>
            <MonthlyRevenueChart
              revenueByMonth={revenueByMonth}
              year={revenueYear}
            />
          </div>
          <div className="todays-appointment-container">
            <div className="table-title">
              <h2>Today's Appointments</h2>
              <span>{todaysAppointmentsCount} Appointments</span>
            </div>
            <table className="todays-appointment-table">
              <thead>
                <tr>
                  <th>Patient Name</th>
                  <th>Time</th>
                  <th>Treatment</th>
                </tr>
              </thead>

              <tbody>
                {todaysAppointments.length > 0 ? (
                  todaysAppointments.map((appointment) => (
                    <tr key={appointment.id}>
                      <td>{appointment.patient_name}</td>
                      <td>{appointment.appointment_time}</td>
                      <td>{appointment.reason_for_visit}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="3" className="no-data">
                      No appointments scheduled today.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      {openWalkinModal && <Walkin closeModal={setOpenWalkinModal} />}

      {openReportModal && (
        <GenerateReport
          closeModal={() => setOpenReportModal(false)}
          monthlyRevenue={monthlyRevenue}
          todaysAppointmentsCount={todaysAppointmentsCount}
          pendingAppointmentsCount={pendingAppointmentsCount}
          todaysAppointments={todaysAppointments}
        />
      )}
    </>
  );
}
export default Dashboard;
