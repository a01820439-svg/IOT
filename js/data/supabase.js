import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { DEMO_DATA } from './demo-data.js';
import { setHtml, toggleClass, els } from '../dom.js';
import { state } from '../state.js';
import { updateConnectionBanner, renderDiagnostics } from '../ui/connection.js';
import { renderAll } from '../ui/render.js';
import { escapeHtml } from '../utils.js';

// Consulta segura que no rompe la app si falta una tabla/vista o si RLS bloquea una consulta opcional
export async function safeQuery(label, queryBuilder, diagnostics) {
  try {
    const { data, error } = await queryBuilder();
    if (error) {
      const msg = error.message || 'Error desconocido';
      const isPermission =
        msg.toLowerCase().includes('permission denied') ||
        msg.toLowerCase().includes('row-level security') ||
        error.code === '42501';
      const isMissingRelation =
        msg.toLowerCase().includes('schema cache') ||
        msg.toLowerCase().includes('does not exist') ||
        error.code === '42P01';

      if (Array.isArray(diagnostics)) {
        diagnostics.push({
          label,
          message: msg,
          kind: isPermission ? 'rls' : isMissingRelation ? 'missing' : 'error',
        });
      }
      return [];
    }
    return Array.isArray(data) ? data : [];
  } catch (err) {
    if (Array.isArray(diagnostics)) {
      diagnostics.push({
        label,
        message: err?.message || 'Error de red o conexión con Supabase',
        kind: 'network',
      });
    }
    return [];
  }
}

// Carga datos desde Modo Demo o desde Supabase real de forma 100% resiliente
export async function loadDashboardData() {
  const url = (els.urlInput?.value || '').trim();
  const key = (els.keyInput?.value || '').trim();

  if (els.btnRefreshData) els.btnRefreshData.disabled = true;
  toggleClass(els.refreshIcon, 'animate-spin', true);

  try {
    if (state.useDemo || !url || !key) {
      state.useDemo = true;
      const devId = state.selectedDevice || 'OVERDRIVE-01';
      const devObj = DEMO_DATA.devices.find((d) => d.id === devId) || DEMO_DATA.devices[0];
      state.selectedDevice = devObj.id;

      if (els.deviceSelect) {
        setHtml(
          els.deviceSelect,
          DEMO_DATA.devices
            .map(
              (d) =>
                `<option value="${escapeHtml(d.id)}" ${d.id === state.selectedDevice ? 'selected' : ''}>${escapeHtml(d.id)} — ${escapeHtml(d.nombre)}</option>`
            )
            .join('')
        );
      }

      state.data = {
        device: devObj,
        deviceView: {
          dispositivo_id: devObj.id,
          estado: devObj.estado_actual,
          racha_dias: devObj.racha_dias,
        },
        config: DEMO_DATA.configs[devObj.id] || DEMO_DATA.configs['OVERDRIVE-01'],
        sessions: DEMO_DATA.sessions.filter((s) => s.dispositivo_id === devObj.id),
        readings: DEMO_DATA.readings.filter((r) => r.dispositivo_id === devObj.id),
        actuators: DEMO_DATA.actuators.filter((a) => a.dispositivo_id === devObj.id),
        dailyFocus: [],
        streakInfo: { racha_dias: devObj.racha_dias },
        diagnostics: [],
      };

      updateConnectionBanner(true);
      renderDiagnostics([]);
      renderAll();
      return;
    }

    const supabase = createClient(url, key);
    const diagnostics = [];

    // 1. Obtener dispositivos desde 'dispositivo' y descubrir IDs adicionales en tablas de telemetría
    const [devicesRows, probeSessions, probeReadings, probeActuators] = await Promise.all([
      safeQuery(
        'dispositivo',
        () => supabase.from('dispositivo').select('*').order('id', { ascending: true }),
        diagnostics
      ),
      safeQuery(
        'sesion (descubrimiento)',
        () => supabase.from('sesion').select('dispositivo_id').limit(100),
        []
      ),
      safeQuery(
        'lectura (descubrimiento)',
        () => supabase.from('lectura').select('dispositivo_id').limit(100),
        []
      ),
      safeQuery(
        'evento_actuador (descubrimiento)',
        () => supabase.from('evento_actuador').select('dispositivo_id').limit(100),
        []
      ),
    ]);

    const availableIds = new Set();
    for (const r of devicesRows) {
      if (r?.id) availableIds.add(String(r.id));
      if (r?.dispositivo_id) availableIds.add(String(r.dispositivo_id));
    }
    for (const r of [...probeSessions, ...probeReadings, ...probeActuators]) {
      if (r?.dispositivo_id) availableIds.add(String(r.dispositivo_id));
    }

    // Asegurar siempre OVERDRIVE-SIM y OVERDRIVE-01 como opciones útiles
    availableIds.add('OVERDRIVE-SIM');
    availableIds.add('OVERDRIVE-01');
    if (state.selectedDevice) availableIds.add(String(state.selectedDevice));

    const sortedIds = Array.from(availableIds);
    if (!state.selectedDevice || !sortedIds.includes(String(state.selectedDevice))) {
      state.selectedDevice = sortedIds.includes('OVERDRIVE-SIM') ? 'OVERDRIVE-SIM' : sortedIds[0];
    }

    if (els.deviceSelect) {
      setHtml(
        els.deviceSelect,
        sortedIds
          .map((id) => {
            const found = devicesRows.find(
              (d) => String(d?.id) === String(id) || String(d?.dispositivo_id) === String(id)
            );
            const label = found?.nombre ? `${id} — ${found.nombre}` : id;
            return `<option value="${escapeHtml(id)}" ${String(id) === String(state.selectedDevice) ? 'selected' : ''}>${escapeHtml(label)}</option>`;
          })
          .join('')
      );
    }

    const activeId = String(state.selectedDevice);
    const matchedDevice =
      devicesRows.find(
        (d) => String(d?.id) === activeId || String(d?.dispositivo_id) === activeId
      ) || { id: activeId };

    // 2. Consultar configuración, sesiones, lecturas, actuadores y vistas opcionales en paralelo
    const [
      configRows,
      sessionsRows,
      readingsRows,
      actuatorsRows,
      deviceViewRows,
      dailyFocusRows,
      streakViewRows,
    ] = await Promise.all([
      safeQuery(
        'configuracion',
        () => supabase.from('configuracion').select('*').eq('dispositivo_id', activeId).limit(1),
        diagnostics
      ),
      safeQuery(
        'sesion',
        () =>
          supabase
            .from('sesion')
            .select('*')
            .eq('dispositivo_id', activeId)
            .order('id', { ascending: false })
            .limit(40),
        diagnostics
      ),
      safeQuery(
        'lectura',
        () =>
          supabase
            .from('lectura')
            .select('*')
            .eq('dispositivo_id', activeId)
            .order('id', { ascending: false })
            .limit(60),
        diagnostics
      ),
      safeQuery(
        'evento_actuador',
        () =>
          supabase
            .from('evento_actuador')
            .select('*')
            .eq('dispositivo_id', activeId)
            .order('id', { ascending: false })
            .limit(50),
        diagnostics
      ),
      safeQuery(
        'v_estado_dispositivo (vista opcional)',
        () => supabase.from('v_estado_dispositivo').select('*').limit(10),
        diagnostics
      ),
      safeQuery(
        'v_enfoque_diario (vista opcional)',
        () => supabase.from('v_enfoque_diario').select('*').limit(14),
        diagnostics
      ),
      safeQuery(
        'v_racha (vista opcional)',
        () => supabase.from('v_racha').select('*').limit(10),
        diagnostics
      ),
    ]);

    const devView =
      deviceViewRows.find((v) => String(v?.dispositivo_id) === activeId) ||
      deviceViewRows[0] ||
      null;
    const streakRow =
      streakViewRows.find((v) => String(v?.dispositivo_id) === activeId) ||
      streakViewRows[0] ||
      null;
    const filteredDaily = dailyFocusRows.filter(
      (d) => !d?.dispositivo_id || String(d.dispositivo_id) === activeId
    );

    state.data = {
      device: matchedDevice,
      deviceView: devView,
      config: configRows[0] || null,
      sessions: sessionsRows,
      readings: readingsRows,
      actuators: actuatorsRows,
      dailyFocus: filteredDaily,
      streakInfo: streakRow,
      diagnostics,
    };

    const hasAnyMainData =
      devicesRows.length > 0 ||
      sessionsRows.length > 0 ||
      readingsRows.length > 0 ||
      actuatorsRows.length > 0 ||
      configRows.length > 0;

    updateConnectionBanner(
      hasAnyMainData,
      hasAnyMainData
        ? `Conectado a ${url} · Dispositivo activo: ${activeId}`
        : `Conectado a ${url}, pero sin filas visibles para ${activeId} (revisa políticas RLS SELECT para anon o el dispositivo seleccionado).`
    );
    renderDiagnostics(diagnostics);
    renderAll();
  } catch (err) {
    updateConnectionBanner(false, err?.message || 'Error inesperado al cargar datos desde Supabase.');
    renderAll();
  } finally {
    if (els.btnRefreshData) els.btnRefreshData.disabled = false;
    toggleClass(els.refreshIcon, 'animate-spin', false);
  }
}
