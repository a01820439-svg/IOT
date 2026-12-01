import { setText, els } from '../dom.js';
import { state } from '../state.js';
import { formatDurationFromSeconds, computeStreakDays } from '../utils.js';

// Renderiza las 4 tarjetas KPI de enfoque y disciplina
export function renderKpis() {
  const { sessions, streakInfo, dailyFocus } = state.data || {};
  const list = Array.isArray(sessions) ? sessions : [];

  const totalSeconds = list.reduce(
    (acc, s) => acc + (Number(s.segundos_enfocados) || 0),
    0
  );
  const completedCount = list.filter(
    (s) => (s.estado || '').toLowerCase() === 'completada'
  ).length;
  const abandonedCount = list.filter(
    (s) => (s.estado || '').toLowerCase() === 'abandonada'
  ).length;
  const totalSessions = list.length;
  const completionRate =
    totalSessions > 0 ? Math.round((completedCount / totalSessions) * 100) : 0;

  const totalPickups = list.reduce(
    (acc, s) => acc + (Number(s.levantamientos) || 0),
    0
  );
  const avgPickups = totalSessions > 0 ? (totalPickups / totalSessions).toFixed(1) : '0.0';

  const viewStreak =
    streakInfo?.racha_dias ?? streakInfo?.racha_actual ?? streakInfo?.dias_racha ?? null;
  const streakDays = viewStreak !== null ? Number(viewStreak) : computeStreakDays(list);

  setText(els.kpiFocusTime, formatDurationFromSeconds(totalSeconds));
  setText(
    els.kpiFocusSub,
    `${totalSeconds.toLocaleString('es-MX')} segundos acumulados en ${totalSessions} sesiones`
  );

  setText(els.kpiCompletionBadge, `${completionRate}%`);
  setText(els.kpiCompletionRatio, `${completedCount} / ${totalSessions}`);
  setText(
    els.kpiAbandonedSub,
    `${abandonedCount} abandonadas · ${Math.max(0, totalSessions - completedCount - abandonedCount)} otras`
  );

  setText(els.kpiPickupsTotal, totalPickups.toLocaleString('es-MX'));
  setText(els.kpiPickupsAvg, `${avgPickups} levantamientos promedio por sesión`);

  setText(els.kpiStreakVal, `${streakDays} ${streakDays === 1 ? 'día' : 'días'}`);
  setText(
    els.kpiStreakSub,
    Array.isArray(dailyFocus) && dailyFocus.length > 0
      ? `Incluye métricas de v_enfoque_diario (${dailyFocus.length} registros)`
      : 'Días consecutivos con sesiones completadas'
  );
}
