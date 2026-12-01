import { setText, setHtml, els } from '../dom.js';
import { state } from '../state.js';
import { escapeHtml, formatDateTime } from '../utils.js';

// Renderiza timeline de evento_actuador y lista de lectura filtrada por sesion_id si aplica
export function renderActuatorsAndReadings() {
  const hasFilter = state.selectedSessionId !== null;
  const filterLabel = hasFilter ? `Sesión #${state.selectedSessionId}` : 'Todo el dispositivo';
  const actuators = Array.isArray(state.data?.actuators) ? state.data.actuators : [];
  const readings = Array.isArray(state.data?.readings) ? state.data.readings : [];

  const filteredActuators = hasFilter
    ? actuators.filter((a) => String(a.sesion_id) === String(state.selectedSessionId))
    : actuators;

  const filteredReadings = hasFilter
    ? readings.filter((r) => String(r.sesion_id) === String(state.selectedSessionId))
    : readings;

  setText(
    els.actuatorsFilterSub,
    `Filtro activo: ${filterLabel} · tabla evento_actuador`
  );
  setText(els.actuatorsCountBadge, `${filteredActuators.length} eventos`);

  if (els.actuatorsTimeline) {
    if (!filteredActuators.length) {
      setHtml(
        els.actuatorsTimeline,
        `
        <div class="rounded-xl bg-lamp-card border border-lamp-border p-4 text-xs text-lamp-muted">
          No hay eventos de actuadores para ${escapeHtml(filterLabel)}.
        </div>
      `
      );
    } else {
      setHtml(
        els.actuatorsTimeline,
        filteredActuators
          .slice(0, 25)
          .map(
            (a) => `
          <div class="rounded-xl bg-lamp-card border border-lamp-border/90 p-3.5 flex items-start justify-between gap-3">
            <div class="space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-xs font-semibold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-400/25">
                  ${escapeHtml(a.actuador || 'actuador')}
                </span>
                <span class="text-xs font-semibold text-lamp-text">${escapeHtml(a.accion || '—')}</span>
                ${
                  a.sesion_id !== null && a.sesion_id !== undefined
                    ? `<span class="text-[11px] text-lamp-muted">· sesión #${escapeHtml(a.sesion_id)}</span>`
                    : ''
                }
              </div>
              ${
                a.valor
                  ? `<div class="text-xs text-lamp-muted">Valor: <span class="text-lamp-text">${escapeHtml(a.valor)}</span></div>`
                  : ''
              }
            </div>
            <span class="text-[11px] text-lamp-muted whitespace-nowrap">${escapeHtml(formatDateTime(a.registrado_en))}</span>
          </div>
        `
          )
          .join('')
      );
    }
  }

  setText(els.readingsFilterSub, `Filtro activo: ${filterLabel} · tabla lectura`);
  setText(els.readingsCountBadge, `${filteredReadings.length} lecturas`);

  if (els.readingsList) {
    if (!filteredReadings.length) {
      setHtml(
        els.readingsList,
        `
        <div class="rounded-xl bg-lamp-card border border-lamp-border p-4 text-xs text-lamp-muted">
          No hay lecturas de sensores para ${escapeHtml(filterLabel)}.
        </div>
      `
      );
    } else {
      setHtml(
        els.readingsList,
        filteredReadings
          .slice(0, 25)
          .map((r) => {
            const present =
              r.celular_presente === false ? 'Celular fuera' : 'Celular en base';
            const presentClass =
              r.celular_presente === false
                ? 'bg-orange-500/15 text-orange-300 border-orange-500/30'
                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';

            return `
            <div class="rounded-xl bg-lamp-card border border-lamp-border/90 p-3.5 space-y-2">
              <div class="flex items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full border ${presentClass}">
                    ${present}
                  </span>
                  ${
                    r.sesion_id !== null && r.sesion_id !== undefined
                      ? `<span class="text-[11px] text-lamp-muted">Sesión #${escapeHtml(r.sesion_id)}</span>`
                      : ''
                  }
                </div>
                <span class="text-[11px] text-lamp-muted whitespace-nowrap">${escapeHtml(formatDateTime(r.registrado_en))}</span>
              </div>
              <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div class="bg-lamp-surface rounded-lg px-2.5 py-1.5 border border-lamp-border/70">
                  <span class="text-lamp-muted block text-[10px]">Temp</span>
                  <span class="font-semibold text-lamp-text">${escapeHtml(r.temperatura_c ?? '—')} °C</span>
                </div>
                <div class="bg-lamp-surface rounded-lg px-2.5 py-1.5 border border-lamp-border/70">
                  <span class="text-lamp-muted block text-[10px]">Humedad</span>
                  <span class="font-semibold text-lamp-text">${escapeHtml(r.humedad_pct ?? '—')} %</span>
                </div>
                <div class="bg-lamp-surface rounded-lg px-2.5 py-1.5 border border-lamp-border/70">
                  <span class="text-lamp-muted block text-[10px]">Luz</span>
                  <span class="font-semibold text-amber-300">${escapeHtml(r.luz_pct ?? '—')}% <span class="text-lamp-muted font-normal">(${escapeHtml(r.luz_raw ?? '—')})</span></span>
                </div>
                <div class="bg-lamp-surface rounded-lg px-2.5 py-1.5 border border-lamp-border/70">
                  <span class="text-lamp-muted block text-[10px]">Distancia</span>
                  <span class="font-semibold text-lamp-text">${escapeHtml(r.distancia_cm ?? '—')} cm</span>
                </div>
              </div>
            </div>
          `;
          })
          .join('')
      );
    }
  }
}
