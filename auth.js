/* Registro, inicio de sesión y sesión contra la API de la Raspberry Pi. */
(function () {
  'use strict';

  var API = 'https://rasverypy.tail5b39c3.ts.net/mis-api';
  var SESSION_KEY = 'apuntes_sesion_v1';
  var OWNER_KEY = 'apuntes_dueno_v1';

  function readSession() {
    try {
      var s = JSON.parse(localStorage.getItem(SESSION_KEY));
      return s && s.token && s.usuario ? s : null;
    } catch (_) { return null; }
  }

  var session = readSession();
  var onReady;
  var ready = new Promise(function (resolve) { onReady = resolve; });

  function expire() {
    try { localStorage.removeItem(SESSION_KEY); } catch (_) {}
    window.location.reload();
  }

  /** Llamada autenticada. Un 401 cierra la sesión local y vuelve al login. */
  async function api(path, options) {
    var opts = options || {};
    var headers = { Authorization: 'Bearer ' + (session ? session.token : '') };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    var res = await fetch(API + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      cache: 'no-store'
    });
    if (res.status === 401 && path !== '/auth/logout') {
      expire();
      throw new Error('Sesión caducada');
    }
    return res;
  }

  async function logout() {
    try { await api('/auth/logout', { method: 'POST' }); } catch (_) { /* sin conexión: se cierra igual */ }
    expire();
  }

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    if (text) node.textContent = text;
    return node;
  }

  function errorMessage(status, registering) {
    if (status === 401) return 'Usuario o contraseña incorrectos.';
    if (status === 403) return 'El registro de cuentas nuevas está cerrado.';
    if (status === 409) return 'Ese nombre de usuario ya existe.';
    if (status === 422) return registering ? 'Revisa los datos: alguno no es válido.' : 'Usuario o contraseña no válidos.';
    return 'El servidor respondió con un error (' + status + '). Inténtalo más tarde.';
  }

  function showLogin() {
    var registering = false;
    var waitTimer = null;
    var screen = el('div', { class: 'auth-screen' });
    var form = el('form', { class: 'auth-card', novalidate: '' });
    var title = el('h1');
    var fields = {};

    function field(name, label, attrs) {
      var wrap = el('label', { class: 'auth-field' });
      wrap.appendChild(el('span', {}, label));
      var input = el('input', Object.assign({ name: name, class: 'modal-input' }, attrs));
      wrap.appendChild(input);
      fields[name] = { wrap: wrap, input: input };
      return wrap;
    }

    var warning = el('p', { class: 'auth-warning' }, 'Importante: la contraseña no se puede recuperar. Guárdala en un lugar seguro.');
    var message = el('p', { class: 'auth-error', role: 'alert' });
    var submit = el('button', { type: 'submit', class: 'btn btn-primary' });
    var swap = el('button', { type: 'button', class: 'auth-swap' });

    form.append(
      title,
      field('usuario', 'Usuario', { type: 'text', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', maxlength: '30' }),
      field('nombre', 'Nombre (opcional)', { type: 'text', autocomplete: 'name', maxlength: '40' }),
      field('clave', 'Contraseña', { type: 'password', maxlength: '128' }),
      field('clave2', 'Repite la contraseña', { type: 'password', autocomplete: 'new-password', maxlength: '128' }),
      warning, message, submit, swap
    );

    function paint() {
      title.textContent = registering ? 'Crear cuenta' : 'Iniciar sesión';
      submit.textContent = registering ? 'Registrarme' : 'Entrar';
      swap.textContent = registering ? 'Ya tengo cuenta' : 'Crear una cuenta nueva';
      fields.nombre.wrap.hidden = fields.clave2.wrap.hidden = warning.hidden = !registering;
      fields.clave.input.setAttribute('autocomplete', registering ? 'new-password' : 'current-password');
      message.textContent = '';
    }

    function wait(seconds) {
      var left = seconds;
      clearInterval(waitTimer);
      function tick() {
        if (left <= 0) {
          clearInterval(waitTimer);
          submit.disabled = false;
          message.textContent = 'Ya puedes intentarlo de nuevo.';
          return;
        }
        submit.disabled = true;
        message.textContent = 'Demasiados intentos. Espera ' + left + ' s.';
        left -= 1;
      }
      tick();
      waitTimer = setInterval(tick, 1000);
    }

    swap.addEventListener('click', function () { registering = !registering; paint(); });

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (submit.disabled) return;
      var body = { usuario: fields.usuario.input.value.trim(), clave: fields.clave.input.value };
      if (!/^[A-Za-z0-9._-]{3,30}$/.test(body.usuario)) {
        message.textContent = 'El usuario debe tener de 3 a 30 caracteres: letras sin tilde, números, punto, guion o guion bajo.';
        return;
      }
      if (body.clave.length < 8 || body.clave.length > 128) {
        message.textContent = 'La contraseña debe tener entre 8 y 128 caracteres.';
        return;
      }
      if (registering) {
        if (body.clave !== fields.clave2.input.value) { message.textContent = 'Las contraseñas no coinciden.'; return; }
        var nombre = fields.nombre.input.value.trim();
        if (nombre) body.nombre = nombre;
      }
      submit.disabled = true;
      message.textContent = 'Conectando…';
      try {
        var res = await fetch(API + (registering ? '/auth/registro' : '/auth/login'), {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store'
        });
        if (res.status === 429) { wait(Math.max(1, parseInt(res.headers.get('Retry-After'), 10) || 60)); return; }
        if (!res.ok) { message.textContent = errorMessage(res.status, registering); submit.disabled = false; return; }
        var data = await res.json();
        session = { token: data.token, expira: data.expira, usuario: data.usuario.usuario, nombre: data.usuario.nombre || '' };
        localStorage.setItem(SESSION_KEY, JSON.stringify(session));
        form.reset();
        screen.remove();
        start();
      } catch (_) {
        message.textContent = 'No se pudo conectar con el servidor. Revisa tu conexión.';
        submit.disabled = false;
      }
    });

    paint();
    screen.appendChild(form);
    document.body.appendChild(screen);
    fields.usuario.input.focus();
  }

  /** La primera cuenta que entra conserva las notas que ya había en este navegador. */
  function start() {
    var owner = localStorage.getItem(OWNER_KEY);
    if (!owner) { owner = session.usuario; localStorage.setItem(OWNER_KEY, owner); }
    var isOwner = owner === session.usuario;
    onReady({ usuario: session.usuario, nombre: session.nombre, dbSuffix: isOwner ? '' : '__' + session.usuario });
    // Comprobación en segundo plano; sin conexión se sigue trabajando en local.
    api('/yo').catch(function () {});
  }

  window.addEventListener('storage', function (e) {
    if (e.key !== SESSION_KEY) return;
    var other = readSession();
    if (!other || !session || other.usuario !== session.usuario) window.location.reload();
    else session = other;
  });

  window.Auth = { ready: ready, api: api, logout: logout };
  if (session) start(); else showLogin();
})();
