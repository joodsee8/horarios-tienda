const assert = require('assert');
const { validarRestriccion, resumenSemana, horasTurno } = require('../lib/logic');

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
assert.ok(pasado.alertas.some((a) => a.includes('24 h')));

const seisT = resumenSemana('completo', Array.from({ length: 6 }, () => ({ tipo: 'T1' })));
assert.ok(seisT.alertas.some((a) => a.includes('5 turnos T')));

console.log('harness ok');
