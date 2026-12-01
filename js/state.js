import { STORAGE_DEVICE_KEY } from './config.js';

// Estado reactivo del dashboard
export const state = {
  useDemo: true,
  selectedDevice: localStorage.getItem(STORAGE_DEVICE_KEY) || 'OVERDRIVE-SIM',
  selectedSessionId: null,
  chartTab: 'sessions',
  chartInstance: null,
  data: {
    device: null,
    deviceView: null,
    config: null,
    sessions: [],
    readings: [],
    actuators: [],
    dailyFocus: [],
    streakInfo: null,
    diagnostics: [],
  },
};
