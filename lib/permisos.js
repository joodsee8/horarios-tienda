function tieneMarcaDev(usuario) {
  return !!usuario && usuario.dev === true;
}

function modoDevActivo(usuario, modo) {
  return tieneMarcaDev(usuario) && modo === 'dev';
}

function esAdmin(usuario, modo) {
  return !!usuario && (usuario.rol === 'gerencia' || modoDevActivo(usuario, modo)
    || usuario.modoDev === true || usuario.esAdmin === true);
}

module.exports = { tieneMarcaDev, modoDevActivo, esAdmin };
