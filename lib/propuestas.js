const { TURNOS, DIAS, minutos, horasTurno, diaSemana, validarRestriccion } = require('./logic');

const REGLAS_BASE = {
  fija: 'Erika',
  salidaFija: '07:00',
  descansosFija: 2,
  cubren: ['Julieta', 'Sandra', 'Rebeca'],
  cubrenSabado: ['José', 'Carlos']
};

function normalizar(nombre) {
  return String(nombre || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function buscar(personas, nombre) {
  const buscado = normalizar(nombre);
  return personas.find((p) => normalizar(p.nombre) === buscado)
    || personas.find((p) => normalizar(p.nombre).split(' ')[0] === buscado.split(' ')[0]);
}

function sumarDias(fecha, n) {
  const d = new Date(fecha + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function rango(turno) {
  if (TURNOS[turno.tipo]) {
    const a = minutos(TURNOS[turno.tipo].inicio);
    return [a, a + 480];
  }
  const a = minutos(turno.inicio);
  const b = minutos(turno.fin);
  if (a === null || b === null) return null;
  return [a, a + ((b - a + 1440) % 1440)];
}

function coberturaDia(turnosDia) {
  const rangos = turnosDia.map(rango).filter(Boolean);
  const minimo = (desde, hasta) => {
    let min = Infinity;
    for (let m = desde; m < hasta; m += 30) {
      const n = rangos.filter(([a, b]) => a <= m && b > m).length;
      if (n < min) min = n;
    }
    return min === Infinity ? 0 : min;
  };
  return {
    manana: minimo(360, 720),
    mediodia: minimo(720, 1200),
    nocheTemprano: minimo(1200, 1320),
    noche: minimo(1320, 1800)
  };
}

function generarPropuestas({ semana, personas, peticiones, eventos, reglas }) {
  const r = { ...REGLAS_BASE, ...(reglas || {}) };
  const dias = DIAS.map((_, i) => sumarDias(semana, i));
  const eventoPorFecha = new Set((eventos || []).map((e) => e.fecha));
  const pidio = (empleado, fecha) => (peticiones || []).some(
    (p) => p.empleado === empleado && fecha >= p.desde && fecha <= p.hasta
  );
  const variantes = [
    { id: 'equilibrada', nombre: 'Equilibrada', extraParcial: 6, cobertura: 1, descansoFija: [5, 6], topeParcial: 40 },
    { id: 'menos-extra', nombre: 'Menos horas extra de parciales', extraParcial: 40, cobertura: 0, descansoFija: [0, 3], topeParcial: 32 },
    { id: 'mas-cobertura', nombre: 'Más cobertura', extraParcial: 2, cobertura: 3, descansoFija: [1, 4], topeParcial: 40 }
  ];
  return variantes.map((v) => generarUna(v));

  function generarUna(variante) {
    const asignado = {};
    const avisos = [];
    for (const p of personas) asignado[p.empleado] = {};
    const fija = buscar(personas, r.fija);
    const cubren = (r.cubren || []).map((n) => buscar(personas, n)).filter(Boolean);
    const cubrenSabado = (r.cubrenSabado || []).map((n) => buscar(personas, n)).filter(Boolean);
    for (const nombre of [r.fija, ...(r.cubren || []), ...(r.cubrenSabado || [])]) {
      if (!buscar(personas, nombre)) avisos.push(nombre + ' no está en el equipo registrado.');
    }

    const horas = (p) => Object.values(asignado[p.empleado]).reduce((s, t) => s + horasTurno(t), 0);
    const turnosT = (p) => Object.values(asignado[p.empleado]).filter((t) => TURNOS[t.tipo]).length;
    const diasTrabajados = (p) => Object.keys(asignado[p.empleado]).length;

    function puede(p, fecha, turno, opciones) {
      const o = opciones || {};
      if (asignado[p.empleado][fecha]) return false;
      if (pidio(p.empleado, fecha)) return false;
      if (p.jornada === 'parcial' && p.restricciones) {
        if (!validarRestriccion(p.restricciones, fecha, turno).ok) return false;
      }
      if (diasTrabajados(p) >= 6 && !o.sinDescanso) return false;
      const nuevas = horas(p) + horasTurno(turno);
      if (p.jornada !== 'parcial' && nuevas > 46 && !o.pasarCompleto) return false;
      if (p.jornada === 'parcial' && nuevas > (variante.topeParcial || 40) && !o.forzar) return false;
      if (TURNOS[turno.tipo] && turnosT(p) >= 5 && !o.forzar) return false;
      return true;
    }

    function puntaje(p, turno) {
      let s = horas(p);
      if (p.jornada === 'parcial') {
        if (horas(p) < 24) s -= 30;
        if (horas(p) + horasTurno(turno) > 24) s += variante.extraParcial + Math.max(0, horas(p) - 24) * 3;
        if (TURNOS[turno.tipo] && horas(p) < 24) s -= 12;
      } else if (TURNOS[turno.tipo]) {
        s -= 35;
        if (turnosT(p) < 5) s -= (5 - turnosT(p)) * 4;
      } else if (turno.tipo === 'libre') {
        s += horas(p) >= 40 ? -18 : 45;
      }
      if (turnosT(p) >= 5 && TURNOS[turno.tipo]) s += 25;
      s += diasTrabajados(p) * 2;
      return s;
    }

    function asignar(fecha, turno, candidatos, opciones) {
      let lista = (candidatos || personas)
        .filter((p) => puede(p, fecha, turno, { ...(opciones || {}), forzar: false }))
        .sort((a, b) => puntaje(a, turno) - puntaje(b, turno));
      if (!lista.length && opciones && opciones.forzar) {
        lista = (candidatos || personas)
          .filter((p) => puede(p, fecha, turno, { ...opciones, forzar: true }))
          .sort((a, b) => puntaje(a, turno) - puntaje(b, turno));
      }
      if (!lista.length) return null;
      const elegido = lista[0];
      asignado[elegido.empleado][fecha] = turno;
      return elegido;
    }

    let descansosFija = [];
    if (fija) {
      const combos = [];
      for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) combos.push([a, b]);
      const puntuarCombo = (combo) => {
        let s = 0;
        for (const i of combo) {
          const fecha = dias[i];
          const candidatos = i === 5 ? [...cubren, ...cubrenSabado] : cubren;
          const hay = candidatos.some((p) => p.empleado !== fija.empleado && puede(p, fecha, { tipo: 'T3' }));
          if (!hay) s += 100;
          if (eventoPorFecha.has(fecha)) s += 30;
          if (pidio(fija.empleado, fecha)) s -= 50;
        }
        s += combo.reduce((sum, i) => sum + Math.abs(i - variante.descansoFija[combo.indexOf(i)]), 0);
        return s;
      };
      combos.sort((x, y) => puntuarCombo(x) - puntuarCombo(y));
      descansosFija = combos[0].slice(0, Math.max(0, Math.min(6, Number(r.descansosFija) || 2)));
      if (descansosFija.length < 2) descansosFija = combos[0];
      const salida = r.salidaFija === '08:00' ? '08:00' : '07:00';
      const fechasFija = dias.filter((fecha, i) => !descansosFija.includes(i) && !pidio(fija.empleado, fecha));
      let noches = 0;
      fechasFija.forEach((fecha, i) => {
        let fin = salida;
        if (fija.jornada !== 'parcial' && fechasFija.length === 5) {
          fin = i === fechasFija.length - 1 ? '08:00' : '07:00';
        } else if (fija.jornada !== 'parcial' && horas(fija) + horasTurno({ tipo: 'libre', inicio: '22:00', fin }) > 46) {
          fin = '07:00';
        }
        const turnoFija = { tipo: 'libre', inicio: '22:00', fin };
        if (fija.jornada === 'parcial' && fija.restricciones
          && !validarRestriccion(fija.restricciones, fecha, turnoFija).ok) {
          avisos.push(r.fija + ' no puede la noche del ' + DIAS[dias.indexOf(fecha)] + ' por sus restricciones.');
          return;
        }
        asignado[fija.empleado][fecha] = turnoFija;
        noches++;
      });
      if (noches !== 7 - descansosFija.length) {
        avisos.push(r.fija + ' tiene petición en un día que no era su descanso; quedó con ' + noches + ' noches.');
      }
      for (const i of descansosFija) {
        const fecha = dias[i];
        const candidatos = i === 5 ? [...cubren, ...cubrenSabado] : cubren;
        const elegido = asignar(fecha, { tipo: 'T3' }, candidatos.filter((p) => p.empleado !== fija.empleado), { forzar: true });
        if (!elegido) avisos.push('Sin cobertura autorizada para el descanso de ' + r.fija + ' el ' + DIAS[i] + '.');
      }
    }

    function asignarConMitades(fecha, turno, mitades, opciones) {
      if (asignar(fecha, turno, null, opciones)) return true;
      let ok = true;
      for (const mitad of mitades) if (!asignar(fecha, mitad, null, opciones)) ok = false;
      return ok;
    }

    const huecos = [];
    for (const fecha of dias) {
      if (!asignarConMitades(fecha, { tipo: 'T1' }, [
        { tipo: 'libre', inicio: '06:00', fin: '10:00' },
        { tipo: 'libre', inicio: '10:00', fin: '14:00' }
      ], { forzar: true })) huecos.push(fecha + ' sin T1 (6–14).');
      if (!asignarConMitades(fecha, { tipo: 'T2' }, [
        { tipo: 'libre', inicio: '14:00', fin: '18:00' },
        { tipo: 'libre', inicio: '18:00', fin: '22:00' }
      ], { forzar: true })) huecos.push(fecha + ' sin T2 (14–22).');
    }
    [1, 4, 0, 2, 3, 5, 6].forEach((i) => {
      const fecha = dias[i];
      const objetivo = (i === 1 || i === 4) ? 3 : 2;
      for (let n = 1; n < objetivo; n++) {
        const turno = variante.cobertura >= 3
          ? { tipo: 'libre', inicio: '11:00', fin: '20:00' }
          : { tipo: 'libre', inicio: '12:00', fin: '20:00' };
        const mitades = turno.inicio === '11:00'
          ? [{ tipo: 'libre', inicio: '11:00', fin: '16:00' }, { tipo: 'libre', inicio: '16:00', fin: '20:00' }]
          : [{ tipo: 'libre', inicio: '12:00', fin: '16:00' }, { tipo: 'libre', inicio: '16:00', fin: '20:00' }];
        const conParT = () => {
          const paraT1 = personas.filter((p) => puede(p, fecha, { tipo: 'T1' })).sort((a, b) => puntaje(a, { tipo: 'T1' }) - puntaje(b, { tipo: 'T1' }));
          const paraT2 = personas.filter((p) => puede(p, fecha, { tipo: 'T2' })).sort((a, b) => puntaje(a, { tipo: 'T2' }) - puntaje(b, { tipo: 'T2' }));
          for (const a of paraT1) {
            const b = paraT2.find((p) => p.empleado !== a.empleado);
            if (b) {
              asignado[a.empleado][fecha] = { tipo: 'T1' };
              asignado[b.empleado][fecha] = { tipo: 'T2' };
              return true;
            }
          }
          return false;
        };
        if (!conParT() && !asignar(fecha, turno) && !asignarConMitades(fecha, turno, mitades)) {
          avisos.push(DIAS[i] + ': no se llegó a ' + objetivo + ' personas entre 12:00 y 20:00.');
          break;
        }
      }
      if (eventoPorFecha.has(fecha)) {
        const yaNoche = personas.filter((p) => {
          const t = asignado[p.empleado][fecha];
          return t && rango(t) && rango(t)[0] >= 1320;
        }).length;
        if (yaNoche < 2 && !asignarConMitades(fecha, { tipo: 'T3' }, [
          { tipo: 'libre', inicio: '22:00', fin: '02:00' },
          { tipo: 'libre', inicio: '02:00', fin: '06:00' }
        ])) {
          avisos.push(DIAS[i] + ' tiene evento y no se pudo poner segunda persona de noche.');
        }
      }
    });

    const fmtMin = (m) => String(Math.floor(((m % 1440) + 1440) % 1440 / 60)).padStart(2, '0')
      + ':' + String(((m % 60) + 60) % 60).padStart(2, '0');
    const libreDesde = (inicio, duracion) => ({
      tipo: 'libre', inicio: fmtMin(inicio), fin: fmtMin(inicio + duracion * 60)
    });

    function diasPorCobertura() {
      return dias.map((fecha, i) => {
        const c = coberturaDia(personas.map((p) => asignado[p.empleado][fecha]).filter(Boolean));
        const objetivo = (i === 1 || i === 4) ? 3 : 2;
        const falta = Math.max(0, objetivo - c.mediodia) * 3
          + Math.max(0, 1 - c.manana) * 5 + Math.max(0, 1 - c.noche) * 5;
        return { fecha, i, c, objetivo, falta };
      }).sort((a, b) => b.falta - a.falta);
    }

    function completarCompleto(p) {
      if (fija && p.empleado === fija.empleado) return;
      for (let paso = 0; paso < 24 && horas(p) !== 46; paso++) {
        const faltan = 46 - horas(p);
        if (faltan > 0) {
          let puesto = false;
          if (turnosT(p) < 5 && faltan >= 8) {
            for (const d of diasPorCobertura()) {
              const tipos = d.c.manana < 1 ? ['T1', 'T2', 'T3']
                : d.c.mediodia < d.objetivo ? ['T2', 'T1', 'T3']
                  : d.c.noche < 1 ? ['T3', 'T2', 'T1'] : ['T1', 'T2', 'T3'];
              for (const tipo of tipos) {
                if (puede(p, d.fecha, { tipo })) {
                  asignado[p.empleado][d.fecha] = { tipo };
                  puesto = true;
                  break;
                }
              }
              if (puesto) break;
            }
          }
          if (puesto) continue;
          const convertibles = Object.entries(asignado[p.empleado])
            .filter(([, t]) => t.tipo === 'libre' && horasTurno(t) < 8)
            .sort((a, b) => horasTurno(b[1]) - horasTurno(a[1]));
          for (const [fecha, t] of convertibles) {
            const ganancia = 8 - horasTurno(t);
            if (turnosT(p) < 5 && ganancia <= faltan) {
              const inicio = minutos(t.inicio);
              asignado[p.empleado][fecha] = { tipo: inicio < 600 ? 'T1' : inicio < 1080 ? 'T2' : 'T3' };
              puesto = true;
              break;
            }
          }
          if (puesto) continue;
          if (diasTrabajados(p) < 6) {
            const duracion = Math.min(8, faltan);
            const inicio = duracion === 6 && variante.cobertura >= 3 ? 840 : 720;
            for (const d of diasPorCobertura()) {
              const turno = libreDesde(inicio, duracion);
              if (puede(p, d.fecha, turno)) {
                asignado[p.empleado][d.fecha] = turno;
                puesto = true;
                break;
              }
            }
          }
          if (puesto) continue;
          for (const [fecha, t] of Object.entries(asignado[p.empleado])) {
            if (t.tipo !== 'libre') continue;
            const duracion = horasTurno(t) + faltan;
            if (duracion <= 12) {
              asignado[p.empleado][fecha] = libreDesde(minutos(t.inicio), duracion);
              puesto = true;
              break;
            }
          }
          if (!puesto) break;
        } else {
          const sobran = -faltan;
          let puesto = false;
          const libres = Object.entries(asignado[p.empleado])
            .filter(([, t]) => t.tipo === 'libre')
            .sort((a, b) => horasTurno(b[1]) - horasTurno(a[1]));
          for (const [fecha, t] of libres) {
            const duracion = horasTurno(t) - sobran;
            if (duracion >= 1) {
              asignado[p.empleado][fecha] = libreDesde(minutos(t.inicio), duracion);
              puesto = true;
              break;
            }
            if (duracion === 0) {
              delete asignado[p.empleado][fecha];
              puesto = true;
              break;
            }
          }
          if (puesto) continue;
          if (sobran < 8) {
            for (const [fecha, t] of Object.entries(asignado[p.empleado])) {
              if (TURNOS[t.tipo]) {
                asignado[p.empleado][fecha] = libreDesde(minutos(TURNOS[t.tipo].inicio), 8 - sobran);
                puesto = true;
                break;
              }
            }
          }
          if (!puesto) break;
        }
      }
    }

    function normalizarT(p) {
      if (fija && p.empleado === fija.empleado) return;
      for (let paso = 0; paso < 12 && turnosT(p) < 5; paso++) {
        const libres = Object.entries(asignado[p.empleado])
          .filter(([, t]) => t.tipo === 'libre')
          .sort((a, b) => horasTurno(a[1]) - horasTurno(b[1]));
        if (!libres.length) break;
        let hecho = false;
        for (const [fecha, t] of libres) {
          const duracion = horasTurno(t);
          const inicio = minutos(t.inicio);
          const tipo = inicio < 600 ? 'T1' : inicio < 1080 ? 'T2' : 'T3';
          if (duracion === 8) {
            asignado[p.empleado][fecha] = { tipo };
            hecho = true;
            break;
          }
          if (duracion < 8) {
            const ganancia = 8 - duracion;
            const otra = libres.find(([f, x]) => f !== fecha && horasTurno(x) >= ganancia);
            if (otra) {
              asignado[p.empleado][fecha] = { tipo };
              const resto = horasTurno(otra[1]) - ganancia;
              if (resto === 0) delete asignado[p.empleado][otra[0]];
              else asignado[p.empleado][otra[0]] = libreDesde(minutos(otra[1].inicio), resto);
              hecho = true;
              break;
            }
          }
          if (duracion > 8 && diasTrabajados(p) < 6) {
            asignado[p.empleado][fecha] = { tipo };
            completarCompleto(p);
            hecho = true;
            break;
          }
        }
        if (!hecho) break;
      }
    }

    for (const p of personas) {
      if (p.jornada !== 'parcial') {
        completarCompleto(p);
        normalizarT(p);
        completarCompleto(p);
      }
    }

    for (const p of personas) {
      let intentos = 0;
      while (p.jornada === 'parcial' && horas(p) < 24 && intentos < 7) {
        intentos++;
        let puesto = false;
        for (const { fecha } of diasPorCobertura()) {
          const opciones = [
            { tipo: 'T1' }, { tipo: 'T2' }, { tipo: 'T3' },
            { tipo: 'libre', inicio: '12:00', fin: '20:00' },
            { tipo: 'libre', inicio: '09:00', fin: '15:00' }
          ];
          for (const turno of opciones) {
            if (puede(p, fecha, turno) && horas(p) + horasTurno(turno) <= 32) {
              asignado[p.empleado][fecha] = turno;
              puesto = true;
              break;
            }
          }
          if (puesto) break;
        }
        if (!puesto) break;
      }
      if (p.jornada === 'parcial' && horas(p) < 24) {
        avisos.push(p.nombre + ' queda en ' + horas(p) + ' h, abajo de las 24 h.');
      }
      if (p.jornada === 'parcial' && horas(p) > 24) {
        avisos.push(p.nombre + ' hace ' + horas(p) + ' h, arriba de las 24 h estándar.');
      }
      if (p.jornada !== 'parcial' && horas(p) < 46) {
        avisos.push(p.nombre + ' queda en ' + horas(p) + ' h: faltan ' + (46 - horas(p)) + ' h para las 46 exactas.');
      }
      if (p.jornada !== 'parcial' && horas(p) > 46) {
        avisos.push(p.nombre + ' queda en ' + horas(p) + ' h: sobran ' + (horas(p) - 46) + ' h de las 46 exactas.');
      }
      if (turnosT(p) > 5) avisos.push(p.nombre + ' lleva ' + turnosT(p) + ' turnos T.');
    }

    for (const p of personas) {
      for (const [fecha, turno] of Object.entries(asignado[p.empleado])) {
        const viola = pidio(p.empleado, fecha)
          || (p.jornada === 'parcial' && p.restricciones
            && !validarRestriccion(p.restricciones, fecha, turno).ok);
        if (viola) {
          delete asignado[p.empleado][fecha];
          avisos.push(p.nombre + ' quedó sin turno el ' + DIAS[dias.indexOf(fecha)] + ' por sus restricciones o petición.');
        }
      }
    }

    const cobertura = dias.map((fecha, i) => {
      const turnosDia = personas.map((p) => asignado[p.empleado][fecha]).filter(Boolean);
      const c = coberturaDia(turnosDia);
      const objetivo = (i === 1 || i === 4) ? 3 : 2;
      if (c.manana < 1 || c.nocheTemprano < 1 || c.noche < 1) {
        huecos.push(fecha + ' con horas sin gente.');
      }
      if (c.mediodia < objetivo && !avisos.some((a) => a.startsWith(DIAS[i] + ':'))) {
        avisos.push(DIAS[i] + ': no se llegó a ' + objetivo + ' personas entre 12:00 y 20:00.');
      }
      return { fecha, dia: DIAS[i], ...c, objetivoMediodia: objetivo, evento: eventoPorFecha.has(fecha) };
    });

    return {
      id: variante.id,
      nombre: variante.nombre,
      turnos: asignado,
      resumen: {
        personas: personas.map((p) => ({
          empleado: p.empleado, nombre: p.nombre, jornada: p.jornada, color: p.color || '',
          horas: horas(p), turnosT: turnosT(p),
          horasLibres: Object.values(asignado[p.empleado])
            .filter((t) => t.tipo === 'libre').reduce((s, t) => s + horasTurno(t), 0),
          descansos: 7 - diasTrabajados(p)
        })),
        cobertura,
        huecos: [...new Set(huecos)],
        avisos: [...new Set(avisos)]
      }
    };
  }
}

module.exports = { REGLAS_BASE, generarPropuestas, coberturaDia };
