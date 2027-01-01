const { enOperacion } = require('./logic');
const { esAdmin } = require('./permisos');

const TIPOS_DESVIACION = ['faltante', 'sobrante', 'abono', 'extra'];

function cajaActivada(ajustes) {
  return !ajustes || ajustes.cajaActivada !== false;
}

function mesDe(fecha) {
  return String(fecha || '').slice(0, 7);
}

function esEncargadoDelMes(usuario, encargado, mes) {
  return !!usuario && !!encargado && encargado.mes === mes
    && String(encargado.empleado) === String(usuario.empleado);
}

function puedeRegistrarA(usuario, empleadoObjetivo, encargado, fecha) {
  if (!usuario || !empleadoObjetivo) return false;
  if (esAdmin(usuario)) return true;
  if (String(usuario.empleado) === String(empleadoObjetivo)) return true;
  return esEncargadoDelMes(usuario, encargado, mesDe(fecha));
}

function puedeVerDesviacionesDe(usuario, empleadoObjetivo, encargado, mes) {
  if (!usuario) return false;
  if (esAdmin(usuario)) return true;
  if (String(usuario.empleado) === String(empleadoObjetivo)) return true;
  return esEncargadoDelMes(usuario, encargado, mes);
}

function cruzaMedianoche(turno) {
  if (!turno) return false;
  if (turno.tipo === 'T3') return true;
  return turno.tipo === 'libre' && turno.inicio && turno.fin && turno.fin <= turno.inicio;
}

function personasEnTurno(users, shifts, fecha, fechaAnterior) {
  const porEmpleado = new Map();
  for (const user of users || []) {
    if (user.activo === false || !enOperacion(user)) continue;
    const delDia = (shifts || []).find((s) => String(s.empleado) === String(user.empleado) && s.fecha === fecha && s.tipo !== 'descanso');
    const nocheAnterior = (shifts || []).find((s) => String(s.empleado) === String(user.empleado)
      && s.fecha === fechaAnterior && cruzaMedianoche(s));
    const turno = delDia || nocheAnterior;
    if (!turno) continue;
    porEmpleado.set(String(user.empleado), {
      empleado: user.empleado, nombre: user.nombre, rol: user.rol, jornada: user.jornada,
      color: user.color || '',
      turno: { tipo: turno.tipo, inicio: turno.inicio || '', fin: turno.fin || '', fecha: turno.fecha }
    });
  }
  return [...porEmpleado.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
}

function impactoMovimiento(mov, empleado) {
  if (!mov || mov.estado === 'NO REAL' || mov.estado === 'PENDIENTE_APROBACION') return 0;
  const monto = Number(mov.monto) || 0;
  const esDueno = String(mov.empleado) === String(empleado);
  const esReceptor = mov.receptorEmpleado && String(mov.receptorEmpleado) === String(empleado);
  if (mov.tipo === 'faltante' && esDueno) return -monto;
  if (mov.tipo === 'sobrante' && esDueno) return monto;
  if (mov.tipo === 'abono' && esDueno) return monto;
  if (mov.tipo === 'extra' && esDueno && esReceptor) return 0;
  if (mov.tipo === 'extra' && esDueno) return monto;
  if (mov.tipo === 'extra' && esReceptor) return -monto;
  return 0;
}

function resumenDesviaciones(movimientos, empleado, mes) {
  const propios = (movimientos || []).filter((m) => String(m.empleado) === String(empleado)
    || (m.receptorEmpleado && String(m.receptorEmpleado) === String(empleado)));
  const ordenados = [...propios].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))
    || String(a.creado || '').localeCompare(String(b.creado || '')));
  let balance = 0;
  for (const mov of ordenados) {
    balance += impactoMovimiento(mov, empleado);
    if (balance > -0.01) balance = Math.max(balance, 0);
  }
  const delMes = ordenados.filter((m) => mesDe(m.fecha) === mes);
  const suma = (tipo) => delMes
    .filter((m) => m.tipo === tipo && String(m.empleado) === String(empleado)
      && !(tipo === 'extra' && String(m.receptorEmpleado || '') === String(empleado))
      && m.estado !== 'NO REAL' && m.estado !== 'PENDIENTE_APROBACION')
    .reduce((total, m) => total + (Number(m.monto) || 0), 0);
  const incidencias = delMes.filter((m) => String(m.empleado) === String(empleado)
    && (m.tipo === 'faltante' || m.tipo === 'sobrante')
    && Math.abs(Number(m.monto) || 0) <= 19 && m.estado !== 'NO REAL').length;
  return {
    deudaActiva: balance < -0.01 ? Math.abs(balance) : 0,
    balance: Math.round(balance * 100) / 100,
    faltantes: suma('faltante'), sobrantes: suma('sobrante'),
    abonos: suma('abono'), extra: suma('extra'), incidencias
  };
}

module.exports = {
  TIPOS_DESVIACION, cajaActivada, mesDe, esEncargadoDelMes, puedeRegistrarA,
  puedeVerDesviacionesDe, cruzaMedianoche, personasEnTurno,
  impactoMovimiento, resumenDesviaciones
};
