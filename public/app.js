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
let diaSel = (new Date().getDay() + 6) % 7;
let modoHorario = window.innerWidth <= 820 ? 'dia' : 'semana';
let scrollGuardado = null;
let pintarCeldaPorClave = {};
let metasParciales = {};
let metasSemanaCargada = '';
let propuestasScrollGuardado = null;
let contextoPropuestas = {};
let contextoSemana = {};
let desvFecha = iso(new Date());
let desvMes = desvFecha.slice(0, 7);
let desvTipo = 'faltante';
let modo = localStorage.getItem('ht_modo') || 'empleado';
let tiendaDev = localStorage.getItem('ht_tienda_dev') || '';
let tiendasDev = [];

function enModoDev() { return !!(usuario && usuario.dev && modo === 'dev'); }
function esAdminFront() { return !!(usuario && (usuario.rol === 'gerencia' || enModoDev())); }
function tiendaActivaFront() { return enModoDev() && tiendaDev ? tiendaDev : (usuario ? usuario.tienda : ''); }
function ajustarModo() {
  if (!usuario || !usuario.dev) modo = 'empleado';
  if (usuario && !tiendaDev) tiendaDev = usuario.tienda;
  localStorage.setItem('ht_modo', modo);
  if (tiendaDev) localStorage.setItem('ht_tienda_dev', tiendaDev);
}
function vistaInicial() { return esAdminFront() ? 'dashboard' : 'inicio'; }
async function refrescarUsuario() {
  usuario = (await api('/api/me')).usuario;
  ajustarModo();
  reglas = null;
  propuestas = [];
  metasSemanaCargada = '';
}
async function cambiarModo(nuevo) {
  modo = nuevo === 'dev' ? 'dev' : 'empleado';
  ajustarModo();
  try {
    await refrescarUsuario();
    vista = vistaInicial();
    await cargarBase();
    pintar();
  } catch (e) { toast(e.message); }
}

function enOperacionFront(persona) {
  if (!persona) return false;
  if (persona.rol === 'gerencia') return false;
  if (persona.enOperacion === true) return true;
  if (persona.enOperacion === false) return false;
  const primero = String(persona.nombre || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim().split(/\s+/)[0];
  return primero !== 'rosalba';
}
function soloOperacion(data) {
  if (!data) return data;
  data.personas = (data.personas || []).filter(enOperacionFront);
  data.peticiones = (data.peticiones || []).filter((x) => enOperacionFront(x));
  return data;
}
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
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
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(usuario && usuario.dev ? { 'X-Modo': modo, ...(modo === 'dev' && tiendaDev ? { 'X-Tienda': tiendaDev } : {}) } : {}) },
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
    ajustarModo();
    if (usuario.debeCambiarPassword) return pantallaCambio();
    if (enModoDev()) await refrescarUsuario();
    vista = vistaInicial();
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
    <div><h1>${setup ? 'Nueva tienda' : 'Horarios'}</h1></div>
    <form id="formLogin" class="grid">
      ${setup ? '<label>Código de setup<input name="setupCode" required autocomplete="off"></label>' : ''}
      <label>Número de tienda<input name="tienda" required inputmode="numeric"></label>
      <label>Número de empleado<input name="empleado" required inputmode="numeric" autocomplete="username"></label>
      ${setup ? '<label>Nombre<input name="nombre" required></label><label>Caja<select name="cajaActivada"><option value="si">Activada</option><option value="no">Sin Caja</option></select></label>' : '<label>Contraseña<input name="password" type="password" required autocomplete="current-password"></label>'}
      <button class="primary">${setup ? 'Crear gerencia' : 'Entrar'}</button>
    </form>
    <button id="cambiarModo">${setup ? 'Ya tengo cuenta' : 'Nueva tienda'}</button>
    <div id="resultado"></div>
  </section>`);
  document.getElementById('cambiarModo').onclick = () => pantallaLogin(setup ? '' : 'setup');
  document.getElementById('formLogin').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try {
      if (setup) {
        const data = await api('/api/setup', { method: 'POST', body: { ...f, cajaActivada: f.cajaActivada !== 'no' } });
        document.getElementById('resultado').innerHTML = `<div class="grid"><p>Contraseña temporal:</p><div class="temp">${esc(data.passwordTemporal)}</div><button class="primary" onclick="location.reload()">Ya la guardé, entrar</button></div>`;
      } else {
        const data = await api('/api/login', { method: 'POST', body: f });
        token = data.token;
        usuario = data.usuario;
        ajustarModo();
        localStorage.setItem('ht_token', token);
        if (usuario.debeCambiarPassword) return pantallaCambio();
        vista = vistaInicial();
        await cargarBase();
        pintar();
      }
    } catch (err) { toast(err.message); }
  };
}

function pantallaCambio() {
  app(`<section class="login card grid">
    <div><h1>Cambia tu contraseña</h1></div>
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
      ajustarModo();
      vista = vistaInicial();
      await cargarBase();
      pintar();
    } catch (err) { toast(err.message); }
  };
}

async function cargarBase() {
  const [p, e] = await Promise.all([api('/api/requests'), api('/api/events')]);
  peticiones = p.peticiones.filter((x) => x.empleado === usuario.empleado || enOperacionFront(x));
  eventos = e.eventos;
  usuarios = esAdminFront() ? (await api('/api/users')).usuarios : [];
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
  const pendientes = peticiones.filter((p) => p.estado === 'pendiente' && p.hasta >= iso(new Date())).length;
  const conCaja = usuario.cajaActivada !== false;
  const items = (esAdminFront()
    ? [['dashboard', 'Inicio'], ['horario', 'Horario'], ['peticiones', 'Peticiones'], ['desviaciones', 'Caja'], ['equipo', 'Equipo'], enModoDev() ? ['dev', 'Dev'] : ['mas', 'Más']]
    : [['inicio', 'Inicio'], ['mi-horario', 'Horario'], ['peticiones', 'Pedir día'], ['desviaciones', 'Caja'], ...(usuario.jornada === 'parcial' ? [['restricciones', 'Restricciones']] : [['mas', 'Más']])])
    .filter(([id]) => conCaja || id !== 'desviaciones');
  const boton = ([id, txt]) => `<button data-vista="${id}" class="${vista === id || (id === 'mi-horario' && vista === 'horario-completo') ? 'active' : ''}">${txt}${id === 'peticiones' && esAdminFront() && pendientes ? `<span class="nav-badge">${pendientes}</span>` : ''}</button>`;
  const interruptor = usuario.dev ? `<div class="segmentado modo-cuenta" role="tablist">
      <button data-modo-cuenta="empleado" class="${modo !== 'dev' ? 'active' : ''}">Empleado</button>
      <button data-modo-cuenta="dev" class="${modo === 'dev' ? 'active' : ''}">Dev</button>
    </div>` : '';
  return `<header class="top"><div class="wrap fila-top">
    <div><h1>Horarios</h1><div class="muted">${esc(usuario.nombre)} · Tienda ${esc(tiendaActivaFront())}${enModoDev() ? ' · Dev' : ''}</div>${interruptor}</div>
    <nav class="nav-top">${items.map(boton).join('')}<button id="salir">Salir</button></nav>
  </div></header>
  <nav class="nav-bottom">${items.map(boton).join('')}</nav>`;
}

async function pintar() {
  if (vista === 'desviaciones' && usuario.cajaActivada === false) vista = vistaInicial();
  if (vista === 'dev' && !enModoDev()) vista = vistaInicial();
  let contenido = '';
  if (vista === 'dashboard') contenido = vistaDashboard();
  else if (vista === 'horario' || vista === 'mi-horario') contenido = await vistaHorario();
  else if (vista === 'horario-completo') contenido = await vistaHorarioCompleto();
  else if (vista === 'equipo') contenido = vistaEquipo();
  else if (vista === 'eventos') contenido = vistaEventos();
  else if (vista === 'inicio') contenido = await vistaInicio();
  else if (vista === 'peticiones') contenido = vistaPeticiones();
  else if (vista === 'restricciones') contenido = await vistaRestricciones();
  else if (vista === 'desviaciones') contenido = await vistaDesviaciones();
  else if (vista === 'dev') contenido = await vistaDev();
  else if (vista === 'mas') contenido = vistaMas();
  app(nav() + `<div class="wrap grid">${contenido}</div>`);
  if (scrollGuardado !== null) { window.scrollTo(0, scrollGuardado); scrollGuardado = null; }
  if (propuestasScrollGuardado !== null) {
    const tira = document.querySelector('.propuestas-scroll');
    if (tira) tira.scrollLeft = propuestasScrollGuardado;
    propuestasScrollGuardado = null;
  }
  document.getElementById('salir').onclick = () => {
    token = '';
    usuario = null;
    modo = 'empleado';
    localStorage.setItem('ht_modo', modo);
    localStorage.removeItem('ht_token');
    pantallaLogin();
  };
  document.querySelectorAll('[data-vista]').forEach((b) => { b.onclick = () => { vista = b.dataset.vista; pintar(); }; });
  enlazar();
}

function repintarMismoLugar() {
  scrollGuardado = window.scrollY;
  const tira = document.querySelector('.propuestas-scroll');
  propuestasScrollGuardado = tira ? tira.scrollLeft : null;
  pintar();
}

function dinero(v) {
  return '$' + Number(v || 0).toFixed(2);
}

async function vistaDesviaciones() {
  if (usuario.cajaActivada === false) return '';
  let data;
  try {
    data = await api(`/api/desviaciones?mes=${desvMes}&fecha=${desvFecha}`);
  } catch (e) {
    return `<section class="card grid"><h2>Desviaciones</h2><p class="alert">${esc(e.message)}</p></section>`;
  }
  const veTodo = esAdminFront() || data.esEncargado;
  const enTurno = data.personasEnTurno || [];
  const receptores = data.receptoresEnTurno || [];
  const encargadoTxt = data.encargado
    ? `Encargado de ${desvMes}: <strong>${esc(data.encargado.nombre)}</strong>${data.esEncargado ? ' · eres tú' : ''}`
    : `Sin encargado en ${desvMes}`;
  const resumen = (data.resumen || []).map((r) => `<article class="card desv-resumen" style="border-left: 8px solid ${esc(r.color || '#b9c6bf')}">
    <div class="row spread"><strong>${esc(r.nombre)}</strong><span class="badge ${r.deudaActiva > 0 ? 'bad' : 'ok'}">${r.deudaActiva > 0 ? 'Debe ' + dinero(r.deudaActiva) : 'Caja en orden'}</span></div>
    <div class="resumen-chips">
      <span class="chip chip-mal">Faltantes ${dinero(r.faltantes)}</span>
      <span class="chip chip-ok">Sobrantes ${dinero(r.sobrantes)}</span>
      <span class="chip">Abonos ${dinero(r.abonos)}</span>
      <span class="chip">Extra ${dinero(r.extra)}</span>
      <span class="chip">Incidencias ±$19: ${r.incidencias}</span>
    </div>
  </article>`).join('');
  const movimientos = (data.movimientos || []).map((m) => {
    const autoExtra = m.tipo === 'extra' && String(m.empleado) === String(m.receptorEmpleado);
    const signo = m.tipo === 'faltante' || (m.tipo === 'extra' && !autoExtra && String(m.receptorEmpleado) === String(usuario.empleado)) ? '-' : autoExtra ? '' : '+';
    const detalle = m.tipo === 'extra'
      ? (autoExtra ? `${esc(m.nombre)} se dejó a sí mismo` : `${esc(m.nombre)} dejó a ${esc(m.receptorNombre)}`)
      : esc(m.nombre);
    const pendiente = m.estado === 'PENDIENTE_APROBACION';
    return `<article class="card grid desv-mov">
      <div class="row spread"><strong>${esc(m.tipo.toUpperCase())}</strong><strong class="${signo === '-' ? 'alert' : 'oktext'}">${signo}${dinero(m.monto)}</strong></div>
      <div>${detalle} · ${fmtFecha(m.fecha)}${m.noZeta ? ' · Zeta ' + esc(m.noZeta) : ''}</div>
      <div class="muted">Registró ${esc(m.registradoPorNombre || m.nombre)}${pendiente ? ' · abono por aprobar' : ''}${m.estado === 'NO REAL' ? ' · rechazado' : ''}</div>
      <div class="row">
        ${esAdminFront() && pendiente ? `<button class="primary" data-desv-estado="${m.id}|APROBADO">Aprobar abono</button><button class="danger" data-desv-estado="${m.id}|NO REAL">Rechazar</button>` : ''}
        <button data-desv-editar="${m.id}|${m.monto}|${esc(m.noZeta)}">Editar</button>
        <button class="danger" data-desv-borrar="${m.id}">Borrar</button>
      </div>
    </article>`;
  }).join('');
  return `<section class="grid">
    <div class="card grid">
      <div class="row spread"><h2>Desviaciones</h2><span class="badge">${veTodo ? 'Conciliación' : 'Lo mío'}</span></div>
      <div>${encargadoTxt}</div>
      <div class="grid2">
        <label>Mes<input type="month" id="desvMes" value="${desvMes}"></label>
        <label>Fecha del corte<input type="date" id="desvFecha" value="${desvFecha}"></label>
      </div>
      ${esAdminFront() ? `<form id="formEncargado" class="grid">
        <label>Encargado de conciliación del mes
          <select name="empleado">
            <option value="">Sin encargado</option>
            ${(data.equipo || []).map((u) => `<option value="${esc(u.empleado)}" ${data.encargado && String(data.encargado.empleado) === String(u.empleado) ? 'selected' : ''}>${esc(u.nombre)}</option>`).join('')}
          </select>
        </label>
        <button class="primary">Guardar encargado</button>
      </form>` : ''}
    </div>
    <div class="grid">${resumen || '<p class="muted">Sin datos</p>'}</div>
    <form id="formDesviacion" class="card grid">
      <h3>Registrar ${veTodo ? 'del día' : 'mi desviación'}</h3>
      <div class="segmentado segmentado-3">
        ${[['faltante', 'Faltante'], ['sobrante', 'Sobrante'], ['abono', 'Abono']].map(([id, txt]) => `<button type="button" data-desv-tipo="${id}" class="${desvTipo === id ? 'active' : ''}">${txt}</button>`).join('')}
      </div>
      ${enTurno.length ? `
      <label>${veTodo ? 'Persona en turno' : 'Yo'}
        <select name="empleado" required>
          ${enTurno.map((p) => `<option value="${esc(p.empleado)}" ${String(p.empleado) === String(usuario.empleado) ? 'selected' : ''}>${esc(p.nombre)} · ${esc(textoTurno(p.turno))}</option>`).join('')}
        </select>
      </label>
      <div class="grid2">
        <label>${desvTipo === 'faltante' ? 'Faltante ($)' : desvTipo === 'sobrante' ? 'Sobrante ($)' : 'Abono ($)'}
          <input name="monto" type="number" step="0.01" min="0.01" inputmode="decimal" placeholder="0.00" required>
        </label>
        ${desvTipo !== 'abono' ? '<label>No. Zeta<input name="noZeta" required placeholder="Ej. Z-1024"></label>' : ''}
      </div>
      ${desvTipo !== 'abono' ? `<div class="grid2">
        <label>${desvTipo === 'faltante' ? 'Cantidad que se deja' : 'Extra que deja'} ($)<input name="extraMonto" type="number" step="0.01" min="0" inputmode="decimal" placeholder="0.00"></label>
        <label>Se lo deja a
          <select name="receptorEmpleado">
            <option value="">Nadie</option>
            ${receptores.map((p) => `<option value="${esc(p.empleado)}">${esc(p.nombre)} · ${esc(textoTurno(p.turno))}</option>`).join('')}
          </select>
        </label>
      </div>` : ''}
      <button class="primary grande">Guardar registro</button>`
      : `<p class="muted">${data.horarioPublicado ? 'Nadie en turno' : 'Horario sin publicar'}</p>`}
    </form>
    <div class="grid">
      <h3>Movimientos de ${desvMes}</h3>
      ${movimientos || '<p class="muted">Sin registros</p>'}
    </div>
  </section>`;
}


function vistaMas() {
  return `<section class="grid">
    ${esAdminFront() && usuario.cajaActivada !== false ? `<details class="card grid"><summary>Caja</summary>
      <button id="desactivarCaja" class="danger">Desactivar Caja en esta tienda</button>
      <form id="formCajaOtraTienda" class="grid">
        <label>Otra tienda<input name="tienda" required inputmode="numeric"></label>
        <label>Código de setup<input name="setupCode" required autocomplete="off"></label>
        <label>Caja<select name="cajaActivada"><option value="si">Activada</option><option value="no">Sin Caja</option></select></label>
        <button class="primary">Guardar</button>
      </form></details>` : ''}
    ${esAdminFront() ? vistaEventos() : `<div class="card grid"><h2>${esc(usuario.nombre)}</h2>
      <div class="muted">Tienda ${esc(usuario.tienda)} · Empleado ${esc(usuario.empleado)}</div>
      ${usuario.jornada === 'parcial' ? '<button data-ir="restricciones" class="primary">Mis restricciones</button>' : ''}</div>`}
    ${!usuario.dev ? `<form id="formActivarDev" class="card grid">
      <h2>Dev</h2>
      <label>Código de setup<input name="setupCode" required autocomplete="off"></label>
      <button class="primary">Activar Dev</button>
    </form>` : ''}
    <button id="salirMas" class="danger grande">Salir de mi cuenta</button>
  </section>`;
}

async function vistaDev() {
  try {
    tiendasDev = (await api('/api/dev/tiendas')).tiendas;
  } catch (e) {
    return `<section class="card grid"><h2>Dev</h2><p class="alert">${esc(e.message)}</p></section>`;
  }
  const activa = tiendaActivaFront();
  return `<section class="grid">
    <div class="card grid">
      <div class="row spread"><h2>Dev</h2><span class="badge">Tienda ${esc(activa)}</span></div>
      <div class="fila-deslizable">
        <button data-ir="equipo">Equipo</button>
        <button data-ir="horario">Horario</button>
        ${usuario.cajaActivada !== false ? '<button data-ir="desviaciones">Caja</button>' : ''}
        <button data-ir="eventos">Fechas</button>
      </div>
    </div>
    <div class="grid grid2">${tiendasDev.map((t) => `<article class="card grid">
      <div class="row spread"><strong>Tienda ${esc(t.tienda)}</strong>
      <span class="badge ${String(t.tienda) === String(activa) ? 'ok' : ''}">${String(t.tienda) === String(activa) ? 'Activa' : t.cuentas + ' cuentas'}</span></div>
      <div class="muted">${esc((t.gerencias || []).join(', ') || 'Sin gerencia')} · Caja ${t.cajaActivada ? 'activada' : 'desactivada'}</div>
      <div class="acciones-dobles">
        <button data-tienda-dev="${esc(t.tienda)}" class="${String(t.tienda) === String(activa) ? '' : 'primary'}">${String(t.tienda) === String(activa) ? 'En esta tienda' : 'Entrar'}</button>
        <button data-caja-tienda="${esc(t.tienda)}|${t.cajaActivada ? '0' : '1'}" class="${t.cajaActivada ? 'danger' : 'primary'}">${t.cajaActivada ? 'Desactivar Caja' : 'Activar Caja'}</button>
      </div>
    </article>`).join('') || '<div class="card muted">Sin tiendas</div>'}</div>
    <button id="salirMas" class="danger grande">Salir de mi cuenta</button>
  </section>`;
}

function tarjetaPeticion(p, acciones) {
  const hoy = iso(new Date());
  const pronto = p.desde <= sumarDias(hoy, 7) && p.hasta >= hoy;
  return `<article class="card grid">
    <div class="row spread"><strong>${esc(p.nombre)}</strong><span class="badge ${p.estado === 'aprobada' ? 'ok' : 'warn'}">${p.estado}</span></div>
    <div>${p.tipo === 'vacaciones' ? 'Vacaciones' : 'Día libre'} · ${fmtFecha(p.desde)}${p.hasta !== p.desde ? ' al ' + fmtFecha(p.hasta) : ''} ${pronto ? '<span class="badge bad">esta semana</span>' : ''}</div>
    ${p.nota ? `<div class="muted">${esc(p.nota)}</div>` : ''}
    ${acciones && esAdminFront() ? `<div class="acciones-dobles"><button class="primary grande" data-aprobar="${p.id}">Aprobar</button><button class="danger grande" data-rechazar="${p.id}">Rechazar</button></div>` : ''}
    ${acciones && !enModoDev() && usuario.rol !== 'gerencia' && p.empleado === usuario.empleado ? `<div class="row"><button class="danger" data-cancelar="${p.id}">Cancelar petición</button></div>` : ''}
  </article>`;
}

function vistaDashboard() {
  const hoy = iso(new Date());
  const pendientes = peticiones.filter((p) => p.estado === 'pendiente' && p.hasta >= hoy);
  const proximas = peticiones.filter((p) => p.hasta >= hoy && p.desde <= sumarDias(hoy, 7));
  const fechas = [
    ...festivos().map((f) => ({ ...f, tipo: 'Festivo' })),
    ...eventos.filter((e) => e.fecha >= hoy).map((e) => ({ ...e, tipo: 'Fecha importante' }))
  ].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const proxima = fechas[0];
  const lunes = lunesDe(new Date());
  return `<section class="grid">
    <div class="card grid urgente">
      <div class="row spread"><h2>Peticiones por revisar</h2><span class="badge ${pendientes.length ? 'bad' : 'ok'}">${pendientes.length}</span></div>
      ${pendientes.length ? pendientes.map((p) => tarjetaPeticion(p, true)).join('') : '<p class="muted">Sin pendientes</p>'}
    </div>
    <div class="grid grid2">
      <article class="card grid"><span class="badge">${proxima ? proxima.tipo : 'Fechas'}</span>
        <h3>${proxima ? esc(proxima.titulo) : 'Sin fechas próximas'}</h3>
        <div>${proxima ? fmtFecha(proxima.fecha) : ''}</div>
        <button data-ir="mas" class="grande">Ver fechas</button></article>
      <article class="card grid"><span class="badge">Semana actual</span>
        <h3>${fmtFecha(lunes)} al ${fmtFecha(sumarDias(lunes, 6))}</h3>
        <button data-ir="horario" class="primary grande">Armar horario</button></article>
    </div>
  </section>`;
}

function diaRestriccion(persona, fecha) {
  if (persona.jornada !== 'parcial' || !persona.restricciones) return null;
  if (persona.restricciones.desde && fecha < persona.restricciones.desde) return null;
  return (persona.restricciones.dias || {})[DIAS[(fechaLocal(fecha).getDay() + 6) % 7]] || null;
}

function turnosDia(dia) {
  const lista = dia.turnos || [];
  if (lista.includes('ninguno')) return ['ninguno'];
  const especificos = ['T1', 'T2', 'T3'].filter((t) => lista.includes(t));
  if (especificos.length) return especificos;
  if (lista.includes('todos')) return ['todos'];
  return [];
}

function minutosHora(h) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(h || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function rangoTurnoFront(turno) {
  const base = { T1: 360, T2: 840, T3: 1320 }[turno.tipo];
  if (base !== undefined) return [base, base + 480];
  if (turno.tipo === 'libre') {
    const a = minutosHora(turno.inicio);
    const b = minutosHora(turno.fin);
    if (a === null || b === null || a === b) return null;
    return [a, a + ((b - a + 1440) % 1440)];
  }
  return null;
}

function turnoPermitidoRestriccion(persona, fecha, turno) {
  if (!turno || turno.tipo === 'descanso') return true;
  const dia = diaRestriccion(persona, fecha);
  if (!dia) return true;
  const turnos = turnosDia(dia);
  if (turnos.includes('ninguno')) return false;
  if (dia.modo === 'ciertas') {
    const r = rangoTurnoFront(turno);
    const a = minutosHora(dia.desde || '09:00');
    let b = minutosHora(dia.hasta || '15:00');
    if (!r || a === null || b === null) return false;
    if (b <= a) b += 1440;
    return r[0] >= a && r[1] <= b;
  }
  if (dia.modo === 'todo' || turnos.includes('todos')) return true;
  return TURNOS[turno.tipo] !== undefined && turnos.includes(turno.tipo);
}

function intervaloFront(fecha, turno) {
  const r = rangoTurnoFront(turno);
  if (!r) return null;
  const base = Math.round(Date.parse(fecha + 'T12:00:00Z') / 86400000) * 1440;
  return [base + r[0], base + r[1]];
}

const CORTES_CAJA = [
  { hora: '6:20', minutos: 380 },
  { hora: '14:20', minutos: 860 },
  { hora: '22:20', minutos: 1340 }
];

function cortesFront(entradas, fecha) {
  const base = Math.round(Date.parse(fecha + 'T12:00:00Z') / 86400000) * 1440;
  return CORTES_CAJA.map((corte) => {
    const momento = base + corte.minutos;
    const presentes = new Set();
    (entradas || []).forEach((x, i) => {
      const intervalo = intervaloFront(x.fecha, x.turno);
      if (intervalo && intervalo[0] <= momento && intervalo[1] >= momento - 20) {
        presentes.add(x.empleado !== undefined ? String(x.empleado) : 'entrada-' + i);
      }
    });
    return { hora: corte.hora, personas: presentes.size, cumple: presentes.size >= 2 };
  });
}

function entradasDePersonas(personas, turnosPorEmpleado, contexto) {
  return (personas || []).flatMap((p) => [
    ...((contexto || {})[p.empleado] || []).map((x) => ({ empleado: p.empleado, fecha: x.fecha, turno: x.turno })),
    ...Object.entries((turnosPorEmpleado || {})[p.empleado] || p.turnos || {})
      .map(([fecha, turno]) => ({ empleado: p.empleado, fecha, turno }))
  ]);
}

function erroresSecuenciaFront(turnos) {
  const lista = Object.entries(turnos || {})
    .filter(([, turno]) => turno && turno.tipo !== 'descanso')
    .map(([fecha, turno]) => ({ fecha, turno, intervalo: intervaloFront(fecha, turno) }))
    .filter((x) => x.intervalo)
    .sort((a, b) => a.intervalo[0] - b.intervalo[0]);
  const errores = [];
  for (const x of lista) {
    const fin = ((x.intervalo[1] % 1440) + 1440) % 1440;
    if (fin > 1380 || fin < 360) {
      errores.push({ fecha: x.fecha, fechas: [x.fecha], error: 'Salida entre 23:00 y 6:00 no permitida por transporte.' });
    }
  }
  for (let i = 1; i < lista.length; i++) {
    if (lista[i].intervalo[0] - lista[i - 1].intervalo[1] < 480) {
      errores.push({
        fecha: lista[i].fecha, fechas: [lista[i - 1].fecha, lista[i].fecha],
        error: lista[i - 1].turno.tipo === 'T3' && lista[i].turno.tipo === 'T1'
          ? 'T3 y T1 al día siguiente son 16 h seguidas.'
          : 'Menos de 8 h de descanso entre turnos.'
      });
    }
  }
  for (let i = 2; i < lista.length; i++) {
    const descanso1 = lista[i - 1].intervalo[0] - lista[i - 2].intervalo[1];
    const descanso2 = lista[i].intervalo[0] - lista[i - 1].intervalo[1];
    if (descanso1 === 480 && descanso2 === 480) {
      const tipos = lista.slice(i - 2, i + 1).map((x) => x.turno.tipo).join(',');
      errores.push({
        fecha: lista[i].fecha, fechas: lista.slice(i - 2, i + 1).map((x) => x.fecha),
        error: tipos === 'T3,T2,T1'
          ? 'T3, T2 y T1 seguidos dejan solo 8 h de descanso.'
          : 'Tres turnos seguidos con solo 8 h de descanso entre cada uno.'
      });
    }
  }
  return errores;
}

function mapaConContexto(persona, mapa) {
  const contexto = Object.fromEntries(((contextoSemana || {})[persona.empleado] || []).map((x) => [x.fecha, x.turno]));
  return { ...contexto, ...(mapa || persona.turnos || {}) };
}

function motivoTurno(persona, fecha, turno, mapa) {
  if (!turno || turno.tipo === 'descanso') return null;
  if (!turnoPermitidoRestriccion(persona, fecha, turno)) return 'Fuera de sus restricciones de ese día';
  const turnos = { ...mapaConContexto(persona, mapa), [fecha]: turno };
  const error = erroresSecuenciaFront(turnos).find((x) => x.fechas.includes(fecha));
  return error ? error.error : null;
}

function turnoPermitido(persona, fecha, turno, mapa) {
  return !motivoTurno(persona, fecha, turno, mapa);
}

function opcionesTurno(persona, fecha) {
  const base = ['descanso', 'T1', 'T2', 'T3', 'libre'];
  const dia = diaRestriccion(persona, fecha);
  if (!dia) return base;
  return base.filter((t) => t === 'descanso' || t === 'libre'
    ? turnoPermitidoRestriccion(persona, fecha, t === 'libre' ? { tipo: 'libre', inicio: dia.desde || '09:00', fin: dia.hasta || '15:00' } : { tipo: t })
    : turnoPermitidoRestriccion(persona, fecha, { tipo: t }));
}

function textoTurno(t) {
  if (!t) return 'Descanso';
  if (TURNOS[t.tipo]) return `${t.tipo} · ${TURNOS[t.tipo]}`;
  return `${t.inicio}–${t.fin}`;
}

const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
const COLORES_CONOCIDOS = {
  july: '#8fce7a', julieta: '#8fce7a', rebeca: '#f2b8d8', yadira: '#c4e3ae',
  erika: '#b49ae0', sandy: '#d9c48f', sandra: '#d9c48f', jose: '#a9d6f5', carlos: '#f0b49a'
};
const PALETA = ['#8fce7a', '#f2b8d8', '#c4e3ae', '#b49ae0', '#d9c48f', '#a9d6f5', '#f0b49a', '#9fd8cb', '#f5d76e', '#c9b8f0'];

function nombreClave(nombre) {
  return String(nombre || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().split(' ')[0];
}

function colorPersona(p) {
  if (p.color && /^#[0-9a-f]{6}$/i.test(p.color)) return p.color;
  const conocido = COLORES_CONOCIDOS[nombreClave(p.nombre)];
  if (conocido) return conocido;
  const semilla = String(p.empleado || p.nombre || '');
  let n = 0;
  for (const c of semilla) n = (n * 31 + c.charCodeAt(0)) % 997;
  return PALETA[n % PALETA.length];
}

function cumplePartes(p) {
  const m = /^(?:\d{4}-)?(\d{2})-(\d{2})$/.exec(String(p.cumpleanos || ''));
  if (!m) return ['', ''];
  return [MESES[Number(m[1]) - 1] || '', String(Number(m[2]))];
}

function factorPersona(p) {
  return p.jornada === 'parcial' ? '0.5' : '1';
}

function horaCorta(h) {
  const [hh, mm] = String(h || '').split(':');
  const n = Number(hh);
  const sufijo = n < 12 ? 'am' : 'pm';
  const hora = n % 12 === 0 ? 12 : n % 12;
  return mm && mm !== '00' ? `${hora}:${mm}${sufijo}` : `${hora}${sufijo}`;
}

function claseCelda(t, pidio) {
  if (t || (pidio && pidio.length)) return 'turno-persona';
  return 'turno-descanso';
}

function fondoCelda(p, t, pidio) {
  return claseCelda(t, pidio) === 'turno-descanso' ? '#111111' : colorPersona(p);
}

function celdaInterior(t, pidio) {
  if (t && TURNOS[t.tipo]) {
    return `<span class="celda-txt">${t.tipo.toLowerCase()}</span><span class="celda-horas">${TURNOS[t.tipo]}</span>`;
  }
  if (t && t.tipo === 'libre') {
    return `<span class="celda-txt">${horaCorta(t.inicio)}-${horaCorta(t.fin)}</span><span class="celda-horas">${esc(t.inicio)}–${esc(t.fin)}</span>`;
  }
  if (pidio && pidio.length) {
    return `<span class="celda-txt celda-peticion">${pidio[0].tipo === 'vacaciones' ? 'VACACIONES' : 'DÍA LIBRE'}</span><span class="celda-horas">${esc(pidio[0].estado)}</span>`;
  }
  return '<span class="celda-txt">DESCANSO</span>';
}

function claseHoras(p) {
  if (p.jornada === 'parcial') return p.resumen.horas >= 24 ? 'horas-ok' : 'horas-falta';
  return p.resumen.horas === 46 ? 'horas-ok' : 'horas-mal';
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
    const mediodia = rangos.filter(([a, b]) => a < 20 && b > 12).length;
    const objetivo = [1, 4].includes((fechaLocal(fecha).getDay() + 6) % 7) ? 3 : 2;
    const cortes = cortesFront(entradasDePersonas(semanaData.personas, null, contextoSemana), fecha);
    return `<td class="cobertura"><span class="mini">t1 ${cuenta('T1')}</span> <span class="mini">t2 ${cuenta('T2')}</span> <span class="mini">t3 ${cuenta('T3')}</span>
      <div class="${mediodia >= objetivo ? 'oktext' : 'alert'}">12–20: ${mediodia}/${objetivo} · t2 ${cuenta('T2')}</div>
      <div class="${cortes.every((c) => c.cumple) ? 'oktext' : 'alert'}">Cortes ${cortes.map((c) => c.hora + ' ' + c.personas + '/2').join(' · ')}</div></td>`;
  }).join('');
}

function miniCelda(persona, fecha, turno) {
  const pidio = semanaData ? semanaData.peticiones.filter((x) => x.empleado === persona.empleado && fecha >= x.desde && fecha <= x.hasta) : [];
  let texto = 'DESCANSO';
  let clase = 'mini-descanso';
  if (turno && TURNOS[turno.tipo]) { texto = turno.tipo.toLowerCase(); clase = ''; }
  else if (turno && turno.tipo === 'libre') {
    const corta = (h) => { const [hh, mm] = String(h).split(':'); return mm === '00' ? String(Number(hh)) : Number(hh) + ':' + mm; };
    texto = corta(turno.inicio) + '–' + corta(turno.fin);
    clase = '';
  }
  else if (pidio.length) { texto = pidio[0].tipo === 'vacaciones' ? 'VACACIONES' : 'DÍA LIBRE'; clase = 'mini-peticion'; }
  const fondo = clase === 'mini-descanso' ? '#111111' : colorPersona(persona);
  return `<td class="${clase}" style="background:${fondo}"><button type="button" class="mini-turno-btn" data-mini-turno="${persona._propIdx}|${esc(persona.empleado)}|${fecha}" aria-label="Editar turno de ${esc(persona.nombre)} el ${fmtFecha(fecha)}">${esc(texto)}</button></td>`;
}

function miniMapa(prop, personas, propIdx) {
  const dias = DIAS.map((_, i) => sumarDias(semana, i));
  const iniciales = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
  return `<div class="mini-mapa-wrap"><table class="mini-mapa">
    <thead><tr><th class="mini-nombre"></th>${dias.map((f, i) => `<th>${iniciales[i]}<span>${Number(f.slice(8))}</span></th>`).join('')}</tr></thead>
    <tbody>${personas.map((x) => `<tr>
      <td class="mini-nombre" style="background:${colorPersona(x)}">${esc(x.nombre)}</td>
      ${dias.map((f) => miniCelda({ ...x, _propIdx: propIdx }, f, (prop.turnos[x.empleado] || {})[f])).join('')}
    </tr>`).join('')}</tbody>
  </table></div>`;
}


function metaDeEmpleado(empleado) {
  const meta = metasParciales[empleado];
  if (meta && meta.tipo === 'mas') return { tipo: 'mas', horas: 24 };
  if (meta && meta.tipo === '46') return { tipo: '46', horas: 46 };
  return { tipo: '24', horas: 24 };
}

function textoMeta(meta) {
  if (meta && meta.tipo === 'mas') return 'más de 24';
  if (meta && meta.tipo === '46') return '46 h';
  return '24 h';
}

function panelMetas() {
  const parciales = semanaData.personas.filter((p) => p.jornada === 'parcial');
  if (!parciales.length) return '';
  const opciones = [['24', '24'], ['mas', 'Más de 24'], ['46', '46']];
  return `<section class="card grid" id="panelMetas">
    <h2>Horas de parciales</h2>
    ${parciales.map((p) => {
      const meta = metaDeEmpleado(p.empleado);
      return `<div class="meta-fila">
        <div class="meta-nombre"><span class="punto" style="background:${colorPersona(p)}"></span><strong>${esc(p.nombre)}</strong></div>
        <div class="segmentado segmentado-3" role="group" aria-label="Horas de ${esc(p.nombre)}">
          ${opciones.map(([id, txt]) => `<button type="button" data-meta="${esc(p.empleado)}|${id}" class="${meta.tipo === id ? 'active' : ''}">${txt}</button>`).join('')}
        </div>
      </div>`;
    }).join('')}
    <button id="generarPropuestas" class="primary grande">Generar propuestas</button>
  </section>`;
}

function horasTurnoFront(turno) {
  const r = rangoTurnoFront(turno || {});
  return r ? (r[1] - r[0]) / 60 : 0;
}

function recalcularPropuesta(prop) {
  const dias = DIAS.map((_, i) => sumarDias(semana, i));
  const personas = prop.resumen.personas.filter(enOperacionFront);
  for (const x of personas) {
    const turnos = Object.values(prop.turnos[x.empleado] || {});
    x.horas = turnos.reduce((sum, t) => sum + horasTurnoFront(t), 0);
    x.turnosT = turnos.filter((t) => TURNOS[t.tipo]).length;
    x.horasLibres = turnos.filter((t) => t.tipo === 'libre').reduce((sum, t) => sum + horasTurnoFront(t), 0);
    x.descansos = 7 - turnos.length;
    if (x.jornada === 'parcial' && !x.meta) x.meta = metaDeEmpleado(x.empleado);
  }
  const huecos = [];
  const avisos = [];
  const t2Minimo = [];
  const eventoNoche = [];
  const turnosT = [];
  const sinCobertura = [];
  const entradas = entradasDePersonas(personas, prop.turnos, contextoPropuestas);
  const intervalos = entradas.map((x) => intervaloFront(x.fecha, x.turno)).filter(Boolean);
  prop.resumen.cobertura = dias.map((fecha, i) => {
    const turnosDia = personas.map((x) => (prop.turnos[x.empleado] || {})[fecha]).filter(Boolean);
    const rangos = turnosDia.map(rangoTurnoFront).filter(Boolean);
    const base = Math.round(Date.parse(fecha + 'T12:00:00Z') / 86400000) * 1440;
    const minimo = (desde, hasta) => {
      let min = Infinity;
      for (let m = desde; m < hasta; m += 30) {
        min = Math.min(min, intervalos.filter(([a, b]) => a <= base + m && b > base + m).length);
      }
      return min === Infinity ? 0 : min;
    };
    const cortes = cortesFront(entradas, fecha);
    const c = {
      fecha, dia: DIAS[i],
      manana: minimo(360, 720),
      mediodia: rangos.filter(([a, b]) => a < 1200 && b > 720).length,
      mediodiaT2: turnosDia.filter((t) => t.tipo === 'T2'
      || (t.tipo === 'libre' && t.inicio === '14:00' && t.fin === '22:00')).length,
      mediodiaSimultaneo: minimo(720, 1200),
      nocheTemprano: minimo(1200, 1320),
      noche: minimo(1320, 1440),
      objetivoMediodia: (i === 1 || i === 4) ? 3 : 2,
      evento: eventos.some((e) => e.fecha === fecha),
      cortes,
      cortesOk: cortes.filter((x) => x.cumple).length
    };
    if (c.manana < 1 || c.nocheTemprano < 1 || c.noche < 1) huecos.push(fecha + ' con horas sin gente.');
    if ([1, 4, 5, 6].includes(i) && c.mediodiaT2 < 2) t2Minimo.push(DIAS_TXT[DIAS[i]].slice(0, 3).toLowerCase());
    if (c.evento) {
      const noche = turnosDia.filter((t) => {
        const r = rangoTurnoFront(t);
        return r && r[0] >= 1320;
      }).length;
      if (noche < 2) eventoNoche.push(DIAS_TXT[DIAS[i]].slice(0, 3).toLowerCase());
    }
    return c;
  });
  for (const x of personas) {
    if (x.turnosT > 5) turnosT.push(x.nombre + ' ' + x.turnosT + ' T');
  }
  const fijaNombre = reglas ? reglas.fija : 'Erika';
  const fija = personas.find((x) => nombreClave(x.nombre) === nombreClave(fijaNombre));
  if (fija) {
    if (fija.descansos !== 2) avisos.push(fija.nombre + ': ' + fija.descansos + ' descansos');
    const cubren = ((reglas && reglas.cubren) || []).map(nombreClave);
    const cubrenSabado = ((reglas && reglas.cubrenSabado) || []).map(nombreClave);
    dias.forEach((fecha, i) => {
      if ((prop.turnos[fija.empleado] || {})[fecha]) return;
      const autorizados = i === 5 ? [...cubren, ...cubrenSabado] : cubren;
      const cubre = personas.some((x) => x.empleado !== fija.empleado
        && autorizados.includes(nombreClave(x.nombre))
        && ((prop.turnos[x.empleado] || {})[fecha] || {}).tipo === 'T3');
      if (!cubre) sinCobertura.push(fija.nombre + ' ' + DIAS_TXT[DIAS[i]].slice(0, 3).toLowerCase());
    });
  }
  const grupo = (etiqueta, items) => {
    if (items.length) avisos.unshift(etiqueta + ': ' + [...new Set(items)].join(' · '));
  };
  grupo('Descanso sin cobertura', sinCobertura);
  grupo('Turnos T', turnosT);
  grupo('Evento sin segunda noche', eventoNoche);
  grupo('T2 mínimo', t2Minimo);
  prop.resumen.huecos = [...new Set(huecos)];
  prop.resumen.avisos = [...new Set(avisos)];
}

function abrirTurnoPropuesta(propIdx, empleado, fecha) {
  const prop = propuestas[propIdx];
  const persona = semanaData.personas.find((p) => p.empleado === empleado);
  if (!prop || !persona || !enOperacionFront(persona)) return;
  if (!prop.turnos[empleado]) prop.turnos[empleado] = {};
  const actual = prop.turnos[empleado][fecha];
  const opciones = opcionesTurno(persona, fecha);
  const nombres = { descanso: 'Descanso', T1: 'T1 · 6–14', T2: 'T2 · 14–22', T3: 'T3 · 22–6', libre: 'Entrada y salida libre' };
  const bg = document.createElement('div');
  bg.className = 'modalbg';
  bg.innerHTML = `<div class="modal card grid">
    <div class="row spread"><h2>${esc(persona.nombre)}</h2><button id="cerrarModal">Cerrar</button></div>
    <div class="muted">${fmtFecha(fecha)} · ${esc(prop.nombre)}${persona.jornada === 'parcial' ? ' · meta ' + esc(textoMeta(metaDeEmpleado(empleado))) : ''}</div>
    ${persona.jornada === 'parcial' ? `<div>${persona.restricciones ? resumenRestriccionDia(persona, fecha) : '<span class="badge warn">restricciones sin registrar</span>'}</div>` : ''}
    <button id="rotarMini" class="primary">Rotar turno</button>
    <div class="grid opciones-turno">${opciones.map((o) => `<button data-opcion-mini="${o}" class="${actual && actual.tipo === o ? 'active' : ''}">${nombres[o]}</button>`).join('')}
      <button data-opcion-mini="quitar" class="danger">Quitar turno</button></div>
    <form id="formLibreMini" class="grid" hidden>
      <div class="grid grid2">
        <label>Entrada<input name="inicio" type="time" value="${actual && actual.tipo === 'libre' ? actual.inicio : '09:00'}"></label>
        <label>Salida<input name="fin" type="time" value="${actual && actual.tipo === 'libre' ? actual.fin : '15:00'}"></label>
      </div>
      <button class="primary">Guardar horario libre</button>
    </form>
  </div>`;
  document.body.appendChild(bg);
  const cerrar = () => bg.remove();
  const aplicar = (turno) => {
    if (turno.tipo !== 'descanso') {
      const pidio = semanaData.peticiones.some((x) => x.empleado === empleado && fecha >= x.desde && fecha <= x.hasta);
      if (pidio) return toast('Ese día lo pidió libre');
      const mapa = Object.fromEntries((contextoPropuestas[empleado] || []).map((x) => [x.fecha, x.turno]));
      Object.assign(mapa, prop.turnos[empleado]);
      const motivo = motivoTurno(persona, fecha, turno, mapa);
      if (motivo) return toast(motivo);
    }
    if (turno.tipo === 'descanso') delete prop.turnos[empleado][fecha];
    else prop.turnos[empleado][fecha] = turno;
    recalcularPropuesta(prop);
    cerrar();
    repintarMismoLugar();
  };
  bg.querySelector('#cerrarModal').onclick = cerrar;
  bg.onclick = (e) => { if (e.target === bg) cerrar(); };
  bg.querySelector('#rotarMini').onclick = () => {
    const orden = ['T1', 'T2', 'T3', 'descanso'];
    let i = actual ? orden.indexOf(actual.tipo) : -1;
    for (let n = 0; n < 4; n++) {
      i = (i + 1) % 4;
      if (opciones.includes(orden[i])) return aplicar({ tipo: orden[i] });
    }
  };
  bg.querySelectorAll('[data-opcion-mini]').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.opcionMini === 'libre') {
        bg.querySelector('#formLibreMini').hidden = false;
        return;
      }
      aplicar({ tipo: b.dataset.opcionMini === 'quitar' ? 'descanso' : b.dataset.opcionMini });
    };
  });
  bg.querySelector('#formLibreMini').onsubmit = (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    aplicar({ tipo: 'libre', inicio: f.inicio, fin: f.fin });
  };
}

function panelPropuestas() {
  if (!propuestas.length) return '';
  return `<h2>Propuestas</h2><div class="propuestas-scroll">${propuestas.map((prop, i) => {
    const personas = prop.resumen.personas.filter(enOperacionFront);
    const completos = personas.filter((x) => x.jornada !== 'parcial');
    const parciales = personas.filter((x) => x.jornada === 'parcial');
    const completosOk = completos.filter((x) => x.horas === 46).length;
    const parcialesOk = parciales.filter((x) => (x.meta && x.meta.tipo === '46' ? x.horas === 46 : x.horas >= 24)).length;
    const hayMetas = parciales.some((x) => x.meta && x.meta.tipo !== '24');
    const diasMediodiaOk = prop.resumen.cobertura.filter((c) => c.mediodia >= c.objetivoMediodia).length;
    const cortesOk = prop.resumen.cobertura.reduce((sum, c) => sum + (c.cortesOk ?? (c.cortes || []).filter((x) => x.cumple).length), 0);
    return `<article class="card grid propuesta">
    <h3>${esc(prop.nombre)}</h3>
    <div class="resumen-chips">
      <span class="chip ${completosOk === completos.length ? 'chip-ok' : 'chip-mal'}">Completos 46 h: ${completosOk}/${completos.length}</span>
      <span class="chip ${parcialesOk === parciales.length ? 'chip-ok' : 'chip-mal'}">${hayMetas ? 'Parciales en su meta' : 'Parciales 24+'}: ${parcialesOk}/${parciales.length}</span>
      <span class="chip ${diasMediodiaOk === 7 ? 'chip-ok' : 'chip-mal'}">12–20 cumple: ${diasMediodiaOk}/7 días</span>
      <span class="chip ${cortesOk === 21 ? 'chip-ok' : 'chip-mal'}">Cortes: ${cortesOk}/21</span>
      <span class="chip ${prop.resumen.huecos.length ? 'chip-mal' : 'chip-ok'}">${prop.resumen.huecos.length ? prop.resumen.huecos.length + ' hueco(s)' : 'Sin huecos'}</span>
    </div>
    ${miniMapa(prop, personas, i)}
    ${prop.resumen.huecos.length ? `<div class="alert">Huecos: ${prop.resumen.huecos.map((h) => esc(fmtFecha(h.slice(0, 10)) + h.slice(10).replace(' con horas sin gente.', '').replace(' sin T2 (14–22).', ' sin t2').replace(' sin T1 (6–14).', ' sin t1'))).join(' · ')}</div>` : ''}
    ${prop.resumen.avisos.map((a) => `<div class="muted">${esc(a)}</div>`).join('')}
    <details><summary>Detalle por persona</summary>
    <div class="grid" style="gap:4px;margin-top:8px">${personas.map((x) => `<div style="background:${colorPersona(x)};padding:6px 8px;border-radius:8px">${esc(x.nombre)}${x.jornada === 'parcial' ? ' · ' + esc(textoMeta(x.meta)) : ''} · <strong class="${x.jornada === 'parcial' ? ((x.meta && x.meta.tipo === '46' ? x.horas === 46 : x.horas >= 24) ? 'oktext' : 'alert') : (x.horas === 46 ? 'oktext' : 'alert')}">${x.horas} h</strong> · ${x.turnosT} T${x.horasLibres ? ' + ' + x.horasLibres + ' libres' : ''} · ${x.descansos} descansos</div>`).join('')}</div>
    </details>
    <button class="primary grande usar-propuesta" data-usar-propuesta="${i}">Usar esta propuesta</button>
  </article>`;
  }).join('')}</div>`;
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

function alertasPersona(p, dias, conFechaPedido) {
  const salida = [...new Set([...(p.resumen.avisos || []), ...p.resumen.alertas])];
  const porError = new Map();
  erroresSecuenciaFront(mapaConContexto(p))
    .filter((e) => e.fechas.some((f) => dias.includes(f)))
    .forEach((e) => {
      if (!porError.has(e.error)) porError.set(e.error, []);
      porError.get(e.error).push(fmtFecha(e.fecha));
    });
  porError.forEach((fechas, error) => salida.push(error.replace(/\.$/, '') + ': ' + [...new Set(fechas)].join(' · ')));
  const pedidos = dias.filter((fecha) => p.turnos[fecha]
    && semanaData.peticiones.some((x) => x.empleado === p.empleado && fecha >= x.desde && fecha <= x.hasta));
  if (pedidos.length) {
    salida.push('Turno en día pedido' + (conFechaPedido ? ': ' + pedidos.map(fmtFecha).join(' · ') : ''));
  }
  return [...new Set(salida)];
}

async function vistaHorario() {
  semanaData = soloOperacion(await api('/api/week?semana=' + semana));
  contextoSemana = semanaData.contexto || {};
  if (metasSemanaCargada !== semana) {
    metasParciales = { ...(semanaData.metasParciales || {}) };
    metasSemanaCargada = semana;
  }
  const dias = DIAS.map((_, i) => sumarDias(semana, i));
  const gerencia = esAdminFront();
  if (gerencia && !reglas) {
    try { reglas = (await api('/api/week/reglas')).reglas; } catch { reglas = null; }
  }
  const filas = semanaData.personas.map((p) => {
    const alertas = alertasPersona(p, dias, true);
    const [mesCumple, diaCumple] = cumplePartes(p);
    return `<tr class="fila-persona">
      <td class="cumple" style="background:${colorPersona(p)}">${esc(mesCumple)}</td>
      <td class="cumple-dia" style="background:${colorPersona(p)}">${esc(diaCumple)}</td>
      <td class="nombre-persona" style="background:${colorPersona(p)}"><strong>${esc(p.nombre)}</strong>
      <div class="persona-meta">${p.jornada === 'parcial' ? 'Parcial' : 'Completo'} · ${p.resumen.turnosT} T${p.resumen.horasLibres ? ' + ' + p.resumen.horasLibres + ' libres' : ''}</div>
      ${p.jornada === 'parcial' && !p.restricciones ? '<span class="badge warn">restricciones sin registrar</span>' : ''}
      ${alertas.map((a) => `<div class="alert">${esc(a)}</div>`).join('')}
      ${gerencia ? `<div class="row"><button class="mini-btn" data-copiar-fila="${esc(p.empleado)}">${copia && copia.tipo === 'fila' ? 'Pegar fila aquí' : 'Copiar fila'}</button></div>` : ''}</td>
      <td class="factor" style="background:${colorPersona(p)}">${factorPersona(p)}</td>
      ${dias.map((fecha) => {
        const t = p.turnos[fecha];
        const pidio = semanaData.peticiones.filter((x) => x.empleado === p.empleado && fecha >= x.desde && fecha <= x.hasta);
        return `<td class="celda ${claseCelda(t, pidio)}" style="background:${fondoCelda(p, t, pidio)}">${gerencia
          ? `<button class="celda-btn" data-turno="${esc(p.empleado)}|${fecha}" title="${esc(textoTurno(t))}">${celdaInterior(t, pidio)}</button><button class="celda-libre" data-libre="${esc(p.empleado)}|${fecha}" title="Horario libre">⋯</button>`
          : `<div class="celda-btn">${celdaInterior(t, pidio)}</div>`}
          ${t && pidio.length ? pidio.map((x) => `<div class="celda-pidio">${x.tipo === 'vacaciones' ? 'vacaciones' : 'día libre'} ${esc(x.estado)}</div>`).join('') : ''}
        </td>`;
      }).join('')}
      <td class="horas-total ${claseHoras(p)}" style="background:${colorPersona(p)}">${p.resumen.horas}<span>/${p.jornada === 'parcial' ? '24 mín.' : '46'}</span></td>
    </tr>`;
  }).join('');
  const pinceles = [['rotar', 'Rotar'], ['T1', 'T1'], ['T2', 'T2'], ['T3', 'T3'], ['descanso', 'Desc.']];
  const fechaSel = dias[diaSel];
  const turnosSel = semanaData.personas.map((p) => p.turnos[fechaSel]).filter(Boolean);
  const cuentaSel = (tipo) => turnosSel.filter((t) => t.tipo === tipo).length;
  const tarjetasDia = semanaData.personas.map((p) => {
    const t = p.turnos[fechaSel];
    const pidio = semanaData.peticiones.filter((x) => x.empleado === p.empleado && fechaSel >= x.desde && fechaSel <= x.hasta);
    const alertas = alertasPersona(p, dias, false);
    return `<article class="tarjeta-persona" style="background:${colorPersona(p)}">
      <div class="tarjeta-cabeza">
        <div><strong>${esc(p.nombre)}</strong><div class="persona-meta">${p.jornada === 'parcial' ? 'Parcial' : 'Completo'} · ${p.resumen.turnosT} T${p.resumen.horasLibres ? ' + ' + p.resumen.horasLibres + ' libres' : ''}</div></div>
        <span class="total-semana ${claseHoras(p)}">${p.resumen.horas} h<span>/${p.jornada === 'parcial' ? '24 mín.' : '46'}</span></span>
      </div>
      ${p.jornada === 'parcial' && !p.restricciones ? '<span class="badge warn">restricciones sin registrar</span>' : ''}
      ${p.jornada === 'parcial' && p.restricciones ? resumenRestriccionDia(p, fechaSel) : ''}
      ${pidio.map((x) => `<span class="badge warn">${x.tipo === 'vacaciones' ? 'Vacaciones' : 'Día libre'} · ${esc(x.estado)}</span>`).join('')}
      ${gerencia
        ? `<div class="turno-fila"><button class="turno-grande ${claseCelda(t, pidio)}" style="background:${fondoCelda(p, t, pidio)}" data-turno="${esc(p.empleado)}|${fechaSel}" title="${esc(textoTurno(t))}">${celdaInterior(t, pidio)}</button>
           <button class="libre-grande" data-libre="${esc(p.empleado)}|${fechaSel}">⋯<span>Libre</span></button></div>`
        : `<div class="turno-grande ${claseCelda(t, pidio)}" style="background:${fondoCelda(p, t, pidio)}">${celdaInterior(t, pidio)}</div>`}
      ${alertas.map((a) => `<div class="alert">${esc(a)}</div>`).join('')}
    </article>`;
  }).join('');
  return `<section class="grid modo-${modoHorario} ${pincel !== 'rotar' ? 'pincel-activo' : ''}">
    <div class="card grid">
      <div class="row spread"><h2>Semana del ${fmtFecha(semana)} al ${fmtFecha(sumarDias(semana, 6))}</h2>
      <span class="badge ${semanaData.publicado ? 'ok' : 'warn'}">${semanaData.publicado ? 'Publicado' : 'Borrador'}</span></div>
      <div class="semana-nav">
        <button id="semanaAnterior" class="grande">← Anterior</button>
        <button id="semanaSiguiente" class="grande">Siguiente →</button>
      </div>
      ${gerencia ? `<div class="acciones-horario">
        <button id="proponer" class="primary grande">Proponer horario</button>
        <button id="publicar" class="primary grande">${semanaData.publicado ? 'Regresar a borrador' : 'Publicar'}</button>
      </div>
      <div class="fila-deslizable">
        <button id="copiarSemana">Copiar semana anterior</button>
        <button id="descargarImagen">Descargar imagen</button>
        <button id="copiarTexto">Copiar texto</button>
      </div>` : ''}
      ${!gerencia ? '<button data-ir="horario-completo" class="primary grande">Ver horario completo</button>' : ''}
      <div class="segmentado" role="tablist">
        <button data-modo="dia" class="${modoHorario === 'dia' ? 'active' : ''}">Por día</button>
        <button data-modo="semana" class="${modoHorario === 'semana' ? 'active' : ''}">Semana completa</button>
      </div>
      ${!gerencia && !semanaData.publicado ? '<p class="muted">Sin publicar</p>' : ''}
    </div>
    ${gerencia ? formReglas() : ''}
    ${gerencia ? panelMetas() : ''}
    ${gerencia ? panelPropuestas() : ''}
    <div class="vista-dia grid">
      <div class="selector-dias">${dias.map((f, i) => `<button data-dia="${i}" class="${i === diaSel ? 'active' : ''}"><span>${DIAS_TXT[DIAS[i]].slice(0, 3)}</span><strong>${Number(f.slice(8))}</strong></button>`).join('')}</div>
      <div class="cobertura-dia"><strong>${DIAS_TXT[DIAS[diaSel]]} ${fmtFecha(fechaSel)}</strong><span>t1 ${cuentaSel('T1')} · t2 ${cuentaSel('T2')} · t3 ${cuentaSel('T3')}</span></div>
      ${(() => { const cortesSel = cortesFront(entradasDePersonas(semanaData.personas, null, contextoSemana), fechaSel); return `<div class="${cortesSel.every((c) => c.cumple) ? 'muted' : 'alert'}">Cortes: ${cortesSel.map((c) => c.hora + ' ' + c.personas + '/2').join(' · ')}</div>`; })()}
      ${tarjetasDia || '<div class="card muted">Sin personas.</div>'}
    </div>
    <div class="vista-semana grid">
    <div class="leyenda muted">t1 6–14 · t2 14–22 · t3 22–6</div>
    <div class="tablewrap"><table class="mapa">
      <thead>
        <tr class="enc-fecha"><th colspan="2">CUMPLEAÑOS</th><th></th><th></th>${dias.map((f) => `<th>${Number(f.slice(8))}</th>`).join('')}<th></th></tr>
        <tr class="enc-dia"><th>MES</th><th>DÍA</th><th>NOMBRE</th><th></th>${dias.map((f, i) => `<th>${DIAS_TXT[DIAS[i]].toUpperCase()}${gerencia ? `<br><button class="mini-btn" data-copiar-dia="${f}">${copia && copia.tipo === 'dia' ? 'Pegar día aquí' : 'Copiar día'}</button>` : ''}</th>`).join('')}<th>HORAS</th></tr>
      </thead>
      <tbody>${filas || '<tr><td colspan="12">Sin personas.</td></tr>'}
      <tr class="plantilla"><td colspan="3">PLANTILLA AUTORIZADA</td><td>${semanaData.personas.length}</td>${dias.map(() => '<td></td>').join('')}<td></td></tr>
      ${gerencia ? `<tr class="fila-cobertura"><td colspan="4"><strong>Cobertura</strong></td>${coberturaCelda(dias)}<td></td></tr>` : ''}</tbody>
    </table></div>
    </div>
    ${gerencia ? `<div class="pincel-bar"><span>Pincel</span>${pinceles.map(([id, txt]) => `<button data-pincel="${id}" class="${pincel === id ? 'active' : ''}">${txt}</button>`).join('')}<button id="deshacer" title="Deshacer" aria-label="Deshacer" ${pilaDeshacer.length ? '' : 'disabled'}>↩</button></div>` : ''}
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
      if (await guardarTurno(empleado, fecha, { tipo: b.dataset.opcion })) cerrar();
    };
  });
  bg.querySelector('#formLibre').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const turno = { tipo: 'libre', inicio: f.inicio, fin: f.fin };
    const motivo = motivoTurno(persona, fecha, turno);
    if (motivo) return toast(motivo);
    if (await guardarTurno(empleado, fecha, turno)) cerrar();
  };
}

function resumenRestriccionDia(persona, fecha) {
  if (persona.restricciones.desde && fecha < persona.restricciones.desde) {
    return '<span class="badge">Restricciones desde el ' + fmtFecha(persona.restricciones.desde) + '</span>';
  }
  const dia = diaRestriccion(persona, fecha);
  if (!dia) return '';
  const turnos = turnosDia(dia);
  if (turnos.includes('ninguno')) return '<span class="badge bad">Ese día: Ninguno</span>';
  if (dia.modo === 'ciertas') return `<span class="badge warn">Solo ${esc(dia.desde || '09:00')}–${esc(dia.hasta || '15:00')}</span>`;
  if (dia.modo === 'todo' || turnos.includes('todos')) return '<span class="badge ok">Todo el día</span>';
  return `<span class="badge warn">Solo ${turnos.join(', ') || 'ningún turno'}</span>`;
}

function snapshotTurnos() {
  return Object.fromEntries(semanaData.personas.map((p) => [p.empleado, { ...p.turnos }]));
}

async function guardarTurno(empleado, fecha, turno, sinRepintar) {
  const personaPrevia = semanaData.personas.find((p) => p.empleado === empleado);
  const motivo = personaPrevia ? motivoTurno(personaPrevia, fecha, turno) : null;
  if (motivo) {
    toast(motivo);
    return false;
  }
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

function filtrarTurnos(turnos) {
  let omitidos = 0;
  const limpios = {};
  for (const persona of semanaData.personas) {
    limpios[persona.empleado] = {};
    const entradas = Object.entries(turnos[persona.empleado] || {}).sort(([a], [b]) => a.localeCompare(b));
    for (const [fecha, turno] of entradas) {
      const pidio = semanaData.peticiones.some((x) => x.empleado === persona.empleado && fecha >= x.desde && fecha <= x.hasta);
      if (!turno || turno.tipo === 'descanso') continue;
      if (pidio || motivoTurno(persona, fecha, turno, limpios[persona.empleado])) { omitidos++; continue; }
      limpios[persona.empleado][fecha] = turno;
    }
  }
  return { turnos: limpios, omitidos };
}

async function aplicarTurnos(turnos) {
  const { turnos: limpios, omitidos } = filtrarTurnos(turnos);
  pilaDeshacer.push(snapshotTurnos());
  try {
    await api('/api/week/aplicar', { method: 'POST', body: { semana, turnos: limpios } });
    propuestas = [];
    toast(omitidos ? `Aplicado como borrador; ${omitidos} turno(s) omitidos por restricciones, descanso, transporte o peticiones` : 'Aplicado como borrador');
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
  const anchoCumple = 150;
  const anchoNombre = 250;
  const anchoFactor = 56;
  const anchoHoras = 92;
  const x0 = 28;
  const anchoDia = 132;
  canvas.width = x0 * 2 + anchoCumple + anchoNombre + anchoFactor + anchoDia * 7 + anchoHoras;
  canvas.height = 196 + semanaData.personas.length * 64 + 46;
  const c = canvas.getContext('2d');
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = '#17211c';
  c.font = 'bold 32px system-ui';
  c.fillText(`Horario del ${fmtFecha(semana)} al ${fmtFecha(sumarDias(semana, 6))}`, x0, 48);
  const xNombre = x0 + anchoCumple;
  const xFactor = xNombre + anchoNombre;
  const xDias = xFactor + anchoFactor;
  const xHoras = xDias + anchoDia * 7;
  const celda = (x, y, w, h, fondo, texto, colorTexto, fuente) => {
    c.fillStyle = fondo;
    c.fillRect(x, y, w, h);
    c.strokeStyle = '#9aa79f';
    c.strokeRect(x, y, w, h);
    if (texto) {
      c.fillStyle = colorTexto || '#17211c';
      c.font = fuente || 'bold 17px system-ui';
      c.textAlign = 'center';
      c.fillText(texto, x + w / 2, y + h / 2 + 6);
      c.textAlign = 'left';
    }
  };
  let y = 72;
  celda(x0, y, anchoCumple, 34, '#f6c177', 'CUMPLEAÑOS', '#17211c', 'bold 14px system-ui');
  celda(xNombre, y, anchoNombre, 34, '#ffffff', '');
  celda(xFactor, y, anchoFactor, 34, '#ffffff', '');
  dias.forEach((f, i) => celda(xDias + i * anchoDia, y, anchoDia, 34, '#ffffff', String(Number(f.slice(8))), '#17211c', 'bold 19px system-ui'));
  celda(xHoras, y, anchoHoras, 34, '#ffffff', '');
  y += 34;
  celda(x0, y, anchoCumple, 32, '#d7e9f5', 'MES · DÍA', '#17211c', 'bold 13px system-ui');
  celda(xNombre, y, anchoNombre, 32, '#f6c177', 'NOMBRE', '#17211c', 'bold 14px system-ui');
  celda(xFactor, y, anchoFactor, 32, '#d7e9f5', '');
  dias.forEach((f, i) => celda(xDias + i * anchoDia, y, anchoDia, 32, '#d7e9f5', DIAS_TXT[DIAS[i]].toUpperCase(), '#17211c', 'bold 14px system-ui'));
  celda(xHoras, y, anchoHoras, 32, '#d7e9f5', 'HORAS', '#17211c', 'bold 13px system-ui');
  y += 32;
  semanaData.personas.forEach((p) => {
    const [mes, dia] = cumplePartes(p);
    celda(x0, y, anchoCumple, 64, colorPersona(p), mes ? mes + ' ' + dia : '', '#17211c', 'bold 14px system-ui');
    celda(xNombre, y, anchoNombre, 64, colorPersona(p), '');
    c.fillStyle = '#17211c';
    c.font = 'bold 21px system-ui';
    c.fillText(p.nombre.slice(0, 24), xNombre + 12, y + 28);
    c.font = '15px system-ui';
    c.fillText(p.jornada === 'parcial' ? 'Parcial' : 'Completo', xNombre + 12, y + 50);
    celda(xFactor, y, anchoFactor, 64, colorPersona(p), factorPersona(p), '#17211c', 'bold 18px system-ui');
    dias.forEach((f, i) => {
      const t = p.turnos[f];
      const pidio = semanaData.peticiones.filter((x) => x.empleado === p.empleado && f >= x.desde && f <= x.hasta);
      const clase = claseCelda(t, pidio).replace('turno-', '');
      const fondo = fondoCelda(p, t, pidio);
      let texto = 'DESCANSO';
      if (t && TURNOS[t.tipo]) texto = t.tipo.toLowerCase();
      else if (t && t.tipo === 'libre') texto = horaCorta(t.inicio) + '-' + horaCorta(t.fin);
      else if (pidio.length) texto = pidio[0].tipo === 'vacaciones' ? 'VACACIONES' : 'DÍA LIBRE';
      celda(xDias + i * anchoDia, y, anchoDia, 64, fondo, texto,
        clase === 'descanso' ? '#ffffff' : '#17211c',
        texto.length > 8 ? 'bold 14px system-ui' : 'bold 20px system-ui');
      if (t && TURNOS[t.tipo]) {
        c.fillStyle = 'rgba(0,0,0,.65)';
        c.font = '600 13px system-ui';
        c.textAlign = 'center';
        c.fillText(TURNOS[t.tipo], xDias + i * anchoDia + anchoDia / 2, y + 52);
        c.textAlign = 'left';
      }
    });
    const ok = p.jornada === 'parcial' ? p.resumen.horas >= 24 : p.resumen.horas === 46;
    celda(xHoras, y, anchoHoras, 64, colorPersona(p),
      p.resumen.horas + '/' + (p.jornada === 'parcial' ? '24' : '46'),
      ok ? '#075c40' : '#8c1414', 'bold 20px system-ui');
    y += 64;
  });
  celda(x0, y, anchoCumple + anchoNombre, 40, '#eef4f0', '');
  c.fillStyle = '#17211c';
  c.font = 'bold 16px system-ui';
  c.fillText('PLANTILLA AUTORIZADA', x0 + 12, y + 26);
  celda(xFactor, y, anchoFactor, 40, '#eef4f0', String(semanaData.personas.length), '#17211c', 'bold 18px system-ui');
  dias.forEach((f, i) => celda(xDias + i * anchoDia, y, anchoDia, 40, '#eef4f0', ''));
  celda(xHoras, y, anchoHoras, 40, '#eef4f0', '');
  const a = document.createElement('a');
  a.download = 'horario-' + semana + '.png';
  a.href = canvas.toDataURL('image/png');
  a.click();
}

function resumenRestricciones(u) {
  if (u.jornada !== 'parcial') return '';
  if (!u.restricciones) return '<span class="badge warn">sin registrar</span>';
  const vigencia = u.restricciones.desde ? 'desde ' + fmtFecha(u.restricciones.desde) + ' · ' : '';
  const dias = DIAS.map((d) => {
    const dia = (u.restricciones.dias || {})[d];
    if (!dia) return '';
    let txt = (dia.turnos || []).join('/');
    if (dia.modo === 'ciertas') txt = dia.desde + '–' + dia.hasta;
    else if (dia.modo === 'todo') txt = 'todo el día';
    return DIAS_TXT[d].slice(0, 3) + ' ' + txt;
  }).filter(Boolean).join(' · ');
  return `<div class="muted">${esc(vigencia + dias)}</div>`;
}

function vistaEquipo() {
  return `<section class="grid">
    <form id="formUsuario" class="card grid">
      <h2>Nueva cuenta</h2>
      <div class="grid grid2">
        <label>Nombre<input name="nombre" required></label>
        <label>Número de empleado<input name="empleado" required inputmode="numeric"></label>
        <label>Rol<select name="rol"><option value="empleado">Empleado</option><option value="gerencia">Gerencia</option></select></label>
        <label>Jornada<select name="jornada"><option value="completo">Completo</option><option value="parcial">Parcial</option></select></label>
        <label>Cumpleaños<input name="cumpleanos" type="date"></label>
        <label>Dev<select name="dev"><option value="no">No</option><option value="si">Sí</option></select></label>
        <label>Color<input name="color" type="color" value="#8fce7a"></label>
      </div>
      <button class="primary grande">Crear cuenta</button>
      <div id="temporal"></div>
    </form>
    <div class="grid grid2">${usuarios.map((u) => `<article class="card grid">
      <div class="row spread" style="background:${colorPersona(u)};margin:-16px -16px 0;padding:12px 16px;border-radius:14px 14px 0 0"><strong>${esc(u.nombre)}</strong><span class="badge">${u.rol === 'gerencia' ? 'Gerencia' : u.jornada === 'parcial' ? 'Parcial' : 'Completo'}${u.dev ? ' · Dev' : ''}</span></div>
      <div class="muted">Empleado ${esc(u.empleado)}${u.activo ? '' : ' · desactivada'}${cumplePartes(u)[0] ? ' · Cumpleaños ' + cumplePartes(u)[0] + ' ' + cumplePartes(u)[1] : ''}</div>
      ${u.rol !== 'gerencia' && !enOperacionFront(u) ? '<span class="badge warn">Fuera de la operación</span>' : ''}
      <details><summary>Color y cumpleaños</summary>
        <div class="grid grid2" style="margin-top:10px">
          <label>Color<input type="color" id="color-${u.id}" value="${colorPersona(u)}"></label>
          <label>Cumpleaños<input type="date" id="cumple-${u.id}" value="${u.cumpleanos ? '2000-' + u.cumpleanos : ''}"></label>
        </div>
        <button data-guardar-persona="${u.id}" style="margin-top:10px">Guardar</button>
      </details>
      ${resumenRestricciones(u)}
      <div class="row">
        <button data-reset="${u.id}">Nueva contraseña temporal</button>
        <button data-activo="${u.id}|${u.activo ? '0' : '1'}">${u.activo ? 'Desactivar' : 'Activar'}</button>
        ${u.rol === 'gerencia' ? '' : `<button data-operacion="${u.id}|${enOperacionFront(u) ? '0' : '1'}">${enOperacionFront(u) ? 'Sacar de la operación' : 'Meter a la operación'}</button>`}
        ${String(u.id) === String(usuario.id) && u.dev ? '' : `<button data-dev="${u.id}|${u.dev ? '0' : '1'}">${u.dev ? 'Quitar Dev' : 'Dar Dev'}</button>`}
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
      <button class="primary grande">Guardar fecha</button>
    </form>
    <div class="grid grid2">${eventos.map((e) => `<article class="card grid"><strong>${esc(e.titulo)}</strong><div>${fmtFecha(e.fecha)}</div>${e.nota ? `<div class="muted">${esc(e.nota)}</div>` : ''}<button class="danger" data-borrar-evento="${e.id}">Borrar</button></article>`).join('') || '<div class="card muted">Sin fechas</div>'}</div>
  </section>`;
}

async function vistaHorarioCompleto() {
  semanaData = soloOperacion(await api('/api/week?semana=' + semana + '&completo=1'));
  contextoSemana = semanaData.contexto || {};
  const dias = DIAS.map((_, i) => sumarDias(semana, i));
  const filas = semanaData.personas.map((p) => `<tr>
      <td class="completo-nombre" style="background:${colorPersona(p)}"><strong>${esc(p.nombre)}</strong>${String(p.empleado) === String(usuario.empleado) ? ' <span class="badge">Tú</span>' : ''}</td>
      ${dias.map((fecha) => {
        const t = p.turnos[fecha];
        const pidio = semanaData.peticiones.filter((x) => x.empleado === p.empleado && fecha >= x.desde && fecha <= x.hasta);
        return `<td class="celda ${claseCelda(t, pidio)}" style="background:${fondoCelda(p, t, pidio)}"><div class="celda-btn">${celdaInterior(t, pidio)}</div></td>`;
      }).join('')}
      <td class="horas-total ${claseHoras(p)}" style="background:${colorPersona(p)}">${p.resumen.horas}<span>/${p.jornada === 'parcial' ? '24 mín.' : '46'}</span></td>
    </tr>`).join('');
  return `<section class="grid">
    <div class="card grid">
      <div class="row spread"><h2>Horario completo</h2>
      <span class="badge ${semanaData.publicado ? 'ok' : 'warn'}">${semanaData.publicado ? 'Publicado' : 'Sin publicar'}</span></div>
      <div class="muted">Semana del ${fmtFecha(semana)} al ${fmtFecha(sumarDias(semana, 6))}</div>
      <div class="semana-nav">
        <button id="semanaAnterior" class="grande">← Anterior</button>
        <button id="semanaSiguiente" class="grande">Siguiente →</button>
      </div>
      <button data-ir="mi-horario" class="grande">Ver mi horario</button>
    </div>
    ${semanaData.publicado && filas ? `<div class="tablewrap completo-wrap"><table class="mapa mapa-completo">
      <thead><tr class="enc-dia"><th class="completo-nombre">NOMBRE</th>${dias.map((f, i) => `<th>${DIAS_TXT[DIAS[i]].slice(0, 3).toUpperCase()}<br>${Number(f.slice(8))}</th>`).join('')}<th>HORAS</th></tr></thead>
      <tbody>${filas}</tbody>
    </table></div>` : '<div class="card muted">Sin publicar</div>'}
  </section>`;
}

async function vistaInicio() {
  semanaData = soloOperacion(await api('/api/week?semana=' + semana));
  contextoSemana = semanaData.contexto || {};
  const yo = semanaData.personas[0];
  const hoy = iso(new Date());
  const proximo = yo && semanaData.publicado
    ? DIAS.map((_, i) => sumarDias(semana, i)).filter((f) => f >= hoy && yo.turnos[f]).map((f) => ({ f, t: yo.turnos[f] }))[0]
    : null;
  const mias = peticiones.filter((p) => p.empleado === usuario.empleado && p.hasta >= hoy);
  return `<section class="grid">
    <div class="card grid proximo-turno" style="background:${colorPersona(usuario)}"><h2>${esc(usuario.nombre)}</h2>
      ${proximo ? `<div class="muted">Próximo turno</div><div class="proximo-grande">${fmtFecha(proximo.f)}</div><div class="proximo-hora">${esc(textoTurno(proximo.t))}</div>` : '<p>Sin próximo turno</p>'}
      <div class="acciones-dobles"><button data-ir="mi-horario" class="primary grande">Ver mi horario</button><button data-ir="peticiones" class="grande">Pedir un día</button></div>
      <button data-ir="horario-completo" class="grande">Ver horario completo</button>
      ${usuario.jornada === 'parcial' ? '<button data-ir="restricciones" class="grande">Mis restricciones</button>' : ''}
    </div>
    <h2>Mis peticiones</h2>
    ${mias.length ? `<div class="grid grid2">${mias.map((p) => tarjetaPeticion(p, true)).join('')}</div>` : '<div class="card muted">Sin peticiones</div>'}
    ${!usuario.dev ? `<details class="card grid"><summary>Dev</summary>
      <form id="formActivarDev" class="grid">
        <label>Código de setup<input name="setupCode" required autocomplete="off"></label>
        <button class="primary">Activar Dev</button>
      </form></details>` : ''}
  </section>`;
}

function vistaPeticiones() {
  const hoy = iso(new Date());
  if (esAdminFront()) {
    const pendientes = peticiones.filter((p) => p.estado === 'pendiente' && p.hasta >= hoy);
    const proximas = peticiones.filter((p) => p.estado !== 'pendiente' && p.hasta >= hoy);
    return `<section class="grid">
      <h2>Por revisar</h2>
      ${pendientes.length ? pendientes.map((p) => tarjetaPeticion(p, true)).join('') : '<div class="card muted">Sin pendientes</div>'}
      <h2>Próximas aprobadas</h2>
      ${proximas.length ? proximas.map((p) => tarjetaPeticion(p, false)).join('') : '<div class="card muted">Sin peticiones</div>'}
    </section>`;
  }
  const mias = peticiones.filter((p) => p.empleado === usuario.empleado);
  const otros = peticiones.filter((p) => p.empleado !== usuario.empleado && p.hasta >= hoy);
  return `<section class="grid">
    <form id="formPeticion" class="card grid">
      <h2>Pedir día libre o vacaciones</h2>
      <div class="fila-deslizable">
        <button type="button" data-rapido="hoy">Hoy</button>
        <button type="button" data-rapido="manana">Mañana</button>
        <button type="button" data-rapido="sabado">Este sábado</button>
        <button type="button" data-rapido="domingo">Este domingo</button>
      </div>
      <div class="grid grid2">
        <label>Tipo<select name="tipo"><option value="dia-libre">Día libre</option><option value="vacaciones">Vacaciones</option></select></label>
        <label>Desde<input name="desde" type="date" required></label>
        <label>Hasta<input name="hasta" type="date"></label>
        <label>Nota<input name="nota"></label>
      </div>
      <div id="duplicados" class="alert"></div>
      <button class="primary grande">Enviar petición</button>
    </form>
    <h2>Mis peticiones</h2>
    ${mias.length ? `<div class="grid grid2">${mias.map((p) => tarjetaPeticion(p, true)).join('')}</div>` : '<div class="card muted">Sin peticiones</div>'}
    <h2>Ya pidieron estos días</h2>
    ${otros.length ? `<div class="grid grid2">${otros.map((p) => tarjetaPeticion(p, false)).join('')}</div>` : '<div class="card muted">Sin peticiones</div>'}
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
        <div class="muted">Turnos</div>
        <div class="checks">${check('ninguno', 'Ninguno')}${check('todos', 'Todos')}${check('T1', 'T1')}${check('T2', 'T2')}${check('T3', 'T3')}</div>
      </div>
      <div>
        <div class="muted">Horario</div>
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
      <label>Desde<input type="date" name="desde" value="${esc(data.desde || iso(new Date()))}" required></label>
      ${data.restricciones ? `<div class="row"><span class="badge ${data.desde && data.desde > iso(new Date()) ? 'warn' : 'ok'}">${data.desde && data.desde > iso(new Date()) ? 'Empiezan el ' + fmtFecha(data.desde) : 'Vigentes'}</span>
      <button type="button" class="danger" id="quitarRestricciones">Quitar mis restricciones</button></div>` : ''}
    </div>
    ${DIAS.map(fila).join('')}
    <div class="barra-guardar"><button class="primary grande">Guardar restricciones</button></div>
  </form>`;
}

function enlazar() {
  document.querySelectorAll('[data-modo-cuenta]').forEach((b) => {
    b.onclick = () => cambiarModo(b.dataset.modoCuenta);
  });
  const formActivarDev = document.getElementById('formActivarDev');
  if (formActivarDev) formActivarDev.onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try {
      await api('/api/dev/activar', { method: 'POST', body: f });
      usuario.dev = true;
      toast('Dev activado');
      await cambiarModo('dev');
    } catch (err) { toast(err.message); }
  };
  document.querySelectorAll('[data-tienda-dev]').forEach((b) => {
    b.onclick = async () => {
      tiendaDev = b.dataset.tiendaDev;
      localStorage.setItem('ht_tienda_dev', tiendaDev);
      try {
        await refrescarUsuario();
        vista = 'dev';
        await cargarBase();
        pintar();
      } catch (err) { toast(err.message); }
    };
  });
  document.querySelectorAll('[data-caja-tienda]').forEach((b) => {
    b.onclick = async () => {
      const [tienda, activa] = b.dataset.cajaTienda.split('|');
      try {
        await api('/api/tienda/caja', { method: 'PUT', body: { tienda, cajaActivada: activa === '1' } });
        await refrescarUsuario();
        await cargarBase();
        toast('Guardado');
        pintar();
      } catch (err) { toast(err.message); }
    };
  });
  document.querySelectorAll('[data-dev]').forEach((b) => {
    b.onclick = async () => {
      const [id, dev] = b.dataset.dev.split('|');
      try {
        await api('/api/users/' + id, { method: 'PATCH', body: { dev: dev === '1' } });
        await cargarBase();
        toast(dev === '1' ? 'Dev activado' : 'Dev quitado');
        pintar();
      } catch (err) { toast(err.message); }
    };
  });

  const desvMesInput = document.getElementById('desvMes');
  if (desvMesInput) desvMesInput.onchange = () => { desvMes = desvMesInput.value; desvFecha = desvMes + '-01'; pintar(); };
  const desvFechaInput = document.getElementById('desvFecha');
  if (desvFechaInput) desvFechaInput.onchange = () => { desvFecha = desvFechaInput.value; desvMes = desvFecha.slice(0, 7); pintar(); };
  document.querySelectorAll('[data-desv-tipo]').forEach((b) => {
    b.onclick = () => { desvTipo = b.dataset.desvTipo; repintarMismoLugar(); };
  });
  const formEncargado = document.getElementById('formEncargado');
  if (formEncargado) formEncargado.onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try {
      await api('/api/desviaciones/encargado', { method: 'PUT', body: { mes: desvMes, empleado: f.empleado } });
      toast('Encargado guardado'); pintar();
    } catch (err) { toast(err.message); }
  };
  const formDesviacion = document.getElementById('formDesviacion');
  if (formDesviacion) formDesviacion.onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try {
      await api('/api/desviaciones', { method: 'POST', body: { ...f, fecha: desvFecha, tipo: desvTipo } });
      toast('Registro guardado'); pintar();
    } catch (err) { toast(err.message); }
  };
  document.querySelectorAll('[data-desv-estado]').forEach((b) => {
    b.onclick = async () => {
      const [id, estado] = b.dataset.desvEstado.split('|');
      try { await api(`/api/desviaciones/${id}/estado`, { method: 'POST', body: { estado } }); pintar(); }
      catch (err) { toast(err.message); }
    };
  });
  document.querySelectorAll('[data-desv-borrar]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('¿Borrar este registro?')) return;
      try { await api(`/api/desviaciones/${b.dataset.desvBorrar}`, { method: 'DELETE' }); pintar(); }
      catch (err) { toast(err.message); }
    };
  });
  document.querySelectorAll('[data-desv-editar]').forEach((b) => {
    b.onclick = async () => {
      const [id, monto, zeta] = b.dataset.desvEditar.split('|');
      const nuevoMonto = prompt('Monto ($)', monto);
      if (nuevoMonto === null) return;
      const body = { monto: nuevoMonto };
      if (zeta) {
        const nuevaZeta = prompt('No. Zeta', zeta);
        if (nuevaZeta === null) return;
        body.noZeta = nuevaZeta;
      }
      try { await api(`/api/desviaciones/${id}`, { method: 'PATCH', body }); pintar(); }
      catch (err) { toast(err.message); }
    };
  });
  const desactivarCaja = document.getElementById('desactivarCaja');
  if (desactivarCaja) desactivarCaja.onclick = async () => {
    try {
      await api('/api/tienda/caja', { method: 'PUT', body: { cajaActivada: false } });
      usuario.cajaActivada = false;
      vista = 'dashboard';
      pintar();
    } catch (err) { toast(err.message); }
  };
  const formCajaOtraTienda = document.getElementById('formCajaOtraTienda');
  if (formCajaOtraTienda) formCajaOtraTienda.onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try {
      await api('/api/tienda/caja', { method: 'PUT', body: { tienda: f.tienda, setupCode: f.setupCode, cajaActivada: f.cajaActivada !== 'no' } });
      toast('Guardado');
    } catch (err) { toast(err.message); }
  };
  const salirMas = document.getElementById('salirMas');
  if (salirMas) salirMas.onclick = () => document.getElementById('salir').click();
  document.querySelectorAll('[data-dia]').forEach((b) => {
    b.onclick = () => { diaSel = Number(b.dataset.dia); repintarMismoLugar(); };
  });
  document.querySelectorAll('[data-modo]').forEach((b) => {
    b.onclick = () => { modoHorario = b.dataset.modo; repintarMismoLugar(); };
  });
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
      toast(data.omitidos.length ? `Copiados ${data.copiados}; omitidos ${data.omitidos.length} por restricciones, descanso, transporte o peticiones` : 'Semana copiada');
      pintar();
    } catch (e) { toast(e.message); }
  };
  const imagen = document.getElementById('descargarImagen');
  if (imagen) imagen.onclick = descargarImagen;
  const texto = document.getElementById('copiarTexto');
  if (texto) texto.onclick = async () => { await navigator.clipboard.writeText(textoHorario()); toast('Horario copiado'); };
  document.querySelectorAll('[data-pincel]').forEach((b) => {
    b.onclick = () => { pincel = b.dataset.pincel; repintarMismoLugar(); };
  });
  pintarCeldaPorClave = {};
  document.querySelectorAll('[data-turno]').forEach((b) => {
    const [empleado, fecha] = b.dataset.turno.split('|');
    const pintarCelda = async () => {
      const persona = semanaData.personas.find((p) => p.empleado === empleado);
      const turno = pincel === 'rotar' ? siguienteTurno(persona, fecha) : { tipo: pincel };
      const motivo = motivoTurno(persona, fecha, turno);
      if (motivo) return toast(motivo);
      if (await guardarTurno(empleado, fecha, turno, true)) {
        const t = turno.tipo === 'descanso' ? null : turno;
        document.querySelectorAll(`[data-turno="${empleado}|${fecha}"]`).forEach((el) => {
          el.innerHTML = celdaInterior(t, []);
          el.title = textoTurno(t);
          el.className = el.className.replace(/turno-\w+/, claseCelda(t, []));
          el.style.background = fondoCelda(persona, t, []);
          const td = el.closest('td');
          if (td) { td.className = 'celda ' + claseCelda(t, []); td.style.background = fondoCelda(persona, t, []); }
        });
      }
    };
    pintarCeldaPorClave[empleado + '|' + fecha] = pintarCelda;
    b.onpointerdown = (e) => { e.preventDefault(); pintando = true; pintarCelda(); };
    b.onpointerenter = () => { if (pintando && pincel !== 'rotar') pintarCelda(); };
  });
  document.onpointermove = (e) => {
    if (!pintando || pincel === 'rotar' || e.pointerType === 'mouse') return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const boton = el && el.closest ? el.closest('[data-turno]') : null;
    if (boton && pintarCeldaPorClave[boton.dataset.turno]) pintarCeldaPorClave[boton.dataset.turno]();
  };
  document.onpointerup = () => { if (pintando) { pintando = false; if (vista === 'horario') repintarMismoLugar(); } };
  document.querySelectorAll('[data-libre]').forEach((b) => {
    b.onclick = () => {
      const [empleado, fecha] = b.dataset.libre.split('|');
      abrirTurno(empleado, fecha);
    };
  });
  const generar = async () => {
    try {
      const data = await api('/api/week/propuestas', { method: 'POST', body: { semana, metasParciales } });
      propuestas = data.propuestas;
      if (data.metasParciales) metasParciales = data.metasParciales;
      contextoPropuestas = data.contexto || {};
      pintar();
    } catch (e) { toast(e.message); }
  };
  const proponer = document.getElementById('proponer');
  if (proponer) proponer.onclick = () => {
    const panel = document.getElementById('panelMetas');
    if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else generar();
  };
  const generarBtn = document.getElementById('generarPropuestas');
  if (generarBtn) generarBtn.onclick = generar;
  document.querySelectorAll('[data-meta]').forEach((b) => {
    b.onclick = async () => {
      const [empleado, tipo] = b.dataset.meta.split('|');
      metasParciales[empleado] = { tipo, horas: tipo === '46' ? 46 : 24 };
      repintarMismoLugar();
      try {
        const data = await api('/api/week/metas', { method: 'PUT', body: { semana, metasParciales } });
        metasParciales = data.metasParciales;
      } catch (e) { toast(e.message); }
    };
  });
  document.querySelectorAll('[data-mini-turno]').forEach((b) => {
    b.onclick = () => {
      const [idx, empleado, fecha] = b.dataset.miniTurno.split('|');
      abrirTurnoPropuesta(Number(idx), empleado, fecha);
    };
  });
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
      const f = Object.fromEntries(new FormData(e.target));
      const data = await api('/api/users', { method: 'POST', body: { ...f, dev: f.dev === 'si' } });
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
  document.querySelectorAll('[data-operacion]').forEach((b) => {
    b.onclick = async () => {
      const [id, enOp] = b.dataset.operacion.split('|');
      await api('/api/users/' + id, { method: 'PATCH', body: { enOperacion: enOp === '1' } });
      await cargarBase();
      toast(enOp === '1' ? 'Ya cuenta en la operación' : 'Ya no cuenta en la operación');
      pintar();
    };
  });
  document.querySelectorAll('[data-guardar-persona]').forEach((b) => {
    b.onclick = async () => {
      const id = b.dataset.guardarPersona;
      await api('/api/users/' + id, { method: 'PATCH', body: {
        color: document.getElementById('color-' + id).value,
        cumpleanos: document.getElementById('cumple-' + id).value
      } });
      await cargarBase();
      toast('Guardado');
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
    formPeticion.querySelectorAll('[data-rapido]').forEach((b) => {
      b.onclick = () => {
        const hoy = new Date();
        const delta = { hoy: 0, manana: 1, sabado: (6 - hoy.getDay() + 7) % 7, domingo: (0 - hoy.getDay() + 7) % 7 }[b.dataset.rapido];
        const fecha = sumarDias(iso(hoy), delta);
        formPeticion.querySelector('input[name="desde"]').value = fecha;
        formPeticion.querySelector('input[name="hasta"]').value = fecha;
        formPeticion.querySelectorAll('[data-rapido]').forEach((x) => x.classList.toggle('active', x === b));
        revisar();
      };
    });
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
    formRestricciones.onchange = (e) => {
      const nombre = e.target.name || '';
      const diaTurno = DIAS.find((d) => nombre === d + '-turno');
      if (diaTurno && e.target.checked) {
        const casillas = [...formRestricciones.querySelectorAll(`input[name="${diaTurno}-turno"]`)];
        if (e.target.value === 'ninguno' || e.target.value === 'todos') {
          casillas.forEach((c) => { if (c !== e.target) c.checked = false; });
        } else {
          casillas.forEach((c) => { if (c.value === 'ninguno' || c.value === 'todos') c.checked = false; });
        }
      }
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
        const especificos = ['T1', 'T2', 'T3'].filter((t) => turnos.includes(t));
        dias[dia] = {
          turnos: modo === 'todo' ? ['todos']
            : turnos.includes('ninguno') ? ['ninguno']
              : especificos.length ? especificos
                : turnos.includes('todos') ? ['todos'] : ['ninguno'],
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
