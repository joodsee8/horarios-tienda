const TURNOS = {
  T1: { inicio: '06:00', fin: '14:00', horas: 8 },
  T2: { inicio: '14:00', fin: '22:00', horas: 8 },
  T3: { inicio: '22:00', fin: '06:00', horas: 8 }
};
const DIAS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];

function minutos(hora) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hora || ''));
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function horasTurno(turno) {
  if (!turno || turno.tipo === 'descanso') return 0;
  if (TURNOS[turno.tipo]) return 8;
  if (turno.tipo === 'libre') {
    const a = minutos(turno.inicio);
    const b = minutos(turno.fin);
    if (a === null || b === null || a === b) return 0;
    return ((b - a + 1440) % 1440) / 60;
  }
  return 0;
}

function rangoTurno(turno) {
  if (TURNOS[turno.tipo]) return [minutos(TURNOS[turno.tipo].inicio), minutos(TURNOS[turno.tipo].inicio) + 480];
  if (turno.tipo === 'libre') {
    const a = minutos(turno.inicio);
    const b = minutos(turno.fin);
    if (a === null || b === null) return null;
    return [a, a + ((b - a + 1440) % 1440)];
  }
  return null;
}

function dentroDeRango(turno, desde, hasta) {
  const r = rangoTurno(turno);
  const a = minutos(desde);
  let b = minutos(hasta);
  if (!r || a === null || b === null) return false;
  if (b <= a) b += 1440;
  return r[0] >= a && r[1] <= b;
}

function diaSemana(fecha) {
  const d = new Date(fecha + 'T12:00:00Z');
  return DIAS[(d.getUTCDay() + 6) % 7];
}

function normalizarDia(dia) {
  if (!dia || typeof dia !== 'object') return null;
  const lista = Array.isArray(dia.turnos) ? dia.turnos : [];
  const especificos = ['T1', 'T2', 'T3'].filter((t) => lista.includes(t));
  let turnos;
  if (lista.includes('ninguno')) turnos = ['ninguno'];
  else if (especificos.length) turnos = especificos;
  else if (lista.includes('todos')) turnos = ['todos'];
  else turnos = [];
  const modo = ['todo', 'solo-turnos', 'ciertas'].includes(dia.modo) ? dia.modo : 'solo-turnos';
  return {
    turnos,
    modo,
    desde: minutos(dia.desde) !== null ? dia.desde : '09:00',
    hasta: minutos(dia.hasta) !== null ? dia.hasta : '15:00'
  };
}

function normalizarRestricciones(restricciones) {
  if (!restricciones || typeof restricciones !== 'object') return null;
  const fuente = restricciones.dias && typeof restricciones.dias === 'object' ? restricciones.dias : restricciones;
  const dias = {};
  for (const d of DIAS) {
    const dia = normalizarDia(fuente[d]);
    if (dia) dias[d] = dia;
  }
  if (!Object.keys(dias).length) return null;
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(String(restricciones.desde || '')) ? restricciones.desde : '';
  return { dias, desde };
}

function validarRestriccion(restricciones, fecha, turno) {
  if (!turno || turno.tipo === 'descanso') return { ok: true };
  const r = normalizarRestricciones(restricciones);
  if (!r) return { ok: true };
  if (r.desde && fecha < r.desde) return { ok: true };
  const dia = r.dias[diaSemana(fecha)];
  if (!dia) return { ok: true };
  if (dia.turnos.includes('ninguno')) return { ok: false, error: 'Ese día marcó Ninguno.' };
  if (dia.modo === 'ciertas') {
    if (!dentroDeRango(turno, dia.desde, dia.hasta)) {
      return { ok: false, error: 'Fuera de las horas que puede trabajar ese día (' + dia.desde + '–' + dia.hasta + ').' };
    }
    return { ok: true };
  }
  if (dia.modo === 'todo') return { ok: true };
  if (dia.turnos.includes('todos')) return { ok: true };
  if (TURNOS[turno.tipo] && dia.turnos.includes(turno.tipo)) return { ok: true };
  return { ok: false, error: 'Ese turno no está en sus restricciones de ese día.' };
}

function intervaloTurno(fecha, turno) {
  if (!turno || turno.tipo === 'descanso') return null;
  const r = rangoTurno(turno);
  const dia = Date.parse(String(fecha || '') + 'T12:00:00Z');
  if (!r || Number.isNaN(dia) || r[1] <= r[0]) return null;
  const base = Math.round(dia / 86400000) * 1440;
  return [base + r[0], base + r[1]];
}

function salidaProhibida(turno) {
  if (!turno || turno.tipo === 'descanso') return false;
  const r = rangoTurno(turno);
  if (!r || r[1] <= r[0]) return true;
  const fin = ((r[1] % 1440) + 1440) % 1440;
  return fin > 1380 || fin < 360;
}

function listaTurnos(turnos) {
  if (!turnos) return [];
  const lista = Array.isArray(turnos)
    ? turnos.map((x) => ({ fecha: x.fecha, turno: x.turno || x }))
    : Object.entries(turnos).map(([fecha, turno]) => ({ fecha, turno }));
  return lista
    .filter((x) => x.turno && x.turno.tipo !== 'descanso')
    .map((x) => ({ ...x, intervalo: intervaloTurno(x.fecha, x.turno) }))
    .filter((x) => x.intervalo)
    .sort((a, b) => a.intervalo[0] - b.intervalo[0] || a.fecha.localeCompare(b.fecha));
}

function violacionesReglasDuras(turnos) {
  const lista = listaTurnos(turnos);
  const violaciones = [];
  for (const x of lista) {
    if (salidaProhibida(x.turno)) {
      violaciones.push({
        fecha: x.fecha, fechas: [x.fecha],
        error: 'Salida entre 23:00 y 6:00 no permitida por transporte.'
      });
    }
  }
  for (let i = 1; i < lista.length; i++) {
    const descanso = lista[i].intervalo[0] - lista[i - 1].intervalo[1];
    if (descanso < 480) {
      const error = lista[i - 1].turno.tipo === 'T3' && lista[i].turno.tipo === 'T1'
        ? 'T3 y T1 al día siguiente son 16 h seguidas.'
        : 'Menos de 8 h de descanso entre turnos.';
      violaciones.push({ fecha: lista[i].fecha, fechas: [lista[i - 1].fecha, lista[i].fecha], error });
    }
  }
  for (let i = 2; i < lista.length; i++) {
    const descanso1 = lista[i - 1].intervalo[0] - lista[i - 2].intervalo[1];
    const descanso2 = lista[i].intervalo[0] - lista[i - 1].intervalo[1];
    if (descanso1 === 480 && descanso2 === 480) {
      const tipos = lista.slice(i - 2, i + 1).map((x) => x.turno.tipo).join(',');
      violaciones.push({
        fecha: lista[i].fecha,
        fechas: lista.slice(i - 2, i + 1).map((x) => x.fecha),
        error: tipos === 'T3,T2,T1'
          ? 'T3, T2 y T1 seguidos dejan solo 8 h de descanso.'
          : 'Tres turnos seguidos con solo 8 h de descanso entre cada uno.'
      });
    }
  }
  return violaciones;
}

function validarReglasDuras(turnos) {
  const violaciones = violacionesReglasDuras(turnos);
  return violaciones.length ? { ok: false, error: violaciones[0].error, violaciones } : { ok: true, violaciones };
}

function validarCandidatoReglasDuras(existentes, fecha, turno) {
  if (!turno || turno.tipo === 'descanso') return { ok: true };
  if (salidaProhibida(turno)) {
    return { ok: false, error: 'Salida entre 23:00 y 6:00 no permitida por transporte.' };
  }
  const lista = listaTurnos(existentes).filter((x) => x.fecha !== fecha);
  lista.push({ fecha, turno });
  const violacion = violacionesReglasDuras(lista).find((v) => v.fechas.includes(fecha));
  return violacion ? { ok: false, error: violacion.error } : { ok: true };
}

const CORTES_CAJA = [
  { hora: '06:20', minutos: 380 },
  { hora: '14:20', minutos: 860 },
  { hora: '22:20', minutos: 1340 }
];

function cortesEnFecha(entradas, fecha) {
  const dia = Date.parse(String(fecha || '') + 'T12:00:00Z');
  const base = Math.round(dia / 86400000) * 1440;
  return CORTES_CAJA.map((corte) => {
    const momento = base + corte.minutos;
    const presentes = new Set();
    (entradas || []).forEach((x, i) => {
      const intervalo = intervaloTurno(x.fecha, x.turno || x);
      if (intervalo && intervalo[0] <= momento && intervalo[1] >= momento - 20) {
        presentes.add(x.empleado !== undefined ? String(x.empleado) : 'entrada-' + i);
      }
    });
    return { hora: corte.hora, personas: presentes.size, cumple: presentes.size >= 2 };
  });
}

function enOperacion(persona) {
  if (!persona) return false;
  if (persona.enOperacion === true) return true;
  if (persona.enOperacion === false) return false;
  const primero = String(persona.nombre || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim().split(/\s+/)[0];
  return primero !== 'rosalba';
}

function normalizarMetaParcial(meta) {
  const tipo = meta && typeof meta === 'object' ? meta.tipo : meta;
  if (tipo === 'mas' || tipo === 'más' || tipo === 'mas-de-24') return { tipo: 'mas', horas: 24 };
  if (tipo === '46' || tipo === 46) return { tipo: '46', horas: 46 };
  return { tipo: '24', horas: 24 };
}

function normalizarMetasParciales(metas, personas) {
  const salida = {};
  if (!metas || typeof metas !== 'object') return salida;
  const parciales = personas
    ? new Set(personas.filter((p) => p.jornada === 'parcial' && enOperacion(p)).map((p) => String(p.empleado)))
    : null;
  for (const [empleado, meta] of Object.entries(metas)) {
    if (parciales && !parciales.has(String(empleado))) continue;
    salida[empleado] = normalizarMetaParcial(meta);
  }
  return salida;
}

function resumenSemana(tipoJornada, turnos) {
  const lista = turnos || [];
  const horas = lista.reduce((s, t) => s + horasTurno(t), 0);
  const turnosT = lista.filter((t) => TURNOS[t.tipo]).length;
  const horasLibres = lista.filter((t) => t.tipo === 'libre').reduce((s, t) => s + horasTurno(t), 0);
  const diasTrabajados = lista.filter((t) => t.tipo !== 'descanso').length;
  const tope = tipoJornada === 'parcial' ? 24 : 46;
  const alertas = [];
  const avisos = [];
  if (tipoJornada === 'parcial') {
    if (horas < 24) avisos.push('Faltan ' + (24 - horas) + ' h para las 24 h.');
  } else if (horas < 46) {
    alertas.push('Faltan ' + (46 - horas) + ' h para las 46 h exactas (' + horas + ' h).');
  } else if (horas > 46) {
    alertas.push('Sobran ' + (horas - 46) + ' h de las 46 h exactas (' + horas + ' h).');
  }
  if (turnosT > 5) alertas.push('Más de 5 turnos T (' + turnosT + ').');
  if (diasTrabajados >= 7) alertas.push('Sin día de descanso.');
  return { horas, turnosT, horasLibres, diasTrabajados, tope, alertas, avisos };
}

module.exports = {
  TURNOS, DIAS, enOperacion, minutos, horasTurno, dentroDeRango, diaSemana,
  normalizarDia, normalizarRestricciones, validarRestriccion, resumenSemana,
  intervaloTurno, salidaProhibida, violacionesReglasDuras, validarReglasDuras,
  validarCandidatoReglasDuras, normalizarMetaParcial, normalizarMetasParciales,
  CORTES_CAJA, cortesEnFecha
};
