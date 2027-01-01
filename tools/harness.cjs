const assert = require('assert');
const {
  validarRestriccion, normalizarRestricciones, resumenSemana, horasTurno, enOperacion,
  salidaProhibida, validarReglasDuras, validarCandidatoReglasDuras, cortesEnFecha
} = require('../lib/logic');
const { generarPropuestas, coberturaDia } = require('../lib/propuestas');
const {
  cajaActivada, puedeRegistrarA, puedeVerDesviacionesDe, personasEnTurno, resumenDesviaciones
} = require('../lib/desviaciones');
const { tieneMarcaDev, modoDevActivo, esAdmin } = require('../lib/permisos');

const restricciones = {
  dias: {
    lunes: { turnos: ['T1', 'T2'], modo: 'solo-turnos' },
    martes: { turnos: ['todos'], modo: 'ciertas', desde: '09:00', hasta: '15:00' },
    miercoles: { turnos: ['ninguno'], modo: 'solo-turnos' },
    jueves: { turnos: ['T3'], modo: 'todo' }
  }
};

assert.equal(validarRestriccion(restricciones, '2027-01-04', { tipo: 'T1' }).ok, true);
assert.equal(validarRestriccion(restricciones, '2027-01-04', { tipo: 'T3' }).ok, false);
assert.equal(validarRestriccion(restricciones, '2027-01-04', { tipo: 'libre', inicio: '09:00', fin: '13:00' }).ok, false);
assert.equal(validarRestriccion(restricciones, '2027-01-05', { tipo: 'libre', inicio: '09:00', fin: '15:00' }).ok, true);
assert.equal(validarRestriccion(restricciones, '2027-01-05', { tipo: 'libre', inicio: '08:00', fin: '14:00' }).ok, false);
assert.equal(validarRestriccion(restricciones, '2027-01-05', { tipo: 'T2' }).ok, false);
assert.equal(validarRestriccion(restricciones, '2027-01-06', { tipo: 'T1' }).ok, false);
assert.equal(validarRestriccion(restricciones, '2027-01-06', { tipo: 'descanso' }).ok, true);
assert.equal(validarRestriccion(restricciones, '2027-01-07', { tipo: 'T2' }).ok, true);
assert.equal(horasTurno({ tipo: 'libre', inicio: '22:00', fin: '06:00' }), 8);
assert.equal(horasTurno({ tipo: 'libre', inicio: '09:30', fin: '15:00' }), 5.5);

const completo = resumenSemana('completo', [
  { tipo: 'T1' }, { tipo: 'T1' }, { tipo: 'T1' }, { tipo: 'T1' }, { tipo: 'T1' },
  { tipo: 'libre', inicio: '09:00', fin: '15:00' }
]);
assert.equal(completo.horas, 46);
assert.equal(completo.turnosT, 5);
assert.equal(completo.alertas.length, 0);

const pasado = resumenSemana('parcial', [{ tipo: 'T1' }, { tipo: 'T2' }, { tipo: 'T3' }, { tipo: 'T1' }]);
assert.equal(pasado.horas, 32);
assert.equal(pasado.alertas.length, 0);
const corto = resumenSemana('parcial', [{ tipo: 'T1' }, { tipo: 'T2' }]);
assert.deepEqual(corto.avisos, ['Faltan 8 h.']);

const seisT = resumenSemana('completo', Array.from({ length: 6 }, () => ({ tipo: 'T1' })));
assert.ok(seisT.alertas.some((a) => a === '6 turnos T.'));

const cortoCompleto = resumenSemana('completo', [{ tipo: 'T1' }, { tipo: 'T1' }, { tipo: 'T1' }, { tipo: 'T1' }, { tipo: 'T1' }]);
assert.equal(cortoCompleto.horas, 40);
assert.deepEqual(cortoCompleto.alertas, ['Faltan 6 h.']);
const pasadoCompleto = resumenSemana('completo', [
  { tipo: 'T1' }, { tipo: 'T1' }, { tipo: 'T1' }, { tipo: 'T1' }, { tipo: 'T1' },
  { tipo: 'libre', inicio: '09:00', fin: '17:00' }
]);
assert.equal(pasadoCompleto.horas, 48);
assert.deepEqual(pasadoCompleto.alertas, ['Sobran 2 h.']);


const futura = { ...restricciones, desde: '2027-02-01' };
assert.equal(validarRestriccion(futura, '2027-01-04', { tipo: 'T3' }).ok, true);
const vigente = { ...restricciones, desde: '2027-01-01' };
assert.equal(validarRestriccion(vigente, '2027-01-04', { tipo: 'T3' }).ok, false);

assert.equal(salidaProhibida({ tipo: 'T1' }), false);
assert.equal(salidaProhibida({ tipo: 'T2' }), false);
assert.equal(salidaProhibida({ tipo: 'T3' }), false);
assert.equal(salidaProhibida({ tipo: 'libre', inicio: '18:00', fin: '22:00' }), false);
assert.equal(salidaProhibida({ tipo: 'libre', inicio: '22:00', fin: '06:00' }), false);
assert.equal(salidaProhibida({ tipo: 'libre', inicio: '22:00', fin: '07:00' }), false);
assert.equal(salidaProhibida({ tipo: 'libre', inicio: '18:00', fin: '22:01' }), false);
assert.equal(salidaProhibida({ tipo: 'libre', inicio: '14:30', fin: '22:30' }), false);
assert.equal(salidaProhibida({ tipo: 'libre', inicio: '14:00', fin: '22:30' }), false);
assert.equal(salidaProhibida({ tipo: 'libre', inicio: '15:00', fin: '23:00' }), false);
assert.equal(salidaProhibida({ tipo: 'libre', inicio: '15:00', fin: '23:01' }), true);
assert.equal(salidaProhibida({ tipo: 'libre', inicio: '22:00', fin: '02:00' }), true);
assert.equal(salidaProhibida({ tipo: 'libre', inicio: '23:00', fin: '05:59' }), true);
assert.equal(salidaProhibida({ tipo: 'libre', inicio: '22:00', fin: '06:00' }), false);

const t3Lunes = [{ fecha: '2027-01-04', turno: { tipo: 'T3' } }];
assert.equal(validarCandidatoReglasDuras(t3Lunes, '2027-01-05', { tipo: 'T1' }).ok, false);
assert.equal(validarCandidatoReglasDuras(t3Lunes, '2027-01-05', { tipo: 'T2' }).ok, true);
assert.equal(validarCandidatoReglasDuras(
  [...t3Lunes, { fecha: '2027-01-05', turno: { tipo: 'T2' } }], '2027-01-06', { tipo: 'T1' }
).ok, false);
assert.equal(validarCandidatoReglasDuras(
  [{ fecha: '2027-01-03', turno: { tipo: 'T3' } }], '2027-01-04', { tipo: 'T1' }
).ok, false);
assert.equal(validarCandidatoReglasDuras(
  [{ fecha: '2027-01-10', turno: { tipo: 'T3' } }], '2027-01-11', { tipo: 'T1' }
).ok, false);
assert.equal(validarCandidatoReglasDuras(
  [{ fecha: '2027-01-03', turno: { tipo: 'T3' } }], '2027-01-04', { tipo: 'T2' }
).ok, true);
assert.equal(validarCandidatoReglasDuras(
  [
    { fecha: '2027-01-03', turno: { tipo: 'T3' } },
    { fecha: '2027-01-04', turno: { tipo: 'T2' } }
  ], '2027-01-05', { tipo: 'T1' }
).ok, false);
assert.equal(validarCandidatoReglasDuras(
  [
    { fecha: '2027-01-02', turno: { tipo: 'T3' } },
    { fecha: '2027-01-03', turno: { tipo: 'T2' } }
  ], '2027-01-04', { tipo: 'T1' }
).ok, false);
assert.equal(validarCandidatoReglasDuras(
  [{ fecha: '2027-01-04', turno: { tipo: 'libre', inicio: '20:00', fin: '06:00' } }],
  '2027-01-05', { tipo: 'libre', inicio: '14:00', fin: '22:00' }
).ok, true);
assert.equal(validarCandidatoReglasDuras(
  [
    { fecha: '2027-01-04', turno: { tipo: 'libre', inicio: '20:00', fin: '06:00' } },
    { fecha: '2027-01-05', turno: { tipo: 'libre', inicio: '14:00', fin: '22:00' } }
  ],
  '2027-01-06', { tipo: 'libre', inicio: '06:00', fin: '14:00' }
).ok, false);
assert.equal(validarCandidatoReglasDuras(
  [{ fecha: '2027-01-04', turno: { tipo: 'libre', inicio: '22:00', fin: '08:00' } }],
  '2027-01-05', { tipo: 'libre', inicio: '09:00', fin: '15:00' }
).ok, false);
assert.equal(validarCandidatoReglasDuras([], '2027-01-04', { tipo: 'libre', inicio: '18:00', fin: '23:00' }).ok, true);
assert.equal(validarCandidatoReglasDuras([], '2027-01-04', { tipo: 'libre', inicio: '14:00', fin: '22:30' }).ok, true);
assert.equal(validarCandidatoReglasDuras([], '2027-01-04', { tipo: 'libre', inicio: '18:00', fin: '23:01' }).ok, false);
assert.equal(validarReglasDuras({
  '2027-01-04': { tipo: 'T3' }, '2027-01-05': { tipo: 'T2' }
}).ok, true);
assert.equal(validarReglasDuras({
  '2027-01-04': { tipo: 'T3' }, '2027-01-05': { tipo: 'T2' }, '2027-01-06': { tipo: 'T1' }
}).ok, false);

const corte620 = (entradas) => cortesEnFecha(entradas, '2027-01-05')[0];
assert.equal(corte620([
  { empleado: '1', fecha: '2027-01-04', turno: { tipo: 'libre', inicio: '22:00', fin: '07:00' } },
  { empleado: '2', fecha: '2027-01-05', turno: { tipo: 'libre', inicio: '07:00', fin: '15:00' } }
]).personas, 1);
assert.equal(corte620([
  { empleado: '1', fecha: '2027-01-04', turno: { tipo: 'libre', inicio: '22:00', fin: '07:00' } },
  { empleado: '2', fecha: '2027-01-05', turno: { tipo: 'libre', inicio: '07:00', fin: '15:00' } }
]).cumple, false);
assert.equal(corte620([
  { empleado: '1', fecha: '2027-01-04', turno: { tipo: 'libre', inicio: '22:00', fin: '07:00' } },
  { empleado: '2', fecha: '2027-01-05', turno: { tipo: 'T1' } }
]).cumple, true);
assert.equal(corte620([
  { empleado: '1', fecha: '2027-01-04', turno: { tipo: 'T3' } },
  { empleado: '2', fecha: '2027-01-05', turno: { tipo: 'T1' } }
]).personas, 2);
const corte1420 = (turnos) => cortesEnFecha(
  turnos.map((turno, i) => ({ empleado: String(i + 1), fecha: '2027-01-05', turno })), '2027-01-05'
)[1];
assert.equal(corte1420([{ tipo: 'T1' }, { tipo: 'T2' }]).cumple, true);
assert.equal(corte1420([{ tipo: 'T2' }, { tipo: 'T2' }]).cumple, true);
assert.equal(corte1420([{ tipo: 'T2' }, { tipo: 'libre', inicio: '12:00', fin: '20:00' }]).cumple, true);
assert.equal(corte1420([{ tipo: 'T2' }, { tipo: 'libre', inicio: '17:00', fin: '22:00' }]).cumple, false);
const corte2220 = (turnos) => cortesEnFecha(
  turnos.map((turno, i) => ({ empleado: String(i + 1), fecha: '2027-01-05', turno })), '2027-01-05'
)[2];
assert.equal(corte2220([{ tipo: 'T2' }, { tipo: 'T3' }]).cumple, true);
assert.equal(corte2220([{ tipo: 'T3' }, { tipo: 'libre', inicio: '22:00', fin: '07:00' }]).cumple, true);
assert.equal(corte2220([{ tipo: 'T3' }, { tipo: 'libre', inicio: '17:00', fin: '22:00' }]).cumple, true);
assert.equal(corte2220([{ tipo: 'T3' }, { tipo: 'libre', inicio: '14:00', fin: '22:00' }]).cumple, true);
assert.equal(corte2220([{ tipo: 'T3' }]).cumple, false);

function revisarPropuestas(props, contexto) {
  for (const prop of props) {
    for (const [empleado, turnos] of Object.entries(prop.turnos)) {
      const lista = [
        ...((contexto || {})[empleado] || []),
        ...Object.entries(turnos).map(([fecha, turno]) => ({ fecha, turno }))
      ];
      const v = validarReglasDuras(lista);
      assert.ok(v.ok, prop.nombre + ' empleado ' + empleado + ': ' + v.error);
    }
  }
  return props;
}

const DIAS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];
const restr = (fn) => ({ desde: '2027-01-01', dias: Object.fromEntries(DIAS.map((d) => [d, fn(d)])) });
const equipo = [
  { empleado: '1', nombre: 'Erika', jornada: 'completo' },
  { empleado: '2', nombre: 'Julieta', jornada: 'completo' },
  { empleado: '3', nombre: 'Sandra', jornada: 'completo' },
  { empleado: '4', nombre: 'Rebeca', jornada: 'completo' },
  { empleado: '5', nombre: 'José', jornada: 'parcial', restricciones: restr((d) => d === 'sabado'
    ? { turnos: ['T1', 'T2', 'T3'], modo: 'solo-turnos' }
    : d === 'domingo' ? { turnos: ['ninguno'], modo: 'solo-turnos' } : { turnos: ['T1', 'T2'], modo: 'solo-turnos' }) },
  { empleado: '6', nombre: 'Carlos', jornada: 'parcial', restricciones: restr((d) => d === 'sabado'
    ? { turnos: ['T1', 'T2', 'T3'], modo: 'solo-turnos' }
    : { turnos: ['T1', 'T2'], modo: 'solo-turnos' }) }
];
const propuestas = generarPropuestas({
  semana: '2027-01-04', personas: equipo, peticiones: [],
  eventos: [{ fecha: '2027-01-08', titulo: 'Concierto' }]
});
assert.equal(propuestas.length, 3);
revisarPropuestas(propuestas);
for (const prop of propuestas) {
  assert.equal(prop.resumen.huecos.length, 0, prop.nombre + ': ' + prop.resumen.huecos.join(' '));
  const erika = prop.resumen.personas.find((x) => x.nombre === 'Erika');
  assert.equal(erika.descansos, 2);
  assert.equal(Object.keys(prop.turnos['1']).length, 5);
  for (const turno of Object.values(prop.turnos['1'])) {
    assert.equal(turno.inicio, '22:00');
    assert.ok(['07:00', '08:00'].includes(turno.fin));
  }
  for (const turnos of Object.values(prop.turnos)) {
    for (const turno of Object.values(turnos)) {
      assert.notEqual(turno.fin, '22:30', prop.nombre + ' trae salida 22:30');
    }
  }
  for (const c of prop.resumen.cobertura) {
    assert.ok(c.manana >= 1 && c.nocheTemprano >= 1 && c.noche >= 1);
    if (['martes', 'viernes', 'sabado', 'domingo'].includes(c.dia)) {
      assert.ok(c.mediodiaT2 >= 2, prop.nombre + ' ' + c.dia + ' t2 ' + c.mediodiaT2);
    }
    assert.ok(c.mediodia >= 2, prop.nombre + ' ' + c.dia + ' cobertura 12-20 ' + c.mediodia);
    assert.ok(c.mediodia >= c.objetivoMediodia, prop.nombre + ' ' + c.dia + ' objetivo ' + c.objetivoMediodia);
    assert.equal(c.cortes.length, 3, prop.nombre + ' ' + c.dia + ' sin cortes en el resumen');
    assert.ok(!prop.resumen.avisos.some((a) => a.includes('sin segunda persona')),
      prop.nombre + ' repite cortes en avisos: ' + prop.resumen.avisos.join(' / '));
    assert.ok(!prop.resumen.avisos.some((a) => a.includes('entre 12:00 y 20:00')),
      prop.nombre + ' repite 12-20 en avisos: ' + prop.resumen.avisos.join(' / '));
  }
  assert.ok(prop.resumen.cobertura.reduce((sum, c) => sum + c.cortesOk, 0) >= 18,
    prop.nombre + ' cortes cumplidos ' + prop.resumen.cobertura.reduce((sum, c) => sum + c.cortesOk, 0) + '/21');
  const fechas = Object.keys(prop.turnos['2']).concat(Object.keys(prop.turnos['3']), Object.keys(prop.turnos['4']),
    Object.keys(prop.turnos['5']), Object.keys(prop.turnos['6']));
  for (let i = 0; i < 7; i++) {
    const fecha = '2027-01-' + String(4 + i).padStart(2, '0');
    if (!prop.turnos['1'][fecha]) {
      const cubre = ['2', '3', '4'].some((e) => prop.turnos[e][fecha] && prop.turnos[e][fecha].tipo === 'T3')
        || (i === 5 && ['5', '6'].some((e) => prop.turnos[e][fecha] && prop.turnos[e][fecha].tipo === 'T3'));
      assert.ok(cubre, 'descanso de Erika sin cobertura válida: ' + fecha);
    }
  }
  assert.ok(fechas.length > 0);
  for (const x of prop.resumen.personas) {
    if (x.jornada !== 'parcial') {
      assert.equal(x.horas, 46, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
      if (x.nombre !== 'Erika') {
        assert.ok(x.turnosT >= 2, prop.nombre + ' ' + x.nombre + ' turnos T ' + x.turnosT);
      }
    } else {
      assert.ok(x.horas >= 24, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
    }
  }
}

const contextoBorde = {
  1: [{ fecha: '2027-01-11', turno: { tipo: 'T1' } }],
  2: [{ fecha: '2027-01-03', turno: { tipo: 'T3' } }],
  3: [{ fecha: '2027-01-11', turno: { tipo: 'T1' } }]
};
for (const prop of revisarPropuestas(generarPropuestas({
  semana: '2027-01-04', personas: equipo, peticiones: [], eventos: [], contexto: contextoBorde
}), contextoBorde)) {
  assert.notEqual((prop.turnos['2']['2027-01-04'] || {}).tipo, 'T1', prop.nombre + ' Julieta T1 tras T3 del domingo');
  if ((prop.turnos['2']['2027-01-04'] || {}).tipo === 'T2') {
    assert.notEqual((prop.turnos['2']['2027-01-05'] || {}).tipo, 'T1',
      prop.nombre + ' Julieta T1 martes tras T3 domingo y T2 lunes');
  }
  assert.notEqual((prop.turnos['3']['2027-01-10'] || {}).tipo, 'T3', prop.nombre + ' Sandra T3 antes de T1 del lunes');
  assert.ok(!prop.turnos['1']['2027-01-10'], prop.nombre + ' Erika noche del domingo antes de T1 del lunes');
  for (const c of prop.resumen.cobertura) {
    assert.ok(c.mediodia >= 2, prop.nombre + ' ' + c.dia + ' cobertura 12-20 con borde ' + c.mediodia);
  }
  for (const x of prop.resumen.personas) {
    if (x.jornada === 'parcial') assert.ok(x.horas >= 24, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
    else assert.equal(x.horas, 46, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
  }
}

assert.equal(coberturaDia([{ tipo: 'T2' }, { tipo: 'T2' }]).mediodia, 2);
assert.equal(coberturaDia([{ tipo: 'T2' }, { tipo: 'T2' }]).mediodiaT2, 2);
for (const libre of [
  { tipo: 'libre', inicio: '17:00', fin: '22:00' },
  { tipo: 'libre', inicio: '14:00', fin: '18:00' },
  { tipo: 'libre', inicio: '10:00', fin: '18:00' },
  { tipo: 'libre', inicio: '14:00', fin: '21:00' },
  { tipo: 'libre', inicio: '06:00', fin: '12:30' },
  { tipo: 'libre', inicio: '19:30', fin: '22:00' }
]) {
  assert.equal(coberturaDia([{ tipo: 'T2' }, libre]).mediodia, 2, 'no contó ' + libre.inicio + '-' + libre.fin);
}
assert.equal(coberturaDia([{ tipo: 'T2' }, { tipo: 'libre', inicio: '06:00', fin: '12:00' }]).mediodia, 1);
assert.equal(coberturaDia([{ tipo: 'T2' }, { tipo: 'libre', inicio: '20:00', fin: '22:00' }]).mediodia, 1);
for (const prop of propuestas) {
  let t2Semana = 0;
  let libresMediodia = 0;
  for (const c of prop.resumen.cobertura) {
    assert.ok(c.mediodiaT2 >= 1, prop.nombre + ' ' + c.dia + ' sin t2 en 12-20');
    t2Semana += c.mediodiaT2;
    const turnosDia = Object.values(prop.turnos).map((t) => t[c.fecha]).filter(Boolean);
    assert.equal(c.mediodiaT2, turnosDia.filter((t) => t.tipo === 'T2'
      || (t.tipo === 'libre' && t.inicio === '14:00' && t.fin === '22:00')).length);
    libresMediodia += turnosDia.filter((t) => t.tipo === 'libre' && t.inicio < '20:00' && t.fin > '12:00').length;
  }
  assert.ok(t2Semana >= 8, prop.nombre + ' solo ' + t2Semana + ' t2 en la semana');
  assert.ok(t2Semana > libresMediodia, prop.nombre + ' prefirió libres sobre t2: ' + t2Semana + ' vs ' + libresMediodia);
}

const sinErika = generarPropuestas({ semana: '2027-01-04', personas: equipo.slice(1), peticiones: [], eventos: [] });
assert.ok(sinErika[0].resumen.avisos.some((a) => a.startsWith('Sin registrar:') && a.includes('Erika')));


const contaminada = { desde: '2026-12-01', dias: {
  lunes: { turnos: ['todos', 'T1', 'T2'], modo: 'solo-turnos' },
  martes: { turnos: ['todos', 'ninguno'], modo: 'todo' },
  miercoles: { turnos: [], modo: 'solo-turnos' },
  jueves: { turnos: ['todos'], modo: 'ciertas', desde: '09:00', hasta: '15:00' }
} };
assert.equal(validarRestriccion(contaminada, '2026-12-28', { tipo: 'T3' }).ok, false);
assert.equal(validarRestriccion(contaminada, '2026-12-28', { tipo: 'T2' }).ok, true);
assert.equal(validarRestriccion(contaminada, '2026-12-28', { tipo: 'libre', inicio: '09:00', fin: '13:00' }).ok, false);
assert.equal(validarRestriccion(contaminada, '2026-12-29', { tipo: 'T1' }).ok, false);
assert.equal(validarRestriccion(contaminada, '2026-12-30', { tipo: 'T1' }).ok, false);
assert.equal(validarRestriccion(contaminada, '2026-12-31', { tipo: 'T1' }).ok, false);
assert.equal(validarRestriccion(contaminada, '2026-12-31', { tipo: 'libre', inicio: '09:00', fin: '15:00' }).ok, true);
assert.equal(validarRestriccion(contaminada, '2026-12-31', { tipo: 'libre', inicio: '14:00', fin: '16:00' }).ok, false);
assert.deepEqual(normalizarRestricciones(contaminada).dias.lunes.turnos, ['T1', 'T2']);
assert.deepEqual(normalizarRestricciones(contaminada).dias.martes.turnos, ['ninguno']);
const sinRestricciones = null;
assert.equal(validarRestriccion(sinRestricciones, '2026-12-28', { tipo: 'T3' }).ok, true);

const parcialRestringido = {
  empleado: '9', nombre: 'Parcial', jornada: 'parcial',
  restricciones: { desde: '2027-01-01', dias: {
    lunes: { turnos: ['todos', 'T1', 'T2'], modo: 'solo-turnos' },
    martes: { turnos: ['todos'], modo: 'ciertas', desde: '09:00', hasta: '15:00' },
    miercoles: { turnos: ['ninguno'], modo: 'solo-turnos' },
    jueves: { turnos: ['T1', 'T2'], modo: 'solo-turnos' },
    viernes: { turnos: ['T1', 'T2'], modo: 'solo-turnos' },
    sabado: { turnos: ['T1', 'T2', 'T3'], modo: 'solo-turnos' },
    domingo: { turnos: ['ninguno'], modo: 'solo-turnos' }
  } }
};
for (const prop of revisarPropuestas(generarPropuestas({ semana: '2027-01-04', personas: [...equipo, parcialRestringido], peticiones: [], eventos: [] }))) {
  for (const [fecha, turno] of Object.entries(prop.turnos['9'])) {
    assert.ok(validarRestriccion(parcialRestringido.restricciones, fecha, turno).ok,
      prop.nombre + ' violó restricción ' + fecha + ' ' + JSON.stringify(turno));
  }
  assert.ok(!prop.turnos['9']['2027-01-06'], prop.nombre + ' puso turno el miércoles Ninguno');
  assert.ok(!prop.turnos['9']['2027-01-10'], prop.nombre + ' puso turno el domingo Ninguno');
  for (const x of prop.resumen.personas) {
    if (x.jornada === 'parcial') assert.ok(x.horas >= 24, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
    else assert.equal(x.horas, 46, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
  }
}

const equipoCorto = [
  { empleado: '1', nombre: 'Erika', jornada: 'completo' },
  { empleado: '2', nombre: 'Solo', jornada: 'parcial',
    restricciones: restr(() => ({ turnos: ['ninguno'], modo: 'solo-turnos' })) }
];
for (const prop of revisarPropuestas(generarPropuestas({ semana: '2027-01-04', personas: equipoCorto, peticiones: [], eventos: [] }))) {
  assert.equal(Object.keys(prop.turnos['2']).length, 0, prop.nombre + ' asignó a quien marcó Ninguno');
  assert.ok(prop.resumen.huecos.length || prop.resumen.avisos.length, prop.nombre + ' no reportó el faltante');
  assert.ok(prop.resumen.avisos.some((a) => a === 'Solo: máximo 0 h por restricciones'),
    prop.nombre + ' no explicó la causa: ' + prop.resumen.avisos.join(' / '));
}

const erikaParcial = [
  { empleado: '1', nombre: 'Erika', jornada: 'parcial',
    restricciones: restr(() => ({ turnos: ['T1'], modo: 'solo-turnos' })) },
  ...equipo.slice(1)
];
for (const prop of revisarPropuestas(generarPropuestas({ semana: '2027-01-04', personas: erikaParcial, peticiones: [], eventos: [] }))) {
  for (const turno of Object.values(prop.turnos['1'])) {
    assert.notEqual(turno.inicio, '22:00', prop.nombre + ' puso noche a Erika contra su restricción');
  }
}

const equipoCiertas = [
  ...equipo.slice(0, 4),
  { empleado: '5', nombre: 'José', jornada: 'parcial',
    restricciones: restr(() => ({ turnos: ['todos'], modo: 'ciertas', desde: '16:00', hasta: '22:00' })) },
  { empleado: '6', nombre: 'Carlos', jornada: 'parcial',
    restricciones: restr((d) => d === 'domingo'
      ? { turnos: ['ninguno'], modo: 'solo-turnos' }
      : { turnos: ['todos'], modo: 'ciertas', desde: '10:00', hasta: '14:00' }) }
];
for (const prop of revisarPropuestas(generarPropuestas({ semana: '2027-01-04', personas: equipoCiertas, peticiones: [], eventos: [] }))) {
  for (const x of prop.resumen.personas) {
    if (x.jornada === 'parcial') assert.ok(x.horas >= 24, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
    else assert.equal(x.horas, 46, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
  }
  for (const p of equipoCiertas.filter((x) => x.jornada === 'parcial')) {
    for (const [fecha, turno] of Object.entries(prop.turnos[p.empleado])) {
      assert.ok(validarRestriccion(p.restricciones, fecha, turno).ok,
        prop.nombre + ' violó restricción de ' + p.nombre + ' ' + fecha);
    }
  }
  assert.ok(!prop.turnos['6']['2027-01-10'], prop.nombre + ' puso turno a Carlos el domingo Ninguno');
}

const equipoImposible = [
  ...equipo,
  { empleado: '9', nombre: 'Corto', jornada: 'parcial',
    restricciones: restr(() => ({ turnos: ['todos'], modo: 'ciertas', desde: '10:00', hasta: '12:00' })) }
];
for (const prop of revisarPropuestas(generarPropuestas({ semana: '2027-01-04', personas: equipoImposible, peticiones: [], eventos: [] }))) {
  const cortoP = prop.resumen.personas.find((x) => x.nombre === 'Corto');
  assert.equal(cortoP.horas, 12, prop.nombre + ' Corto ' + cortoP.horas);
  assert.ok(prop.resumen.avisos.some((a) => a === 'Corto: máximo 12 h por restricciones'),
    prop.nombre + ' sin causa corta: ' + prop.resumen.avisos.join(' / '));
  for (const x of prop.resumen.personas) {
    if (x.jornada === 'parcial' && x.nombre !== 'Corto') {
      assert.ok(x.horas >= 24, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
    }
    if (x.jornada !== 'parcial') assert.equal(x.horas, 46, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
  }
}

const peticionesJose = [{ empleado: '5', desde: '2027-01-04', hasta: '2027-01-06' }];
for (const prop of revisarPropuestas(generarPropuestas({ semana: '2027-01-04', personas: equipo, peticiones: peticionesJose, eventos: [] }))) {
  for (const fecha of ['2027-01-04', '2027-01-05', '2027-01-06']) {
    assert.ok(!prop.turnos['5'][fecha], prop.nombre + ' puso turno a José en día pedido ' + fecha);
  }
  for (const x of prop.resumen.personas) {
    if (x.jornada === 'parcial') assert.ok(x.horas >= 24, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
    else assert.equal(x.horas, 46, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
  }
}


assert.equal(enOperacion({ nombre: 'Rosalba' }), false);
assert.equal(enOperacion({ nombre: 'ROSALBA Pérez' }), false);
assert.equal(enOperacion({ nombre: 'Rósalba' }), false);
assert.equal(enOperacion({ nombre: 'Rosalba', enOperacion: true }), true);
assert.equal(enOperacion({ nombre: 'Erika', enOperacion: false }), false);
assert.equal(enOperacion({ nombre: 'Erika' }), true);

const conRosalba = [
  ...equipo,
  { empleado: '7', nombre: 'Rosalba', jornada: 'completo' },
  { empleado: '8', nombre: 'ROSALBA Otra', jornada: 'parcial' }
];
const reglasRosalba = {
  fija: 'Erika', salidaFija: '07:00', descansosFija: 2,
  cubren: ['Rosalba', 'Julieta', 'Sandra', 'Rebeca'],
  cubrenSabado: ['Rosalba', 'José', 'Carlos']
};
const baseRosalba = generarPropuestas({ semana: '2027-01-04', personas: equipo, peticiones: [], eventos: [] });
for (const [i, prop] of generarPropuestas({
  semana: '2027-01-04', personas: conRosalba, reglas: reglasRosalba,
  peticiones: [{ empleado: '7', desde: '2027-01-04', hasta: '2027-01-10' }], eventos: []
}).entries()) {
  assert.ok(!prop.turnos['7'] && !prop.turnos['8'], prop.nombre + ' le dio turnos a Rosalba');
  assert.ok(!prop.resumen.personas.some((x) => enOperacion(x) === false), prop.nombre + ' contó a Rosalba en el resumen');
  assert.equal(prop.resumen.personas.length, equipo.length, prop.nombre + ' plantilla con Rosalba');
  assert.ok(!prop.resumen.avisos.some((a) => /rosalba/i.test(a)), prop.nombre + ' avisó de Rosalba: ' + prop.resumen.avisos.join(' / '));
  assert.deepEqual(prop.resumen.cobertura, baseRosalba[i].resumen.cobertura, prop.nombre + ' cobertura cambió por Rosalba');
  assert.deepEqual(prop.turnos, baseRosalba[i].turnos, prop.nombre + ' turnos cambiaron por Rosalba');
  for (const x of prop.resumen.personas) {
    if (x.jornada === 'parcial') assert.ok(x.horas >= 24, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
    else assert.equal(x.horas, 46, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
  }
}
for (const prop of generarPropuestas({
  semana: '2027-01-04', personas: conRosalba, peticiones: [], eventos: [],
  reglas: { ...reglasRosalba, fija: 'Rosalba' }
})) {
  assert.ok(!prop.turnos['7'], prop.nombre + ' puso a Rosalba de fija');
  assert.ok(!prop.resumen.avisos.some((a) => /rosalba/i.test(a)), prop.nombre + ' avisó de la fija Rosalba');
}
assert.equal(enOperacion({ nombre: 'Marisol', rol: 'gerencia' }), false);
assert.equal(enOperacion({ nombre: 'Marisol', rol: 'gerencia', enOperacion: true }), false);
assert.equal(enOperacion({ nombre: 'Marisol', rol: 'empleado' }), true);
const conGerencia = [
  ...equipo,
  { empleado: '7', nombre: 'Marisol', rol: 'gerencia', jornada: 'completo', enOperacion: true },
  { empleado: '8', nombre: 'Otra Gerente', rol: 'gerencia', jornada: 'parcial' }
];
const reglasGerencia = {
  fija: 'Erika', salidaFija: '07:00', descansosFija: 2,
  cubren: ['Marisol', 'Julieta', 'Sandra', 'Rebeca'],
  cubrenSabado: ['Marisol', 'José', 'Carlos']
};
for (const [i, prop] of generarPropuestas({
  semana: '2027-01-04', personas: conGerencia, reglas: reglasGerencia,
  peticiones: [{ empleado: '7', desde: '2027-01-04', hasta: '2027-01-10' }],
  metasParciales: { 8: { tipo: '46' } }, eventos: [],
  contexto: { 7: [{ fecha: '2027-01-03', turno: { tipo: 'T3' } }] }
}).entries()) {
  assert.ok(!prop.turnos['7'] && !prop.turnos['8'], prop.nombre + ' le dio turnos a gerencia');
  assert.equal(prop.resumen.personas.length, equipo.length, prop.nombre + ' plantilla con gerencia');
  assert.ok(!prop.resumen.personas.some((x) => x.rol === 'gerencia'), prop.nombre + ' contó a gerencia');
  assert.ok(!prop.resumen.avisos.some((a) => /marisol|otra gerente/i.test(a)),
    prop.nombre + ' avisó de gerencia: ' + prop.resumen.avisos.join(' / '));
  assert.deepEqual(prop.resumen.cobertura, baseRosalba[i].resumen.cobertura, prop.nombre + ' cobertura cambió por gerencia');
  assert.deepEqual(prop.turnos, baseRosalba[i].turnos, prop.nombre + ' turnos cambiaron por gerencia');
  for (const x of prop.resumen.personas) {
    if (x.jornada === 'parcial') assert.ok(x.horas >= 24, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
    else assert.equal(x.horas, 46, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
  }
}
for (const prop of generarPropuestas({
  semana: '2027-01-04', personas: conGerencia, peticiones: [], eventos: [],
  reglas: { ...reglasGerencia, fija: 'Marisol' }
})) {
  assert.ok(!prop.turnos['7'], prop.nombre + ' puso a gerencia de fija');
  assert.ok(!prop.resumen.avisos.some((a) => /marisol/i.test(a)), prop.nombre + ' avisó de la fija gerencia');
}

const rosalbaReactivada = generarPropuestas({
  semana: '2027-01-04', peticiones: [], eventos: [],
  personas: [...equipo, { empleado: '7', nombre: 'Rosalba', jornada: 'completo', enOperacion: true }]
});
assert.ok(rosalbaReactivada[0].resumen.personas.some((x) => x.nombre === 'Rosalba'), 'Rosalba reactivada no volvió');


const equipoMetas = [
  ...equipo.slice(0, 4),
  { empleado: '5', nombre: 'José', jornada: 'parcial' },
  { empleado: '6', nombre: 'Carlos', jornada: 'parcial' }
];
for (const prop of revisarPropuestas(generarPropuestas({
  semana: '2027-01-04', personas: equipoMetas, peticiones: [], eventos: [],
  metasParciales: { 5: { tipo: '46' }, 6: { tipo: '24' } }
}))) {
  const jose = prop.resumen.personas.find((x) => x.nombre === 'José');
  const carlos = prop.resumen.personas.find((x) => x.nombre === 'Carlos');
  assert.equal(jose.meta.tipo, '46', prop.nombre + ' meta de José');
  assert.equal(jose.horas, 46, prop.nombre + ' José meta 46 quedó en ' + jose.horas);
  assert.ok(carlos.horas >= 24, prop.nombre + ' Carlos meta 24 quedó en ' + carlos.horas);
  for (const x of prop.resumen.personas) {
    if (x.jornada !== 'parcial') assert.equal(x.horas, 46, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
  }
}
for (const prop of revisarPropuestas(generarPropuestas({
  semana: '2027-01-04', personas: equipo, peticiones: [], eventos: [],
  metasParciales: { 5: { tipo: '46' }, 6: { tipo: '24' } }
}))) {
  const jose = prop.resumen.personas.find((x) => x.nombre === 'José');
  assert.equal(jose.horas, 40, prop.nombre + ' José solo turnos T quedó en ' + jose.horas);
  assert.ok(prop.resumen.avisos.some((a) => a === 'José: máximo 40 h por restricciones'),
    prop.nombre + ' no explicó la meta 46 imposible: ' + prop.resumen.avisos.join(' / '));
  for (const [fecha, turno] of Object.entries(prop.turnos['5'])) {
    assert.ok(validarRestriccion(equipo[4].restricciones, fecha, turno).ok,
      prop.nombre + ' violó restricción de José ' + fecha);
  }
}
const equipoHuecos = [
  equipo[0], equipo[1], equipo[2],
  { empleado: '5', nombre: 'José', jornada: 'parcial' },
  { empleado: '6', nombre: 'Carlos', jornada: 'parcial' }
];
const conMas = generarPropuestas({
  semana: '2027-01-04', personas: equipoHuecos, peticiones: [], eventos: [],
  metasParciales: { 5: { tipo: 'mas' }, 6: { tipo: '24' } }
});
const con24 = generarPropuestas({
  semana: '2027-01-04', personas: equipoHuecos, peticiones: [], eventos: [],
  metasParciales: { 5: { tipo: '24' }, 6: { tipo: '24' } }
});
revisarPropuestas(conMas);
const menosExtraMas = conMas.find((x) => x.id === 'menos-extra');
const menosExtra24 = con24.find((x) => x.id === 'menos-extra');
const joseMas = menosExtraMas.resumen.personas.find((x) => x.nombre === 'José');
const jose24 = menosExtra24.resumen.personas.find((x) => x.nombre === 'José');
assert.equal(joseMas.meta.tipo, 'mas');
assert.ok(joseMas.horas > 24, 'más de 24 no rellenó huecos: ' + joseMas.horas);
assert.ok(joseMas.horas >= jose24.horas,
  'más de 24 se usó menos que 24: ' + joseMas.horas + ' vs ' + jose24.horas);
assert.ok(!menosExtraMas.resumen.avisos.some((a) => a.includes('José')),
  'más de 24 no debe avisar como extra: ' + menosExtraMas.resumen.avisos.join(' / '));
for (const prop of conMas) {
  for (const x of prop.resumen.personas) {
    if (x.jornada === 'parcial') assert.ok(x.horas >= 24, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
    else assert.equal(x.horas, 46, prop.nombre + ' ' + x.nombre + ' ' + x.horas);
  }
}

const equipoPrioridad = [
  ...equipo.slice(0, 4),
  { empleado: '5', nombre: 'José', jornada: 'parcial',
    restricciones: restr(() => ({ turnos: ['todos'], modo: 'ciertas', desde: '09:00', hasta: '15:00' })) },
  { empleado: '6', nombre: 'Carlos', jornada: 'parcial',
    restricciones: restr(() => ({ turnos: ['T1'], modo: 'solo-turnos' })) }
];
for (const prop of revisarPropuestas(generarPropuestas({
  semana: '2027-01-04', personas: equipoPrioridad,
  peticiones: [{ empleado: '5', desde: '2027-01-08', hasta: '2027-01-08' }], eventos: []
}))) {
  assert.ok(!prop.turnos['5']['2027-01-08'], prop.nombre + ' violó el permiso del viernes');
  for (const persona of equipoPrioridad.filter((x) => x.jornada === 'parcial')) {
    for (const [fecha, turno] of Object.entries(prop.turnos[persona.empleado])) {
      assert.ok(validarRestriccion(persona.restricciones, fecha, turno).ok,
        prop.nombre + ' violó restricción de ' + persona.nombre + ' ' + fecha);
      assert.notEqual(turno.fin, '22:30', prop.nombre + ' trae salida 22:30');
    }
  }
  for (const c of prop.resumen.cobertura) {
    if (['martes', 'viernes', 'sabado', 'domingo'].includes(c.dia) && c.mediodiaT2 < 2) {
      assert.ok(prop.resumen.avisos.some((a) => a.startsWith('T2 mínimo:')),
        prop.nombre + ' ' + c.dia + ' sin aviso agrupado de T2 mínimo: ' + prop.resumen.avisos.join(' / '));
    }
  }
}

const gerenteDesv = { empleado: '1', nombre: 'Gerente', rol: 'gerencia' };
const joseDesv = { empleado: '2', nombre: 'José', rol: 'empleado' };
const julietaDesv = { empleado: '3', nombre: 'Julieta', rol: 'empleado' };
const encargadoEnero = { mes: '2027-01', empleado: '2', nombre: 'José' };
assert.equal(puedeRegistrarA(julietaDesv, '2', encargadoEnero, '2027-01-10'), false);
assert.equal(puedeRegistrarA(julietaDesv, '3', encargadoEnero, '2027-01-10'), true);
assert.equal(puedeRegistrarA(joseDesv, '3', encargadoEnero, '2027-01-10'), true);
assert.equal(puedeRegistrarA(joseDesv, '3', encargadoEnero, '2027-02-10'), false);
assert.equal(puedeRegistrarA(gerenteDesv, '3', null, '2027-02-10'), true);
assert.equal(puedeVerDesviacionesDe(julietaDesv, '2', encargadoEnero, '2027-01'), false);
assert.equal(puedeVerDesviacionesDe(joseDesv, '3', encargadoEnero, '2027-01'), true);
assert.equal(puedeVerDesviacionesDe(joseDesv, '3', encargadoEnero, '2027-02'), false);
const enTurnoDesv = personasEnTurno([
  { empleado: '1', nombre: 'Marisol', rol: 'gerencia', jornada: 'completo' },
  { empleado: '2', nombre: 'José', rol: 'empleado', jornada: 'parcial' },
  { empleado: '3', nombre: 'Julieta', rol: 'empleado', jornada: 'completo' },
  { empleado: '4', nombre: 'Rosalba', rol: 'empleado', jornada: 'completo' },
  { empleado: '5', nombre: 'Carlos', rol: 'empleado', jornada: 'parcial' }
], [
  { empleado: '1', fecha: '2027-01-10', tipo: 'T1', inicio: '06:00', fin: '14:00' },
  { empleado: '2', fecha: '2027-01-10', tipo: 'T2', inicio: '14:00', fin: '22:00' },
  { empleado: '3', fecha: '2027-01-09', tipo: 'T3', inicio: '22:00', fin: '07:00' },
  { empleado: '4', fecha: '2027-01-10', tipo: 'T1', inicio: '06:00', fin: '14:00' }
], '2027-01-10', '2027-01-09');
assert.deepEqual(enTurnoDesv.map((p) => p.nombre), ['José', 'Julieta']);
const resumenJose = resumenDesviaciones([
  { fecha: '2027-01-05', empleado: '2', tipo: 'faltante', monto: 100, estado: 'REAL' },
  { fecha: '2027-01-06', empleado: '2', tipo: 'sobrante', monto: 15, estado: 'REAL' },
  { fecha: '2027-01-07', empleado: '2', tipo: 'extra', monto: 20, receptorEmpleado: '3', estado: 'REAL' },
  { fecha: '2027-01-08', empleado: '2', tipo: 'abono', monto: 30, estado: 'PENDIENTE_APROBACION' }
], '2', '2027-01');
assert.equal(resumenJose.deudaActiva, 65);
assert.equal(resumenJose.incidencias, 1);
assert.equal(resumenDesviaciones([
  { fecha: '2027-01-07', empleado: '2', tipo: 'extra', monto: 20, receptorEmpleado: '3', estado: 'REAL' }
], '3', '2027-01').deudaActiva, 20);
// Auto-extra/auto-faltante: dejarse a uno mismo no crea deuda fantasma.
const autoFaltante = resumenDesviaciones([
  { fecha: '2027-01-10', empleado: '2', tipo: 'faltante', monto: 100, estado: 'REAL' },
  { fecha: '2027-01-10', empleado: '2', tipo: 'extra', monto: 40, receptorEmpleado: '2', estado: 'REAL' }
], '2', '2027-01');
assert.equal(autoFaltante.deudaActiva, 100);
assert.equal(autoFaltante.extra, 0);
const autoSobrante = resumenDesviaciones([
  { fecha: '2027-01-10', empleado: '2', tipo: 'sobrante', monto: 50, estado: 'REAL' },
  { fecha: '2027-01-10', empleado: '2', tipo: 'extra', monto: 50, receptorEmpleado: '2', estado: 'REAL' }
], '2', '2027-01');
assert.equal(autoSobrante.deudaActiva, 0);
assert.equal(autoSobrante.balance, 50);
assert.equal(autoSobrante.extra, 0);
// Dev: marca + modo, empleado sin marca no entra aunque pida modo dev.
const joseDev = { empleado: '2', nombre: 'José', rol: 'empleado', dev: true };
const sinMarca = { empleado: '3', nombre: 'Julieta', rol: 'empleado' };
assert.equal(tieneMarcaDev(joseDev), true);
assert.equal(modoDevActivo(joseDev, 'empleado'), false);
assert.equal(modoDevActivo(joseDev, 'dev'), true);
assert.equal(modoDevActivo(sinMarca, 'dev'), false);
assert.equal(esAdmin(joseDev, 'empleado'), false);
assert.equal(esAdmin(joseDev, 'dev'), true);
assert.equal(esAdmin(sinMarca, 'dev'), false);
assert.equal(esAdmin(gerenteDesv, 'empleado'), true);
assert.equal(puedeRegistrarA({ ...joseDev, modoDev: true, esAdmin: true }, '3', null, '2027-02-10'), true);
assert.equal(puedeRegistrarA(joseDev, '3', null, '2027-02-10'), false);
assert.equal(puedeVerDesviacionesDe({ ...joseDev, modoDev: true, esAdmin: true }, '3', null, '2027-02'), true);


assert.equal(cajaActivada(null), true);
assert.equal(cajaActivada({}), true);
assert.equal(cajaActivada({ cajaActivada: true }), true);
assert.equal(cajaActivada({ cajaActivada: false }), false);
const fs = require('fs');
const servidor = fs.readFileSync(__dirname + '/../server.js', 'utf8');
const frente = fs.readFileSync(__dirname + '/../public/app.js', 'utf8');
assert.ok((servidor.match(/requiereCaja/g) || []).length >= 7, 'endpoints de Caja sin cierre por tienda');
assert.ok(frente.includes("conCaja || id !== 'desviaciones'"), 'nav no oculta Caja');
assert.ok(!frente.includes('Cortes de caja'), 'queda mención a Caja fuera de su vista');
assert.ok(!frente.includes('sin segunda persona'), 'frente repite cortes en texto');
assert.ok(!frente.includes('entre 12:00 y 20:00'), 'frente repite 12-20 en texto');
assert.ok(frente.includes("persona.rol === 'gerencia'"), 'frente no excluye gerencia del horario');
assert.ok(servidor.includes('Gerencia no cuenta en el horario'), 'servidor no rechaza turno de gerencia');
assert.ok(frente.includes('Ver horario completo'), 'empleado sin botón de horario completo');
assert.ok(frente.includes("completo=1"), 'horario completo no pide todo el equipo');
assert.ok(servidor.includes("req.query.completo === '1'"), 'servidor no entrega horario completo');
assert.ok(frente.includes("desvTipo === 'faltante' ? 'Cantidad que se deja' : 'Extra que deja'"),
  'etiqueta de faltante/sobrante incorrecta');
assert.ok(!servidor.includes('El extra se le deja a otro compañero'), 'queda candado de auto-extra');
assert.ok(servidor.includes("modoDevActivo(user, req.headers['x-modo'])"), 'servidor no valida marca dev');
assert.ok(servidor.includes("app.get('/api/dev/tiendas', auth, soloDev"), 'panel dev sin cierre soloDev');
assert.ok(servidor.includes("app.post('/api/dev/activar'"), 'sin activación dev con setup');
assert.ok(frente.includes('data-modo-cuenta="empleado"') && frente.includes('data-modo-cuenta="dev"'),
  'sin interruptor Empleado/Dev');
assert.ok(frente.includes("vista === 'dev'"), 'sin vista Dev');

const { ICONOS } = require('../lib/iconos');
const tamanosIcono = {
  'favicon-16.png': 16, 'favicon-32.png': 32, 'apple-touch-icon.png': 180,
  'icon-192.png': 192, 'icon-512.png': 512
};
Object.entries(tamanosIcono).forEach(([nombre, tamano]) => {
  const png = Buffer.from(ICONOS[nombre] || '', 'base64');
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], nombre + ' no es PNG');
  assert.equal(png.readUInt32BE(16), tamano, nombre + ' ancho');
  assert.equal(png.readUInt32BE(20), tamano, nombre + ' alto');
});
assert.ok(servidor.includes("require('./lib/iconos')"), 'servidor no sirve iconos PNG');
const vercelPublic = JSON.parse(fs.readFileSync(__dirname + '/../public/vercel.json', 'utf8'));
assert.deepEqual(vercelPublic.rewrites.map((r) => r.source),
  Object.keys(tamanosIcono).map((n) => '/' + n), 'Vercel no reescribe iconos a Render');
assert.ok(vercelPublic.rewrites.every((r) => r.destination.startsWith('https://horarios-tienda.onrender.com/')),
  'rewrite de iconos fuera de Render');

console.log('harness ok');
