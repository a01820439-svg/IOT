// Línea de conexión del navbar: combina el canal Realtime con el latido del dispositivo.
export function lineaConexion(canal, desconectado) {
  if (canal !== 'SUBSCRIBED') return { texto: 'reconectando…', tono: 'mut' };
  if (desconectado) return { texto: 'dispositivo sin conexión', tono: 'tom' };
  return { texto: 'en vivo', tono: 'normal' };
}
