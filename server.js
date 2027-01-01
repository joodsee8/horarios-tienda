const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const path = require('path');
const { MongoClient, ObjectId } = require('mongodb');
const {
  TURNOS, DIAS, validarRestriccion, normalizarRestricciones, resumenSemana,
  horasTurno, enOperacion, validarCandidatoReglasDuras, violacionesReglasDuras,
  normalizarMetasParciales
} = require('./lib/logic');
const { REGLAS_BASE, generarPropuestas } = require('./lib/propuestas');
const {
  TIPOS_DESVIACION, cajaActivada, mesDe, esEncargadoDelMes, puedeRegistrarA,
  puedeVerDesviacionesDe, personasEnTurno, resumenDesviaciones
} = require('./lib/desviaciones');
const { tieneMarcaDev, modoDevActivo, esAdmin } = require('./lib/permisos');
const { ICONOS } = require('./lib/iconos');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || '';
const SETUP_CODE = process.env.SETUP_CODE || '';
let db = null;
let mongoError = '';

app.use(express.json({ limit: '256kb' }));
const origenes = (process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors({
  origin(origin, cb) {
    if (!origin || !origenes.length || origenes.includes(origin)) return cb(null, true);
    return cb(new Error('Origen no permitido'));
  }
}));
Object.entries(ICONOS).forEach(([nombre, base64]) => {
  const png = Buffer.from(base64, 'base64');
  app.get('/' + nombre, (req, res) => {
    res.set({
      'Content-Type': 'image/png',
      'Content-Length': png.length,
      'Cache-Control': 'public, max-age=604800, immutable'
    });
    return res.send(png);
  });
});
app.use(express.static(path.join(__dirname, 'public')));

async function conectarMongo() {
  if (!process.env.MONGODB_URI) {
    mongoError = 'Falta MONGODB_URI';
    return;
  }
  try {
    const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
    await client.connect();
    db = client.db(process.env.MONGODB_DB || 'horarios_tienda');
    await db.collection('users').createIndex({ tienda: 1, empleado: 1 }, { unique: true });
    await db.collection('shifts').createIndex({ tienda: 1, semana: 1, empleado: 1, fecha: 1 }, { unique: true });
    await db.collection('weeks').createIndex({ tienda: 1, semana: 1 }, { unique: true });
    await db.collection('restrictions').createIndex({ tienda: 1, empleado: 1 }, { unique: true });
    await db.collection('conciliaciones').createIndex({ tienda: 1, mes: 1 }, { unique: true });
    await db.collection('desviaciones').createIndex({ tienda: 1, fecha: 1, empleado: 1 });
    mongoError = '';
  } catch (e) {
    const msg = String(e.message || '');
    if (/auth|bad auth|authentication failed/i.test(msg)) mongoError = 'Mongo rechazó el usuario o la contraseña de la URI';
    else if (/whitelist|IP|Could not connect to any servers|timed out|ETIMEDOUT/i.test(msg)) mongoError = 'Mongo no aceptó la conexión: revisa Network Access en Atlas (0.0.0.0/0)';
    else if (/Invalid connection string|Invalid scheme|must start with/i.test(msg)) mongoError = 'La MONGODB_URI tiene un formato inválido';
    else if (/ENOTFOUND|querySrv/i.test(msg)) mongoError = 'No se encontró el servidor de Mongo: revisa el host de la URI';
    else mongoError = 'No se pudo conectar a MongoDB';
    console.error(mongoError, e.message);
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return salt + ':' + hash;
}

function verificarPassword(password, guardado) {
  const [salt, hash] = String(guardado || '').split(':');
  if (!salt || !hash) return false;
  const intento = crypto.scryptSync(password, salt, 64);
  const real = Buffer.from(hash, 'hex');
  return intento.length === real.length && crypto.timingSafeEqual(intento, real);
}

function firmar(payload) {
  const cuerpo = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 1000 * 60 * 60 * 24 * 14 })).toString('base64url');
  const firma = crypto.createHmac('sha256', JWT_SECRET).update(cuerpo).digest('base64url');
  return cuerpo + '.' + firma;
}

function verificarToken(token) {
  const [cuerpo, firma] = String(token || '').split('.');
  if (!cuerpo || !firma || !JWT_SECRET) return null;
  const esperada = crypto.createHmac('sha256', JWT_SECRET).update(cuerpo).digest('base64url');
  if (firma.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) return null;
  try {
    const payload = JSON.parse(Buffer.from(cuerpo, 'base64url').toString());
    return payload.exp > Date.now() ? payload : null;
  } catch {
    return null;
  }
}

function passwordTemporal() {
  return crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, 'x') + Math.floor(10 + Math.random() * 90);
}

function usuarioPublico(u) {
  return {
    id: String(u._id), tienda: u.tienda, empleado: u.empleado, nombre: u.nombre,
    rol: u.rol, jornada: u.jornada, activo: u.activo !== false,
    color: u.color || '', cumpleanos: u.cumpleanos || '',
    enOperacion: enOperacion(u), dev: tieneMarcaDev(u), cajaActivada: u.cajaActivada !== false,
    debeCambiarPassword: !!u.debeCambiarPassword
  };
}

function requiereDb(req, res, next) {
  if (!db) return res.status(503).json({ error: mongoError || 'Base de datos no disponible' });
  return next();
}

async function auth(req, res, next) {
  if (!db) return res.status(503).json({ error: mongoError || 'Base de datos no disponible' });
  const payload = verificarToken((req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  if (!payload) return res.status(401).json({ error: 'Sesión no válida' });
  const user = await db.collection('users').findOne({ _id: new ObjectId(payload.sub), activo: { $ne: false } });
  if (!user) return res.status(401).json({ error: 'Sesión no válida' });
  req.modoDev = modoDevActivo(user, req.headers['x-modo']);
  req.tiendaActiva = req.modoDev && texto(req.headers['x-tienda'], 20)
    ? texto(req.headers['x-tienda'], 20) : user.tienda;
  req.esAdmin = esAdmin(user, req.modoDev ? 'dev' : 'empleado');
  user.modoDev = req.modoDev;
  user.esAdmin = req.esAdmin;
  user.cajaActivada = cajaActivada(await db.collection('settings').findOne({ tienda: req.tiendaActiva }));
  req.user = user;
  if (user.debeCambiarPassword && req.path !== '/api/change-password' && req.path !== '/api/me') {
    return res.status(403).json({ error: 'Cambia tu contraseña temporal', debeCambiarPassword: true });
  }
  return next();
}

function tiendaDe(req) {
  return req.tiendaActiva || req.user.tienda;
}

function soloGerencia(req, res, next) {
  if (!req.esAdmin) return res.status(403).json({ error: 'Solo gerencia o Dev' });
  return next();
}

function soloDev(req, res, next) {
  if (!req.modoDev) return res.status(403).json({ error: 'Solo Dev' });
  return next();
}

function requiereCaja(req, res, next) {
  if (req.user.cajaActivada === false) return res.status(404).json({ error: 'Ruta no encontrada' });
  return next();
}

function texto(v, max) {
  return String(v || '').trim().slice(0, max || 80);
}

function fechaValida(v) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v + 'T12:00:00Z'));
}

function colorValido(v) {
  return /^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v).toLowerCase() : '';
}

function cumpleanosValido(v) {
  const s = String(v || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s) && fechaValida(s)) return s.slice(5);
  if (/^\d{2}-\d{2}$/.test(s) && fechaValida('2024-' + s)) return s;
  return '';
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, mongo: !!db, ...(db ? {} : { detalle: mongoError || 'Conectando' }) });
});

app.get('/api/setup-status', requiereDb, async (req, res) => {
  const gerencia = await db.collection('users').countDocuments({ rol: 'gerencia' });
  res.json({ necesitaSetup: gerencia === 0 });
});

app.post('/api/setup', requiereDb, async (req, res) => {
  if (!SETUP_CODE || req.body.setupCode !== SETUP_CODE) return res.status(403).json({ error: 'Código de setup no válido' });
  if (!JWT_SECRET) return res.status(500).json({ error: 'Falta JWT_SECRET' });
  const tienda = texto(req.body.tienda, 20);
  const empleado = texto(req.body.empleado, 30);
  const nombre = texto(req.body.nombre, 80);
  if (!tienda || !empleado || !nombre) return res.status(400).json({ error: 'Faltan tienda, número de empleado o nombre' });
  const existe = await db.collection('users').countDocuments({ tienda, rol: 'gerencia' });
  if (existe) return res.status(409).json({ error: 'Esa tienda ya tiene gerencia' });
  const conCaja = req.body.cajaActivada !== false && req.body.cajaActivada !== 'false';
  const temporal = passwordTemporal();
  const doc = {
    tienda, empleado, nombre, rol: 'gerencia', jornada: 'completo', activo: true,
    passwordHash: hashPassword(temporal), debeCambiarPassword: true, creado: new Date()
  };
  try {
    const r = await db.collection('users').insertOne(doc);
    await db.collection('settings').updateOne(
      { tienda }, { $set: { tienda, cajaActivada: conCaja } }, { upsert: true }
    );
    return res.status(201).json({ usuario: usuarioPublico({ ...doc, _id: r.insertedId, cajaActivada: conCaja }), passwordTemporal: temporal });
  } catch {
    return res.status(409).json({ error: 'Ese número de empleado ya existe en la tienda' });
  }
});

app.post('/api/login', requiereDb, async (req, res) => {
  if (!JWT_SECRET) return res.status(500).json({ error: 'Falta JWT_SECRET' });
  const user = await db.collection('users').findOne({
    tienda: texto(req.body.tienda, 20), empleado: texto(req.body.empleado, 30), activo: { $ne: false }
  });
  if (!user || !verificarPassword(String(req.body.password || ''), user.passwordHash)) {
    return res.status(401).json({ error: 'Tienda, empleado o contraseña no válidos' });
  }
  user.cajaActivada = cajaActivada(await db.collection('settings').findOne({ tienda: user.tienda }));
  return res.json({ token: firmar({ sub: String(user._id) }), usuario: usuarioPublico(user) });
});

app.get('/api/me', auth, (req, res) => res.json({
  usuario: { ...usuarioPublico(req.user), modoDev: req.modoDev, tiendaActiva: tiendaDe(req), esAdmin: req.esAdmin }
}));

app.post('/api/dev/activar', auth, async (req, res) => {
  if (!SETUP_CODE || req.body.setupCode !== SETUP_CODE) {
    return res.status(403).json({ error: 'Código de setup no válido' });
  }
  await db.collection('users').updateOne({ _id: req.user._id }, { $set: { dev: true } });
  return res.json({ ok: true, dev: true });
});

app.get('/api/dev/tiendas', auth, soloDev, async (req, res) => {
  const [users, ajustes] = await Promise.all([
    db.collection('users').find({}).sort({ tienda: 1, nombre: 1 }).toArray(),
    db.collection('settings').find({}).toArray()
  ]);
  const porTienda = new Map();
  for (const u of users) {
    if (!porTienda.has(u.tienda)) porTienda.set(u.tienda, { tienda: u.tienda, cuentas: 0, gerencias: [], cajaActivada: true });
    const t = porTienda.get(u.tienda);
    t.cuentas += 1;
    if (u.rol === 'gerencia') t.gerencias.push(u.nombre);
  }
  for (const a of ajustes) {
    if (!porTienda.has(a.tienda)) porTienda.set(a.tienda, { tienda: a.tienda, cuentas: 0, gerencias: [], cajaActivada: true });
    porTienda.get(a.tienda).cajaActivada = cajaActivada(a);
  }
  return res.json({ tiendas: [...porTienda.values()].sort((a, b) => String(a.tienda).localeCompare(String(b.tienda))) });
});

app.post('/api/change-password', auth, async (req, res) => {
  const nueva = String(req.body.nueva || '');
  if (nueva.length < 8) return res.status(400).json({ error: 'La contraseña nueva necesita al menos 8 caracteres' });
  if (!req.user.debeCambiarPassword && !verificarPassword(String(req.body.actual || ''), req.user.passwordHash)) {
    return res.status(401).json({ error: 'Contraseña actual no válida' });
  }
  await db.collection('users').updateOne(
    { _id: req.user._id },
    { $set: { passwordHash: hashPassword(nueva), debeCambiarPassword: false } }
  );
  return res.json({ ok: true });
});

app.put('/api/tienda/caja', auth, soloGerencia, async (req, res) => {
  const tienda = texto(req.body.tienda, 20) || tiendaDe(req);
  const propia = tienda === req.user.tienda;
  if (!req.modoDev && (!propia || req.user.cajaActivada === false) && (!SETUP_CODE || req.body.setupCode !== SETUP_CODE)) {
    return res.status(403).json({ error: 'Código de setup no válido' });
  }
  const conCaja = req.body.cajaActivada !== false && req.body.cajaActivada !== 'false';
  await db.collection('settings').updateOne(
    { tienda }, { $set: { tienda, cajaActivada: conCaja } }, { upsert: true }
  );
  return res.json({ ok: true, tienda, cajaActivada: conCaja });
});

app.get('/api/users', auth, soloGerencia, async (req, res) => {
  const users = await db.collection('users').find({ tienda: tiendaDe(req) }).sort({ nombre: 1 }).toArray();
  const restricciones = await db.collection('restrictions').find({ tienda: tiendaDe(req) }).toArray();
  const porEmpleado = Object.fromEntries(restricciones.map((r) => [r.empleado, r]));
  res.json({
    usuarios: users.map((u) => ({
      ...usuarioPublico(u),
      restricciones: u.jornada === 'parcial' && porEmpleado[u.empleado]
        ? { dias: porEmpleado[u.empleado].dias, desde: porEmpleado[u.empleado].desde || '' }
        : (u.jornada === 'parcial' ? null : undefined)
    }))
  });
});

app.post('/api/users', auth, soloGerencia, async (req, res) => {
  const empleado = texto(req.body.empleado, 30);
  const nombre = texto(req.body.nombre, 80);
  const rol = req.body.rol === 'gerencia' ? 'gerencia' : 'empleado';
  const jornada = req.body.jornada === 'parcial' ? 'parcial' : 'completo';
  if (!empleado || !nombre) return res.status(400).json({ error: 'Faltan número de empleado o nombre' });
  const temporal = passwordTemporal();
  const doc = {
    tienda: tiendaDe(req), empleado, nombre, rol, jornada, activo: true, dev: req.body.dev === true,
    color: colorValido(req.body.color), cumpleanos: cumpleanosValido(req.body.cumpleanos),
    passwordHash: hashPassword(temporal), debeCambiarPassword: true, creado: new Date()
  };
  try {
    const r = await db.collection('users').insertOne(doc);
    return res.status(201).json({ usuario: usuarioPublico({ ...doc, _id: r.insertedId, cajaActivada: req.user.cajaActivada }), passwordTemporal: temporal });
  } catch {
    return res.status(409).json({ error: 'Ese número de empleado ya existe en la tienda' });
  }
});

app.patch('/api/users/:id', auth, soloGerencia, async (req, res) => {
  const cambios = {};
  if (req.body.nombre !== undefined) cambios.nombre = texto(req.body.nombre, 80);
  if (req.body.jornada !== undefined) cambios.jornada = req.body.jornada === 'parcial' ? 'parcial' : 'completo';
  if (req.body.rol !== undefined) cambios.rol = req.body.rol === 'gerencia' ? 'gerencia' : 'empleado';
  if (req.body.activo !== undefined) cambios.activo = !!req.body.activo;
  if (req.body.color !== undefined) cambios.color = colorValido(req.body.color);
  if (req.body.cumpleanos !== undefined) cambios.cumpleanos = cumpleanosValido(req.body.cumpleanos);
  if (req.body.enOperacion !== undefined) cambios.enOperacion = !!req.body.enOperacion;
  if (req.body.dev !== undefined) {
    if (!req.modoDev && req.user.rol !== 'gerencia') return res.status(403).json({ error: 'Solo gerencia o Dev' });
    if (String(req.user._id) === String(req.params.id) && !req.body.dev) {
      return res.status(400).json({ error: 'No puedes quitarte Dev' });
    }
    cambios.dev = !!req.body.dev;
  }
  const r = await db.collection('users').updateOne(
    { _id: new ObjectId(req.params.id), tienda: tiendaDe(req) }, { $set: cambios }
  );
  if (!r.matchedCount) return res.status(404).json({ error: 'Cuenta no encontrada' });
  return res.json({ ok: true });
});

app.post('/api/users/:id/reset-password', auth, soloGerencia, async (req, res) => {
  const temporal = passwordTemporal();
  const r = await db.collection('users').updateOne(
    { _id: new ObjectId(req.params.id), tienda: tiendaDe(req) },
    { $set: { passwordHash: hashPassword(temporal), debeCambiarPassword: true } }
  );
  if (!r.matchedCount) return res.status(404).json({ error: 'Cuenta no encontrada' });
  return res.json({ passwordTemporal: temporal });
});

app.get('/api/events', auth, async (req, res) => {
  const eventos = await db.collection('events').find({ tienda: tiendaDe(req) }).sort({ fecha: 1 }).toArray();
  res.json({ eventos: eventos.map((e) => ({ id: String(e._id), fecha: e.fecha, titulo: e.titulo, nota: e.nota || '' })) });
});

app.post('/api/events', auth, soloGerencia, async (req, res) => {
  if (!fechaValida(req.body.fecha) || !texto(req.body.titulo, 100)) {
    return res.status(400).json({ error: 'Falta fecha o título' });
  }
  const doc = { tienda: tiendaDe(req), fecha: req.body.fecha, titulo: texto(req.body.titulo, 100), nota: texto(req.body.nota, 200) };
  const r = await db.collection('events').insertOne(doc);
  return res.status(201).json({ evento: { id: String(r.insertedId), ...doc } });
});

app.delete('/api/events/:id', auth, soloGerencia, async (req, res) => {
  await db.collection('events').deleteOne({ _id: new ObjectId(req.params.id), tienda: tiendaDe(req) });
  res.json({ ok: true });
});

app.get('/api/requests', auth, async (req, res) => {
  const todas = await db.collection('requests').find({ tienda: tiendaDe(req) }).sort({ desde: 1 }).toArray();
  const cuentas = await db.collection('users').find({ tienda: tiendaDe(req) }).toArray();
  const fuera = new Set(cuentas.filter((u) => !enOperacion(u)).map((u) => u.empleado));
  const operacion = todas.filter((p) => !fuera.has(p.empleado) && enOperacion({ nombre: p.nombre }));
  const visibles = req.esAdmin
    ? operacion
    : operacion.filter((p) => p.empleado === req.user.empleado || p.hasta >= new Date().toISOString().slice(0, 10));
  res.json({
    peticiones: visibles.map((p) => ({
      id: String(p._id), empleado: p.empleado, nombre: p.nombre,
      rol: (cuentas.find((u) => u.empleado === p.empleado) || {}).rol || 'empleado', tipo: p.tipo,
      desde: p.desde, hasta: p.hasta, nota: p.nota || '', estado: p.estado, creada: p.creada
    }))
  });
});

app.post('/api/requests', auth, async (req, res) => {
  if (tiendaDe(req) !== req.user.tienda) return res.status(403).json({ error: 'Cambia a modo Empleado' });
  if (!enOperacion(req.user)) return res.status(403).json({ error: 'Gerencia no cuenta en el horario' });
  const desde = req.body.desde;
  const hasta = req.body.hasta || desde;
  if (!fechaValida(desde) || !fechaValida(hasta) || hasta < desde) return res.status(400).json({ error: 'Fechas no válidas' });
  const doc = {
    tienda: req.user.tienda, empleado: req.user.empleado, nombre: req.user.nombre,
    tipo: req.body.tipo === 'vacaciones' ? 'vacaciones' : 'dia-libre',
    desde, hasta, nota: texto(req.body.nota, 200), estado: 'pendiente', creada: new Date()
  };
  const r = await db.collection('requests').insertOne(doc);
  return res.status(201).json({ peticion: { id: String(r.insertedId), ...doc } });
});

app.post('/api/requests/:id/decide', auth, soloGerencia, async (req, res) => {
  const filtro = { _id: new ObjectId(req.params.id), tienda: tiendaDe(req) };
  if (req.body.decision === 'rechazar') {
    await db.collection('requests').deleteOne(filtro);
    return res.json({ ok: true, borrada: true });
  }
  if (req.body.decision !== 'aprobar') return res.status(400).json({ error: 'Decisión no válida' });
  const r = await db.collection('requests').updateOne(filtro, { $set: { estado: 'aprobada' } });
  if (!r.matchedCount) return res.status(404).json({ error: 'Petición no encontrada' });
  return res.json({ ok: true });
});

app.delete('/api/requests/:id', auth, async (req, res) => {
  await db.collection('requests').deleteOne({
    _id: new ObjectId(req.params.id), tienda: req.user.tienda, empleado: req.user.empleado
  });
  res.json({ ok: true });
});

app.get('/api/restrictions/me', auth, async (req, res) => {
  const r = await db.collection('restrictions').findOne({ tienda: req.user.tienda, empleado: req.user.empleado });
  res.json({ restricciones: r ? r.dias : null, desde: r ? (r.desde || '') : '' });
});

app.put('/api/restrictions/me', auth, async (req, res) => {
  if (req.user.jornada !== 'parcial' || !enOperacion(req.user)) return res.status(403).json({ error: 'Solo empleados parciales' });
  const normalizadas = normalizarRestricciones({ dias: req.body.dias, desde: req.body.desde });
  if (!normalizadas || DIAS.some((d) => !normalizadas.dias[d])) {
    return res.status(400).json({ error: 'Faltan restricciones de algún día' });
  }
  const dias = normalizadas.dias;
  const hoyMx = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
  const desde = fechaValida(req.body.desde) ? req.body.desde : hoyMx;
  await db.collection('restrictions').updateOne(
    { tienda: req.user.tienda, empleado: req.user.empleado },
    { $set: { tienda: req.user.tienda, empleado: req.user.empleado, dias, desde, actualizada: new Date() } },
    { upsert: true }
  );
  return res.json({ ok: true, desde });
});

app.delete('/api/restrictions/me', auth, async (req, res) => {
  await db.collection('restrictions').deleteOne({ tienda: req.user.tienda, empleado: req.user.empleado });
  return res.json({ ok: true });
});

async function datosSemana(tienda, semana) {
  const [users, shifts, week, restrictions, requests] = await Promise.all([
    db.collection('users').find({ tienda, activo: { $ne: false } }).sort({ nombre: 1 }).toArray(),
    db.collection('shifts').find({ tienda, semana }).toArray(),
    db.collection('weeks').findOne({ tienda, semana }),
    db.collection('restrictions').find({ tienda }).toArray(),
    db.collection('requests').find({ tienda }).toArray()
  ]);
  return { users, shifts, week, restrictions, requests };
}

app.get('/api/week', auth, async (req, res) => {
  const semana = req.query.semana;
  if (!fechaValida(semana)) return res.status(400).json({ error: 'Semana no válida' });
  const { users, shifts, week, restrictions, requests } = await datosSemana(tiendaDe(req), semana);
  const publicado = !!(week && week.publicado);
  const completo = req.query.completo === '1';
  const porRestriccion = Object.fromEntries(restrictions.map((r) => [r.empleado, { dias: r.dias, desde: r.desde || '' }]));
  const personas = users
    .filter(enOperacion)
    .filter((u) => req.esAdmin || completo || u.empleado === req.user.empleado)
    .map((u) => {
      const propios = shifts.filter((s) => s.empleado === u.empleado);
      const veRestricciones = req.esAdmin || (tiendaDe(req) === req.user.tienda && u.empleado === req.user.empleado);
      return {
        ...usuarioPublico(u),
        turnos: Object.fromEntries(propios.map((s) => [s.fecha, { tipo: s.tipo, inicio: s.inicio, fin: s.fin }])),
        resumen: resumenSemana(u.jornada, propios),
        restricciones: veRestricciones && u.jornada === 'parcial' ? (porRestriccion[u.empleado] || null) : undefined
      };
    });
  if (!req.esAdmin && !publicado) {
    if (completo) return res.json({ semana, publicado, personas: [], peticiones: [] });
    return res.json({ semana, publicado, personas: personas.map((p) => ({ ...p, turnos: {}, resumen: resumenSemana(p.jornada, []) })), peticiones: [] });
  }
  const finSemana = new Date(semana + 'T12:00:00Z');
  finSemana.setUTCDate(finSemana.getUTCDate() + 6);
  const fin = finSemana.toISOString().slice(0, 10);
  const peticiones = requests
    .filter((p) => { const dueno = users.find((u) => u.empleado === p.empleado); return dueno ? enOperacion(dueno) : enOperacion({ nombre: p.nombre }); })
    .filter((p) => p.desde <= fin && p.hasta >= semana)
    .map((p) => { const dueno = users.find((u) => u.empleado === p.empleado); return { id: String(p._id), empleado: p.empleado, nombre: p.nombre, rol: dueno ? dueno.rol : 'empleado', tipo: p.tipo, desde: p.desde, hasta: p.hasta, estado: p.estado }; });
  return res.json({ semana, publicado, personas, peticiones,
    contexto: req.esAdmin ? await contextoBorde(tiendaDe(req), semana) : {},
    metasParciales: req.esAdmin ? normalizarMetasParciales((week && week.metasParciales) || {}, users) : {} });
});

function fechaEnSemana(semana, fecha) {
  const fin = new Date(Date.parse(semana + 'T12:00:00Z') + 6 * 86400000).toISOString().slice(0, 10);
  return fecha >= semana && fecha <= fin;
}

function turnoValido(turno) {
  if (!turno) return false;
  if (turno.tipo === 'descanso' || TURNOS[turno.tipo]) return true;
  return turno.tipo === 'libre' && horasTurno(turno) > 0 && horasTurno(turno) <= 16;
}

function sumarDiasFecha(fecha, n) {
  return new Date(Date.parse(fecha + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
}

async function contextoBorde(tienda, semana) {
  const fin = sumarDiasFecha(semana, 6);
  const [docs, cuentas] = await Promise.all([
    db.collection('shifts').find({
      tienda, fecha: { $gte: sumarDiasFecha(semana, -2), $lte: sumarDiasFecha(semana, 8) }
    }).toArray(),
    db.collection('users').find({ tienda }).toArray()
  ]);
  const fuera = new Set(cuentas.filter((u) => !enOperacion(u)).map((u) => String(u.empleado)));
  const contexto = {};
  for (const doc of docs) {
    if (fuera.has(String(doc.empleado))) continue;
    if (doc.fecha >= semana && doc.fecha <= fin) continue;
    if (!contexto[doc.empleado]) contexto[doc.empleado] = [];
    contexto[doc.empleado].push({ fecha: doc.fecha, turno: { tipo: doc.tipo, inicio: doc.inicio, fin: doc.fin } });
  }
  return contexto;
}

app.post('/api/week/shift', auth, soloGerencia, async (req, res) => {
  const { semana, fecha, empleado, turno } = req.body;
  if (!fechaValida(semana) || !fechaValida(fecha) || !fechaEnSemana(semana, fecha) || !turnoValido(turno)) {
    return res.status(400).json({ error: 'Turno no válido' });
  }
  const user = await db.collection('users').findOne({ tienda: tiendaDe(req), empleado: texto(empleado, 30) });
  if (!user) return res.status(404).json({ error: 'Empleado no encontrado' });
  if (!enOperacion(user)) return res.status(422).json({ error: user.rol === 'gerencia' ? 'Gerencia no cuenta en el horario' : user.nombre + ' no forma parte de la operación' });
  if (user.jornada === 'parcial') {
    const r = await db.collection('restrictions').findOne({ tienda: tiendaDe(req), empleado: user.empleado });
    if (r) {
      const v = validarRestriccion({ dias: r.dias, desde: r.desde || '' }, fecha, turno);
      if (!v.ok) return res.status(422).json({ error: v.error });
    }
  }
  if (turno.tipo !== 'descanso') {
    const cercanos = await db.collection('shifts').find({
      tienda: tiendaDe(req), empleado: user.empleado,
      fecha: { $gte: sumarDiasFecha(fecha, -2), $lte: sumarDiasFecha(fecha, 2) }
    }).toArray();
    const existentes = cercanos
      .filter((doc) => doc.fecha !== fecha)
      .map((doc) => ({ fecha: doc.fecha, turno: { tipo: doc.tipo, inicio: doc.inicio, fin: doc.fin } }));
    const dura = validarCandidatoReglasDuras(existentes, fecha, turno);
    if (!dura.ok) return res.status(422).json({ error: dura.error });
  }
  const filtro = { tienda: tiendaDe(req), semana, empleado: user.empleado, fecha };
  if (turno.tipo === 'descanso') {
    await db.collection('shifts').deleteOne(filtro);
  } else {
    await db.collection('shifts').updateOne(filtro, {
      $set: { ...filtro, tipo: turno.tipo, inicio: turno.inicio || (TURNOS[turno.tipo] || {}).inicio || '', fin: turno.fin || (TURNOS[turno.tipo] || {}).fin || '' }
    }, { upsert: true });
  }
  return res.json({ ok: true });
});

app.post('/api/week/publish', auth, soloGerencia, async (req, res) => {
  if (!fechaValida(req.body.semana)) return res.status(400).json({ error: 'Semana no válida' });
  await db.collection('weeks').updateOne(
    { tienda: tiendaDe(req), semana: req.body.semana },
    { $set: { tienda: tiendaDe(req), semana: req.body.semana, publicado: !!req.body.publicado } },
    { upsert: true }
  );
  return res.json({ ok: true, publicado: !!req.body.publicado });
});

app.post('/api/week/copy', auth, soloGerencia, async (req, res) => {
  const { desde, hasta } = req.body;
  if (!fechaValida(desde) || !fechaValida(hasta)) return res.status(400).json({ error: 'Semanas no válidas' });
  const origen = await db.collection('shifts').find({ tienda: tiendaDe(req), semana: desde }).toArray();
  const users = await db.collection('users').find({ tienda: tiendaDe(req) }).toArray();
  const porEmpleado = Object.fromEntries(users.map((u) => [u.empleado, u]));
  const restrictions = await db.collection('restrictions').find({ tienda: tiendaDe(req) }).toArray();
  const porRestriccion = Object.fromEntries(restrictions.map((r) => [r.empleado, { dias: r.dias, desde: r.desde || '' }]));
  const requests = await db.collection('requests').find({ tienda: tiendaDe(req) }).toArray();
  const delta = Math.round((Date.parse(hasta + 'T12:00:00Z') - Date.parse(desde + 'T12:00:00Z')) / 86400000);
  const omitidos = [];
  origen.sort((a, b) => a.fecha.localeCompare(b.fecha) || String(a.empleado).localeCompare(String(b.empleado)));
  const acumulados = await contextoBorde(tiendaDe(req), hasta);
  const fueraCopia = users.filter((u) => !enOperacion(u)).map((u) => u.empleado);
  await db.collection('shifts').deleteMany({ tienda: tiendaDe(req), semana: hasta, empleado: { $nin: fueraCopia } });
  for (const s of origen) {
    const fecha = new Date(Date.parse(s.fecha + 'T12:00:00Z') + delta * 86400000).toISOString().slice(0, 10);
    const user = porEmpleado[s.empleado];
    if (!user || user.activo === false) {
      omitidos.push({ empleado: s.empleado, fecha, motivo: 'Cuenta no activa' });
      continue;
    }
    if (!enOperacion(user)) continue;
    if (requests.some((x) => x.empleado === s.empleado && fecha >= x.desde && fecha <= x.hasta)) {
      omitidos.push({ empleado: s.empleado, fecha, motivo: 'Día pedido libre' });
      continue;
    }
    if (user.jornada === 'parcial' && porRestriccion[s.empleado]) {
      const v = validarRestriccion(porRestriccion[s.empleado], fecha, s);
      if (!v.ok) {
        omitidos.push({ empleado: s.empleado, fecha, motivo: v.error });
        continue;
      }
    }
    const dura = validarCandidatoReglasDuras(acumulados[s.empleado] || [], fecha, s);
    if (!dura.ok) {
      omitidos.push({ empleado: s.empleado, fecha, motivo: dura.error });
      continue;
    }
    if (!acumulados[s.empleado]) acumulados[s.empleado] = [];
    acumulados[s.empleado].push({ fecha, turno: { tipo: s.tipo, inicio: s.inicio, fin: s.fin } });
    await db.collection('shifts').insertOne({
      tienda: tiendaDe(req), semana: hasta, empleado: s.empleado, fecha,
      tipo: s.tipo, inicio: s.inicio, fin: s.fin
    });
  }
  return res.json({ ok: true, copiados: origen.length - omitidos.length, omitidos });
});


async function reglasTienda(tienda) {
  const doc = await db.collection('settings').findOne({ tienda });
  return { ...REGLAS_BASE, ...((doc && doc.reglas) || {}) };
}

app.get('/api/week/reglas', auth, soloGerencia, async (req, res) => {
  res.json({ reglas: await reglasTienda(tiendaDe(req)) });
});

app.put('/api/week/reglas', auth, soloGerencia, async (req, res) => {
  const b = req.body || {};
  const lista = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => texto(x, 80)).filter(Boolean).slice(0, 12);
  const reglas = {
    fija: texto(b.fija, 80) || REGLAS_BASE.fija,
    salidaFija: b.salidaFija === '08:00' ? '08:00' : '07:00',
    descansosFija: Math.max(0, Math.min(6, Number(b.descansosFija) || 2)),
    cubren: lista(b.cubren),
    cubrenSabado: lista(b.cubrenSabado)
  };
  await db.collection('settings').updateOne(
    { tienda: tiendaDe(req) }, { $set: { tienda: tiendaDe(req), reglas } }, { upsert: true }
  );
  return res.json({ ok: true, reglas });
});

async function guardarMetas(tienda, semana, metas, users) {
  const limpias = normalizarMetasParciales(metas || {}, users);
  await db.collection('weeks').updateOne(
    { tienda, semana },
    { $set: { tienda, semana, metasParciales: limpias } },
    { upsert: true }
  );
  return limpias;
}

app.put('/api/week/metas', auth, soloGerencia, async (req, res) => {
  const semana = req.body.semana;
  if (!fechaValida(semana) || !req.body.metasParciales || typeof req.body.metasParciales !== 'object') {
    return res.status(400).json({ error: 'Metas no válidas' });
  }
  const users = await db.collection('users').find({ tienda: tiendaDe(req), activo: { $ne: false } }).toArray();
  const metasParciales = await guardarMetas(tiendaDe(req), semana, req.body.metasParciales, users);
  return res.json({ ok: true, semana, metasParciales });
});

app.post('/api/week/propuestas', auth, soloGerencia, async (req, res) => {
  const semana = req.body.semana;
  if (!fechaValida(semana)) return res.status(400).json({ error: 'Semana no válida' });
  const { users, restrictions, requests, week } = await datosSemana(tiendaDe(req), semana);
  const fin = new Date(Date.parse(semana + 'T12:00:00Z') + 6 * 86400000).toISOString().slice(0, 10);
  const eventos = await db.collection('events').find({ tienda: tiendaDe(req), fecha: { $gte: semana, $lte: fin } }).toArray();
  const porRestriccion = Object.fromEntries(restrictions.map((r) => [r.empleado, { dias: r.dias, desde: r.desde || '' }]));
  const personas = users.map((u) => ({
    empleado: u.empleado, nombre: u.nombre, jornada: u.jornada, rol: u.rol, color: u.color || '',
    enOperacion: enOperacion(u), dev: tieneMarcaDev(u), cajaActivada: u.cajaActivada !== false,
    restricciones: u.jornada === 'parcial' ? (porRestriccion[u.empleado] || null) : null
  }));
  const metasParciales = req.body.metasParciales && typeof req.body.metasParciales === 'object'
    ? await guardarMetas(tiendaDe(req), semana, req.body.metasParciales, users)
    : normalizarMetasParciales((week && week.metasParciales) || {}, users);
  const contexto = await contextoBorde(tiendaDe(req), semana);
  const propuestas = generarPropuestas({
    semana, personas, metasParciales,
    peticiones: requests.filter((p) => p.desde <= fin && p.hasta >= semana),
    eventos,
    reglas: req.body.reglas || await reglasTienda(tiendaDe(req)),
    contexto
  });
  return res.json({ semana, propuestas, metasParciales, contexto });
});

app.post('/api/week/aplicar', auth, soloGerencia, async (req, res) => {
  const { semana, turnos } = req.body;
  if (!fechaValida(semana) || !turnos || typeof turnos !== 'object') {
    return res.status(400).json({ error: 'Propuesta no válida' });
  }
  const { users, restrictions, requests } = await datosSemana(tiendaDe(req), semana);
  const porEmpleado = Object.fromEntries(users.map((u) => [u.empleado, u]));
  const porRestriccion = Object.fromEntries(restrictions.map((r) => [r.empleado, { dias: r.dias, desde: r.desde || '' }]));
  const errores = [];
  const docs = [];
  for (const [empleado, porFecha] of Object.entries(turnos)) {
    const user = porEmpleado[empleado];
    if (!user) { errores.push('Empleado ' + empleado + ' no está en el equipo'); continue; }
    if (!enOperacion(user)) continue;
    if (!porFecha || typeof porFecha !== 'object') continue;
    for (const [fecha, turno] of Object.entries(porFecha)) {
      if (!fechaValida(fecha) || !fechaEnSemana(semana, fecha)) {
        errores.push(user.nombre + ' ' + fecha + ': fuera de la semana');
        continue;
      }
      if (!turno || turno.tipo === 'descanso') continue;
      if (!turnoValido(turno)) { errores.push(user.nombre + ' ' + fecha + ': turno no válido'); continue; }
      if (user.jornada === 'parcial' && porRestriccion[empleado]) {
        const v = validarRestriccion(porRestriccion[empleado], fecha, turno);
        if (!v.ok) { errores.push(user.nombre + ' ' + fecha + ': ' + v.error); continue; }
      }
      const pidio = requests.some((p) => p.empleado === empleado && fecha >= p.desde && fecha <= p.hasta);
      if (pidio) { errores.push(user.nombre + ' ' + fecha + ': día pedido libre'); continue; }
      docs.push({
        tienda: tiendaDe(req), semana, empleado, fecha, tipo: turno.tipo,
        inicio: turno.inicio || (TURNOS[turno.tipo] || {}).inicio || '',
        fin: turno.fin || (TURNOS[turno.tipo] || {}).fin || ''
      });
    }
  }
  const contexto = await contextoBorde(tiendaDe(req), semana);
  for (const user of users) {
    if (!enOperacion(user)) continue;
    const propios = docs.filter((d) => d.empleado === user.empleado);
    if (!propios.length) continue;
    const lista = [
      ...(contexto[user.empleado] || []),
      ...propios.map((d) => ({ fecha: d.fecha, turno: { tipo: d.tipo, inicio: d.inicio, fin: d.fin } }))
    ];
    for (const violacion of violacionesReglasDuras(lista)) {
      if (violacion.fechas.some((fecha) => fechaEnSemana(semana, fecha))) {
        errores.push(user.nombre + ' ' + violacion.fecha + ': ' + violacion.error);
      }
    }
  }
  if (errores.length) return res.status(422).json({ error: errores.join(' '), errores });
  const fueraAplicar = users.filter((u) => !enOperacion(u)).map((u) => u.empleado);
  await db.collection('shifts').deleteMany({ tienda: tiendaDe(req), semana, empleado: { $nin: fueraAplicar } });
  if (docs.length) await db.collection('shifts').insertMany(docs);
  await db.collection('weeks').updateOne(
    { tienda: tiendaDe(req), semana },
    { $set: { tienda: tiendaDe(req), semana, publicado: false } },
    { upsert: true }
  );
  return res.json({ ok: true, aplicados: docs.length });
});

function lunesDeFecha(fecha) {
  const d = new Date(fecha + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function mesValido(v) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ''));
}

async function encargadoDelMes(tienda, mes) {
  const doc = await db.collection('conciliaciones').findOne({ tienda, mes });
  return doc ? { mes: doc.mes, empleado: doc.empleado, nombre: doc.nombre || '' } : null;
}

async function enTurnoEnFecha(usuario, fecha, tienda) {
  const tiendaObjetivo = tienda || usuario.tienda;
  const anterior = sumarDiasFecha(fecha, -1);
  const [users, shifts, semanaActual, semanaAnterior] = await Promise.all([
    db.collection('users').find({ tienda: tiendaObjetivo, activo: { $ne: false } }).sort({ nombre: 1 }).toArray(),
    db.collection('shifts').find({ tienda: tiendaObjetivo, fecha: { $in: [anterior, fecha] } }).toArray(),
    db.collection('weeks').findOne({ tienda: tiendaObjetivo, semana: lunesDeFecha(fecha) }),
    db.collection('weeks').findOne({ tienda: tiendaObjetivo, semana: lunesDeFecha(anterior) })
  ]);
  const publicado = !!(semanaActual && semanaActual.publicado);
  const personas = personasEnTurno(users, shifts, fecha, anterior)
    .filter((persona) => usuario.esAdmin || publicado
      || (persona.turno.fecha === anterior && semanaAnterior && semanaAnterior.publicado));
  return { users, personas, publicado };
}

function movimientoPublico(m) {
  return {
    id: String(m._id), fecha: m.fecha, empleado: m.empleado, nombre: m.nombre,
    tipo: m.tipo, monto: m.monto, noZeta: m.noZeta || '',
    receptorEmpleado: m.receptorEmpleado || '', receptorNombre: m.receptorNombre || '',
    estado: m.estado, registradoPor: m.registradoPor || '', registradoPorNombre: m.registradoPorNombre || '',
    creado: m.creado
  };
}

app.get('/api/desviaciones', auth, requiereCaja, async (req, res) => {
  const hoyMx = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
  const fecha = fechaValida(req.query.fecha) ? req.query.fecha : hoyMx;
  const mes = mesValido(req.query.mes) ? req.query.mes : mesDe(fecha);
  const encargado = await encargadoDelMes(tiendaDe(req), mes);
  const esEncargado = tiendaDe(req) === req.user.tienda && esEncargadoDelMes(req.user, encargado, mes);
  const veTodo = req.esAdmin || esEncargado;
  const [{ users, personas, publicado }, todos] = await Promise.all([
    enTurnoEnFecha(req.user, fecha, tiendaDe(req)),
    db.collection('desviaciones').find({ tienda: tiendaDe(req) }).sort({ fecha: -1, creado: -1 }).toArray()
  ]);
  const fueraCaja = new Set(users.filter((u) => !enOperacion(u)).map((u) => String(u.empleado)));
  const visibles = todos.filter((m) => mesDe(m.fecha) === mes
    && !fueraCaja.has(String(m.empleado))
    && !fueraCaja.has(String(m.receptorEmpleado || ''))
    && (veTodo
      || String(m.empleado) === String(req.user.empleado)
      || String(m.receptorEmpleado || '') === String(req.user.empleado)));
  const genteResumen = veTodo
    ? users.filter(enOperacion)
    : users.filter((u) => String(u.empleado) === String(req.user.empleado));
  return res.json({
    mes, fecha, encargado, esEncargado, horarioPublicado: publicado,
    personasEnTurno: veTodo || personas.some((p) => String(p.empleado) === String(req.user.empleado))
      ? personas.filter((p) => veTodo || String(p.empleado) === String(req.user.empleado))
      : [],
    receptoresEnTurno: personas,
    equipo: req.esAdmin
      ? users.filter(enOperacion).map((u) => ({ empleado: u.empleado, nombre: u.nombre, rol: u.rol, color: u.color || '' }))
      : [],
    movimientos: visibles.map(movimientoPublico),
    resumen: genteResumen.map((u) => ({
      empleado: u.empleado, nombre: u.nombre, color: u.color || '',
      ...resumenDesviaciones(todos, u.empleado, mes)
    }))
  });
});

app.put('/api/desviaciones/encargado', auth, requiereCaja, soloGerencia, async (req, res) => {
  const mes = req.body.mes;
  if (!mesValido(mes)) return res.status(400).json({ error: 'Mes no válido' });
  if (!req.body.empleado) {
    await db.collection('conciliaciones').deleteOne({ tienda: tiendaDe(req), mes });
    return res.json({ ok: true, encargado: null });
  }
  const user = await db.collection('users').findOne({
    tienda: tiendaDe(req), empleado: texto(req.body.empleado, 30), activo: { $ne: false }
  });
  if (!user) return res.status(404).json({ error: 'Empleado no encontrado' });
  if (!enOperacion(user)) return res.status(422).json({ error: user.nombre + ' no forma parte de la operación' });
  const doc = { tienda: tiendaDe(req), mes, empleado: user.empleado, nombre: user.nombre, elegidoPor: req.user.empleado, actualizado: new Date() };
  await db.collection('conciliaciones').updateOne(
    { tienda: tiendaDe(req), mes }, { $set: doc }, { upsert: true }
  );
  return res.json({ ok: true, encargado: { mes, empleado: user.empleado, nombre: user.nombre } });
});

app.post('/api/desviaciones', auth, requiereCaja, async (req, res) => {
  const fecha = req.body.fecha;
  const tipo = texto(req.body.tipo, 20);
  const monto = Math.round(Number(req.body.monto) * 100) / 100;
  const extraMonto = Math.round(Number(req.body.extraMonto || 0) * 100) / 100;
  if (!fechaValida(fecha) || !TIPOS_DESVIACION.includes(tipo)) {
    return res.status(400).json({ error: 'Fecha o tipo no válido' });
  }
  if (!(monto > 0) || monto > 100000 || extraMonto < 0 || extraMonto > 100000) {
    return res.status(400).json({ error: 'Monto no válido' });
  }
  const encargado = await encargadoDelMes(tiendaDe(req), mesDe(fecha));
  if (!puedeRegistrarA(req.user, req.body.empleado, encargado, fecha)) {
    return res.status(403).json({ error: 'Solo puedes registrar tus desviaciones; a un compañero solo el encargado de ese mes' });
  }
  const { personas } = await enTurnoEnFecha(req.user, fecha, tiendaDe(req));
  const objetivo = personas.find((p) => String(p.empleado) === String(req.body.empleado));
  if (!objetivo) return res.status(422).json({ error: 'Esa persona no está en turno ese día' });
  const noZeta = texto(req.body.noZeta, 40);
  if (tipo !== 'abono' && !noZeta) return res.status(400).json({ error: 'Falta el No. Zeta' });
  const docs = [{
    tienda: tiendaDe(req), fecha, empleado: objetivo.empleado, nombre: objetivo.nombre,
    tipo, monto, noZeta: tipo === 'abono' ? '' : noZeta,
    receptorEmpleado: '', receptorNombre: '',
    estado: tipo === 'abono' && !req.esAdmin ? 'PENDIENTE_APROBACION' : (tipo === 'abono' ? 'APROBADO' : 'REAL'),
    registradoPor: req.user.empleado, registradoPorNombre: req.user.nombre, creado: new Date()
  }];
  const montoExtra = tipo === 'extra' ? monto : extraMonto;
  if (montoExtra > 0 && tipo !== 'abono') {
    const receptor = personas.find((p) => String(p.empleado) === String(req.body.receptorEmpleado));
    if (!receptor) return res.status(422).json({ error: 'A quién se le deja debe estar en turno ese día' });
    if (tipo === 'extra') {
      docs[0].receptorEmpleado = receptor.empleado;
      docs[0].receptorNombre = receptor.nombre;
    } else {
      docs.push({
        tienda: tiendaDe(req), fecha, empleado: objetivo.empleado, nombre: objetivo.nombre,
        tipo: 'extra', monto: montoExtra, noZeta,
        receptorEmpleado: receptor.empleado, receptorNombre: receptor.nombre,
        estado: 'REAL', registradoPor: req.user.empleado,
        registradoPorNombre: req.user.nombre, creado: new Date()
      });
    }
  }
  const r = await db.collection('desviaciones').insertMany(docs);
  return res.status(201).json({ movimientos: docs.map((d, i) => movimientoPublico({ ...d, _id: r.insertedIds[i] })) });
});

async function movimientoEditable(req, res) {
  let id;
  try { id = new ObjectId(req.params.id); } catch { res.status(404).json({ error: 'Registro no encontrado' }); return null; }
  const mov = await db.collection('desviaciones').findOne({ _id: id, tienda: tiendaDe(req) });
  if (!mov) { res.status(404).json({ error: 'Registro no encontrado' }); return null; }
  const encargado = await encargadoDelMes(tiendaDe(req), mesDe(mov.fecha));
  const propio = String(mov.empleado) === String(req.user.empleado);
  const loRegistro = String(mov.registradoPor || '') === String(req.user.empleado);
  if (!req.esAdmin && !propio
    && !(esEncargadoDelMes(req.user, encargado, mesDe(mov.fecha)) && loRegistro)) {
    res.status(403).json({ error: 'No puedes editar ese registro' });
    return null;
  }
  return mov;
}

app.patch('/api/desviaciones/:id', auth, requiereCaja, async (req, res) => {
  const mov = await movimientoEditable(req, res);
  if (!mov) return undefined;
  const cambios = {};
  if (req.body.monto !== undefined) {
    const monto = Math.round(Number(req.body.monto) * 100) / 100;
    if (!(monto > 0) || monto > 100000) return res.status(400).json({ error: 'Monto no válido' });
    cambios.monto = monto;
  }
  if (req.body.noZeta !== undefined && mov.tipo !== 'abono') cambios.noZeta = texto(req.body.noZeta, 40);
  if (req.body.fecha !== undefined && req.esAdmin) {
    if (!fechaValida(req.body.fecha)) return res.status(400).json({ error: 'Fecha no válida' });
    cambios.fecha = req.body.fecha;
  }
  await db.collection('desviaciones').updateOne({ _id: mov._id }, { $set: cambios });
  return res.json({ ok: true });
});

app.post('/api/desviaciones/:id/estado', auth, requiereCaja, soloGerencia, async (req, res) => {
  if (!['APROBADO', 'NO REAL', 'REAL'].includes(req.body.estado)) {
    return res.status(400).json({ error: 'Estado no válido' });
  }
  let id;
  try { id = new ObjectId(req.params.id); } catch { return res.status(404).json({ error: 'Registro no encontrado' }); }
  const r = await db.collection('desviaciones').updateOne(
    { _id: id, tienda: tiendaDe(req) }, { $set: { estado: req.body.estado } }
  );
  if (!r.matchedCount) return res.status(404).json({ error: 'Registro no encontrado' });
  return res.json({ ok: true });
});

app.delete('/api/desviaciones/:id', auth, requiereCaja, async (req, res) => {
  const mov = await movimientoEditable(req, res);
  if (!mov) return undefined;
  await db.collection('desviaciones').deleteOne({ _id: mov._id });
  return res.json({ ok: true });
});


app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Ruta no encontrada' });
  return res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

conectarMongo();
app.listen(PORT, () => console.log('Horarios tienda en puerto ' + PORT));
