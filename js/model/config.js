// Reglas puras de configuración (rangos de la BD) y medidores de sensores.

export const RANGOS = {
  duracion_enfoque_min: [1, 120],
  duracion_descanso_min: [1, 60],
  umbral_distancia_cm: [2, 50],
  luz_minima_pct: [0, 100],
  temp_maxima_c: [10, 50],
  intervalo_lectura_s: [5, 600],
};

// Solo los campos que cambiaron; numéricos con Number(), modo_silencioso booleano.
export function diffConfig(original, formulario) {
  const patch = {};
  for (const campo of Object.keys(RANGOS)) {
    if (!(campo in formulario)) continue;
    const raw = formulario[campo];
    const v = raw === '' || raw === null ? NaN : Number(raw);
    if (!Object.is(v, Number(original?.[campo]))) patch[campo] = v;
  }
  if ('modo_silencioso' in formulario) {
    const v = Boolean(formulario.modo_silencioso);
    if (v !== Boolean(original?.modo_silencioso)) patch.modo_silencioso = v;
  }
  return patch;
}

export function validarConfig(patch) {
  const errores = {};
  for (const [campo, valor] of Object.entries(patch)) {
    const rango = RANGOS[campo];
    if (!rango) continue;
    if (!Number.isFinite(valor)) errores[campo] = 'Requerido';
    else if (valor < rango[0] || valor > rango[1]) errores[campo] = `Entre ${rango[0]} y ${rango[1]}`;
  }
  return errores;
}

const HUMEDAD_CONFORT = [35, 65];
const num = (v) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const fraccion = (v, max) => Math.max(0, Math.min(1, v / max));

export function meterVista(tipo, lectura, config) {
  const umbral = num(config?.umbral_distancia_cm) ?? 8;
  const luzMin = num(config?.luz_minima_pct) ?? 40;
  const tempMax = num(config?.temp_maxima_c) ?? 28;

  switch (tipo) {
    case 'celular': {
      const d = num(lectura?.distancia_cm);
      const nota = `umbral ${umbral} cm`;
      if (d === null) return { valor: '—', nota, relleno: 0, marca: fraccion(umbral, 25), fuera: false };
      const presente = lectura.celular_presente ?? d <= umbral;
      return {
        valor: `${presente ? 'en base' : 'fuera'} · ${d.toFixed(1)} cm`, nota,
        relleno: fraccion(d, 25), marca: fraccion(umbral, 25), fuera: !presente,
      };
    }
    case 'temperatura': {
      const t = num(lectura?.temperatura_c);
      const nota = `máximo ${tempMax} °C`;
      if (t === null) return { valor: '—', nota, relleno: 0, marca: fraccion(tempMax, 50), fuera: false };
      return { valor: `${t.toFixed(1)} °C`, nota, relleno: fraccion(t, 50), marca: fraccion(tempMax, 50), fuera: t > tempMax };
    }
    case 'humedad': {
      const h = num(lectura?.humedad_pct);
      const nota = `confort ${HUMEDAD_CONFORT[0]} – ${HUMEDAD_CONFORT[1]} %`;
      if (h === null) return { valor: '—', nota, relleno: 0, marca: HUMEDAD_CONFORT[1] / 100, fuera: false };
      return {
        valor: `${Math.round(h)} %`, nota, relleno: fraccion(h, 100), marca: HUMEDAD_CONFORT[1] / 100,
        fuera: h < HUMEDAD_CONFORT[0] || h > HUMEDAD_CONFORT[1],
      };
    }
    case 'luz': {
      const l = num(lectura?.luz_pct);
      const nota = `mínimo ${luzMin} %`;
      if (l === null) return { valor: '—', nota, relleno: 0, marca: fraccion(luzMin, 100), fuera: false };
      return { valor: `${Math.round(l)} %`, nota, relleno: fraccion(l, 100), marca: fraccion(luzMin, 100), fuera: l < luzMin };
    }
    default:
      throw new Error(`meterVista: tipo desconocido ${tipo}`);
  }
}
