// OVERDRIVE — capa de datos del dashboard.
// Único punto de contacto entre la UI y Supabase. Ver docs/dashboard-api.md.
//
// Uso en el navegador:
//   import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
//   import { crearOverdrive, tiempoRestante, DISPOSITIVO_DEFAULT } from './js/api/overdrive-api.js';
//   const api = crearOverdrive({ createClient });

export const SUPABASE_URL = 'https://hryuetvttmewvnkqkedi.supabase.co';
// Llave publicable: pública por diseño; el RLS decide qué puede hacer cada rol.
export const SUPABASE_KEY = 'sb_publishable_QXP1siCpMxAqV8XqWfGszg_GI_nyP6W';
export const DISPOSITIVO_DEFAULT = 'OVERDRIVE-01';
export const DESCONECTADO_MS = 90_000;

const FASES_CON_CUENTA = new Set(['enfoque', 'descanso']);

/**
 * Calcula el tiempo restante a partir de la última fila de estado_dispositivo.
 * El dispositivo es dueño del reloj: reporta segundos_restantes y Postgres sella
 * actualizado_en; aquí solo se descuenta lo transcurrido desde ese sello.
 * @returns {{fase: string, segundos: number, pausado: boolean, desconectado: boolean}}
 */
export function tiempoRestante(estado, ahora = Date.now()) {
  if (!estado) return { fase: 'inactivo', segundos: 0, pausado: false, desconectado: true };
  const sello = Date.parse(estado.actualizado_en);
  const transcurridoMs = Math.max(0, ahora - sello);
  const desconectado = !Number.isFinite(sello) || transcurridoMs > DESCONECTADO_MS;
  const fase = estado.fase;
  const base = Math.max(0, Number(estado.segundos_restantes) || 0);

  if (fase === 'alerta') return { fase, segundos: base, pausado: true, desconectado };
  if (FASES_CON_CUENTA.has(fase)) {
    return { fase, segundos: Math.max(0, base - Math.floor(transcurridoMs / 1000)), pausado: false, desconectado };
  }
  return { fase, segundos: 0, pausado: false, desconectado };
}

function sinError({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

export function crearOverdrive({ createClient, url = SUPABASE_URL, key = SUPABASE_KEY } = {}) {
  if (typeof createClient !== 'function') throw new Error('crearOverdrive necesita createClient de supabase-js');
  const sb = createClient(url, key);

  const auth = {
    async signIn(email, password) {
      return { user: sinError(await sb.auth.signInWithPassword({ email, password })).user };
    },
    async signOut() {
      sinError(await sb.auth.signOut());
    },
    async getSession() {
      return sinError(await sb.auth.getSession()).session;
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange((_evento, session) => cb(session));
      return () => data.subscription.unsubscribe();
    },
  };

  const porDispositivo = (tabla, id) => sb.from(tabla).select('*').eq('dispositivo_id', id);
  const filas = async (q) => sinError(await q);
  const una = async (q) => sinError(await q.maybeSingle());

  const data = {
    listDevices: () => filas(sb.from('dispositivo').select('*').order('id')),
    getConfig: (id) => una(porDispositivo('configuracion', id)),
    updateConfig: (id, patch) =>
      una(sb.from('configuracion').update({ ...patch, actualizado_en: new Date().toISOString() })
        .eq('dispositivo_id', id).select()),
    listSessions: (id, { limit = 20 } = {}) =>
      filas(porDispositivo('sesion', id).order('inicio', { ascending: false }).limit(limit)),
    listReadings: (id, { sessionId, limit = 200 } = {}) => {
      let q = porDispositivo('lectura', id);
      if (sessionId != null) q = q.eq('sesion_id', sessionId);
      return filas(q.order('registrado_en', { ascending: false }).limit(limit));
    },
    listEvents: (id, { sessionId, limit = 50 } = {}) => {
      let q = porDispositivo('evento_actuador', id);
      if (sessionId != null) q = q.eq('sesion_id', sessionId);
      return filas(q.order('registrado_en', { ascending: false }).limit(limit));
    },
    listCommands: (id, { limit = 20 } = {}) =>
      filas(porDispositivo('comando', id).order('creado_en', { ascending: false }).limit(limit)),
    getState: (id) => una(porDispositivo('estado_dispositivo', id)),
    dailyFocus: (id, { days = 14 } = {}) =>
      filas(porDispositivo('v_enfoque_diario', id).order('dia', { ascending: false }).limit(days)),
    streak: (id) => una(porDispositivo('v_racha', id)),
    sessionSummary: (id) => una(porDispositivo('v_resumen_sesiones', id)),
    sessionEnvironment: (id, { limit = 20 } = {}) =>
      filas(porDispositivo('v_ambiente_sesion', id).order('inicio', { ascending: false }).limit(limit)),
    focusByHour: (id) => filas(porDispositivo('v_enfoque_por_hora', id).order('hora')),
    deviceHealth: (id) => una(porDispositivo('v_estado_dispositivo', id)),
  };

  const commands = {
    send: async (id, tipo, parametros = {}) =>
      sinError(await sb.from('comando').insert({ dispositivo_id: id, tipo, parametros }).select().single()),
  };

  const TABLAS_EN_VIVO = {
    estado: 'estado_dispositivo',
    lectura: 'lectura',
    sesion: 'sesion',
    evento: 'evento_actuador',
    comando: 'comando',
    config: 'configuracion',
  };

  const live = {
    /**
     * Suscribe a cambios en vivo del dispositivo. Cada handler recibe (fila, tipoEvento).
     * onStatus (opcional) recibe 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED'.
     * @returns {() => void} función para cancelar la suscripción
     */
    subscribe(id, handlers = {}) {
      let canal = sb.channel(`dash-${id}-${Math.random().toString(36).slice(2, 8)}`);
      for (const [nombre, tabla] of Object.entries(TABLAS_EN_VIVO)) {
        const h = handlers[nombre];
        if (typeof h !== 'function') continue;
        canal = canal.on('postgres_changes',
          { event: '*', schema: 'public', table: tabla, filter: `dispositivo_id=eq.${id}` },
          (p) => h(p.eventType === 'DELETE' ? p.old : p.new, p.eventType));
      }
      canal.subscribe((status) => handlers.onStatus?.(status));
      return () => { sb.removeChannel(canal); };
    },
  };

  return { auth, data, commands, live, client: sb };
}
