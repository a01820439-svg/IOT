// Store único del dashboard y reglas puras para fusionar cambios en vivo.

export const MAX_FILAS = 200;

export function crearStore() {
  return {
    dispositivos: [],
    estado: null,
    config: null,
    sesiones: [],
    lecturas: [],
    eventos: [],
    comandos: [],
    diario: [],
    racha: null,
    resumen: null,
    ambiente: [],
    porHora: [],
    salud: null,
    canal: null,
    errores: {},
  };
}

const PESTANAS = {
  estado: ['inicio'],
  lectura: ['inicio', 'ambiente', 'actividad'],
  sesion: ['inicio', 'sesiones', 'ambiente', 'insights'],
  evento: ['actividad'],
  comando: ['inicio', 'actividad', 'dispositivo'],
  config: ['inicio', 'ambiente', 'dispositivo'],
};

const LISTAS = { lectura: 'lecturas', evento: 'eventos', comando: 'comandos', sesion: 'sesiones' };

function quitar(lista, id) {
  return lista.filter((f) => f.id !== id);
}

function upsert(lista, fila) {
  const i = lista.findIndex((f) => f.id === fila.id);
  if (i === -1) return [fila, ...lista];
  const copia = lista.slice();
  copia[i] = { ...copia[i], ...fila };
  return copia;
}

export function aplicarCambio(store, tipo, fila, evento) {
  if (!PESTANAS[tipo]) throw new Error(`aplicarCambio: tipo desconocido ${tipo}`);
  if (tipo === 'estado' || tipo === 'config') {
    store[tipo] = evento === 'DELETE' ? null : fila;
  } else {
    const clave = LISTAS[tipo];
    let lista = store[clave];
    if (evento === 'DELETE') lista = quitar(lista, fila.id);
    else lista = upsert(lista, fila);
    if (tipo === 'sesion') lista.sort((a, b) => Date.parse(b.inicio) - Date.parse(a.inicio));
    store[clave] = lista.slice(0, MAX_FILAS);
  }
  return new Set(PESTANAS[tipo]);
}

export function sesionCerro(fila) {
  return fila.estado !== 'en_curso';
}
