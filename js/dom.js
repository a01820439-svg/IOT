// Helpers null-safe para mutar elementos del DOM sin lanzar errores si alguno falta
export function byId(id) {
  return document.getElementById(id) || null;
}

export function setText(el, value) {
  if (!el) return;
  el.textContent = value === null || value === undefined ? '' : String(value);
}

export function setHtml(el, html) {
  if (!el) return;
  el.innerHTML = html === null || html === undefined ? '' : String(html);
}

export function setClass(el, className) {
  if (!el) return;
  el.className = className || '';
}

export function toggleClass(el, className, force) {
  if (!el || !el.classList || !className) return;
  el.classList.toggle(className, force);
}

// Mapa seguro de referencias del DOM (ninguna propiedad es undefined)
export const els = {
  urlInput: byId('supabase-url-input'),
  keyInput: byId('supabase-key-input'),
  btnSaveConnect: byId('btn-save-connect'),
  btnDemoMode: byId('btn-demo-mode'),
  btnClearCreds: byId('btn-clear-creds'),
  btnRefreshData: byId('btn-refresh-data'),
  refreshIcon: byId('refresh-icon'),
  deviceSelect: byId('device-select'),
  connBadge: byId('connection-status-badge'),
  connText: byId('connection-status-text'),
  diagnosticBanner: byId('diagnostic-banner'),
  // Cabecera y estado
  deviceSubtitle: byId('device-subtitle'),
  deviceLivePill: byId('device-live-pill'),
  deviceLiveLabel: byId('device-live-label'),
  devName: byId('dev-name-display'),
  devLocation: byId('dev-location-display'),
  devFirmware: byId('dev-firmware-badge'),
  devSilent: byId('dev-silent-badge'),
  devStatus: byId('dev-status-display'),
  devLastSeen: byId('dev-last-seen-display'),
  devPreset: byId('dev-pomodoro-preset'),
  phoneBadge: byId('phone-present-badge'),
  phoneDist: byId('phone-distance-display'),
  phoneThreshold: byId('phone-threshold-display'),
  phoneTime: byId('phone-reading-time'),
  devSessionsCount: byId('dev-sessions-count'),
  devReadingsCount: byId('dev-readings-count'),
  devSourceNote: byId('dev-source-note'),
  // KPIs
  kpiFocusTime: byId('kpi-focus-time'),
  kpiFocusSub: byId('kpi-focus-sub'),
  kpiCompletionBadge: byId('kpi-completion-badge'),
  kpiCompletionRatio: byId('kpi-completion-ratio'),
  kpiAbandonedSub: byId('kpi-abandoned-sub'),
  kpiPickupsTotal: byId('kpi-pickups-total'),
  kpiPickupsAvg: byId('kpi-pickups-avg'),
  kpiStreakVal: byId('kpi-streak-value'),
  kpiStreakSub: byId('kpi-streak-sub'),
  // Ambiente
  envOverall: byId('env-overall-status'),
  envTempVal: byId('env-temp-val'),
  envTempLimit: byId('env-temp-limit'),
  envTempFlag: byId('env-temp-flag'),
  envTempBar: byId('env-temp-bar'),
  envHumVal: byId('env-hum-val'),
  envHumFlag: byId('env-hum-flag'),
  envHumBar: byId('env-hum-bar'),
  envLightVal: byId('env-light-val'),
  envLightLimit: byId('env-light-limit'),
  envLightFlag: byId('env-light-flag'),
  envLightBar: byId('env-light-bar'),
  // Gráfica e insights
  btnChartSessions: byId('btn-chart-sessions'),
  btnChartEnv: byId('btn-chart-environment'),
  chartSubtitle: byId('chart-subtitle'),
  chartCanvas: byId('overdrive-chart') || byId('overdrive-chart-fallback'),
  insightsContainer: byId('insights-container'),
  // Sesiones, actuadores y lecturas
  selectedSessionPill: byId('selected-session-pill'),
  btnClearSessionFilter: byId('btn-clear-session-filter'),
  sessionsBody: byId('sessions-table-body'),
  actuatorsTimeline: byId('actuators-timeline'),
  actuatorsCountBadge: byId('actuators-count-badge'),
  actuatorsFilterSub: byId('actuators-filter-subtitle'),
  readingsList: byId('readings-list'),
  readingsCountBadge: byId('readings-count-badge'),
  readingsFilterSub: byId('readings-filter-subtitle'),
};
