import { renderActuatorsAndReadings } from './activity.js';
import { renderChart } from './chart.js';
import { renderEnvironment } from './environment.js';
import { renderHeaderAndLiveState } from './header.js';
import { renderInsights } from './insights.js';
import { renderKpis } from './kpis.js';
import { renderSessionsTable } from './sessions.js';

export function renderAll() {
  renderHeaderAndLiveState();
  renderKpis();
  renderEnvironment();
  renderInsights();
  renderChart();
  renderSessionsTable();
  renderActuatorsAndReadings();
}
