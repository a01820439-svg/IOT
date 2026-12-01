// Seguimiento puro del ciclo de vida de los comandos enviados desde el panel:
// enviando → pendiente → ejecutado | rechazado, o "no respondió" tras timeoutMs.
// La línea visible se mantiene retencionMs después de resolverse y luego desaparece.

export function crearSeguimiento({ ahora = Date.now, timeoutMs = 10_000, retencionMs = 6_000 } = {}) {
  const porId = new Map();          // id → { tipo, origen, estado, resultado, enviadoEn, resueltoEn }
  const ultimoPorOrigen = new Map(); // origen → id | { error, en } | { enviando: tipo }
  const tempranos = new Map();      // id → fila resuelta que llegó por Realtime antes que la respuesta del insert
  let enviando = 0;                 // inserts en vuelo: cuentan como pendientes desde el clic

  function estadoEfectivo(c, t) {
    if (c.estado === 'pendiente' && t - c.enviadoEn > timeoutMs) return 'timeout';
    return c.estado;
  }

  function resueltoEn(c, t) {
    if (c.resueltoEn != null) return c.resueltoEn;
    if (estadoEfectivo(c, t) === 'timeout') return c.enviadoEn + timeoutMs;
    return null;
  }

  function resolver(c, fila) {
    c.estado = fila.estado;
    c.resultado = fila.resultado ?? null;
    c.resueltoEn = ahora();
  }

  return {
    iniciarEnvio(tipo, origen = 'inicio') {
      enviando += 1;
      ultimoPorOrigen.set(origen, { enviando: tipo });
    },

    enviado(fila, origen = 'inicio', { desdeEnvio = true } = {}) {
      if (desdeEnvio && enviando > 0) enviando -= 1;
      const c = { tipo: fila.tipo, origen, estado: fila.estado ?? 'pendiente', resultado: fila.resultado ?? null, enviadoEn: ahora(), resueltoEn: null };
      porId.set(fila.id, c);
      ultimoPorOrigen.set(origen, fila.id);
      const temprano = tempranos.get(fila.id);
      if (temprano) { tempranos.delete(fila.id); resolver(c, temprano); }
    },

    actualizado(fila) {
      if (fila.estado === 'pendiente') return;
      const c = porId.get(fila.id);
      if (!c) { if (enviando > 0) tempranos.set(fila.id, fila); return; }
      if (c.estado !== 'pendiente') return;
      resolver(c, fila);
    },

    sembrar(filas = []) {
      for (const f of filas) {
        if (f.estado === 'pendiente' && !porId.has(f.id)) {
          this.enviado(f, 'inicio', { desdeEnvio: false });
          const creado = Date.parse(f.creado_en);
          if (Number.isFinite(creado)) porId.get(f.id).enviadoEn = creado; // los atascados viejos no bloquean 10 s
        }
      }
    },

    error(origen, mensaje) {
      if (enviando > 0) enviando -= 1;
      ultimoPorOrigen.set(origen, { error: mensaje, en: ahora() });
    },

    pendiente() {
      if (enviando > 0) return true;
      const t = ahora();
      for (const c of porId.values()) if (estadoEfectivo(c, t) === 'pendiente') return true;
      return false;
    },

    linea(origen) {
      const t = ahora();
      const ref = ultimoPorOrigen.get(origen);
      if (ref == null) return null;
      if (typeof ref === 'object') {
        if ('enviando' in ref) return { tipo: ref.enviando, texto: 'enviando…', tono: 'mut' };
        return t - ref.en > retencionMs ? null : { tipo: null, texto: ref.error, tono: 'tom' };
      }
      const c = porId.get(ref);
      const fin = resueltoEn(c, t);
      if (fin != null && t - fin > retencionMs) return null;
      switch (estadoEfectivo(c, t)) {
        case 'pendiente': return { tipo: c.tipo, texto: 'enviado · esperando al dispositivo…', tono: 'mut' };
        case 'ejecutado': return { tipo: c.tipo, texto: 'ejecutado', tono: 'normal' };
        case 'rechazado': return { tipo: c.tipo, texto: `rechazado · ${c.resultado ?? 'sin motivo'}`, tono: 'tom' };
        default: return { tipo: c.tipo, texto: 'el dispositivo no respondió', tono: 'tom' };
      }
    },
  };
}
