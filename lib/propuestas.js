const {
  TURNOS, DIAS, minutos, horasTurno, diaSemana, normalizarRestricciones,
  validarRestriccion, enOperacion, validarCandidatoReglasDuras, violacionesReglasDuras,
  intervaloTurno, normalizarMetaParcial, normalizarMetasParciales, CORTES_CAJA, cortesEnFecha
} = require('./logic');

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
    mediodia: rangos.filter(([a, b]) => a < 1200 && b > 720).length,
    mediodiaT2: turnosDia.filter((t) => t.tipo === 'T2'
      || (t.tipo === 'libre' && t.inicio === '14:00' && t.fin === '22:00')).length,
    mediodiaSimultaneo: minimo(720, 1200),
    nocheTemprano: minimo(1200, 1320),
    noche: minimo(1320, 1800)
  };
}


const DIA_CORTO = { lunes: 'lun', martes: 'mar', miercoles: 'mié', jueves: 'jue', viernes: 'vie', sabado: 'sáb', domingo: 'dom' };

function compactarAvisos(avisos, cobertura) {
  const salida = [];
  const grupo = (etiqueta, items) => {
    if (items.length) salida.push(etiqueta + ': ' + [...new Set(items)].join(' · '));
  };
  const sinRegistrar = [];
  const t2 = [];
  const evento = [];
  const coberturaFija = [];
  const sinTurno = [];
  const turnosT = [];
  const resto = [];
  for (const a of [...new Set(avisos)]) {
    let m;
    if (/ corte \d{1,2}:20 sin segunda persona\.$/.test(a)) continue;
    if (/^\w+: no se llegó a \d personas entre 12:00 y 20:00\.$/.test(a)) continue;
    if ((m = /^(\w+): no se llegó a 2 en T2/.exec(a))) {
      const dia = (cobertura || []).find((c) => c.dia === m[1]);
      if (!dia || dia.mediodiaT2 < 2) t2.push(DIA_CORTO[m[1]] || m[1]);
      continue;
    }
    if ((m = /^(\w+) tiene evento y no se pudo poner segunda persona de noche\.$/.exec(a))) {
      evento.push(DIA_CORTO[m[1]] || m[1]);
      continue;
    }
    if ((m = /^Sin cobertura autorizada para el descanso de (.+) el (\w+)\.$/.exec(a))) {
      coberturaFija.push(m[1] + ' ' + (DIA_CORTO[m[2]] || m[2]));
      continue;
    }
    if ((m = /^(.+) quedó sin turno el (\w+)/.exec(a))) {
      sinTurno.push(m[1] + ' ' + (DIA_CORTO[m[2]] || m[2]));
      continue;
    }
    if ((m = /^(.+) lleva (\d+) turnos T\.$/.exec(a))) {
      turnosT.push(m[1] + ' ' + m[2] + ' T');
      continue;
    }
    if ((m = /^(.+) no está en el equipo registrado\.$/.exec(a))) {
      sinRegistrar.push(m[1]);
      continue;
    }
    if ((m = /^(.+) queda en [\d.]+ h:.*sus restricciones y peticiones solo permiten ([\d.]+) h/.exec(a))) {
      resto.push(m[1] + ': máximo ' + m[2] + ' h por restricciones');
      continue;
    }
    if (/ queda en [\d.]+ h/.test(a) || / hace [\d.]+ h, arriba/.test(a)) continue;
    if ((m = /^(.+) no puede la noche del (\w+)/.exec(a))) {
      resto.push(m[1] + ' sin noche ' + (DIA_CORTO[m[2]] || m[2]));
      continue;
    }
    if ((m = /^(.+) quedó con (\d+) noches/.exec(a))) {
      resto.push(m[1] + ': ' + m[2] + ' noches');
      continue;
    }
    resto.push(a.replace(/\.$/, ''));
  }
  grupo('T2 mínimo', t2);
  grupo('Evento sin segunda noche', evento);
  grupo('Descanso sin cobertura', coberturaFija);
  grupo('Sin turno', sinTurno);
  grupo('Turnos T', turnosT);
  grupo('Sin registrar', sinRegistrar);
  salida.push(...[...new Set(resto)]);
  return salida;
}

function generarPropuestas({ semana, personas: todas, peticiones: todasPeticiones, eventos, reglas, contexto, metasParciales }) {
  const personas = (todas || []).filter(enOperacion);
  const contextoPorEmpleado = contexto || {};
  const peticiones = (todasPeticiones || []).filter((x) => personas.some((p) => p.empleado === x.empleado));
  const r = { ...REGLAS_BASE, ...(reglas || {}) };
  const metas = normalizarMetasParciales(metasParciales, personas);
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
      if (nombre && !buscar(personas, nombre) && !buscar(todas || [], nombre) && enOperacion({ nombre })) {
        avisos.push(nombre + ' no está en el equipo registrado.');
      }
    }

    const horas = (p) => Object.values(asignado[p.empleado]).reduce((s, t) => s + horasTurno(t), 0);
    const turnosT = (p) => Object.values(asignado[p.empleado]).filter((t) => TURNOS[t.tipo]).length;
    const diasTrabajados = (p) => Object.keys(asignado[p.empleado]).length;
    const metaDe = (p) => (p.jornada === 'parcial' ? normalizarMetaParcial(metas[p.empleado]) : { tipo: '46', horas: 46 });
    const objetivoDe = (p) => metaDe(p).horas;
    const esExacto = (p) => p.jornada !== 'parcial' || metaDe(p).tipo === '46';
    const contextoPersona = (p) => contextoPorEmpleado[p.empleado] || [];
    const turnosPersona = (p, mapa) => [
      ...contextoPersona(p),
      ...Object.entries(mapa || asignado[p.empleado]).map(([fecha, turno]) => ({ fecha, turno }))
    ];
    const candidatoValido = (p, fecha, turno, mapa) => validarCandidatoReglasDuras(
      turnosPersona(p, mapa), fecha, turno
    ).ok;
    function ponerSiValido(p, fecha, turno) {
      if (turno && turno.tipo === 'libre' && turno.fin === '22:30') return false;
      if (pidio(p.empleado, fecha)) return false;
      if (p.jornada === 'parcial' && p.restricciones
        && !validarRestriccion(p.restricciones, fecha, turno).ok) return false;
      if (!candidatoValido(p, fecha, turno)) return false;
      asignado[p.empleado][fecha] = turno;
      return true;
    }
    const entradasTodas = () => personas.flatMap((p) => turnosPersona(p)
      .map((x) => ({ empleado: p.empleado, fecha: x.fecha, turno: x.turno })));
    const cortesFecha = (fecha) => cortesEnFecha(entradasTodas(), fecha);
    function mapaValido(p, mapa) {
      const fechasSemana = new Set(Object.keys(mapa));
      return !violacionesReglasDuras(turnosPersona(p, mapa))
        .some((v) => v.fechas.some((fecha) => fechasSemana.has(fecha)));
    }

    function puede(p, fecha, turno, opciones) {
      if (turno && turno.tipo === 'libre' && turno.fin === '22:30') return false;
      const o = opciones || {};
      if (asignado[p.empleado][fecha]) return false;
      if (pidio(p.empleado, fecha)) return false;
      if (p.jornada === 'parcial' && p.restricciones) {
        if (!validarRestriccion(p.restricciones, fecha, turno).ok) return false;
      }
      if (!candidatoValido(p, fecha, turno)) return false;
      if (diasTrabajados(p) >= 6 && !o.sinDescanso) return false;
      const nuevas = horas(p) + horasTurno(turno);
      if (esExacto(p) && nuevas > objetivoDe(p) && !o.pasarCompleto) return false;
      if (p.jornada === 'parcial' && metaDe(p).tipo === '24'
        && nuevas > (variante.topeParcial || 40) && !o.forzar) return false;
      if (p.jornada === 'parcial' && nuevas > 46) return false;
      if (o.respetarMeta24 && p.jornada === 'parcial' && metaDe(p).tipo === '24' && nuevas > 24) return false;
      if (TURNOS[turno.tipo] && turnosT(p) >= 5 && !o.forzar) return false;
      return true;
    }

    function puntaje(p, turno, fecha) {
      let s = horas(p);
      if (fecha) {
        const intervalo = intervaloTurno(fecha, turno);
        if (intervalo) {
          for (const x of turnosPersona(p)) {
            const otro = intervaloTurno(x.fecha, x.turno);
            if (!otro) continue;
            if (intervalo[0] - otro[1] === 480 || otro[0] - intervalo[1] === 480) s += 18;
          }
          for (const diaCorte of [fecha, sumarDias(fecha, 1)]) {
            const base = Math.round(Date.parse(diaCorte + 'T12:00:00Z') / 86400000) * 1440;
            cortesFecha(diaCorte).forEach((corte, ci) => {
              const momento = base + CORTES_CAJA[ci].minutos;
              if (intervalo[0] <= momento && intervalo[1] >= momento - 20 && corte.personas < 2) {
                s -= corte.personas === 1 ? 30 : 12;
              }
            });
          }
        }
      }
      if (p.jornada === 'parcial' && !esExacto(p)) {
        if (horas(p) < 24) s -= 30;
        if (horas(p) + horasTurno(turno) > 24) {
          s += metaDe(p).tipo === 'mas'
            ? -14 + Math.max(0, horas(p) - 24) * 1.5
            : variante.extraParcial + Math.max(0, horas(p) - 24) * 3;
        }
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
        .sort((a, b) => puntaje(a, turno, fecha) - puntaje(b, turno, fecha));
      if (!lista.length && opciones && opciones.forzar) {
        lista = (candidatos || personas)
          .filter((p) => puede(p, fecha, turno, { ...opciones, forzar: true }))
          .sort((a, b) => puntaje(a, turno, fecha) - puntaje(b, turno, fecha));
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
        dias.forEach((fecha, i) => {
          if (combo.includes(i) || pidio(fija.empleado, fecha)) return;
          if (!candidatoValido(fija, fecha, { tipo: 'libre', inicio: '22:00', fin: '07:00' }, {})) s += 100;
        });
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
        if (esExacto(fija) && fechasFija.length === 5) {
          fin = i === fechasFija.length - 1 ? '08:00' : '07:00';
        } else if (esExacto(fija) && horas(fija) + horasTurno({ tipo: 'libre', inicio: '22:00', fin }) > 46) {
          fin = '07:00';
        }
        const turnoFija = { tipo: 'libre', inicio: '22:00', fin };
        if (fija.jornada === 'parcial' && fija.restricciones
          && !validarRestriccion(fija.restricciones, fecha, turnoFija).ok) {
          avisos.push(r.fija + ' no puede la noche del ' + DIAS[dias.indexOf(fecha)] + ' por sus restricciones.');
          return;
        }
        const dura = validarCandidatoReglasDuras(turnosPersona(fija), fecha, turnoFija);
        if (!dura.ok) {
          avisos.push(r.fija + ' no puede la noche del ' + DIAS[dias.indexOf(fecha)] + ': ' + dura.error);
          return;
        }
        asignado[fija.empleado][fecha] = turnoFija;
        noches++;
      });
      if (noches !== 7 - descansosFija.length) {
        avisos.push(r.fija + ' quedó con ' + noches + ' noches por petición, restricción o descanso entre turnos.');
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
      if (!asignarConMitades(fecha, { tipo: 'T2' }, [
        { tipo: 'libre', inicio: '17:00', fin: '22:00' },
        { tipo: 'libre', inicio: '14:00', fin: '18:00' },
        { tipo: 'libre', inicio: '18:00', fin: '22:00' }
      ], { forzar: true })) huecos.push(fecha + ' sin T2 (14–22).');
      if (!asignarConMitades(fecha, { tipo: 'T1' }, [
        { tipo: 'libre', inicio: '06:00', fin: '10:00' },
        { tipo: 'libre', inicio: '10:00', fin: '14:00' }
      ], { forzar: true })) huecos.push(fecha + ' sin T1 (6–14).');
    }
    const coberturaFecha = (fecha) => {
      const turnosDia = personas.map((p) => asignado[p.empleado][fecha]).filter(Boolean);
      const c = coberturaDia(turnosDia);
      const intervalos = entradasTodas()
        .map((x) => intervaloTurno(x.fecha, x.turno)).filter(Boolean);
      const base = Math.round(Date.parse(fecha + 'T12:00:00Z') / 86400000) * 1440;
      const minimo = (desde, hasta) => {
        let min = Infinity;
        for (let m = desde; m < hasta; m += 30) {
          const n = intervalos.filter(([a, b]) => a <= base + m && b > base + m).length;
          if (n < min) min = n;
        }
        return min === Infinity ? 0 : min;
      };
      return {
        ...c,
        manana: minimo(360, 720),
        mediodiaSimultaneo: minimo(720, 1200),
        nocheTemprano: minimo(1200, 1320),
        noche: minimo(1320, 1440)
      };
    };
    function reforzarMediodia(i, objetivo) {
      const fecha = dias[i];
      while (coberturaFecha(fecha).mediodia < objetivo) {
        const libre = variante.cobertura >= 3
          ? { tipo: 'libre', inicio: '11:00', fin: '20:00' }
          : { tipo: 'libre', inicio: '12:00', fin: '20:00' };
        const opciones = objetivo <= 2 ? { forzar: true } : undefined;
        const puesto = asignar(fecha, { tipo: 'T2' }, null, opciones)
          || asignar(fecha, libre, null, opciones)
          || asignar(fecha, { tipo: 'libre', inicio: '10:00', fin: '18:00' }, null, opciones)
          || asignar(fecha, { tipo: 'libre', inicio: '14:00', fin: '21:00' }, null, opciones)
          || asignar(fecha, { tipo: 'libre', inicio: '14:00', fin: '18:00' }, null, opciones)
          || asignar(fecha, { tipo: 'T1' }, null, opciones)
          || asignar(fecha, { tipo: 'libre', inicio: '17:00', fin: '22:00' }, null, opciones)
          || asignar(fecha, { tipo: 'libre', inicio: '12:00', fin: '16:00' }, null, opciones)
          || asignar(fecha, { tipo: 'libre', inicio: '16:00', fin: '20:00' }, null, opciones);
        if (!puesto) {
          avisos.push(DIAS[i] + ': no se llegó a ' + objetivo + ' personas entre 12:00 y 20:00.');
          break;
        }
      }
    }
    function reforzarT2Minimo() {
      for (const i of [1, 4, 5, 6]) {
        const fecha = dias[i];
        while (coberturaFecha(fecha).mediodiaT2 < 2) {
          const puesto = asignar(fecha, { tipo: 'T2' }, null, { forzar: true })
            || asignar(fecha, { tipo: 'libre', inicio: '14:00', fin: '22:00' }, null, { forzar: true });
          if (!puesto) {
            avisos.push(DIAS[i] + ': no se llegó a 2 en T2 sin violar restricciones o permisos.');
            break;
          }
        }
      }
    }
    reforzarT2Minimo();
    dias.forEach((_, i) => reforzarMediodia(i, 2));
    [1, 4].forEach((i) => reforzarMediodia(i, 3));
    dias.forEach((fecha, i) => {
      if (!eventoPorFecha.has(fecha)) return;
      const yaNoche = personas.filter((p) => {
        const t = asignado[p.empleado][fecha];
        return t && rango(t) && rango(t)[0] >= 1320;
      }).length;
      if (yaNoche < 2 && !asignar(fecha, { tipo: 'T3' })
        && !asignar(fecha, { tipo: 'libre', inicio: '22:00', fin: '06:00' })) {
        avisos.push(DIAS[i] + ' tiene evento y no se pudo poner segunda persona de noche.');
      }
    });

    function reforzarCortes(forzar, soloNoche) {
      const base = forzar ? { forzar: true } : {};
      const intentar = (lista, pasadas) => {
        for (const opciones of pasadas) {
          for (const [fechaTurno, turno, candidatos] of lista) {
            if (asignar(fechaTurno, turno, candidatos || null, opciones)) return true;
          }
        }
        return false;
      };
      dias.forEach((fecha, i) => {
        for (let n = 0; !soloNoche && n < 2 && !cortesFecha(fecha)[0].cumple; n++) {
          if (!intentar([
            [fecha, { tipo: 'T1' }],
            [fecha, { tipo: 'libre', inicio: '06:00', fin: '10:00' }],
            [fecha, { tipo: 'libre', inicio: '06:00', fin: '14:00' }],
            ...(i > 0 ? [
              [dias[i - 1], { tipo: 'libre', inicio: '22:00', fin: '07:00' }],
              [dias[i - 1], { tipo: 'libre', inicio: '22:00', fin: '08:00' }]
            ] : [])
          ], [{ ...base, respetarMeta24: true }, base])) break;
        }
        for (let n = 0; !soloNoche && n < 2 && !cortesFecha(fecha)[1].cumple; n++) {
          if (!intentar([
            [fecha, { tipo: 'T2' }],
            [fecha, { tipo: 'libre', inicio: '12:00', fin: '20:00' }],
            [fecha, { tipo: 'libre', inicio: '10:00', fin: '18:00' }],
            [fecha, { tipo: 'libre', inicio: '14:00', fin: '21:00' }],
            [fecha, { tipo: 'libre', inicio: '14:00', fin: '18:00' }]
          ], [{ ...base, respetarMeta24: true }, base])) break;
        }
        for (let n = 0; n < 2 && !cortesFecha(fecha)[2].cumple; n++) {
          const sinFija = personas.filter((p) => !fija || p.empleado !== fija.empleado);
          if (intentar([
            [fecha, { tipo: 'T2' }, sinFija],
            [fecha, { tipo: 'libre', inicio: '17:00', fin: '22:00' }, sinFija],
            [fecha, { tipo: 'libre', inicio: '18:00', fin: '22:00' }, sinFija],
            [fecha, { tipo: 'libre', inicio: '14:00', fin: '22:00' }, sinFija]
          ], [{ ...base, respetarMeta24: true }, base])) continue;
          if (!intentar([
            [fecha, { tipo: 'T3' }, sinFija],
            [fecha, { tipo: 'libre', inicio: '22:00', fin: '06:00' }, sinFija],
            [fecha, { tipo: 'libre', inicio: '22:00', fin: '07:00' }, sinFija]
          ], [{ ...base, respetarMeta24: true }, base])) break;
        }
      });
    }
    reforzarCortes(true);

    const fmtMin = (m) => String(Math.floor(((m % 1440) + 1440) % 1440 / 60)).padStart(2, '0')
      + ':' + String(((m % 60) + 60) % 60).padStart(2, '0');
    const libreDesde = (inicio, duracion) => ({
      tipo: 'libre', inicio: fmtMin(inicio), fin: fmtMin(inicio + duracion * 60)
    });

    function diasPorCobertura() {
      return dias.map((fecha, i) => {
        const c = coberturaFecha(fecha);
        const objetivo = (i === 1 || i === 4) ? 3 : 2;
        const huecosDia = Math.max(0, 1 - c.manana) + Math.max(0, 1 - c.nocheTemprano)
          + Math.max(0, 1 - c.noche);
        const t2Minimo = [1, 4, 5, 6].includes(i) ? Math.max(0, 2 - c.mediodiaT2) : 0;
        const falta = huecosDia * 100 + t2Minimo * 40
          + Math.max(0, 2 - c.mediodia) * 10
          + Math.max(0, objetivo - c.mediodia) * 3
          + (c.mediodiaT2 === 0 ? 6 : c.mediodiaT2 < 2 ? 2 : 0)
          + cortesFecha(fecha).reduce((sum, corte) => sum + Math.max(0, 2 - corte.personas) * 2, 0);
        return { fecha, i, c, objetivo, falta };
      }).sort((a, b) => b.falta - a.falta);
    }

    function completarExacto(p) {
      if (fija && p.empleado === fija.empleado) return;
      const objetivo = objetivoDe(p);
      for (let paso = 0; paso < 24 && horas(p) !== objetivo; paso++) {
        const faltan = objetivo - horas(p);
        if (faltan > 0) {
          let puesto = false;
          if (turnosT(p) < 5 && faltan >= 8) {
            for (const d of diasPorCobertura()) {
              const tipos = d.c.manana < 1 ? ['T1', 'T2', 'T3']
                : d.c.noche < 1 ? ['T3', 'T2', 'T1'] : ['T2', 'T1', 'T3'];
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
            .sort((a, b) => (minutos(b[1].inicio) >= 720) - (minutos(a[1].inicio) >= 720)
              || horasTurno(b[1]) - horasTurno(a[1]));
          for (const [fecha, t] of convertibles) {
            const ganancia = 8 - horasTurno(t);
            if (turnosT(p) < 5 && ganancia <= faltan) {
              const inicio = minutos(t.inicio);
              const tipo = inicio < 600 ? 'T1' : inicio < 1080 ? 'T2' : 'T3';
              if (ponerSiValido(p, fecha, { tipo })) {
                puesto = true;
                break;
              }
            }
          }
          if (puesto) continue;
          if (diasTrabajados(p) < 6) {
            const duracion = Math.min(8, faltan);
            const inicios = duracion === 6 && variante.cobertura >= 3
              ? [840, 990, 720, 360, 540, 960] : [720, 990, 840, 360, 540, 960];
            for (const d of diasPorCobertura()) {
              for (const inicio of inicios) {
                const turno = libreDesde(inicio, duracion);
                if (puede(p, d.fecha, turno)) {
                  asignado[p.empleado][d.fecha] = turno;
                  puesto = true;
                  break;
                }
              }
              if (puesto) break;
            }
          }
          if (puesto) continue;
          for (const [fecha, t] of Object.entries(asignado[p.empleado])) {
            if (t.tipo !== 'libre') continue;
            const duracion = horasTurno(t) + faltan;
            if (duracion > 12) continue;
            for (const inicio of [minutos(t.inicio), minutos(t.inicio) - faltan * 60]) {
              if (ponerSiValido(p, fecha, libreDesde(inicio, duracion))) {
                puesto = true;
                break;
              }
            }
            if (puesto) break;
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
              const inicios = [minutos(t.inicio) + sobran * 60, minutos(t.inicio)];
              for (const inicio of inicios) {
                if (ponerSiValido(p, fecha, libreDesde(inicio, duracion))) {
                  puesto = true;
                  break;
                }
              }
              if (puesto) break;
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
              if (!TURNOS[t.tipo]) continue;
              const inicioT = minutos(TURNOS[t.tipo].inicio);
              const duracion = 8 - sobran;
              for (const inicio of [inicioT, inicioT + sobran * 60]) {
                if (ponerSiValido(p, fecha, libreDesde(inicio, duracion))) {
                  puesto = true;
                  break;
                }
              }
              if (puesto) break;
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
          .sort((a, b) => (minutos(b[1].inicio) >= 720) - (minutos(a[1].inicio) >= 720)
            || horasTurno(a[1]) - horasTurno(b[1]));
        if (!libres.length) break;
        let hecho = false;
        for (const [fecha, t] of libres) {
          const duracion = horasTurno(t);
          const inicio = minutos(t.inicio);
          const tipo = inicio < 600 ? 'T1' : inicio < 1080 ? 'T2' : 'T3';
          if (duracion === 8) {
            if (ponerSiValido(p, fecha, { tipo })) {
              hecho = true;
              break;
            }
            continue;
          }
          if (duracion < 8) {
            const ganancia = 8 - duracion;
            const otra = libres.find(([f, x]) => f !== fecha && horasTurno(x) >= ganancia);
            if (otra) {
              const mapa = { ...asignado[p.empleado], [fecha]: { tipo } };
              const resto = horasTurno(otra[1]) - ganancia;
              if (resto === 0) delete mapa[otra[0]];
              else mapa[otra[0]] = libreDesde(minutos(otra[1].inicio), resto);
              if (mapaValido(p, mapa)) {
                asignado[p.empleado] = mapa;
                hecho = true;
                break;
              }
            }
          }
          if (duracion > 8 && diasTrabajados(p) < 6 && ponerSiValido(p, fecha, { tipo })) {
            completarExacto(p);
            hecho = true;
            break;
          }
        }
        if (!hecho) break;
      }
    }

    for (const p of personas) {
      if (esExacto(p)) {
        completarExacto(p);
        normalizarT(p);
        completarExacto(p);
      }
    }

    function diaRestriccion(p, fecha) {
      if (p.jornada !== 'parcial' || !p.restricciones) return null;
      const r = normalizarRestricciones(p.restricciones);
      if (!r || (r.desde && fecha < r.desde)) return null;
      return r.dias[diaSemana(fecha)] || null;
    }

    function ventanaCiertas(p, fecha) {
      const dia = diaRestriccion(p, fecha);
      if (!dia || dia.modo !== 'ciertas' || dia.turnos.includes('ninguno')) return null;
      const desde = minutos(dia.desde);
      let hasta = minutos(dia.hasta);
      if (desde === null || hasta === null) return null;
      if (hasta <= desde) hasta += 1440;
      return [desde, hasta];
    }

    function maximoParcial(p) {
      const opcionesDia = dias.map((fecha) => {
        if (pidio(p.empleado, fecha)) return [0];
        const dia = diaRestriccion(p, fecha);
        if (!dia) return [0, 8, 12];
        if (dia.turnos.includes('ninguno')) return [0];
        if (dia.modo === 'ciertas') {
          const v = ventanaCiertas(p, fecha);
          if (!v) return [0];
          const fines = [v[1], 360, 1380, 1800].filter((fin) => fin > v[0] && fin <= v[1]
            && !(fin % 1440 > 1380 || fin % 1440 < 360));
          const desde6 = v[0] < 360 && v[1] > 360 ? (v[1] - 360) / 60 : 0;
          const libre = Math.min(12, Math.max(desde6, ...fines.map((fin) => (fin - v[0]) / 60), 0));
          const tDentro = ['T1', 'T2', 'T3'].some((tipo) => validarRestriccion(p.restricciones, fecha, { tipo }).ok);
          return [0, ...(tDentro ? [8] : []), libre];
        }
        if (dia.modo === 'todo' || dia.turnos.includes('todos')) return [0, 8, 12];
        return dia.turnos.some((t) => TURNOS[t]) ? [0, 8] : [0];
      });
      let mejor = 0;
      const recorrer = (i, trabajados, turnosT, total) => {
        if (i === opcionesDia.length) { if (total > mejor) mejor = total; return; }
        for (const horasDia of opcionesDia[i]) {
          if (!horasDia) { recorrer(i + 1, trabajados, turnosT, total); continue; }
          if (trabajados >= 6) continue;
          const esT = horasDia === 8 && opcionesDia[i].length === 2;
          if (esT && turnosT >= 5) continue;
          recorrer(i + 1, trabajados + 1, turnosT + (esT ? 1 : 0), total + horasDia);
        }
      };
      recorrer(0, 0, 0, 0);
      return mejor;
    }

    function libresPara(p, fecha, faltan) {
      const opciones = [];
      const v = ventanaCiertas(p, fecha);
      if (v) {
        const duracion = Math.min(12, (v[1] - v[0]) / 60);
        opciones.push(libreDesde(v[0], duracion));
        opciones.push(libreDesde(v[1] - duracion * 60, duracion));
        const exacta = Math.min(faltan, duracion);
        opciones.push(libreDesde(v[0], exacta));
        opciones.push(libreDesde(v[1] - exacta * 60, exacta));
        const desde12 = Math.max(v[0], 720);
        if (v[1] > desde12) opciones.push(libreDesde(desde12, Math.min(8, (v[1] - desde12) / 60)));
        for (const fin of [360, 1320, 1380, 1800]) {
          if (fin > v[0] && fin <= v[1]) {
            opciones.push(libreDesde(v[0], Math.min(12, (fin - v[0]) / 60)));
            if (fin - exacta * 60 >= v[0]) opciones.push(libreDesde(fin - exacta * 60, exacta));
          }
        }
        if (v[0] < 360 && v[1] > 360) {
          opciones.push(libreDesde(360, Math.min(12, (v[1] - 360) / 60)));
        }
      }
      for (const duracion of [8, faltan, 6, 4, 2, 1]) {
        if (duracion <= 0 || duracion > 12) continue;
        for (const inicio of [870, 840, 720, 990, 360, 540, 960, 1320]) {
          opciones.push(libreDesde(inicio, duracion));
        }
      }
      const vistos = new Set();
      return opciones.filter((t) => {
        const clave = t.inicio + '-' + t.fin;
        if (vistos.has(clave)) return false;
        vistos.add(clave);
        return true;
      });
    }

    function extenderParcial(p, faltan) {
      const entradas = Object.entries(asignado[p.empleado])
        .filter(([fecha]) => !pidio(p.empleado, fecha))
        .sort((a, b) => horasTurno(a[1]) - horasTurno(b[1]));
      for (const [fecha, t] of entradas) {
        if (t.tipo !== 'libre' || horasTurno(t) >= 8 || turnosT(p) >= 5) continue;
        const inicio = minutos(t.inicio);
        const tipo = inicio < 600 ? 'T1' : inicio < 1080 ? 'T2' : 'T3';
        if (validarRestriccion(p.restricciones, fecha, { tipo }).ok
          && ponerSiValido(p, fecha, { tipo })) return true;
      }
      for (const [fecha, t] of entradas) {
        const actual = horasTurno(t);
        const objetivo = Math.min(12, actual + faltan);
        if (objetivo <= actual) continue;
        const inicio = TURNOS[t.tipo] ? minutos(TURNOS[t.tipo].inicio) : minutos(t.inicio);
        const v = ventanaCiertas(p, fecha);
        const inicios = [inicio, inicio - faltan * 60];
        if (v) inicios.push(v[0], v[1] - objetivo * 60);
        for (const ini of inicios) {
          const turno = libreDesde(ini, objetivo);
          if (validarRestriccion(p.restricciones, fecha, turno).ok
            && ponerSiValido(p, fecha, turno)) return true;
        }
        if (v && (v[1] - v[0]) / 60 > actual) {
          const turno = libreDesde(v[0], Math.min(12, (v[1] - v[0]) / 60));
          if (horasTurno(turno) > actual && validarRestriccion(p.restricciones, fecha, turno).ok
            && ponerSiValido(p, fecha, turno)) return true;
        }
      }
      return false;
    }

    function completarParcial(p) {
      for (let paso = 0; paso < 21 && horas(p) < 24; paso++) {
        const faltan = 24 - horas(p);
        let puesto = false;
        for (const d of diasPorCobertura()) {
          const tipos = d.c.manana < 1 ? ['T1', 'T2', 'T3']
            : d.c.noche < 1 ? ['T3', 'T2', 'T1'] : ['T2', 'T1', 'T3'];
          for (const tipo of tipos) {
            if (puede(p, d.fecha, { tipo }, { forzar: true })) {
              asignado[p.empleado][d.fecha] = { tipo };
              puesto = true;
              break;
            }
          }
          if (puesto) break;
        }
        if (puesto) continue;
        for (const tope of [32, Infinity]) {
          for (const d of diasPorCobertura()) {
            for (const turno of libresPara(p, d.fecha, faltan)) {
              if (horas(p) + horasTurno(turno) <= tope && puede(p, d.fecha, turno, { forzar: true })) {
                asignado[p.empleado][d.fecha] = turno;
                puesto = true;
                break;
              }
            }
            if (puesto) break;
          }
          if (puesto) break;
        }
        if (puesto) continue;
        if (!extenderParcial(p, faltan)) break;
      }
    }

    function barrido() {
      let quitados = 0;
      for (const p of personas) {
        for (const [fecha, turno] of Object.entries(asignado[p.empleado])) {
          const viola = pidio(p.empleado, fecha)
            || (p.jornada === 'parcial' && p.restricciones
              && !validarRestriccion(p.restricciones, fecha, turno).ok);
          if (viola) {
            delete asignado[p.empleado][fecha];
            quitados++;
            avisos.push(p.nombre + ' quedó sin turno el ' + DIAS[dias.indexOf(fecha)] + ' por sus restricciones o petición.');
          }
        }
        for (let paso = 0; paso < 14; paso++) {
          const violacion = violacionesReglasDuras(turnosPersona(p))
            .find((v) => v.fechas.some((fecha) => asignado[p.empleado][fecha]));
          if (!violacion) break;
          const fecha = asignado[p.empleado][violacion.fecha]
            ? violacion.fecha
            : [...violacion.fechas].reverse().find((f) => asignado[p.empleado][f]);
          delete asignado[p.empleado][fecha];
          quitados++;
          avisos.push(p.nombre + ' quedó sin turno el ' + DIAS[dias.indexOf(fecha)] + ': ' + violacion.error);
        }
      }
      return quitados;
    }

    function recompletar() {
      for (const p of personas) {
        if (esExacto(p) && horas(p) !== objetivoDe(p)) completarExacto(p);
      }
      for (const p of personas) {
        if (p.jornada === 'parcial' && !esExacto(p) && horas(p) < 24) completarParcial(p);
      }
    }

    barrido();
    recompletar();
    for (let intento = 0; intento < 3; intento++) {
      if (!barrido()) break;
      recompletar();
    }
    barrido();
    reforzarT2Minimo();
    reforzarCortes(false);
    barrido();

    function metricas() {
      return dias.map((fecha, i) => {
        const c = coberturaFecha(fecha);
        return {
          cortes: cortesFecha(fecha).map((x) => x.cumple),
          mediodia: c.mediodia >= ((i === 1 || i === 4) ? 3 : 2),
          t2Minimo: ![1, 4, 5, 6].includes(i) || c.mediodiaT2 >= 2,
          sinHuecos: c.manana >= 1 && c.nocheTemprano >= 1 && c.noche >= 1
        };
      });
    }
    const puntosMetricas = (lista) => lista.reduce((sum, m) => sum
      + (m.sinHuecos ? 100 : 0) + (m.t2Minimo ? 40 : 0) + (m.mediodia ? 10 : 0)
      + m.cortes.filter(Boolean).length * 2, 0);
    const regresionPrioridad = (antes, despues) => despues.some((m, i) => (antes[i].sinHuecos && !m.sinHuecos)
      || (antes[i].t2Minimo && !m.t2Minimo && !(m.sinHuecos && !antes[i].sinHuecos))
      || (antes[i].mediodia && !m.mediodia
        && !((m.sinHuecos && !antes[i].sinHuecos) || (m.t2Minimo && !antes[i].t2Minimo))));
    function repararLibres() {
      for (let paso = 0; paso < 12; paso++) {
        const antes = metricas();
        const puntosAntes = puntosMetricas(antes);
        let mejor = null;
        for (const p of personas) {
          if (fija && p.empleado === fija.empleado) continue;
          for (const [fecha, turno] of Object.entries(asignado[p.empleado])) {
            if (turno.tipo !== 'libre') continue;
            const duracion = horasTurno(turno);
            const destinos = [fecha, ...dias.filter((d) => d !== fecha && !asignado[p.empleado][d])];
            for (const destino of destinos) {
              for (const inicio of [360, 380, 720, 840, 860, 870, 990, 1020, 1320 - duracion * 60, 540, 600, 780, 960, 1320]) {
                if (destino === fecha && inicio === minutos(turno.inicio)) continue;
                const candidato = libreDesde(inicio, duracion);
                if (destino !== fecha) delete asignado[p.empleado][fecha];
                const puesto = ponerSiValido(p, destino, candidato);
                if (!puesto) {
                  asignado[p.empleado][fecha] = turno;
                  continue;
                }
                const despues = metricas();
                const regresion = regresionPrioridad(antes, despues);
                const puntos = puntosMetricas(despues);
                if (destino !== fecha) delete asignado[p.empleado][destino];
                asignado[p.empleado][fecha] = turno;
                if (!regresion && puntos > puntosAntes && (!mejor || puntos > mejor.puntos)) {
                  mejor = { p, fecha, destino, candidato, puntos };
                }
              }
            }
          }
        }
        if (!mejor) break;
        if (mejor.destino !== mejor.fecha) delete asignado[mejor.p.empleado][mejor.fecha];
        asignado[mejor.p.empleado][mejor.destino] = mejor.candidato;
      }
    }
    repararLibres();

    function repararCorte2220() {
      for (const fecha of dias) {
        if (cortesFecha(fecha)[2].cumple) continue;
        const antes = metricas();
        const intentar = (cambio) => {
          const copia = JSON.parse(JSON.stringify(asignado));
          const ok = cambio();
          const despues = metricas();
          const regresion = regresionPrioridad(antes, despues);
          const exactosOk = personas.every((p) => !esExacto(p) || horas(p) === objetivoDe(p));
          if (ok && !regresion && exactosOk && cortesFecha(fecha)[2].cumple) return true;
          for (const empleado of Object.keys(asignado)) asignado[empleado] = copia[empleado];
          return false;
        };
        let hecho = false;
        for (const p of personas) {
          const t = asignado[p.empleado][fecha];
          if (!t || rango(t)[1] >= 1320 || rango(t)[0] >= 1320) continue;
          hecho = intentar(() => {
            const inicio = TURNOS[t.tipo] ? TURNOS[t.tipo].inicio : t.inicio;
            if (!ponerSiValido(p, fecha, { tipo: 'libre', inicio, fin: '22:00' })) return false;
            if (esExacto(p)) completarExacto(p);
            return true;
          });
          if (hecho) break;
        }
        if (hecho) continue;
        for (const p of personas) {
          if (fija && p.empleado === fija.empleado) continue;
          const turnoP = asignado[p.empleado][fecha];
          if (!turnoP || turnoP.tipo === 'T3') continue;
          for (const q of personas) {
            const turnoQ = asignado[q.empleado][fecha];
            if (!turnoQ || turnoQ.tipo !== 'T2' || q.empleado === p.empleado) continue;
            hecho = intentar(() => {
              if (!ponerSiValido(q, fecha, turnoP)) return false;
              if (!ponerSiValido(p, fecha, { tipo: 'T2' })) return false;
              if (esExacto(p)) completarExacto(p);
              return horas(q) >= 24;
            });
            if (hecho) break;
          }
          if (hecho) break;
        }
      }
    }
    repararCorte2220();

    function repararEvento() {
      for (const fecha of dias) {
        if (!eventoPorFecha.has(fecha)) continue;
        const noche = () => personas.filter((p) => {
          const t = asignado[p.empleado][fecha];
          return t && rango(t) && rango(t)[0] >= 1320;
        }).length;
        if (noche() >= 2) continue;
        const antes = metricas();
        for (const p of personas) {
          if (fija && p.empleado === fija.empleado) continue;
          const turnoP = asignado[p.empleado][fecha];
          if (!turnoP || turnoP.tipo === 'T3') continue;
          let hecho = false;
          for (const q of [null, ...personas]) {
            const copia = JSON.parse(JSON.stringify(asignado));
            let ok = true;
            if (q) {
              if (q.empleado === p.empleado || !asignado[q.empleado][fecha]) continue;
              ok = ponerSiValido(q, fecha, turnoP);
            }
            if (ok) ok = ponerSiValido(p, fecha, { tipo: 'T3' });
            if (ok && esExacto(p)) completarExacto(p);
            const despues = metricas();
            const regresion = regresionPrioridad(antes, despues);
            const exactosOk = personas.every((x) => !esExacto(x) || horas(x) === objetivoDe(x));
            if (ok && !regresion && exactosOk && noche() >= 2) { hecho = true; break; }
            for (const empleado of Object.keys(asignado)) asignado[empleado] = copia[empleado];
          }
          if (hecho) break;
        }
      }
    }
    repararEvento();
    barrido();

    for (const p of personas) {
      const meta = metaDe(p);
      if (p.jornada === 'parcial' && !esExacto(p) && horas(p) < 24) {
        const maximo = maximoParcial(p);
        if (maximo < 24) {
          avisos.push(p.nombre + ' queda en ' + horas(p) + ' h: sus restricciones y peticiones solo permiten '
            + maximo + ' h esta semana, no llega a 24 h sin violarlas.');
        } else {
          avisos.push(p.nombre + ' queda en ' + horas(p) + ' h, abajo de las 24 h: no se pudo completar sin violar sus restricciones, peticiones, descanso entre turnos o salida por transporte.');
        }
      }
      if (p.jornada === 'parcial' && meta.tipo === '24' && horas(p) > 24) {
        avisos.push(p.nombre + ' hace ' + horas(p) + ' h, arriba de las 24 h estándar.');
      }
      if (esExacto(p) && horas(p) < objetivoDe(p)) {
        const maximo = p.jornada === 'parcial' ? maximoParcial(p) : null;
        avisos.push(p.nombre + ' queda en ' + horas(p) + ' h: faltan ' + (objetivoDe(p) - horas(p))
          + ' h para las ' + objetivoDe(p) + ' exactas'
          + (maximo !== null && maximo < objetivoDe(p)
            ? '; sus restricciones y peticiones solo permiten ' + maximo + ' h esta semana, no llega sin violarlas.'
            : '.'));
      }
      if (esExacto(p) && horas(p) > objetivoDe(p)) {
        avisos.push(p.nombre + ' queda en ' + horas(p) + ' h: sobran ' + (horas(p) - objetivoDe(p)) + ' h de las ' + objetivoDe(p) + ' exactas.');
      }
      if (turnosT(p) > 5) avisos.push(p.nombre + ' lleva ' + turnosT(p) + ' turnos T.');
    }

    const cobertura = dias.map((fecha, i) => {
      const c = coberturaFecha(fecha);
      const objetivo = (i === 1 || i === 4) ? 3 : 2;
      if (c.manana < 1 || c.nocheTemprano < 1 || c.noche < 1) {
        huecos.push(fecha + ' con horas sin gente.');
      }
      if ([1, 4, 5, 6].includes(i) && c.mediodiaT2 < 2
        && !avisos.some((a) => a.startsWith(DIAS[i] + ': no se llegó a 2 en T2'))) {
        avisos.push(DIAS[i] + ': no se llegó a 2 en T2 sin violar restricciones o permisos.');
      }
      if (c.mediodia < objetivo && !avisos.some((a) => a.startsWith(DIAS[i] + ':'))) {
        avisos.push(DIAS[i] + ': no se llegó a ' + objetivo + ' personas entre 12:00 y 20:00.');
      }
      const cortes = cortesFecha(fecha);
      for (const corte of cortes) {
        if (!corte.cumple) {
          avisos.push(DIAS[i] + ' corte ' + corte.hora.replace(/^0/, '') + ' sin segunda persona.');
        }
      }
      return {
        fecha, dia: DIAS[i], ...c, objetivoMediodia: objetivo,
        evento: eventoPorFecha.has(fecha), cortes,
        cortesOk: cortes.filter((corte) => corte.cumple).length
      };
    });

    return {
      id: variante.id,
      nombre: variante.nombre,
      turnos: asignado,
      resumen: {
        personas: personas.map((p) => ({
          empleado: p.empleado, nombre: p.nombre, jornada: p.jornada, rol: p.rol || 'empleado', color: p.color || '',
          meta: p.jornada === 'parcial' ? metaDe(p) : null, objetivo: objetivoDe(p),
          horas: horas(p), turnosT: turnosT(p),
          horasLibres: Object.values(asignado[p.empleado])
            .filter((t) => t.tipo === 'libre').reduce((s, t) => s + horasTurno(t), 0),
          descansos: 7 - diasTrabajados(p)
        })),
        cobertura,
        huecos: [...new Set(huecos)],
        avisos: compactarAvisos(avisos, cobertura)
      }
    };
  }
}

module.exports = { REGLAS_BASE, generarPropuestas, coberturaDia };
