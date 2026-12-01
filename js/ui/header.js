import { setText, setClass, els } from '../dom.js';
import { state } from '../state.js';
import { formatDateTime, formatTimeOnly } from '../utils.js';

// Renderiza cabecera, estado en vivo y estado del celular
export function renderHeaderAndLiveState() {
  const { device, deviceView, config, sessions, readings, actuators } = state.data || {};
  const activeId = state.selectedDevice || 'OVERDRIVE-01';

  const devName = device?.nombre || activeId;
  const devLoc = device?.ubicacion || 'Ubicación no registrada';
  const fw = device?.version_firmware || '—';
  const lastSeen = device?.ultima_conexion || deviceView?.ultima_conexion || null;

  const isSilent = config?.modo_silencioso;
  const silentText =
    isSilent === true ? 'Activado' : isSilent === false ? 'Desactivado' : '—';

  const statusText =
    deviceView?.estado ||
    deviceView?.estado_actual ||
    (sessions?.[0]?.estado === 'completada'
      ? 'Última sesión completada'
      : sessions?.[0]?.estado
        ? `Última sesión: ${sessions[0].estado}`
        : state.useDemo
          ? 'Modo Demo'
          : 'Sin actividad reciente');

  setText(els.deviceLiveLabel, state.useDemo ? 'Demo activa' : 'En línea');
  setText(els.deviceSubtitle, `${devName} · ${devLoc} · ID: ${activeId}`);
  setText(els.devName, devName);
  setText(els.devLocation, devLoc);
  setText(els.devFirmware, `FW ${fw}`);
  setText(els.devSilent, `Modo silencioso: ${silentText}`);
  setText(els.devStatus, statusText);
  setText(els.devLastSeen, `Última conexión: ${formatDateTime(lastSeen)}`);

  const focusMin = config?.duracion_enfoque_min ?? '—';
  const breakMin = config?.duracion_descanso_min ?? '—';
  setText(els.devPreset, `Pomodoro: ${focusMin} min enfoque / ${breakMin} min descanso`);

  // Estado del celular desde la lectura más reciente
  const latestReading = readings?.[0] || null;
  const thresholdCm = Number(config?.umbral_distancia_cm ?? 8.5);
  const distCm =
    latestReading?.distancia_cm !== undefined && latestReading?.distancia_cm !== null
      ? Number(latestReading.distancia_cm)
      : null;

  let isPresent = latestReading?.celular_presente;
  if (isPresent === undefined || isPresent === null) {
    isPresent = distCm !== null ? distCm <= thresholdCm : true;
  }

  if (latestReading) {
    if (isPresent) {
      setClass(
        els.phoneBadge,
        'text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
      );
      setText(els.phoneBadge, 'En la base');
    } else {
      setClass(
        els.phoneBadge,
        'text-[11px] font-semibold px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-300 border border-orange-500/30'
      );
      setText(els.phoneBadge, 'Retirado');
    }
  } else {
    setClass(
      els.phoneBadge,
      'text-[11px] font-semibold px-2 py-0.5 rounded-full bg-lamp-surface text-lamp-muted border border-lamp-border'
    );
    setText(els.phoneBadge, 'Sin lectura');
  }

  setText(els.phoneDist, distCm !== null && !Number.isNaN(distCm) ? `${distCm.toFixed(1)} cm` : '— cm');
  setText(
    els.phoneThreshold,
    `Umbral configurado: ${Number.isNaN(thresholdCm) ? '—' : thresholdCm.toFixed(1)} cm`
  );
  setText(
    els.phoneTime,
    latestReading ? `Lectura: ${formatTimeOnly(latestReading.registrado_en)}` : 'Lectura: —'
  );

  setText(els.devSessionsCount, `${sessions?.length || 0} sesiones`);
  setText(
    els.devReadingsCount,
    `${readings?.length || 0} lecturas • ${actuators?.length || 0} eventos`
  );
  setText(
    els.devSourceNote,
    state.useDemo ? 'Origen: Modo Demo local' : `Origen: Supabase (${activeId})`
  );
}
