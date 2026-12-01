// Reglas puras de insights: cruzan sesiones, lecturas, umbrales y enfoque por hora.
// Devuelve siempre al menos un elemento. Las lecturas con sensores en null se ignoran para ese sensor.

const num = (v) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);

export function generarInsights({ sesiones = [], lecturas = [], config = null, porHora = [] } = {}) {
  const luzMin = num(config?.luz_minima_pct) ?? 40;
  const tempMax = num(config?.temp_maxima_c) ?? 28;
  const umbral = num(config?.umbral_distancia_cm) ?? 8;
  const items = [];

  const luzBaja = (l) => num(l.luz_pct) !== null && num(l.luz_pct) < luzMin;
  const calor = (l) => num(l.temperatura_c) !== null && num(l.temperatura_c) > tempMax;
  const lecturasDe = (id) => lecturas.filter((l) => l.sesion_id === id);

  // 1. Abandono vs. ambiente
  const abandonadas = sesiones.filter((s) => s.estado === 'abandonada');
  const conAmbiente = abandonadas.filter((s) => lecturasDe(s.id).some((l) => luzBaja(l) || calor(l)));
  if (conAmbiente.length > 0) {
    items.push({
      id: 'abandono-ambiente',
      titulo: 'Abandonas cuando hay poca luz o calor.',
      texto: `En ${conAmbiente.length === 1 ? 'una sesión abandonada' : `${conAmbiente.length} sesiones abandonadas`} hubo luz por debajo de ${luzMin} % o más de ${tempMax} °C. Sube la lámpara o ventila antes de empezar.`,
      evidencia: { valor: `${conAmbiente.length} de ${abandonadas.length}`, etiqueta: 'abandonos con ambiente fuera de rango' },
    });
  }

  // 2. Mejor hora
  const candidatas = porHora.filter((h) => Number(h.sesiones) >= 2 && num(h.minutos_promedio) !== null);
  if (candidatas.length > 0) {
    const mejor = candidatas.reduce((a, b) => (num(b.minutos_promedio) > num(a.minutos_promedio) ? b : a));
    items.push({
      id: 'mejor-hora',
      titulo: `Tu mejor hora es a las ${mejor.hora} h.`,
      texto: `Los bloques que empiezan a esa hora duran ${Math.round(num(mejor.minutos_promedio))} min en promedio. Agenda ahí lo más difícil.`,
      evidencia: { valor: (num(mejor.levantamientos_promedio) ?? 0).toFixed(1), etiqueta: 'levantamientos promedio a esa hora' },
    });
  }

  // 3. Umbral de distancia posiblemente estricto
  const justoArriba = lecturas.filter((l) => {
    const d = num(l.distancia_cm);
    return l.celular_presente === true && d !== null && d > umbral && d <= umbral + 2;
  });
  if (justoArriba.length > 0) {
    items.push({
      id: 'umbral-estricto',
      titulo: `El umbral de ${umbral} cm podría ser muy estricto.`,
      texto: `Hubo lecturas entre ${umbral} y ${umbral + 2} cm con el celular apoyado. Si la base marca falsas alertas, súbelo en Dispositivo.`,
      evidencia: { valor: String(justoArriba.length), etiqueta: 'lecturas justo arriba del umbral' },
    });
  }

  // 4. Luz baja en general (solo si la regla 1 no aplicó)
  if (conAmbiente.length === 0) {
    const sesionesLuzBaja = new Set(lecturas.filter((l) => l.sesion_id != null && luzBaja(l)).map((l) => l.sesion_id));
    if (sesionesLuzBaja.size > 0) {
      items.push({
        id: 'luz-baja',
        titulo: `La luz quedó bajo ${luzMin} % en ${sesionesLuzBaja.size} sesión(es).`,
        texto: 'Ajusta el brillo de la lámpara o revisa si la luz mínima está calibrada para tu escritorio.',
        evidencia: { valor: String(sesionesLuzBaja.size), etiqueta: 'sesiones con poca luz' },
      });
    }
  }

  // 5. Foco limpio
  const cerradas = sesiones.filter((s) => s.estado && s.estado !== 'en_curso');
  const totalLevantamientos = sesiones.reduce((acc, s) => acc + (Number(s.levantamientos) || 0), 0);
  if (cerradas.length > 0 && totalLevantamientos === 0) {
    items.push({
      id: 'foco-limpio',
      titulo: 'No levantaste el celular en tus últimas sesiones.',
      texto: 'Buen trabajo. Mantén la base en el mismo lugar para conservar la racha.',
      evidencia: { valor: String(cerradas.length), etiqueta: 'sesiones sin levantamientos' },
    });
  }

  if (items.length === 0) {
    items.push({
      id: 'sin-datos',
      titulo: 'Todavía no hay suficientes sesiones.',
      texto: 'Completa un par de bloques con el celular en la base y aquí aparecerán recomendaciones.',
      evidencia: { valor: '0', etiqueta: 'insights disponibles' },
    });
  }
  return items;
}
