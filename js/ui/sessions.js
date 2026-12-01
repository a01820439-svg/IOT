import { setText, setHtml, setClass, toggleClass, els } from '../dom.js';
import { state } from '../state.js';
import { renderActuatorsAndReadings } from './activity.js';
import { escapeHtml, formatDurationFromSeconds, formatDateTime, formatTimeOnly } from '../utils.js';

// Renderiza la tabla interactiva de sesiones con filtro cruzado
export function renderSessionsTable() {
  const sessions = Array.isArray(state.data?.sessions) ? state.data.sessions : [];

  if (state.selectedSessionId !== null) {
    setText(els.selectedSessionPill, `Filtrado por sesión #${state.selectedSessionId}`);
    setClass(
      els.selectedSessionPill,
      'text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40'
    );
    toggleClass(els.btnClearSessionFilter, 'hidden', false);
  } else {
    setText(els.selectedSessionPill, 'Mostrando: Todo el dispositivo');
    setClass(
      els.selectedSessionPill,
      'text-xs px-2.5 py-1 rounded-full bg-lamp-card text-lamp-muted border border-lamp-border'
    );
    toggleClass(els.btnClearSessionFilter, 'hidden', true);
  }

  if (!els.sessionsBody) return;

  if (!sessions.length) {
    setHtml(
      els.sessionsBody,
      `
      <tr>
        <td colspan="6" class="py-6 px-4 text-center text-xs text-lamp-muted">
          No hay sesiones registradas para este dispositivo.
        </td>
      </tr>
    `
    );
    return;
  }

  setHtml(
    els.sessionsBody,
    sessions
      .map((s) => {
        const isSelected = String(state.selectedSessionId) === String(s.id);
        const statusLower = (s.estado || '').toLowerCase();
        const isCompleted = statusLower === 'completada';
        const isAbandoned = statusLower === 'abandonada';

        const badgeClass = isCompleted
          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
          : isAbandoned
            ? 'bg-orange-500/15 text-orange-300 border-orange-500/30'
            : 'bg-amber-500/15 text-amber-300 border-amber-400/30';

        const rowClass = isSelected
          ? 'bg-amber-500/15 hover:bg-amber-500/20 border-l-4 border-l-amber-400'
          : 'hover:bg-lamp-card/80';

        return `
        <tr data-session-id="${escapeHtml(s.id)}" class="${rowClass} transition cursor-pointer">
          <td class="py-3 px-3.5 font-semibold text-lamp-text whitespace-nowrap">#${escapeHtml(s.id ?? '—')}</td>
          <td class="py-3 px-3.5 text-lamp-muted whitespace-nowrap text-xs">
            ${escapeHtml(formatDateTime(s.inicio))} → ${escapeHtml(formatTimeOnly(s.fin))}
          </td>
          <td class="py-3 px-3.5 text-lamp-text whitespace-nowrap">${escapeHtml(s.duracion_planeada_min ?? '—')} min</td>
          <td class="py-3 px-3.5 font-medium text-amber-300 whitespace-nowrap">${escapeHtml(formatDurationFromSeconds(s.segundos_enfocados))}</td>
          <td class="py-3 px-3.5 text-lamp-text whitespace-nowrap">${escapeHtml(s.levantamientos ?? 0)}</td>
          <td class="py-3 px-3.5 whitespace-nowrap">
            <span class="text-xs font-medium px-2.5 py-0.5 rounded-full border ${badgeClass}">
              ${escapeHtml(s.estado || 'activa')}
            </span>
          </td>
        </tr>
      `;
      })
      .join('')
  );

  els.sessionsBody.querySelectorAll('tr[data-session-id]').forEach((tr) => {
    tr.addEventListener('click', () => {
      const rawId = tr.getAttribute('data-session-id');
      if (rawId === null || rawId === '') return;
      const numericId = Number(rawId);
      const nextId = Number.isNaN(numericId) ? rawId : numericId;
      state.selectedSessionId =
        String(state.selectedSessionId) === String(nextId) ? null : nextId;
      renderSessionsTable();
      renderActuatorsAndReadings();
    });
  });
}
