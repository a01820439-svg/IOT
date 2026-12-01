// Seguimiento puro del ciclo de vida de los comandos enviados desde el panel:
// pendiente → ejecutado | rechazado, o "no respondió" tras timeoutMs.
// La línea visible se mantiene retencionMs después de resolverse y luego desaparece.

export function crearSeguimiento({ ahora = Date.now, timeoutMs = 10_000, retencionMs = 6_000 } = {}) {
  const porId = new Map();          // id → { tipo, origen, estado, resultado, enviadoEn, resueltoEn }
  const ultimoPorOrigen = new Map(); // origen → id | { error }

  function estadoEfectivo(c, t) {
    if (c.estado === 'pendiente' && t - c.enviadoEn > timeoutMs) return 'timeout';
    return c.estado;
  }

  function resueltoEn(c, t) {
    if (c.resueltoEn != null) return c.resueltoEn;
    if (estadoEfectivo(c, t) === 'timeout') return c.enviadoEn + timeoutMs;
    return null;
  }

  return {
    enviado(fila, origen = 'inicio') {
      porId.set(fila.id, { tipo: fila.tipo, origen, estado: fila.estado ?? 'pendiente', resultado: fila.resultado ?? null, enviadoEn: ahora(), resueltoEn: null });
      ultimoPorOrigen.set(origen, fila.id);
    },

    actualizado(fila) {
      const c = porId.get(fila.id);
      if (!c || fila.estado === 'pendiente' || c.estado !== 'pendiente') return;
      c.estado = fila.estado;
      c.resultado = fila.resultado ?? null;
      c.resueltoEn = ahora();
    },

    sembrar(filas = []) {
      for (const f of filas) {
        if (f.estado === 'pendiente' && !porId.has(f.id)) this.enviado(f, 'inicio');
      }
    },

    error(origen, mensaje) {
      ultimoPorOrigen.set(origen, { error: mensaje, en: ahora() });
    },

    pendiente() {
      const t = ahora();
      for (const c of porId.values()) if (estadoEfectivo(c, t) === 'pendiente') return true;
      return false;
    },

    linea(origen) {
      const t = ahora();
      const ref = ultimoPorOrigen.get(origen);
      if (ref == null) return null;
      if (typeof ref === 'object') {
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
