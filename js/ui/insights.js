import { setHtml, els } from '../dom.js';
import { state } from '../state.js';
import { escapeHtml } from '../utils.js';

// Genera insights accionables cruzando sesiones, lecturas, actuadores y umbrales
export function renderInsights() {
  if (!els.insightsContainer) return;

  const { sessions, readings, actuators, config } = state.data || {};
  const safeSessions = Array.isArray(sessions) ? sessions : [];
  const safeReadings = Array.isArray(readings) ? readings : [];
  const safeActuators = Array.isArray(actuators) ? actuators : [];
  const insights = [];

  const maxTemp = Number(config?.temp_maxima_c ?? 28);
  const minLight = Number(config?.luz_minima_pct ?? 40);
  const thresholdCm = Number(config?.umbral_distancia_cm ?? 8.5);
  const focusMin = Number(config?.duracion_enfoque_min ?? 25);

  const abandonedSessions = safeSessions.filter(
    (s) => (s.estado || '').toLowerCase() === 'abandonada'
  );
  const totalPickups = safeSessions.reduce(
    (acc, s) => acc + (Number(s.levantamientos) || 0),
    0
  );

  const lowLightSessionIds = new Set(
    safeReadings
      .filter(
        (r) => r.luz_pct !== null && r.luz_pct !== undefined && Number(r.luz_pct) < minLight
      )
      .map((r) => r.sesion_id)
      .filter(Boolean)
  );
  const highTempSessionIds = new Set(
    safeReadings
      .filter(
        (r) =>
          r.temperatura_c !== null &&
          r.temperatura_c !== undefined &&
          Number(r.temperatura_c) > maxTemp
      )
      .map((r) => r.sesion_id)
      .filter(Boolean)
  );
  const phoneAwayReadings = safeReadings.filter(
    (r) =>
      r.celular_presente === false ||
      (r.distancia_cm !== null &&
        r.distancia_cm !== undefined &&
        Number(r.distancia_cm) > thresholdCm)
  );

  const abandonedWithEnvIssue = abandonedSessions.filter(
    (s) => lowLightSessionIds.has(s.id) || highTempSessionIds.has(s.id)
  );

  if (abandonedWithEnvIssue.length > 0) {
    insights.push({
      tag: 'Ambiente & Abandono',
      badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
      title: `${abandonedWithEnvIssue.length} sesión(es) abandonada(s) coincidieron con baja luz o calor`,
      body: `En sesiones abandonadas se detectaron lecturas con luz < ${minLight}% o temperatura > ${maxTemp}°C. Sube la intensidad de la lámpara antes de iniciar o ventila el espacio.`,
    });
  }

  if (totalPickups > 0 || phoneAwayReadings.length > 0) {
    insights.push({
      tag: 'Control de Celular',
      badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
      title: `Se registraron ${totalPickups} levantamientos y ${phoneAwayReadings.length} lectura(s) fuera de umbral`,
      body: `Revisa si tu umbral actual (${thresholdCm.toFixed(1)} cm) es muy estricto para la base de tu celular o si conviene activar modo silencioso durante los bloques de ${focusMin} min.`,
    });
  } else if (safeSessions.length > 0) {
    insights.push({
      tag: 'Foco Limpio',
      badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      title: 'Sin levantamientos registrados en las sesiones consultadas',
      body: `Tu celular se ha mantenido estable cerca de la base (umbral ${thresholdCm.toFixed(1)} cm). Mantén tu ciclo actual de ${focusMin} min de enfoque.`,
    });
  }

  if (lowLightSessionIds.size > 0) {
    insights.push({
      tag: 'Iluminación',
      badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
      title: `Iluminación por debajo del mínimo (${minLight}%) en ${lowLightSessionIds.size} sesión(es)`,
      body: `Ajusta el brillo de la lámpara o revisa si luz_minima_pct (${minLight}%) está calibrada según la luz natural de tu escritorio.`,
    });
  }

  const actuatorAlerts = safeActuators.filter((a) =>
    String(a.accion || '').toLowerCase().includes('alerta')
  );
  if (actuatorAlerts.length > 0) {
    insights.push({
      tag: 'Actuadores',
      badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      title: `${actuatorAlerts.length} evento(s) de alerta disparado(s) en actuadores`,
      body: `Al seleccionar una sesión en la tabla inferior podrás ver qué actuador (LCD, LED o buzzer) se activó y en qué momento exacto.`,
    });
  }

  if (!insights.length) {
    insights.push({
      tag: 'Listo para analizar',
      badgeClass: 'bg-lamp-card text-lamp-muted border-lamp-border',
      title: 'Aún no hay suficientes datos para generar recomendaciones',
      body: 'Completa sesiones o registra lecturas en Supabase para detectar patrones de enfoque, temperatura, luz y uso del celular.',
    });
  }

  setHtml(
    els.insightsContainer,
    insights
      .slice(0, 4)
      .map(
        (item) => `
      <div class="bg-lamp-card border border-lamp-border/90 rounded-xl p-4 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full border ${item.badgeClass}">
            ${escapeHtml(item.tag)}
          </span>
        </div>
        <h3 class="text-sm font-semibold text-lamp-text leading-snug">${escapeHtml(item.title)}</h3>
        <p class="text-xs text-lamp-muted leading-relaxed">${escapeHtml(item.body)}</p>
      </div>
    `
      )
      .join('')
  );
}
