import { setText, setClass, els } from '../dom.js';
import { state } from '../state.js';

// Renderiza semáforos ambientales frente a umbrales de configuracion
export function renderEnvironment() {
  const { readings, config } = state.data || {};
  const latest = readings?.[0] || null;

  const temp =
    latest?.temperatura_c !== undefined && latest?.temperatura_c !== null
      ? Number(latest.temperatura_c)
      : null;
  const hum =
    latest?.humedad_pct !== undefined && latest?.humedad_pct !== null
      ? Number(latest.humedad_pct)
      : null;
  const lightPct =
    latest?.luz_pct !== undefined && latest?.luz_pct !== null
      ? Number(latest.luz_pct)
      : null;
  const lightRaw =
    latest?.luz_raw !== undefined && latest?.luz_raw !== null
      ? Number(latest.luz_raw)
      : null;

  const maxTemp = Number(config?.temp_maxima_c ?? 28);
  const minLight = Number(config?.luz_minima_pct ?? 40);

  let alerts = 0;

  if (temp !== null && !Number.isNaN(temp)) {
    setText(els.envTempVal, `${temp.toFixed(1)} °C`);
    setText(els.envTempLimit, `Máx configurado: ${maxTemp.toFixed(1)} °C`);
    const pctWidth = Math.min(
      100,
      Math.max(8, Math.round((temp / Math.max(maxTemp * 1.15, 1)) * 100))
    );
    if (els.envTempBar) els.envTempBar.style.width = `${pctWidth}%`;

    if (temp > maxTemp) {
      alerts += 1;
      setText(els.envTempFlag, 'Alta');
      setClass(els.envTempFlag, 'font-semibold text-rose-400');
      setClass(els.envTempBar, 'h-full rounded-full bg-rose-400 transition-all duration-300');
    } else {
      setText(els.envTempFlag, 'Óptima');
      setClass(els.envTempFlag, 'font-semibold text-emerald-300');
      setClass(els.envTempBar, 'h-full rounded-full bg-emerald-400 transition-all duration-300');
    }
  } else {
    setText(els.envTempVal, '— °C');
    setText(els.envTempLimit, `Máx configurado: ${maxTemp.toFixed(1)} °C`);
    setText(els.envTempFlag, 'Sin dato');
    setClass(els.envTempFlag, 'font-semibold text-lamp-muted');
    if (els.envTempBar) els.envTempBar.style.width = '0%';
  }

  if (hum !== null && !Number.isNaN(hum)) {
    setText(els.envHumVal, `${hum.toFixed(0)} %`);
    const humWidth = Math.min(100, Math.max(8, Math.round(hum)));
    if (els.envHumBar) els.envHumBar.style.width = `${humWidth}%`;

    if (hum < 35 || hum > 65) {
      alerts += 1;
      setText(els.envHumFlag, hum > 65 ? 'Húmeda' : 'Seca');
      setClass(els.envHumFlag, 'font-semibold text-amber-300');
      setClass(els.envHumBar, 'h-full rounded-full bg-amber-400 transition-all duration-300');
    } else {
      setText(els.envHumFlag, 'Confort');
      setClass(els.envHumFlag, 'font-semibold text-emerald-300');
      setClass(els.envHumBar, 'h-full rounded-full bg-emerald-400 transition-all duration-300');
    }
  } else {
    setText(els.envHumVal, '— %');
    setText(els.envHumFlag, 'Sin dato');
    setClass(els.envHumFlag, 'font-semibold text-lamp-muted');
    if (els.envHumBar) els.envHumBar.style.width = '0%';
  }

  if (lightPct !== null && !Number.isNaN(lightPct)) {
    setText(els.envLightVal, `${lightPct.toFixed(0)} %`);
    setText(
      els.envLightLimit,
      `Mín: ${minLight.toFixed(0)} % · Raw: ${lightRaw !== null && !Number.isNaN(lightRaw) ? lightRaw : '—'}`
    );
    const lightWidth = Math.min(100, Math.max(8, Math.round(lightPct)));
    if (els.envLightBar) els.envLightBar.style.width = `${lightWidth}%`;

    if (lightPct < minLight) {
      alerts += 1;
      setText(els.envLightFlag, 'Baja');
      setClass(els.envLightFlag, 'font-semibold text-orange-400');
      setClass(els.envLightBar, 'h-full rounded-full bg-orange-400 transition-all duration-300');
    } else {
      setText(els.envLightFlag, 'Buena luz');
      setClass(els.envLightFlag, 'font-semibold text-amber-300');
      setClass(els.envLightBar, 'h-full rounded-full bg-amber-400 transition-all duration-300');
    }
  } else {
    setText(els.envLightVal, '— %');
    setText(
      els.envLightLimit,
      `Mín: ${minLight.toFixed(0)} % · Raw: ${lightRaw !== null && !Number.isNaN(lightRaw) ? lightRaw : '—'}`
    );
    setText(els.envLightFlag, 'Sin dato');
    setClass(els.envLightFlag, 'font-semibold text-lamp-muted');
    if (els.envLightBar) els.envLightBar.style.width = '0%';
  }

  if (alerts === 0 && latest) {
    setText(els.envOverall, 'Ambiente Óptimo');
    setClass(
      els.envOverall,
      'text-xs font-medium px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
    );
  } else if (alerts > 0) {
    setText(els.envOverall, `${alerts} ${alerts === 1 ? 'alerta ambiental' : 'alertas ambientales'}`);
    setClass(
      els.envOverall,
      'text-xs font-medium px-2.5 py-1 rounded-full bg-orange-500/15 text-orange-300 border border-orange-500/30'
    );
  } else {
    setText(els.envOverall, 'Sin lecturas');
    setClass(
      els.envOverall,
      'text-xs font-medium px-2.5 py-1 rounded-full bg-lamp-card text-lamp-muted border border-lamp-border'
    );
  }
}
