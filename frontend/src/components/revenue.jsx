import "../styles/chart.css";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from "chart.js";
import { Line } from "react-chartjs-2";

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
);

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

// revenueByMonth: 12 numbers, January to December of `year`. The dashboard
// loads them from /get_monthly_revenue.
function MonthlyRevenueChart({ revenueByMonth, year }) {
  const chartData = {
    labels: MONTH_LABELS,

    datasets: [
      {
        label: "Monthly Revenue",
        data: Array.isArray(revenueByMonth)
          ? revenueByMonth
          : Array(12).fill(0),

        borderColor: "rgb(199, 8, 8)",
        backgroundColor: "rgba(126, 4, 4, 0.2)",

        fill: true,
        tension: 0.4,

        pointRadius: 4,
        pointHoverRadius: 6,
      },
    ],
  };

  const options = {
    responsive: true,
    maintainAspectRatio: false,

    plugins: {
      legend: {
        position: "top",
      },

      title: {
        display: true,
        text: `Monthly Revenue ${year}`,
      },
    },

    scales: {
      y: {
        beginAtZero: true,
        // Show at least ₱50k, but grow when a month earns more; a fixed
        // max cut those months off the top of the chart.
        suggestedMax: 50000,

        ticks: {
          stepSize: 10000,
          maxTicksLimit: 6,

          callback: (value) => {
            if (value === 0) {
              return "₱0k";
            }

            return `₱${value / 1000}k`;
          },
        },
      },
    },
  };

  return (
    <div className="chart">
      <Line data={chartData} options={options} />
    </div>
  );
}

export default MonthlyRevenueChart;
