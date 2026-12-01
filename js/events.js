import { STORAGE_URL_KEY, STORAGE_KEY_KEY, STORAGE_MODE_KEY, STORAGE_DEVICE_KEY } from './config.js';
import { loadDashboardData } from './data/supabase.js';
import { setClass, els } from './dom.js';
import { state } from './state.js';
import { renderActuatorsAndReadings } from './ui/activity.js';
import { renderChart } from './ui/chart.js';
import { updateConnectionBanner } from './ui/connection.js';
import { renderSessionsTable } from './ui/sessions.js';

// Inicialización de credenciales guardadas y eventos de interfaz
export function initEvents() {
  const savedUrl = localStorage.getItem(STORAGE_URL_KEY) || '';
  const savedKey = localStorage.getItem(STORAGE_KEY_KEY) || '';
  const savedDemo = localStorage.getItem(STORAGE_MODE_KEY);

  if (els.urlInput) els.urlInput.value = savedUrl;
  if (els.keyInput) els.keyInput.value = savedKey;

  state.useDemo = !(savedDemo === 'false' && savedUrl && savedKey);

  els.btnSaveConnect?.addEventListener('click', async () => {
    const url = (els.urlInput?.value || '').trim();
    const key = (els.keyInput?.value || '').trim();

    if (!url || !key) {
      updateConnectionBanner(
        false,
        'Ingresa tanto la SUPABASE_URL como la SUPABASE_PUBLISHABLE_KEY antes de conectar.'
      );
      return;
    }

    localStorage.setItem(STORAGE_URL_KEY, url);
    localStorage.setItem(STORAGE_KEY_KEY, key);
    localStorage.setItem(STORAGE_MODE_KEY, 'false');
    state.useDemo = false;
    state.selectedSessionId = null;
    await loadDashboardData();
  });

  els.btnDemoMode?.addEventListener('click', async () => {
    localStorage.setItem(STORAGE_MODE_KEY, 'true');
    state.useDemo = true;
    state.selectedSessionId = null;
    await loadDashboardData();
  });

  els.btnClearCreds?.addEventListener('click', async () => {
    localStorage.removeItem(STORAGE_URL_KEY);
    localStorage.removeItem(STORAGE_KEY_KEY);
    localStorage.setItem(STORAGE_MODE_KEY, 'true');
    if (els.urlInput) els.urlInput.value = '';
    if (els.keyInput) els.keyInput.value = '';
    state.useDemo = true;
    state.selectedSessionId = null;
    await loadDashboardData();
  });

  els.deviceSelect?.addEventListener('change', async (e) => {
    state.selectedDevice = e.target.value;
    state.selectedSessionId = null;
    localStorage.setItem(STORAGE_DEVICE_KEY, state.selectedDevice);
    await loadDashboardData();
  });

  els.btnRefreshData?.addEventListener('click', async () => {
    await loadDashboardData();
  });

  els.btnClearSessionFilter?.addEventListener('click', () => {
    state.selectedSessionId = null;
    renderSessionsTable();
    renderActuatorsAndReadings();
  });

  els.btnChartSessions?.addEventListener('click', () => {
    state.chartTab = 'sessions';
    setClass(
      els.btnChartSessions,
      'px-3 py-1 rounded-lg text-xs font-semibold bg-amber-500 text-stone-950 transition cursor-pointer'
    );
    setClass(
      els.btnChartEnv,
      'px-3 py-1 rounded-lg text-xs font-medium text-lamp-muted hover:text-lamp-text transition cursor-pointer'
    );
    renderChart();
  });

  els.btnChartEnv?.addEventListener('click', () => {
    state.chartTab = 'environment';
    setClass(
      els.btnChartEnv,
      'px-3 py-1 rounded-lg text-xs font-semibold bg-amber-500 text-stone-950 transition cursor-pointer'
    );
    setClass(
      els.btnChartSessions,
      'px-3 py-1 rounded-lg text-xs font-medium text-lamp-muted hover:text-lamp-text transition cursor-pointer'
    );
    renderChart();
  });
}
