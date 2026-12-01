import { setText, els } from '../dom.js';
import { state } from '../state.js';
import { formatTimeOnly } from '../utils.js';

// Renderiza o actualiza la gráfica con Chart.js de forma segura
export function renderChart() {
  if (!els.chartCanvas || typeof Chart === 'undefined') return;
  const ctx = els.chartCanvas.getContext('2d');
  if (!ctx) return;

  if (state.chartInstance) {
    state.chartInstance.destroy();
    state.chartInstance = null;
  }

  const sessions = Array.isArray(state.data?.sessions) ? state.data.sessions : [];
  const readings = Array.isArray(state.data?.readings) ? state.data.readings : [];

  if (state.chartTab === 'sessions') {
    setText(els.chartSubtitle, 'Minutos enfocados por sesión (en orden cronológico)');
    const orderedSessions = [...sessions].slice(0, 12).reverse();

    const labels = orderedSessions.map((s, idx) => `#${s.id ?? idx + 1}`);
    const focusMinutes = orderedSessions.map((s) =>
      Number(((Number(s.segundos_enfocados) || 0) / 60).toFixed(1))
    );
    const plannedMinutes = orderedSessions.map(
      (s) => Number(s.duracion_planeada_min) || 25
    );

    state.chartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Minutos enfocados',
            data: focusMinutes,
            backgroundColor: 'rgba(245, 158, 11, 0.78)',
            borderColor: '#fbbf24',
            borderWidth: 1,
            borderRadius: 6,
          },
          {
            label: 'Duración planeada (min)',
            data: plannedMinutes,
            type: 'line',
            borderColor: '#10b981',
            backgroundColor: 'rgba(16, 185, 129, 0.15)',
            borderWidth: 2,
            tension: 0.3,
            pointRadius: 3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            labels: { color: '#d6cbbd', font: { size: 11 } },
          },
        },
        scales: {
          x: {
            ticks: { color: '#a89c8e', font: { size: 11 } },
            grid: { color: 'rgba(255,255,255,0.04)' },
          },
          y: {
            beginAtZero: true,
            ticks: { color: '#a89c8e', font: { size: 11 } },
            grid: { color: 'rgba(255,255,255,0.06)' },
          },
        },
      },
    });
  } else {
    setText(
      els.chartSubtitle,
      'Evolución reciente de temperatura (°C) e iluminación (%) en lecturas'
    );
    const orderedReadings = [...readings].slice(0, 15).reverse();

    const labels = orderedReadings.map((r) => formatTimeOnly(r.registrado_en));
    const temps = orderedReadings.map((r) =>
      r.temperatura_c !== null && r.temperatura_c !== undefined
        ? Number(r.temperatura_c)
        : null
    );
    const lights = orderedReadings.map((r) =>
      r.luz_pct !== null && r.luz_pct !== undefined ? Number(r.luz_pct) : null
    );

    state.chartInstance = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'Temperatura (°C)',
            data: temps,
            borderColor: '#f97316',
            backgroundColor: 'rgba(249, 115, 22, 0.16)',
            borderWidth: 2,
            tension: 0.35,
            yAxisID: 'y',
          },
          {
            label: 'Iluminación (%)',
            data: lights,
            borderColor: '#fbbf24',
            backgroundColor: 'rgba(251, 191, 36, 0.14)',
            borderWidth: 2,
            tension: 0.35,
            yAxisID: 'y1',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            labels: { color: '#d6cbbd', font: { size: 11 } },
          },
        },
        scales: {
          x: {
            ticks: { color: '#a89c8e', font: { size: 10 }, maxRotation: 0 },
            grid: { color: 'rgba(255,255,255,0.04)' },
          },
          y: {
            type: 'linear',
            position: 'left',
            ticks: { color: '#fdba74', font: { size: 11 } },
            grid: { color: 'rgba(255,255,255,0.06)' },
          },
          y1: {
            type: 'linear',
            position: 'right',
            min: 0,
            max: 100,
            ticks: { color: '#fde047', font: { size: 11 } },
            grid: { drawOnChartArea: false },
          },
        },
      },
    });
  }
}
