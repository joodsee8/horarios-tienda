const API = (window.API_BASE || '').replace(/\/$/, '');
const DIAS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];
const DIAS_TXT = { lunes: 'Lunes', martes: 'Martes', miercoles: 'Miércoles', jueves: 'Jueves', viernes: 'Viernes', sabado: 'Sábado', domingo: 'Domingo' };
const TURNOS = { T1: '6–14', T2: '14–22', T3: '22–6' };
let token = localStorage.getItem('ht_token') || '';
let usuario = null;
let vista = 'dashboard';
let semana = lunesDe(new Date());
let semanaData = null;
let peticiones = [];
let eventos = [];
let usuarios = [];
let pincel = 'rotar';
let pilaDeshacer = [];
let propuestas = [];
let reglas = null;
let copia = null;
let pintando = false;

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function iso(d) { return d.toISOString().slice(0, 10); }
function fechaLocal(s) { return new Date(s + 'T12:00:00'); }
function lunesDe(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
  const delta = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - delta);
  return iso(x);
}
function sumarDias(s, n) {
  const d = fechaLocal(s);
  d.setDate(d.getDate() + n);
  return iso(d);
}
function fmtFecha(s) {
  return fechaLocal(s).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' });
}
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 3200);
}
async function api(path, opts) {
  const r = await fetch(API + path, {
    method: (opts && opts.method) || 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: opts && opts.body ? JSON.stringify(opts.body) : undefined
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Algo salió mal');
  return data;
}
function app(html) { document.getElementById('app').innerHTML = html; }

async function iniciar() {
  if (!token) return pantallaLogin();
  try {
    const data = await api('/api/me');
    usuario = data.usuario;
    if (usuario.debeCambiarPassword) return pantallaCambio();
    vista = usuario.rol === 'gerencia' ? 'dashboard' : 'inicio';
    await cargarBase();
    pintar();
  } catch {
    token = '';
    localStorage.removeItem('ht_token');
    pantallaLogin();
  }
}

function pantallaLogin(modo) {
  const setup = modo === 'setup';
  app(`<section class="login card grid">
    <div><h1>Horarios de la semana</h1><p class="muted">${setup ? 'Primera cuenta de gerencia' : 'Entra con tu número de empleado'}</p></div>
    <form id="formLogin" class="grid">
      ${setup ? '<label>Código de setup<input name="setupCode" required autocomplete="off"></label>' : ''}
      <label>Número de tienda<input name="tienda" required inputmode="numeric"></label>
      <label>Número de empleado<input name="empleado" required></label>
      ${setup ? '<label>Nombre<input name="nombre" required></label>' : '<label>Contraseña<input name="password" type="password" required autocomplete="current-password"></label>'}
      <button class="primary">${setup ? 'Crear gerencia' : 'Entrar'}</button>
    </form>
    <button id="cambiarModo">${setup ? 'Ya tengo cuenta' : 'Crear primera cuenta de gerencia'}</button>
    <div id="resultado"></div>
  </section>`);
  document.getElementById('cambiarModo').onclick = () => pantallaLogin(setup ? '' : 'setup');
  document.getElementById('formLogin').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try {
      if (setup) {
        const data = await api('/api/setup', { method: 'POST', body: f });
        document.getElementById('resultado').innerHTML = `<div class="grid"><p>Contraseña temporal de gerencia. Guárdala ahora:</p><div class="temp">${esc(data.passwordTemporal)}</div><button class="primary" onclick="location.reload()">Ya la guardé, entrar</button></div>`;
      } else {
        const data = await api('/api/login', { method: 'POST', body: f });
        token = data.token;
        usuario = data.usuario;
        localStorage.setItem('ht_token', token);
        if (usuario.debeCambiarPassword) return pantallaCambio();
        vista = usuario.rol === 'gerencia' ? 'dashboard' : 'inicio';
        await cargarBase();
        pintar();
      }
    } catch (err) { toast(err.message); }
  };
}

function pantallaCambio() {
  app(`<section class="login card grid">
    <div><h1>Cambia tu contraseña</h1><p class="muted">La temporal solo sirve para este primer ingreso.</p></div>
    <form id="formCambio" class="grid">
      <label>Contraseña nueva<input name="nueva" type="password" minlength="8" required autocomplete="new-password"></label>
      <label>Repetir<input name="repetir" type="password" minlength="8" required autocomplete="new-password"></label>
      <button class="primary">Guardar y entrar</button>
    </form>
  </section>`);
  document.getElementById('formCambio').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (f.nueva !== f.repetir) return toast('No coinciden');
    try {
      await api('/api/change-password', { method: 'POST', body: { nueva: f.nueva } });
      usuario.debeCambiarPassword = false;
      vista = usuario.rol === 'gerencia' ? 'dashboard' : 'inicio';
      await cargarBase();
      pintar();
    } catch (err) { toast(err.message); }
  };
}

async function cargarBase() {
  const [p, e] = await Promise.all([api('/api/requests'), api('/api/events')]);
  peticiones = p.peticiones;
  eventos = e.eventos;
  if (usuario.rol === 'gerencia') usuarios = (await api('/api/users')).usuarios;
}

function festivos() {
  const hoy = iso(new Date());
  const limite = sumarDias(hoy, 90);
  const lista = [];
  for (const anio of [new Date().getFullYear(), new Date().getFullYear() + 1]) {
    const fijos = [[1, 1, 'Año Nuevo'], [5, 1, 'Día del Trabajo'], [9, 16, 'Independencia'], [12, 25, 'Navidad']];
    for (const [m, d, t] of fijos) lista.push({ fecha: `${anio}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, titulo: t });
    const lunes = (mes, n, titulo) => {
      const d = new Date(anio, mes - 1, 1, 12);
      d.setDate(1 + ((8 - d.getDay()) % 7) + (n - 1) * 7);
      lista.push({ fecha: iso(d), titulo });
    };
    lunes(2, 1, 'Constitución');
    lunes(3, 3, 'Natalicio de Benito Juárez');
    lunes(11, 3, 'Revolución');
    if ((anio - 2024) % 6 === 0) lista.push({ fecha: `${anio}-10-01`, titulo: 'Transmisión del Poder Ejecutivo' });
  }
  return lista.filter((f) => f.fecha >= hoy && f.fecha <= limite).sort((a, b) => a.fecha.localeCompare(b.fecha));
}

function nav() {
  const items = usuario.rol === 'gerencia'
    ? [['dashboard', 'Dashboard'], ['horario', 'Horario'], ['equipo', 'Equipo'], ['eventos', 'Fechas']]
    : [['inicio', 'Inicio'], ['mi-horario', 'Mi horario'], ['peticiones', 'Peticiones'], ...(usuario.jornada === 'parcial' ? [['restricciones', 'Restricciones']] : [])];
  return `<header class="top"><div class="wrap grid">
    <div class="row spread"><div><h1>Horarios de la semana</h1><div class="muted">${esc(usuario.nombre)} · Tienda ${esc(usuario.tienda)} · ${usuario.rol === 'gerencia' ? 'Gerencia' : usuario.jornada === 'parcial' ? 'Parcial · mín. 24 h' : 'Completo 46 h'}</div></div>
    <button id="salir">Salir</button></div>
    <nav class="row">${items.map(([id, txt]) => `<button data-vista="${id}" class="${vista === id ? 'active' : ''}">${txt}</button>`).join('')}</nav>
  </div></header>`;
}

async function pintar() {
  let contenido = '';
  if (vista === 'dashboard') contenido = vistaDashboard();
  else if (vista === 'horario' || vista === 'mi-horario') contenido = await vistaHorario();
  else if (vista === 'equipo') contenido = vistaEquipo();
  else if (vista === 'eventos') contenido = vistaEventos();
  else if (vista === 'inicio') contenido = await vistaInicio();
  else if (vista === 'peticiones') contenido = vistaPeticiones();
  else if (vista === 'restricciones') contenido = await vistaRestricciones();
  app(nav() + `<div class="wrap grid">${contenido}</div>`);
  document.getElementById('salir').onclick = () => {
    token = '';
    usuario = null;
    localStorage.removeItem('ht_token');
    pantallaLogin();
  };
  document.querySelectorAll('[data-vista]').forEach((b) => { b.onclick = () => { vista = b.dataset.vista; pintar(); }; });
  enlazar();
}

function tarjetaPeticion(p, acciones) {
  const hoy = iso(new Date());
  const pronto = p.desde <= sumarDias(hoy, 7) && p.hasta >= hoy;
  return `<article class="card grid">
    <div class="row spread"><strong>${esc(p.nombre)}</strong><span class="badge ${p.estado === 'aprobada' ? 'ok' : 'warn'}">${p.estado}</span></div>
    <div>${p.tipo === 'vacaciones' ? 'Vacaciones' : 'Día libre'} · ${fmtFecha(p.desde)}${p.hasta !== p.desde ? ' al ' + fmtFecha(p.hasta) : ''} ${pronto ? '<span class="badge bad">esta semana</span>' : ''}</div>
    ${p.nota ? `<div class="muted">${esc(p.nota)}</div>` : ''}
    ${acciones && usuario.rol === 'gerencia' ? `<div class="row"><button class="primary" data-aprobar="${p.id}">Aprobar</button><button class="danger" data-rechazar="${p.id}">Rechazar</button></div>` : ''}
    ${acciones && usuario.rol !== 'gerencia' && p.empleado === usuario.empleado ? `<div class="row"><button class="danger" data-cancelar="${p.id}">Cancelar petición</button></div>` : ''}
  </article>`;
}

function vistaDashboard() {
  const hoy = iso(new Date());
  const pendientes = peticiones.filter((p) => p.estado === 'pendiente' && p.hasta >= hoy);
  const proximas = peticiones.filter((p) => p.hasta >= hoy && p.desde <= sumarDias(hoy, 7));
  const fechas = [
    ...festivos().map((f) => ({ ...f, tipo: 'Festivo' })),
    ...eventos.filter((e) => e.fecha >= hoy).map((e) => ({ ...e, tipo: 'Fecha importante' }))
  ].sort((a, b) => a.fecha.localeCompare(b.fecha)).slice(0, 12);
  return `<section class="grid">
    <div class="grid grid2">
      <div class="card"><h2>Peticiones pendientes</h2><p class="muted">${pendientes.length} por revisar</p></div>
      <div class="card"><h2>Próximos 7 días</h2><p class="muted">${proximas.length} días pedidos cerca</p></div>
    </div>
    <h2>Por aprobar o rechazar</h2>
    ${pendientes.length ? `<div class="grid grid2">${pendientes.map((p) => tarjetaPeticion(p, true)).join('')}</div>` : '<div class="card muted">Nada pendiente.</div>'}
    <h2>Festivos y fechas importantes</h2>
    <div class="grid grid2">${fechas.map((f) => `<article class="card"><span class="badge">${f.tipo}</span><h3>${esc(f.titulo)}</h3><div>${fmtFecha(f.fecha)}</div>${f.nota ? `<div class="muted">${esc(f.nota)}</div>` : ''}</article>`).join('') || '<div class="card muted">Sin fechas próximas.</div>'}</div>
    <h2>Peticiones próximas</h2>
    ${proximas.length ? `<div class="grid grid2">${proximas.map((p) => tarjetaPeticion(p, false)).join('')}</div>` : '<div class="card muted">Nadie pidió días esta semana.</div>'}
  </section>`;
}

function opcionesTurno(persona, fecha) {
  const base = ['descanso', 'T1', 'T2', 'T3', 'libre'];
  if (persona.jornada !== 'parcial' || !persona.restricciones) return base;
  if (persona.restricciones.desde && fecha < persona.restricciones.desde) return base;
  const dia = (persona.restricciones.dias || {})[DIAS[(fechaLocal(fecha).getDay() + 6) % 7]];
  if (!dia) return base;
  const turnos = dia.turnos || [];
  if (turnos.includes('ninguno')) return ['descanso'];
  if (dia.modo === 'ciertas') {
    const dentro = Object.keys(TURNOS).filter((t) => {
      const [a, b] = { T1: [6, 14], T2: [14, 22], T3: [22, 30] }[t];
      const desde = Number(dia.desde.slice(0, 2)) + Number(dia.desde.slice(3)) / 60;
      let hasta = Number(dia.hasta.slice(0, 2)) + Number(dia.hasta.slice(3)) / 60;
      if (hasta <= desde) hasta += 24;
      return a >= desde && b <= hasta;
    });
    return ['descanso', ...dentro, 'libre'];
  }
  if (dia.modo === 'todo' || turnos.includes('todos')) return base;
  return ['descanso', ...turnos.filter((t) => TURNOS[t])];
}

function textoTurno(t) {
  if (!t) return 'Descanso';
  if (TURNOS[t.tipo]) return `${t.tipo} · ${TURNOS[t.tipo]}`;
  return `${t.inicio}–${t.fin}`;
}


function coberturaCelda(dias) {
  return dias.map((fecha) => {
    const turnos = semanaData.personas.map((p) => p.turnos[fecha]).filter(Boolean);
    const cuenta = (tipo) => turnos.filter((t) => t.tipo === tipo).length;
    const rangos = turnos.map((t) => {
      if (t.tipo === 'T1') return [6, 14];
      if (t.tipo === 'T2') return [14, 22];
      if (t.tipo === 'T3') return [22, 30];
      const a = Number(t.inicio.slice(0, 2)) + Number(t.inicio.slice(3)) / 60;
      let b = Number(t.fin.slice(0, 2)) + Number(t.fin.slice(3)) / 60;
      if (b <= a) b += 24;
      return [a, b];
    });
    let mediodia = 99;
    for (let h = 12; h < 20; h += 0.5) {
      mediodia = Math.min(mediodia, rangos.filter(([a, b]) => a <= h && b > h).length);
    }
    const objetivo = [1, 4].includes((fechaLocal(fecha).getDay() + 6) % 7) ? 3 : 2;
    return `<td><span class="badge">T1 ${cuenta('T1')}</span> <span class="badge">T2 ${cuenta('T2')}</span> <span class="badge">T3 ${cuenta('T3')}</span>
      <div class="${mediodia >= objetivo ? 'oktext' : 'alert'}">12–20: ${mediodia}/${objetivo}</div></td>`;
  }).join('');
}

function panelPropuestas() {
  if (!propuestas.length) return '';
  return `<div class="grid grid2">${propuestas.map((prop, i) => `<article class="card grid">
    <div class="row spread"><h3>${esc(prop.nombre)}</h3><button class="primary" data-usar-propuesta="${i}">Usar esta</button></div>
    <div>${prop.resumen.personas.map((x) => `<div>${esc(x.nombre)} · ${x.horas} h · ${x.descansos} descansos</div>`).join('')}</div>
    <div class="muted">12–20 por día: ${prop.resumen.cobertura.map((c) => c.mediodia + '/' + c.objetivoMediodia).join(' · ')}</div>
    <div class="muted">Noche por día: ${prop.resumen.cobertura.map((c) => c.noche).join(' · ')}</div>
    ${prop.resumen.huecos.map((h) => `<div class="alert">${esc(h)}</div>`).join('')}
    ${prop.resumen.avisos.map((a) => `<div class="muted">${esc(a)}</div>`).join('')}
  </article>`).join('')}</div>`;
}

function formReglas() {
  if (!reglas) return '';
  return `<details class="card"><summary>Reglas fijas</summary>
    <form id="formReglas" class="grid" style="margin-top:12px">
      <div class="grid grid2">
        <label>Persona fija de noche<input name="fija" value="${esc(reglas.fija)}"></label>
        <label>Salida<select name="salidaFija">
          <option value="07:00" ${reglas.salidaFija === '07:00' ? 'selected' : ''}>7:00</option>
          <option value="08:00" ${reglas.salidaFija === '08:00' ? 'selected' : ''}>8:00</option>
        </select></label>
        <label>Descansos por semana<input name="descansosFija" type="number" min="0" max="6" value="${reglas.descansosFija}"></label>
        <label>Cubren sus descansos<input name="cubren" value="${esc((reglas.cubren || []).join(', '))}"></label>
        <label>Cubren solo sábado<input name="cubrenSabado" value="${esc((reglas.cubrenSabado || []).join(', '))}"></label>
      </div>
      <button class="primary">Guardar reglas</button>
    </form>
  </details>`;
}

async function vistaHorario() {
  semanaData = await api('/api/week?semana=' + semana);
  const dias = DIAS.map((_, i) => sumarDias(semana, i));
  const gerencia = usuario.rol === 'gerencia';
  if (gerencia && !reglas) {
    try { reglas = (await api('/api/week/reglas')).reglas; } catch { reglas = null; }
  }
  const filas = semanaData.personas.map((p) => {
    const alertas = [...p.resumen.alertas];
    for (const fecha of dias) {
      const t = p.turnos[fecha];
      const pidio = semanaData.peticiones.some((x) => x.empleado === p.empleado && fecha >= x.desde && fecha <= x.hasta);
      if (t && pidio) alertas.push('Turno en día pedido libre: ' + fmtFecha(fecha));
    }
    return `<tr>
      <td><strong>${esc(p.nombre)}</strong><div class="muted">${p.jornada === 'parcial' ? 'Parcial' : 'Completo'} · ${p.resumen.horas}/${p.resumen.tope} h${p.jornada === 'parcial' ? ' mín.' : ''} · ${p.resumen.turnosT} T</div>
      ${p.jornada === 'parcial' && !p.restricciones ? '<span class="badge warn">restricciones sin registrar</span>' : ''}
      ${(p.resumen.avisos || []).map((a) => `<div class="muted">${esc(a)}</div>`).join('')}
      ${alertas.map((a) => `<div class="alert">${esc(a)}</div>`).join('')}
      ${gerencia ? `<div class="row"><button data-copiar-fila="${esc(p.empleado)}">${copia && copia.tipo === 'fila' ? 'Pegar fila aquí' : 'Copiar fila'}</button></div>` : ''}</td>
      ${dias.map((fecha) => {
        const t = p.turnos[fecha];
        const pidio = semanaData.peticiones.filter((x) => x.empleado === p.empleado && fecha >= x.desde && fecha <= x.hasta);
        return `<td>${gerencia
          ? `<div class="row" style="flex-wrap:nowrap"><button data-turno="${esc(p.empleado)}|${fecha}">${esc(textoTurno(t))}</button><button data-libre="${esc(p.empleado)}|${fecha}" title="Horario libre">⋯</button></div>`
          : `<strong>${esc(textoTurno(t))}</strong>`}
          ${pidio.map((x) => `<div><span class="badge ${x.estado === 'aprobada' ? 'ok' : 'warn'}">${x.tipo === 'vacaciones' ? 'vacaciones' : 'día libre'} ${x.estado}</span></div>`).join('')}
        </td>`;
      }).join('')}
    </tr>`;
  }).join('');
  const pinceles = [['rotar', 'Rotar'], ['T1', 'T1'], ['T2', 'T2'], ['T3', 'T3'], ['descanso', 'Descanso']];
  return `<section class="grid">
    <div class="card grid">
      <div class="row spread"><h2>Semana del ${fmtFecha(semana)} al ${fmtFecha(sumarDias(semana, 6))}</h2>
      <span class="badge ${semanaData.publicado ? 'ok' : 'warn'}">${semanaData.publicado ? 'Publicado' : 'Borrador'}</span></div>
      <div class="row">
        <button id="semanaAnterior">← Semana anterior</button>
        <button id="semanaSiguiente">Semana siguiente →</button>
        ${gerencia ? `<button id="proponer" class="primary">Proponer horario</button>
        <button id="deshacer" ${pilaDeshacer.length ? '' : 'disabled'}>Deshacer</button>
        <button id="copiarSemana">Copiar semana anterior</button>
        <button id="publicar" class="primary">${semanaData.publicado ? 'Regresar a borrador' : 'Publicar'}</button>
        <button id="descargarImagen">Descargar imagen</button>
        <button id="copiarTexto">Copiar texto</button>` : ''}
      </div>
      ${gerencia ? `<div class="row"><span class="muted">Pincel:</span>${pinceles.map(([id, txt]) => `<button data-pincel="${id}" class="${pincel === id ? 'active' : ''}">${txt}</button>`).join('')}
      <span class="muted">Clic rota T1→T2→T3→Descanso. Con pincel, arrastra para pintar.</span></div>` : ''}
      ${!gerencia && !semanaData.publicado ? '<p class="muted">Esta semana todavía no está publicada.</p>' : ''}
    </div>
    ${gerencia ? formReglas() : ''}
    ${gerencia ? panelPropuestas() : ''}
    <div class="tablewrap"><table>
      <thead><tr><th>Persona</th>${dias.map((f, i) => `<th>${DIAS_TXT[DIAS[i]]}<br>${fmtFecha(f)}${gerencia ? `<br><button data-copiar-dia="${f}">${copia && copia.tipo === 'dia' ? 'Pegar día aquí' : 'Copiar día'}</button>` : ''}</th>`).join('')}</tr></thead>
      <tbody>${filas || '<tr><td colspan="8">Sin personas.</td></tr>'}
      ${gerencia ? `<tr><td><strong>Cobertura</strong></td>${coberturaCelda(dias)}</tr>` : ''}</tbody>
    </table></div>
  </section>`;
}

function abrirTurno(empleado, fecha) {
  const persona = semanaData.personas.find((p) => p.empleado === empleado);
  const actual = persona.turnos[fecha];
  const opciones = opcionesTurno(persona, fecha);
  const nombres = { descanso: 'Descanso', T1: 'T1 · 6–14', T2: 'T2 · 14–22', T3: 'T3 · 22–6', libre: 'Entrada y salida libre' };
  const bg = document.createElement('div');
  bg.className = 'modalbg';
  bg.innerHTML = `<div class="modal card grid">
    <div class="row spread"><h2>${esc(persona.nombre)}</h2><button id="cerrarModal">Cerrar</button></div>
    <div class="muted">${fmtFecha(fecha)} · ${persona.resumen.horas}/${persona.resumen.tope} h · ${persona.resumen.turnosT}/5 turnos T</div>
    ${persona.jornada === 'parcial' ? `<div>${persona.restricciones ? resumenRestriccionDia(persona, fecha) : '<span class="badge warn">restricciones sin registrar</span>'}</div>` : ''}
    <div class="grid">${opciones.map((o) => `<button data-opcion="${o}" class="${actual && actual.tipo === o ? 'active' : ''}">${nombres[o]}</button>`).join('')}</div>
    <form id="formLibre" class="grid" ${opciones.includes('libre') ? '' : 'hidden'}>
      <div class="grid grid2">
        <label>Entrada<input name="inicio" type="time" value="${actual && actual.tipo === 'libre' ? actual.inicio : '09:00'}"></label>
        <label>Salida<input name="fin" type="time" value="${actual && actual.tipo === 'libre' ? actual.fin : '15:00'}"></label>
      </div>
      <button class="primary">Guardar horario libre</button>
    </form>
  </div>`;
  document.body.appendChild(bg);
  const cerrar = () => bg.remove();
  bg.querySelector('#cerrarModal').onclick = cerrar;
  bg.onclick = (e) => { if (e.target === bg) cerrar(); };
  bg.querySelectorAll('[data-opcion]').forEach((b) => {
    b.onclick = async () => {
      if (b.dataset.opcion === 'libre') {
        bg.querySelector('#formLibre').hidden = false;
        return;
      }
      await guardarTurno(empleado, fecha, { tipo: b.dataset.opcion });
      cerrar();
    };
  });
  bg.querySelector('#formLibre').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    await guardarTurno(empleado, fecha, { tipo: 'libre', inicio: f.inicio, fin: f.fin });
    cerrar();
  };
}

function resumenRestriccionDia(persona, fecha) {
  if (persona.restricciones.desde && fecha < persona.restricciones.desde) {
    return '<span class="badge">Restricciones desde el ' + fmtFecha(persona.restricciones.desde) + '</span>';
  }
  const dia = (persona.restricciones.dias || {})[DIAS[(fechaLocal(fecha).getDay() + 6) % 7]];
  if (!dia) return '';
  if ((dia.turnos || []).includes('ninguno')) return '<span class="badge bad">Ese día: Ninguno</span>';
  if (dia.modo === 'ciertas') return `<span class="badge warn">Solo ${esc(dia.desde)}–${esc(dia.hasta)}</span>`;
  if (dia.modo === 'todo' || (dia.turnos || []).includes('todos')) return '<span class="badge ok">Todo el día</span>';
  return `<span class="badge warn">Solo ${(dia.turnos || []).join(', ')}</span>`;
}

function snapshotTurnos() {
  return Object.fromEntries(semanaData.personas.map((p) => [p.empleado, { ...p.turnos }]));
}

async function guardarTurno(empleado, fecha, turno, sinRepintar) {
  try {
    pilaDeshacer.push(snapshotTurnos());
    await api('/api/week/shift', { method: 'POST', body: { semana, fecha, empleado, turno } });
    const persona = semanaData.personas.find((p) => p.empleado === empleado);
    if (turno.tipo === 'descanso') delete persona.turnos[fecha];
    else persona.turnos[fecha] = turno;
    if (!sinRepintar) pintar();
    return true;
  } catch (e) {
    pilaDeshacer.pop();
    toast(e.message);
    return false;
  }
}

async function aplicarTurnos(turnos) {
  pilaDeshacer.push(snapshotTurnos());
  try {
    await api('/api/week/aplicar', { method: 'POST', body: { semana, turnos } });
    propuestas = [];
    toast('Aplicado como borrador');
    pintar();
  } catch (e) {
    pilaDeshacer.pop();
    toast(e.message);
  }
}

function siguienteTurno(persona, fecha) {
  const actual = persona.turnos[fecha];
  const orden = ['T1', 'T2', 'T3', 'descanso'];
  const permitidas = opcionesTurno(persona, fecha);
  let i = actual ? orden.indexOf(actual.tipo) : -1;
  for (let n = 0; n < 4; n++) {
    i = (i + 1) % 4;
    if (permitidas.includes(orden[i])) return { tipo: orden[i] };
  }
  return { tipo: 'descanso' };
}

function textoHorario() {
  const dias = DIAS.map((_, i) => sumarDias(semana, i));
  const lineas = [`Horario del ${fmtFecha(semana)} al ${fmtFecha(sumarDias(semana, 6))}`];
  for (const p of semanaData.personas) {
    lineas.push('', p.nombre + ` (${p.resumen.horas}/${p.resumen.tope} h${p.jornada === 'parcial' ? ' mín.' : ''})`);
    dias.forEach((f, i) => lineas.push(`${DIAS_TXT[DIAS[i]]} ${fmtFecha(f)}: ${textoTurno(p.turnos[f])}`));
  }
  return lineas.join('\n');
}

function descargarImagen() {
  const dias = DIAS.map((_, i) => sumarDias(semana, i));
  const canvas = document.createElement('canvas');
  canvas.width = 1500;
  canvas.height = 170 + semanaData.personas.length * 76;
  const c = canvas.getContext('2d');
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = '#17211c';
  c.font = 'bold 34px system-ui';
  c.fillText(`Horario del ${fmtFecha(semana)} al ${fmtFecha(sumarDias(semana, 6))}`, 36, 52);
  const x0 = 36;
  const anchoNombre = 270;
  const anchoDia = (canvas.width - x0 * 2 - anchoNombre) / 7;
  c.font = 'bold 20px system-ui';
  dias.forEach((f, i) => c.fillText(DIAS_TXT[DIAS[i]].slice(0, 3) + ' ' + f.slice(8), x0 + anchoNombre + i * anchoDia + 8, 104));
  semanaData.personas.forEach((p, fila) => {
    const y = 140 + fila * 76;
    c.strokeStyle = '#dbe3de';
    c.strokeRect(x0, y, canvas.width - x0 * 2, 68);
    c.fillStyle = '#17211c';
    c.font = 'bold 21px system-ui';
    c.fillText(p.nombre.slice(0, 22), x0 + 10, y + 30);
    c.font = '17px system-ui';
    c.fillText(`${p.resumen.horas}/${p.resumen.tope} h${p.jornada === 'parcial' ? ' mín.' : ''}`, x0 + 10, y + 55);
    dias.forEach((f, i) => {
      const x = x0 + anchoNombre + i * anchoDia;
      c.strokeRect(x, y, anchoDia, 68);
      c.font = 'bold 19px system-ui';
      c.fillText(textoTurno(p.turnos[f]), x + 8, y + 40);
    });
  });
  const a = document.createElement('a');
  a.download = 'horario-' + semana + '.png';
  a.href = canvas.toDataURL('image/png');
  a.click();
}

function resumenRestricciones(u) {
  if (u.jornada !== 'parcial') return '';
  if (!u.restricciones) return '<span class="badge warn">sin registrar</span>';
  const vigencia = u.restricciones.desde ? `<div class="muted">Vigentes desde el ${fmtFecha(u.restricciones.desde)}</div>` : '';
  return vigencia + DIAS.map((d) => {
    const dia = (u.restricciones.dias || {})[d];
    if (!dia) return '';
    let txt = (dia.turnos || []).join('/');
    if (dia.modo === 'ciertas') txt = dia.desde + '–' + dia.hasta;
    else if (dia.modo === 'todo') txt = 'todo el día';
    return `<div class="muted">${DIAS_TXT[d]}: ${esc(txt)}</div>`;
  }).join('');
}

function vistaEquipo() {
  return `<section class="grid">
    <form id="formUsuario" class="card grid">
      <h2>Nueva cuenta</h2>
      <div class="grid grid2">
        <label>Nombre<input name="nombre" required></label>
        <label>Número de empleado<input name="empleado" required></label>
        <label>Rol<select name="rol"><option value="empleado">Empleado</option><option value="gerencia">Gerencia</option></select></label>
        <label>Jornada<select name="jornada"><option value="completo">Completo · 46 h</option><option value="parcial">Parcial · mín. 24 h</option></select></label>
      </div>
      <button class="primary">Crear cuenta</button>
      <div id="temporal"></div>
    </form>
    <div class="grid grid2">${usuarios.map((u) => `<article class="card grid">
      <div class="row spread"><strong>${esc(u.nombre)}</strong><span class="badge">${u.rol === 'gerencia' ? 'Gerencia' : u.jornada === 'parcial' ? 'Parcial · mín. 24 h' : 'Completo 46 h'}</span></div>
      <div class="muted">Empleado ${esc(u.empleado)}${u.activo ? '' : ' · desactivada'}</div>
      ${resumenRestricciones(u)}
      <div class="row">
        <button data-reset="${u.id}">Nueva contraseña temporal</button>
        <button data-activo="${u.id}|${u.activo ? '0' : '1'}">${u.activo ? 'Desactivar' : 'Activar'}</button>
      </div>
      <div id="temp-${u.id}"></div>
    </article>`).join('')}</div>
  </section>`;
}

function vistaEventos() {
  return `<section class="grid">
    <form id="formEvento" class="card grid">
      <h2>Nueva fecha importante</h2>
      <div class="grid grid2">
        <label>Fecha<input name="fecha" type="date" required></label>
        <label>Título<input name="titulo" required></label>
      </div>
      <label>Nota<input name="nota"></label>
      <button class="primary">Guardar</button>
    </form>
    <div class="grid grid2">${eventos.map((e) => `<article class="card grid"><strong>${esc(e.titulo)}</strong><div>${fmtFecha(e.fecha)}</div>${e.nota ? `<div class="muted">${esc(e.nota)}</div>` : ''}<button class="danger" data-borrar-evento="${e.id}">Borrar</button></article>`).join('') || '<div class="card muted">Sin fechas anotadas.</div>'}</div>
  </section>`;
}

async function vistaInicio() {
  semanaData = await api('/api/week?semana=' + semana);
  const yo = semanaData.personas[0];
  const hoy = iso(new Date());
  const proximo = yo && semanaData.publicado
    ? DIAS.map((_, i) => sumarDias(semana, i)).filter((f) => f >= hoy && yo.turnos[f]).map((f) => ({ f, t: yo.turnos[f] }))[0]
    : null;
  const mias = peticiones.filter((p) => p.empleado === usuario.empleado && p.hasta >= hoy);
  return `<section class="grid">
    <div class="card grid"><h2>Hola, ${esc(usuario.nombre)}</h2>
      ${proximo ? `<p>Próximo turno: <strong>${fmtFecha(proximo.f)} · ${esc(textoTurno(proximo.t))}</strong></p>` : '<p class="muted">Sin próximo turno publicado esta semana.</p>'}
      <div class="row"><button data-ir="mi-horario" class="primary">Ver mi horario</button><button data-ir="peticiones">Pedir un día</button>
      ${usuario.jornada === 'parcial' ? '<button data-ir="restricciones">Mis restricciones</button>' : ''}</div>
    </div>
    <h2>Mis peticiones</h2>
    ${mias.length ? `<div class="grid grid2">${mias.map((p) => tarjetaPeticion(p, true)).join('')}</div>` : '<div class="card muted">No tienes peticiones próximas.</div>'}
  </section>`;
}

function vistaPeticiones() {
  const hoy = iso(new Date());
  const mias = peticiones.filter((p) => p.empleado === usuario.empleado);
  const otros = peticiones.filter((p) => p.empleado !== usuario.empleado && p.hasta >= hoy);
  return `<section class="grid">
    <form id="formPeticion" class="card grid">
      <h2>Pedir día libre o vacaciones</h2>
      <div class="grid grid2">
        <label>Tipo<select name="tipo"><option value="dia-libre">Día libre</option><option value="vacaciones">Vacaciones</option></select></label>
        <label>Desde<input name="desde" type="date" required></label>
        <label>Hasta<input name="hasta" type="date"></label>
        <label>Nota<input name="nota"></label>
      </div>
      <div id="duplicados" class="muted"></div>
      <button class="primary">Enviar petición</button>
    </form>
    <h2>Mis peticiones</h2>
    ${mias.length ? `<div class="grid grid2">${mias.map((p) => tarjetaPeticion(p, true)).join('')}</div>` : '<div class="card muted">Todavía no pides días.</div>'}
    <h2>Ya pidieron estos días</h2>
    ${otros.length ? `<div class="grid grid2">${otros.map((p) => tarjetaPeticion(p, false)).join('')}</div>` : '<div class="card muted">Nadie más ha pedido días próximos.</div>'}
  </section>`;
}

async function vistaRestricciones() {
  const data = await api('/api/restrictions/me');
  const r = data.restricciones || {};
  const fila = (dia) => {
    const d = r[dia] || { turnos: ['todos'], modo: 'solo-turnos', desde: '09:00', hasta: '15:00' };
    const check = (v, txt) => `<label><input type="checkbox" name="${dia}-turno" value="${v}" ${(d.turnos || []).includes(v) ? 'checked' : ''}> ${txt}</label>`;
    return `<article class="card grid">
      <h3>${DIAS_TXT[dia]}</h3>
      <div>
        <div class="muted">¿Qué turnos puedes laborar?</div>
        <div class="checks">${check('ninguno', 'Ninguno')}${check('todos', 'Todos')}${check('T1', 'T1')}${check('T2', 'T2')}${check('T3', 'T3')}</div>
      </div>
      <div>
        <div class="muted">¿Tienes restricciones por día u hora?</div>
        <div class="checks">
          <label><input type="radio" name="${dia}-modo" value="todo" ${d.modo === 'todo' ? 'checked' : ''}> Todo el día</label>
          <label><input type="radio" name="${dia}-modo" value="solo-turnos" ${d.modo === 'solo-turnos' || !d.modo ? 'checked' : ''}> Solo esos turnos</label>
          <label><input type="radio" name="${dia}-modo" value="ciertas" ${d.modo === 'ciertas' ? 'checked' : ''}> Solo ciertas horas</label>
        </div>
      </div>
      <div class="grid grid2" data-horas="${dia}" ${d.modo === 'ciertas' ? '' : 'hidden'}>
        <label>Desde<input type="time" name="${dia}-desde" value="${esc(d.desde || '09:00')}"></label>
        <label>Hasta<input type="time" name="${dia}-hasta" value="${esc(d.hasta || '15:00')}"></label>
      </div>
    </article>`;
  };
  return `<form id="formRestricciones" class="grid">
    <div class="card grid"><h2>Mis restricciones</h2>
      <p class="muted">Marca por día qué turnos puedes laborar. Gerencia solo podrá ponerte dentro de esto desde la fecha que elijas, hasta que las quites.</p>
      <label>Entran en vigor el<input type="date" name="desde" value="${esc(data.desde || iso(new Date()))}" required></label>
      ${data.restricciones ? `<div class="row"><span class="badge ${data.desde && data.desde > iso(new Date()) ? 'warn' : 'ok'}">${data.desde && data.desde > iso(new Date()) ? 'Empiezan el ' + fmtFecha(data.desde) : 'Vigentes'}</span>
      <button type="button" class="danger" id="quitarRestricciones">Quitar mis restricciones</button></div>` : ''}
    </div>
    ${DIAS.map(fila).join('')}
    <button class="primary">Guardar restricciones</button>
  </form>`;
}

function enlazar() {
  document.querySelectorAll('[data-ir]').forEach((b) => { b.onclick = () => { vista = b.dataset.ir; pintar(); }; });
  document.querySelectorAll('[data-aprobar]').forEach((b) => {
    b.onclick = async () => { await api(`/api/requests/${b.dataset.aprobar}/decide`, { method: 'POST', body: { decision: 'aprobar' } }); await cargarBase(); pintar(); };
  });
  document.querySelectorAll('[data-rechazar]').forEach((b) => {
    b.onclick = async () => { await api(`/api/requests/${b.dataset.rechazar}/decide`, { method: 'POST', body: { decision: 'rechazar' } }); await cargarBase(); toast('Petición rechazada y borrada'); pintar(); };
  });
  document.querySelectorAll('[data-cancelar]').forEach((b) => {
    b.onclick = async () => { await api(`/api/requests/${b.dataset.cancelar}`, { method: 'DELETE' }); await cargarBase(); pintar(); };
  });
  const anterior = document.getElementById('semanaAnterior');
  if (anterior) anterior.onclick = () => { semana = sumarDias(semana, -7); pintar(); };
  const siguiente = document.getElementById('semanaSiguiente');
  if (siguiente) siguiente.onclick = () => { semana = sumarDias(semana, 7); pintar(); };
  const publicar = document.getElementById('publicar');
  if (publicar) publicar.onclick = async () => {
    await api('/api/week/publish', { method: 'POST', body: { semana, publicado: !semanaData.publicado } });
    pintar();
  };
  const copiar = document.getElementById('copiarSemana');
  if (copiar) copiar.onclick = async () => {
    try {
      const data = await api('/api/week/copy', { method: 'POST', body: { desde: sumarDias(semana, -7), hasta: semana } });
      toast(data.omitidos.length ? `Copiados ${data.copiados}; omitidos ${data.omitidos.length} por restricciones` : 'Semana copiada');
      pintar();
    } catch (e) { toast(e.message); }
  };
  const imagen = document.getElementById('descargarImagen');
  if (imagen) imagen.onclick = descargarImagen;
  const texto = document.getElementById('copiarTexto');
  if (texto) texto.onclick = async () => { await navigator.clipboard.writeText(textoHorario()); toast('Horario copiado'); };
  document.querySelectorAll('[data-pincel]').forEach((b) => {
    b.onclick = () => { pincel = b.dataset.pincel; pintar(); };
  });
  document.querySelectorAll('[data-turno]').forEach((b) => {
    const [empleado, fecha] = b.dataset.turno.split('|');
    const pintarCelda = async () => {
      const persona = semanaData.personas.find((p) => p.empleado === empleado);
      const turno = pincel === 'rotar' ? siguienteTurno(persona, fecha) : { tipo: pincel };
      if (!opcionesTurno(persona, fecha).includes(turno.tipo)) return toast('Fuera de sus restricciones');
      if (await guardarTurno(empleado, fecha, turno, true)) {
        b.textContent = textoTurno(turno.tipo === 'descanso' ? null : turno);
      }
    };
    b.onpointerdown = (e) => { e.preventDefault(); pintando = true; pintarCelda(); };
    b.onpointerenter = () => { if (pintando && pincel !== 'rotar') pintarCelda(); };
  });
  document.onpointerup = () => { if (pintando) { pintando = false; if (vista === 'horario') pintar(); } };
  document.querySelectorAll('[data-libre]').forEach((b) => {
    b.onclick = () => {
      const [empleado, fecha] = b.dataset.libre.split('|');
      abrirTurno(empleado, fecha);
    };
  });
  const proponer = document.getElementById('proponer');
  if (proponer) proponer.onclick = async () => {
    try {
      const data = await api('/api/week/propuestas', { method: 'POST', body: { semana } });
      propuestas = data.propuestas;
      pintar();
    } catch (e) { toast(e.message); }
  };
  document.querySelectorAll('[data-usar-propuesta]').forEach((b) => {
    b.onclick = () => aplicarTurnos(propuestas[Number(b.dataset.usarPropuesta)].turnos);
  });
  const deshacer = document.getElementById('deshacer');
  if (deshacer) deshacer.onclick = async () => {
    const anterior = pilaDeshacer.pop();
    if (!anterior) return;
    try {
      await api('/api/week/aplicar', { method: 'POST', body: { semana, turnos: anterior } });
      pintar();
    } catch (e) { toast(e.message); }
  };
  const formReglas = document.getElementById('formReglas');
  if (formReglas) formReglas.onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try {
      reglas = (await api('/api/week/reglas', { method: 'PUT', body: f })).reglas;
      toast('Reglas guardadas');
      pintar();
    } catch (err) { toast(err.message); }
  };
  document.querySelectorAll('[data-copiar-fila]').forEach((b) => {
    b.onclick = async () => {
      const empleado = b.dataset.copiarFila;
      if (!copia || copia.tipo !== 'fila') {
        const persona = semanaData.personas.find((p) => p.empleado === empleado);
        copia = { tipo: 'fila', turnos: { ...persona.turnos } };
        toast('Fila copiada, toca Pegar fila aquí en otra persona');
        return pintar();
      }
      const turnos = snapshotTurnos();
      turnos[empleado] = { ...copia.turnos };
      copia = null;
      aplicarTurnos(turnos);
    };
  });
  document.querySelectorAll('[data-copiar-dia]').forEach((b) => {
    b.onclick = async () => {
      const fecha = b.dataset.copiarDia;
      if (!copia || copia.tipo !== 'dia') {
        copia = {
          tipo: 'dia',
          turnos: Object.fromEntries(semanaData.personas.map((p) => [p.empleado, p.turnos[fecha] || null]))
        };
        toast('Día copiado, toca Pegar día aquí en otro día');
        return pintar();
      }
      const turnos = snapshotTurnos();
      for (const p of semanaData.personas) {
        if (copia.turnos[p.empleado]) turnos[p.empleado][fecha] = copia.turnos[p.empleado];
        else delete turnos[p.empleado][fecha];
      }
      copia = null;
      aplicarTurnos(turnos);
    };
  });
  const formUsuario = document.getElementById('formUsuario');
  if (formUsuario) formUsuario.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const data = await api('/api/users', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      await cargarBase();
      await pintar();
      const el = document.getElementById('temporal');
      if (el) el.innerHTML = `<p>Contraseña temporal de ${esc(data.usuario.nombre)}:</p><div class="temp">${esc(data.passwordTemporal)}</div>`;
      toast('Cuenta creada');
    } catch (err) { toast(err.message); }
  };
  document.querySelectorAll('[data-reset]').forEach((b) => {
    b.onclick = async () => {
      const data = await api(`/api/users/${b.dataset.reset}/reset-password`, { method: 'POST', body: {} });
      document.getElementById('temp-' + b.dataset.reset).innerHTML = `<div class="temp">${esc(data.passwordTemporal)}</div>`;
    };
  });
  document.querySelectorAll('[data-activo]').forEach((b) => {
    b.onclick = async () => {
      const [id, activo] = b.dataset.activo.split('|');
      await api('/api/users/' + id, { method: 'PATCH', body: { activo: activo === '1' } });
      await cargarBase();
      pintar();
    };
  });
  const formEvento = document.getElementById('formEvento');
  if (formEvento) formEvento.onsubmit = async (e) => {
    e.preventDefault();
    await api('/api/events', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
    await cargarBase();
    pintar();
  };
  document.querySelectorAll('[data-borrar-evento]').forEach((b) => {
    b.onclick = async () => { await api('/api/events/' + b.dataset.borrarEvento, { method: 'DELETE' }); await cargarBase(); pintar(); };
  });
  const formPeticion = document.getElementById('formPeticion');
  if (formPeticion) {
    const revisar = () => {
      const f = Object.fromEntries(new FormData(formPeticion));
      const hasta = f.hasta || f.desde;
      const dup = peticiones.filter((p) => p.empleado !== usuario.empleado && f.desde && p.desde <= hasta && p.hasta >= f.desde);
      document.getElementById('duplicados').textContent = dup.length
        ? 'Ojo: ya pidieron esas fechas: ' + dup.map((p) => p.nombre).join(', ')
        : '';
    };
    formPeticion.onchange = revisar;
    formPeticion.onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      if (!f.hasta) f.hasta = f.desde;
      try {
        await api('/api/requests', { method: 'POST', body: f });
        await cargarBase();
        toast('Petición enviada');
        pintar();
      } catch (err) { toast(err.message); }
    };
  }
  const quitar = document.getElementById('quitarRestricciones');
  if (quitar) quitar.onclick = async () => {
    await api('/api/restrictions/me', { method: 'DELETE' });
    toast('Restricciones quitadas');
    pintar();
  };
  const formRestricciones = document.getElementById('formRestricciones');
  if (formRestricciones) {
    formRestricciones.onchange = () => {
      for (const dia of DIAS) {
        const modo = formRestricciones.querySelector(`input[name="${dia}-modo"]:checked`);
        formRestricciones.querySelector(`[data-horas="${dia}"]`).hidden = !modo || modo.value !== 'ciertas';
      }
    };
    formRestricciones.onsubmit = async (e) => {
      e.preventDefault();
      const dias = {};
      for (const dia of DIAS) {
        const turnos = [...formRestricciones.querySelectorAll(`input[name="${dia}-turno"]:checked`)].map((x) => x.value);
        const modo = formRestricciones.querySelector(`input[name="${dia}-modo"]:checked`).value;
        dias[dia] = {
          turnos: turnos.length ? turnos : ['ninguno'],
          modo,
          desde: formRestricciones.querySelector(`input[name="${dia}-desde"]`).value,
          hasta: formRestricciones.querySelector(`input[name="${dia}-hasta"]`).value
        };
      }
      try {
        const desde = formRestricciones.querySelector('input[name="desde"]').value;
        await api('/api/restrictions/me', { method: 'PUT', body: { dias, desde } });
        toast('Restricciones guardadas');
        pintar();
      } catch (err) { toast(err.message); }
    };
  }
}

iniciar();
