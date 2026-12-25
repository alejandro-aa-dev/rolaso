"use strict";
/* Material de la partida: el GM sube imágenes, PDF y notas, los organiza en carpetas y elige quién ve cada cosa.
   Los permisos los imponen las reglas de Firestore; aquí solo está la pantalla. Usa el, esc, toast, N… de app.js. */
(() => {   // ámbito propio: solo salen matEstado y matAbrir
const MB = 1048576, LIM = 900 * 1024, TOPE = 300 * MB, LIM_TXT = 200000;
const peso = n => n < MB ? n && Math.max(1, Math.round(n / 1024)) + " KB" : (n / MB).toFixed(1).replace(".", ",") + " MB";
const nat = (a, b) => a.localeCompare(b, "es", { numeric: true, sensitivity: "base" });
const llano = s => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const ICONO = { imagen: "🖼", pdf: "📄", nota: "📝" }, NOMTIPO = { imagen: "Imagen", pdf: "PDF", nota: "Nota" };
const mat = { clave: "", gm: false, carpetas: [], vis: [], items: [], ent: {}, donde: null, q: "", subs: [], err: null, cache: false, listo: false, jug: null };

/* ---------- Conexión y avisos de «nuevo» ---------- */
const VISTO = "ficha-mat-vistos";
const leeVistos = () => { try { return JSON.parse(localStorage.getItem(VISTO)) || {} } catch { return {} } };
const guardaVistos = v => localStorage.setItem(VISTO, JSON.stringify(v));
const esNuevo = r => !mat.gm && leeVistos()[r.id] !== r.rev;
function marcaVisto(r) { if (mat.gm) return; const v = leeVistos(); v[r.id] = r.rev; guardaVistos(v); matPinta() }

/* Una carpeta que se deja ver se guarda como un recurso más, con el id de la carpeta y mime "carpeta" (sin contenido).
   Así usa los mismos permisos que los archivos, y puede verse vacía sin enseñar lo que hay dentro. */
const esCarp = r => r.mime === "carpeta";
const separa = l => { mat.vis = l.filter(esCarp); mat.items = l.filter(r => !esCarp(r)) };

/* Se llama cada vez que puede haber cambiado la sesión o la mesa. */
function matEstado() {
  const m = N && N.user && N.mesa, clave = m ? N.user.uid + "|" + m.id + "|" + m.rol : "";
  if (clave === mat.clave) return;
  mat.subs.forEach(f => f());
  Object.assign(mat, { clave, gm: !!m && m.rol === "gm", carpetas: [], vis: [], items: [], ent: {}, donde: null, q: "", subs: [], err: null, listo: false, jug: null });
  const t = document.querySelector("#matTab"); if (t) t.hidden = !m;
  document.body.classList.toggle("mesa", !!m);
  if (!m) { const v = document.querySelector("#matv"); if (v) v.cierra(); return matPinta() }
  if (mat.gm) {
    mat.subs.push(N.watchCol("carpetas", (l, e) => { if (e) mat.err = e; else mat.carpetas = l; matPinta() }),
      N.watchCol("biblioteca", (l, e, c) => { if (e) mat.err = e; else { separa(l); mat.cache = c; mat.listo = true } matPinta() }));
  } else for (const d of ["todos", N.user.uid])
    mat.subs.push(N.watchCol(`entregas/${d}/items`, (l, e, c) => { if (e) { mat.err = e; return matPinta() } mat.ent[d] = { l, c }; entregasCambian() }));
}
function entregasCambian() {
  const antes = new Map(mat.items.map(r => [r.id, r.rev])), eraListo = mat.listo, v = leeVistos(), fs = Object.values(mat.ent);
  separa([...new Map(fs.flatMap(f => f.l).map(r => [r.id, r])).values()]);
  mat.cache = fs.some(f => f.c); mat.listo = fs.length === 2;
  // Lo que el GM retira se olvida: si lo vuelve a compartir, se avisa otra vez.
  if (mat.listo && !mat.cache) { const hay = new Set(mat.items.map(r => r.id)); let c = false; for (const k in v) if (!hay.has(k)) { delete v[k]; c = true } if (c) guardaVistos(v) }
  if (eraListo) { const n = mat.items.filter(r => antes.get(r.id) !== r.rev && v[r.id] !== r.rev); if (n.length) toast(n.length === 1 ? `📂 El GM te ha pasado: ${n[0].titulo}` : `📂 El GM te ha pasado ${n.length} archivos`, 6000) }
  matPinta();
}

/* ---------- Carpetas y destinatarios ---------- */
const carp = id => mat.carpetas.find(c => c.id === id);
const hijas = id => mat.carpetas.filter(c => (carp(c.padre) ? c.padre : null) === id).sort((a, b) => nat(a.nombre, b.nombre));
const camino = id => { const o = [], v = new Set(); let c = carp(id); while (c && !v.has(c.id)) { v.add(c.id); o.unshift(c); c = carp(c.padre) } return o };
const ruta = id => camino(id).map(c => c.nombre).join(" › ");
const dentroDe = r => carp(r.carpeta) ? r.carpeta : null;
const rutaDe = r => ruta(esCarp(r) ? r.id : dentroDe(r));
const rama = id => [id, ...hijas(id).flatMap(c => rama(c.id))];
const enRama = id => { const s = new Set(rama(id)); return mat.items.filter(r => s.has(r.carpeta)) };
const PRIV = { todos: false, para: [] }, seVe = r => r.todos || r.para.length > 0;
const visDe = id => mat.vis.find(r => r.id === id);
const visRama = id => rama(id).map(visDe).filter(Boolean);
const recCarpeta = (c, v) => ({ id: c.id, titulo: c.nombre, desc: "", tipo: "nota", mime: "carpeta", bytes: 0, mini: "", carpeta: c.padre || null, creado: c.creada, rev: c.creada, todos: v.todos, para: v.para });
const mismos = (a, b) => a.todos === b.todos && [...a.para].sort().join() === [...b.para].sort().join();
const quien = r => { if (r.todos) return "👥 Todos los jugadores"; if (!r.para.length) return "🔒 Solo tú";
  return "👤 " + r.para.map(u => mat.jug ? (mat.jug.find(j => j.uid === u) || { nombre: "(ya no está)" }).nombre : "…").join(", ") };
/* Quién ve una carpeta: quien la tenga compartida; si no, según lo que hay dentro (null = cada archivo va distinto). */
const estadoCarpeta = c => { const v = visDe(c.id), l = enRama(c.id); return v && seVe(v) ? v : !l.length ? PRIV : l.every(r => mismos(r, l[0])) ? l[0] : l.some(seVe) ? null : PRIV };
const chip = r => el("span", "mchip" + (seVe(r) ? " si" : ""), esc(quien(r)));
async function cargaJug() { const m = await N.members(); mat.jug = Object.entries(m).filter(([, d]) => d.rol === "jugador").map(([uid, d]) => ({ uid, nombre: d.nombre || "Jugador" })).sort((a, b) => nat(a.nombre, b.nombre)); return mat.jug }
const falla = e => { console.error(e); const c = e && e.code || "";
  toast(!navigator.onLine || c === "unavailable" ? "Sin conexión: conéctate a internet y vuelve a intentarlo" : c.includes("permission-denied") ? "La nube no lo permite. Si acabáis de actualizar la app, falta publicar las reglas nuevas." : c.includes("resource-exhausted") ? "Se ha agotado la cuota gratuita de hoy. Prueba mañana o borra archivos que no uséis." : "No se pudo: " + (e.message || c), 6000) };
const conRed = () => { if (navigator.onLine) return true; toast("Necesitas internet para esto"); return false };

/* ---------- Piezas de pantalla ---------- */
const bot = (t, c, f) => { const b = el("button", "mb " + (c || ""), t); b.type = "button"; b.onclick = f; return b };
function dialogo(titulo, ancho) {
  const o = el("div", "mdl" + (ancho ? " an" : "")), d = el("div"), cu = el("div", "mcu"), pi = el("div", "mpi");
  d.setAttribute("role", "dialog"); d.setAttribute("aria-label", titulo); d.append(el("h2", "", esc(titulo)), cu, pi); o.append(d); document.body.append(o);
  return { o, cu, pi, cierra: () => o.remove() };
}
const campo = (cu, t, e) => { cu.append(el("label", "t", t)); e.setAttribute("aria-label", t); cu.append(e); return e };
const texto = (v, ph, max) => { const i = el("input", "mf"); i.type = "text"; i.value = v || ""; i.placeholder = ph || ""; i.maxLength = max || 150; return i };
function pregunta(titulo, msg, si, peligro) { return new Promise(res => { const d = dialogo(titulo); d.cu.append(el("p", "", esc(msg)));
  d.pi.append(bot("Cancelar", "", () => { d.cierra(); res(false) }), bot(si, peligro ? "dng" : "pri", () => { d.cierra(); res(true) })) }) }
/* Desplegable de carpetas. Con crear, incluye «Crear carpeta nueva…» y deja elegida la que se cree. */
function selCarpeta(v, sin, crear = true) { const s = el("select", "mf"), fuera = new Set(sin ? rama(sin) : []); let prev;
  const llena = x => { s.innerHTML = ""; s.append(new Option("🏠 Inicio (sin carpeta)", "")); if (crear) s.append(new Option("＋ Crear carpeta nueva…", "+"));
    const pon = (id, n) => hijas(id).forEach(c => { if (fuera.has(c.id)) return; s.append(new Option("\u00a0\u00a0".repeat(n) + "📁 " + c.nombre, c.id)); pon(c.id, n + 1) }); pon(null, 0); s.value = prev = x || "" };
  s.addEventListener("change", e => { if (s.value !== "+") { prev = s.value; return } e.stopImmediatePropagation(); s.value = prev; editaCarpeta(null, prev || null, c => llena(c.id)) });
  llena(v); return s }
/* Casillas para elegir quién lo ve. valor() devuelve {todos, para}. */
function eligeQuien(ini) {
  const w = el("div"), sel = { todos: !!ini.todos, para: new Set(ini.para || []) };
  const caja = (t, s, on, f) => { const b = el("button", "mck" + (on ? " on" : ""), `<i>${on ? "✓" : ""}</i><span>${esc(t)}${s ? `<small>${esc(s)}</small>` : ""}</span>`); b.type = "button"; b.setAttribute("aria-pressed", on); b.onclick = f; return b };
  const pinta = () => { w.innerHTML = "";
    w.append(caja("🔒 Nadie (solo tú)", "Queda guardado y privado", !sel.todos && !sel.para.size, () => { sel.todos = false; sel.para.clear(); pinta() }),
      caja("👥 TODOS los jugadores", "También quien entre más adelante", sel.todos, () => { sel.todos = !sel.todos; if (sel.todos) sel.para.clear(); pinta() }));
    if (!mat.jug) w.append(el("p", "", "Cargando jugadores…"));
    else if (!mat.jug.length) w.append(el("p", "", "Aún no ha entrado ningún jugador en la mesa. Si marcas «Todos», les llegará cuando entren."));
    else mat.jug.forEach(j => w.append(caja(j.nombre, "", sel.para.has(j.uid), () => { sel.todos = false; sel.para.has(j.uid) ? sel.para.delete(j.uid) : sel.para.add(j.uid); pinta() }))) };
  pinta(); cargaJug().then(pinta).catch(falla); w.valor = () => ({ todos: sel.todos, para: sel.todos ? [] : [...sel.para] }); return w;
}
/* Ejecuta una acción de guardado con el botón ocupado, para que un doble toque no la repita. */
const ocupa = (b, f) => async () => { if (b.disabled || !conRed()) return; const t = b.textContent; b.disabled = true; b.textContent = "Guardando…"; try { await f() } catch (e) { falla(e) } b.disabled = false; b.textContent = t };
const guardar = (t, f) => { const b = bot(t, "pri"); b.onclick = ocupa(b, f); return b };

/* ---------- Pantalla principal ---------- */
function matAbrir() {
  if (!mat.clave) return; if (document.querySelector("#matv")) return;
  const v = el("div", "gmv"), prev = document.body.style.overflow; v.id = "matv"; v.style.zIndex = 26;
  v.innerHTML = `<div class="gbar mg"><div><b>📂 MATERIAL</b><small>${esc(N.mesa.nombre)}</small></div><div><button id="matX">✕ Cerrar</button></div></div><div class="mat"><div id="matC"></div><div id="matL"></div></div>`;
  document.body.append(v); document.body.style.overflow = "hidden";
  const tecla = e => { if (e.key === "Escape" && !document.querySelector(".mdl,.mvi")) { e.stopImmediatePropagation(); v.cierra() } };
  const pega = e => { if (mat.gm && !document.querySelector(".mdl,.mvi") && e.clipboardData.files.length) { e.preventDefault(); subir([...e.clipboardData.files]) } };
  v.cierra = () => { v.remove(); document.body.style.overflow = prev; removeEventListener("keydown", tecla, true); removeEventListener("paste", pega) };
  addEventListener("keydown", tecla, true); addEventListener("paste", pega); v.querySelector("#matX").onclick = v.cierra;
  if (mat.gm) { v.ondragover = e => { e.preventDefault(); v.classList.add("soltar") }; v.ondragleave = () => v.classList.remove("soltar");
    v.ondrop = e => { e.preventDefault(); v.classList.remove("soltar"); if (e.dataTransfer.files.length) subir([...e.dataTransfer.files]) }; cargaJug().then(matPinta).catch(() => {}) }
  const c = v.querySelector("#matC");
  if (mat.gm) { const a = el("div", "macc"); a.append(bot("⬆<br>Subir archivo", "pri", eligeArchivos), bot("📝<br>Nueva nota", "", () => editorNota()), bot("📁<br>Nueva carpeta", "", () => editaCarpeta())); c.append(a) }
  const q = el("input", "mbus"); q.type = "search"; q.placeholder = "🔎 Buscar por nombre"; q.value = mat.q; q.setAttribute("aria-label", "Buscar"); q.oninput = () => { mat.q = q.value; matPinta() }; c.append(q);
  matPinta();
}
function matPinta() {
  const n = mat.gm ? 0 : mat.items.filter(esNuevo).length, b = document.querySelector("#matN"); if (b) { b.hidden = !n; b.textContent = n }
  const L = document.querySelector("#matL"); if (!L) return; L.innerHTML = "";
  if (mat.err) { L.append(el("p", "warn", (mat.err.code || "").includes("permission") ? "La nube no deja abrir el material: falta publicar las reglas nuevas de Firestore." : "Error: " + esc(mat.err.code || mat.err.message))); return }
  if (!mat.listo) { L.append(el("p", "mvacio", "Cargando…")); return }
  mat.gm ? pintaGM(L) : pintaJugador(L);
}
const mini = r => `<div class="mmini">${/^data:image\//.test(r.mini) ? `<img src="${esc(r.mini)}" alt="">` : ICONO[r.tipo]}</div>`;
function tarjeta(r, extra) { const t = el("article", "mt"), v = el("button", "mver", `${mini(r)}<div class="mtx"><b>${esc(r.titulo)}</b><small>${NOMTIPO[r.tipo]} · ${peso(r.bytes)}${extra ? " · " + esc(extra) : ""}</small>${r.desc ? `<small>${esc(r.desc)}</small>` : ""}</div>`);
  v.setAttribute("aria-label", "Ver " + r.titulo); v.onclick = () => ver(r); t.append(v); return t }

function pintaGM(L) {
  const uso = mat.items.reduce((s, r) => s + r.bytes, 0), q = llano(mat.q.trim()); if (mat.donde && !carp(mat.donde)) mat.donde = null;
  const cam = el("nav", "mcam"), ir = id => { mat.donde = id; matPinta() };
  if (!q) { const p = camino(mat.donde); [{ id: null, nombre: "🏠 Inicio" }, ...p].forEach((c, i, a) => { if (i) cam.append("›"); if (i === a.length - 1) cam.append(el("b", "", esc(c.nombre))); else { const b = el("button", "", esc(c.nombre)); b.onclick = () => ir(c.id); cam.append(b) } }); if (p.length) L.append(cam) }
  const cs = q ? mat.carpetas.filter(c => llano(c.nombre).includes(q)) : hijas(mat.donde);
  const is = mat.items.filter(r => q ? llano(r.titulo + " " + r.desc).includes(q) : dentroDe(r) === mat.donde).sort((a, b) => nat(a.titulo, b.titulo));
  if (cs.length) { const g = el("div", "mgr"); cs.forEach(c => { const l = enRama(c.id), n = l.length, k = l.filter(seVe).length, t = el("article", "mt car"), v = el("button", "mver", `<div class="mmini">📁</div><div class="mtx"><b>${esc(c.nombre)}</b><small>${n} archivo${n === 1 ? "" : "s"}${n ? ` · ${k || "ninguno"} compartido${k > 1 ? "s" : ""}` : ""}</small></div>`);
    v.onclick = () => { mat.q = ""; const i = document.querySelector(".mbus"); if (i) i.value = ""; ir(c.id) };
    const bs = el("div", "mbt"); bs.append(bot("👥 Compartir carpeta", "pri", () => compartirCarpeta(c)), bot("✏ Cambiar", "", () => editaCarpeta(c)), bot("🗑 Quitar", "dng", () => quitaCarpeta(c))); const ec = estadoCarpeta(c); t.append(v, ec ? chip(ec) : el("span", "mchip si", "◐ Compartida en parte"), bs); g.append(t) });
    L.append(el("h3", "mh", "CARPETAS"), g) }
  if (is.length) { const g = el("div", "mgr"); is.forEach(r => { const t = tarjeta(r, q ? ruta(dentroDe(r)) : ""), bs = el("div", "mbt");
    bs.append(bot("👥 Compartir", "pri", () => compartir(r)), bot("✏ Editar", "", () => r.tipo === "nota" ? abreNota(r) : edita(r)), bot("🗑 Borrar", "dng", () => borra(r))); t.append(chip(r), bs); g.append(t) });
    L.append(el("h3", "mh", "ARCHIVOS"), g) }
  if (!cs.length && !is.length) L.append(el("p", "mvacio", q ? "No hay nada con ese nombre." : "Aquí no hay nada todavía.<br>Pulsa «Subir archivo», arrastra archivos hasta aquí o crea una nota.<br>Todo lo que subas es privado hasta que elijas con quién compartirlo."));
  const u = el("div", "mvacio", `<div class="mmed"><i style="width:${Math.min(100, uso / TOPE * 100)}%"></i></div><small>${peso(uso)} usados de ${peso(TOPE)} recomendados${mat.cache ? " · sin conexión" : ""}</small>`); L.append(u);
}
function pintaJugador(L) {
  const q = llano(mat.q.trim()), is = mat.items.filter(r => !q || llano(r.titulo + " " + r.desc + " " + r.ruta).includes(q));
  const cs = mat.vis.filter(r => !q || llano(r.ruta).includes(q));
  if (!is.length && !cs.length) { L.append(el("p", "mvacio", q ? "No hay nada con ese nombre." : "El GM aún no te ha pasado nada. Cuando lo haga, aparecerá aquí y verás un aviso.")); return }
  const gs = new Map(cs.map(r => [r.ruta, []])); is.forEach(r => gs.set(r.ruta, [...(gs.get(r.ruta) || []), r]));
  [...gs].sort((a, b) => nat(a[0], b[0])).forEach(([rt, l]) => { const g = el("div", "mgr");
    l.sort((a, b) => esNuevo(b) - esNuevo(a) || nat(a.titulo, b.titulo)).forEach(r => { const t = tarjeta(r), bs = el("div", "mbt"); if (esNuevo(r)) t.append(el("span", "mchip nue", "NUEVO")); bs.append(bot("👁 Ver", "", () => ver(r)), bot("⬇ Descargar", "", () => descarga(r))); t.append(bs); g.append(t) });
    L.append(el("h3", "mh", rt ? "📁 " + esc(rt) : "GENERAL")); if (l.length) L.append(g); else if (![...gs.keys()].some(x => x.startsWith(rt + " › "))) L.append(el("p", "mvacio vac", "Vacía de momento")) });
}

/* ---------- Acciones del GM ---------- */
function compartir(r) {
  const d = dialogo("¿Quién puede ver «" + r.titulo + "»?"), e = eligeQuien(r); d.cu.append(e);
  if (dentroDe(r)) d.cu.append(el("p", "", "<small>Verán también el nombre de su carpeta: «" + esc(ruta(dentroDe(r))) + "».</small>"));
  d.pi.append(bot("Cancelar", "", d.cierra), guardar("Guardar", async () => { const v = e.valor(); await N.guardaRecursos([{ r: { ...r, ...v }, antes: r, ruta: ruta(dentroDe(r)) }]); d.cierra(); toast(v.todos || v.para.length ? "Compartido ✓" : "Ahora solo lo ves tú 🔒") }));
}
function compartirCarpeta(c) {
  const l = enRama(c.id), sub = rama(c.id).map(carp), k = l.filter(seVe).length, plural = (n, s) => n + " " + s + (n === 1 ? "" : "s");
  const d = dialogo("¿Quién puede ver la carpeta «" + c.nombre + "»?"), e = eligeQuien(estadoCarpeta(c) || PRIV), w = el("div"); let todo = false;
  const caja = (t, s, v) => { const x = el("button", "mck" + (todo === v ? " on" : ""), `<i>${todo === v ? "✓" : ""}</i><span>${esc(t)}<small>${esc(s)}</small></span>`); x.type = "button"; x.setAttribute("aria-pressed", todo === v); x.onclick = () => { todo = v; pinta() }; return x };
  const pinta = () => w.replaceChildren(
    caja("📁 Solo la carpeta", k ? `Lo de dentro no cambia: ${k === 1 ? "1 archivo sigue compartido" : k + " archivos siguen compartidos"} y el resto, oculto` : "Lo de dentro sigue oculto: lo compartes archivo a archivo cuando toque", false),
    caja("📂 La carpeta y todo lo que hay dentro", plural(l.length, "archivo") + (sub.length > 1 ? ` y ${plural(sub.length - 1, "subcarpeta")}` : "") + ": quedan como elijas arriba", true));
  d.cu.append(e);
  if (l.length || sub.length > 1) { pinta(); d.cu.append(el("label", "t", "¿Qué se comparte?"), w) } else d.cu.append(el("p", "", "La carpeta está vacía: verán su nombre y lo que compartas después."));
  if (c.padre && carp(c.padre)) d.cu.append(el("p", "", "<small>Verán la ruta entera: «" + esc(ruta(c.id)) + "».</small>"));
  d.pi.append(bot("Cancelar", "", d.cierra), guardar("Guardar", async () => { const v = e.valor();
    const cs = (todo ? sub : [c]).map(s => ({ r: recCarpeta(s, v), antes: visDe(s.id), ruta: ruta(s.id) }));
    await N.guardaRecursos([...cs, ...(todo ? l.map(r => ({ r: { ...r, ...v }, antes: r, ruta: rutaDe(r) })) : [])]); d.cierra();
    toast(seVe(v) ? (todo ? "Carpeta y contenido compartidos ✓" : "Carpeta compartida ✓") : !todo && k ? "Carpeta oculta, pero se siguen viendo los archivos compartidos de dentro" : "Ahora solo la ves tú 🔒", !seVe(v) && !todo && k ? 6000 : undefined) }));
}
function editaCarpeta(c, en = mat.donde, alCrear) {
  const d = dialogo(c ? "Cambiar carpeta" : "Nueva carpeta"), n = campo(d.cu, "Nombre", texto(c && c.nombre, "Sesión 1, Reglas, Mapas…", 80)), s = campo(d.cu, "Dentro de", selCarpeta(c ? c.padre : en, c && c.id, false));
  d.pi.append(bot("Cancelar", "", d.cierra), guardar(c ? "Guardar" : "Crear carpeta", async () => {
    const nombre = n.value.trim(), padre = s.value || null; if (!nombre) return toast("Ponle un nombre");
    const base = c || { id: N.nuevoId(), creada: Date.now(), ...PRIV }, nueva = { ...base, nombre, padre };
    await N.setCarpeta(nueva);
    if (c) { mat.carpetas = mat.carpetas.map(x => x.id === c.id ? nueva : x); const v = visDe(c.id); await refrescaRutas([...enRama(c.id), ...visRama(c.id).filter(r => r !== v), ...(v ? [recCarpeta(nueva, v)] : [])]) }   // el nombre que ven los jugadores cambia también
    else if (!carp(nueva.id)) mat.carpetas = [...mat.carpetas, nueva];
    d.cierra(); if (alCrear) alCrear(nueva); if (!c) toast("Carpeta «" + nombre + "» creada ✓") })); n.focus();
}
const refrescaRutas = l => { const v = l.filter(seVe); return v.length ? N.guardaRecursos(v.map(r => ({ r, antes: r, ruta: rutaDe(r) }))) : null };
async function quitaCarpeta(c) {
  const l = mat.items.filter(r => r.carpeta === c.id), hs = hijas(c.id), a = c.padre && carp(c.padre) ? "«" + carp(c.padre).nombre + "»" : "Inicio";
  if (!conRed() || !await pregunta("Quitar la carpeta «" + c.nombre + "»", l.length || hs.length ? `No se borra ningún archivo: lo que hay dentro pasa a ${a} y sigue compartido igual.` : (visDe(c.id) && seVe(visDe(c.id)) ? "La carpeta está vacía. Los jugadores dejarán de verla." : "La carpeta está vacía."), "Quitar carpeta", true)) return;
  try { const padre = carp(c.padre) ? c.padre : null, todo = enRama(c.id), v = visDe(c.id), vs = visRama(c.id).filter(r => r !== v);   // antes de mover nada: luego ya no cuelgan de aquí
    for (const h of hs) await N.setCarpeta({ ...h, padre });
    mat.carpetas = mat.carpetas.filter(x => x.id !== c.id).map(x => x.padre === c.id ? { ...x, padre } : x);
    await N.guardaRecursos(todo.map(r => { const r2 = r.carpeta === c.id ? { ...r, carpeta: padre } : r; return { r: r2, antes: r, ruta: ruta(dentroDe(r2)) } })); await refrescaRutas(vs); if (v) await N.borraRecurso(v); await N.delCarpeta(c.id); toast("Carpeta quitada") } catch (e) { falla(e) }
}
function edita(r) {
  const d = dialogo("Editar"), t = campo(d.cu, "Nombre", texto(r.titulo)), de = campo(d.cu, "Descripción (opcional)", texto(r.desc, "La verán los jugadores", 1000)), s = campo(d.cu, "Carpeta", selCarpeta(dentroDe(r)));
  d.pi.append(bot("Cancelar", "", d.cierra), guardar("Guardar", async () => { if (!t.value.trim()) return toast("Ponle un nombre"); const carpeta = s.value || null;
    await N.guardaRecursos([{ r: { ...r, titulo: t.value.trim(), desc: de.value.trim(), carpeta }, antes: r, ruta: ruta(carpeta) }]); d.cierra(); toast("Guardado ✓") }));
}
async function borra(r) { if (!conRed() || !await pregunta("Borrar «" + r.titulo + "»", (r.todos || r.para.length ? "Dejarán de verlo los jugadores. " : "") + "Se borra para siempre y no se puede recuperar. Si solo quieres esconderlo, usa «Compartir» → «Nadie».", "Borrar para siempre", true)) return;
  try { await N.borraRecurso(r); toast("Borrado") } catch (e) { falla(e) } }

/* ---------- Notas: editor, formato y pegado desde Word/Excel ---------- */
async function abreNota(r) { try { editorNota({ r, txt: (await N.getArchivo(r.id)).texto }) } catch (e) { falla(e) } }
function editorNota({ r, txt = "", titulo = "", alGuardar } = {}) {
  const d = dialogo(r ? "Editar nota" : "Nueva nota", true), t = campo(d.cu, "Título", texto(r ? r.titulo : titulo, "Modificadores de combate"));
  const he = el("div", "mhe"), a = el("textarea", "mf"), pv = el("div", "mno"); a.value = txt; a.maxLength = LIM_TXT; a.placeholder = "Escribe o pega aquí. Si pegas desde Word o Excel se conservan los títulos y las tablas."; pv.hidden = true;
  const pon = (x, y = "", linea) => { a.focus(); const i = a.selectionStart, f = a.selectionEnd, s = a.value.slice(i, f), sal = linea && i && a.value[i - 1] !== "\n" ? "\n" : ""; a.setRangeText(sal + x + s + y, i, f, "end"); if (!s && y) a.selectionEnd = a.selectionStart = a.selectionEnd - y.length };
  const vb = bot("👁 Ver", "", () => { pv.hidden = !pv.hidden; a.hidden = !pv.hidden; vb.textContent = pv.hidden ? "👁 Ver" : "✏ Escribir"; pv.innerHTML = formato(a.value) });
  he.append(bot("Título", "", () => pon("## ", "", true)), bot("<b>Negrita</b>", "", () => pon("**", "**")), bot("• Lista", "", () => pon("- ", "", true)), bot("▦ Tabla", "", () => pon("| Situación | Modificador |\n|---|---|\n| Oscuridad | +2 |\n", "", true)), vb);
  d.cu.append(el("label", "t", "Texto"), he, a, pv);
  a.onpaste = e => { const h = e.clipboardData.getData("text/html"); if (/<(table|h[1-6]|li|b|strong)\b|MsoList/i.test(h)) { e.preventDefault(); pon(deHtml(h)) } };
  let s, q; if (!alGuardar) { s = campo(d.cu, "Carpeta", selCarpeta(r ? dentroDe(r) : mat.donde)); if (!r) { q = eligeQuien(PRIV); d.cu.append(el("label", "t", "¿Quién puede verla?"), q) } }
  const sale = async () => { if (a.value === txt || await pregunta("¿Salir sin guardar?", "Perderás lo que has escrito.", "Salir", true)) d.cierra() };
  d.pi.append(bot("Cancelar", "", sale), guardar(alGuardar ? "Listo" : "Guardar", async () => {
    const tt = t.value.trim(), x = a.value; if (!tt) return toast("Ponle un título"); if (!x.trim()) return toast("La nota está vacía");
    if (alGuardar) { alGuardar(tt, x); return d.cierra() }
    const carpeta = s.value || null, ya = Date.now(), base = r || { id: N.nuevoId(), desc: "", tipo: "nota", mime: "text/plain", mini: "", creado: ya, ...q.valor() };
    const cambia = !r || x !== txt, n = { ...base, titulo: tt, carpeta, bytes: new Blob([x]).size, rev: cambia ? ya : r.rev };
    await N.guardaRecursos([{ r: n, antes: r, ruta: ruta(carpeta), ...(cambia ? { contenido: { texto: x } } : {}) }]); d.cierra(); toast("Nota guardada ✓") }));
  if (!txt) t.focus();
}
/* Texto con formato sencillo → HTML. Primero se escapa todo: nunca se ejecuta nada de lo escrito. */
function formato(t) {
  const li = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, "$1<i>$2</i>").replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>').replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
  const L = t.replace(/\r/g, "").split("\n"), o = []; let i = 0, m;
  const cel = s => s.trim().replace(/^\||\|$/g, "").split("|").map(x => x.trim()), junta = re => { const g = []; while (i < L.length && re.test(L[i])) g.push(L[i++]); return g };
  while (i < L.length) { const s = L[i];
    if (!s.trim()) i++;
    else if (m = s.match(/^(#{1,6})\s+(.*)/)) { const n = Math.min(3, m[1].length); o.push(`<h${n}>${li(m[2])}</h${n}>`); i++ }
    else if (/^\s*(---+|\*\*\*+)\s*$/.test(s)) { o.push("<hr>"); i++ }
    else if (/^\s*\|/.test(s)) { let f = junta(/^\s*\|/), cab = f[1] && /^[\s|:-]+$/.test(f[1]); const fila = (x, c) => "<tr>" + cel(x).map(y => `<${c}>${li(y)}</${c}>`).join("") + "</tr>"; if (cab) f.splice(1, 1); o.push('<div class="tb"><table>' + f.map((x, k) => fila(x, cab && !k ? "th" : "td")).join("") + "</table></div>") }
    else if (/^\s*[-*•]\s+/.test(s)) o.push("<ul>" + junta(/^\s*[-*•]\s+/).map(x => "<li>" + li(x.replace(/^\s*[-*•]\s+/, "")) + "</li>").join("") + "</ul>");
    else if (/^\s*\d+[.)]\s+/.test(s)) o.push(`<ol start="${parseInt(s)}">` + junta(/^\s*\d+[.)]\s+/).map(x => "<li>" + li(x.replace(/^\s*\d+[.)]\s+/, "")) + "</li>").join("") + "</ol>");
    else { const g = [L[i++]]; while (i < L.length && L[i].trim() && !/^(#{1,6}\s|\s*\||\s*[-*•]\s|\s*\d+[.)]\s|\s*---)/.test(L[i])) g.push(L[i++]); o.push("<p>" + g.map(li).join("<br>") + "</p>") } }
  return o.join("");
}
/* HTML (de Word, Excel o una web) → el mismo formato sencillo. DOMParser no ejecuta scripts. */
function deHtml(h) {
  const plano = s => s.replace(/\s+/g, " ");
  const hijos = n => [...n.childNodes].map(nodo).join("");
  const marca = (n, m) => { const s = hijos(n), x = s.trim(); return x && !x.includes("\n") && !x.includes("**") ? s.replace(x, m + x + m) : s };
  const lista = (n, num) => "\n" + [...n.children].map((x, i) => (num ? i + 1 + ". " : "- ") + hijos(x).trim().replace(/\n+/g, " ")).join("\n") + "\n\n";
  const tabla = n => { const f = [...n.rows].map(r => [...r.cells].map(c => hijos(c).trim().replace(/\s*\n\s*/g, " ").replace(/\|/g, "/"))); if (!f.length) return ""; const k = Math.max(...f.map(x => x.length));
    f.forEach(x => { while (x.length < k) x.push("") }); f[0] = f[0].map(x => x.replace(/\*\*/g, "")); const l = f.map(x => "| " + x.join(" | ") + " |"); l.splice(1, 0, "|" + "---|".repeat(k)); return "\n\n" + l.join("\n") + "\n\n" };
  const nodo = n => { if (n.nodeType === 3) return plano(n.data); if (n.nodeType !== 1) return ""; const g = n.tagName;
    if (/^(STYLE|SCRIPT|HEAD|IMG|TITLE|META)$/.test(g)) return ""; if (/^H[1-6]$/.test(g)) return "\n\n" + "#".repeat(+g[1]) + " " + hijos(n).trim().replace(/\*\*/g, "") + "\n\n";
    if (g === "TABLE") return tabla(n); if (g === "UL" || g === "OL") return lista(n, g === "OL"); if (g === "BR") return "\n"; if (g === "B" || g === "STRONG") return marca(n, "**"); if (g === "I" || g === "EM") return marca(n, "*");
    if (g === "A" && /^https?:/.test(n.getAttribute("href") || "")) { const s = hijos(n).trim(); return s ? `[${s}](${n.getAttribute("href")})` : "" }
    if (g === "P" || g === "DIV") { const s = hijos(n).trim(); return !s ? "" : /MsoList/.test(n.className) ? "\n- " + s.replace(/^[·•o§\-–]\s*/, "") : "\n\n" + s + "\n\n" } return hijos(n) };
  return hijos(new DOMParser().parseFromString(h, "text/html").body).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
function deCsv(t) { const pr = t.split("\n")[0], sep = [";", "\t", ","].sort((a, b) => pr.split(b).length - pr.split(a).length)[0], f = [[""]]; let q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i], u = f[f.length - 1]; if (q) { if (c === '"') { if (t[i + 1] === '"') { u[u.length - 1] += '"'; i++ } else q = false } else u[u.length - 1] += c } else if (c === '"') q = true; else if (c === sep) u.push(""); else if (c === "\n") f.push([""]); else if (c !== "\r") u[u.length - 1] += c }
  const l = f.filter(x => x.some(y => y.trim())).map(x => "| " + x.map(y => y.trim().replace(/\s*\n\s*/g, " ").replace(/\|/g, "/")).join(" | ") + " |"); if (l.length) l.splice(1, 0, "|" + "---|".repeat(f[0].length)); return l.join("\n") }
async function leeTexto(f) { const b = await f.arrayBuffer(); try { return new TextDecoder("utf-8", { fatal: true }).decode(b) } catch { return new TextDecoder("windows-1252").decode(b) } }   // Excel en español guarda en Windows-1252

/* ---------- Reductor de imágenes ---------- */
const aBlob = (c, t, q) => new Promise(r => c.toBlob(r, t, q));
const lienzo = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c };
let _webp; const hayWebp = () => _webp ??= aBlob(lienzo(2, 2), "image/webp", .8).then(b => !!b && b.type === "image/webp");   // Safari puede devolver PNG sin avisar
async function abreImagen(blob) { const i = new Image(), u = URL.createObjectURL(blob); i.src = u; try { await i.decode() } catch (e) { URL.revokeObjectURL(u); throw e } i.suelta = () => URL.revokeObjectURL(u); return i }
function pinta(img, [x, y, w, h], lado, blanco) { const k = Math.min(1, lado / Math.max(w, h)), c = lienzo(w * k, h * k), g = c.getContext("2d"); g.imageSmoothingQuality = "high"; if (blanco) { g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height) } g.drawImage(img, x, y, w, h, 0, 0, c.width, c.height); return c }
async function miniatura(img, w, h) { const wp = await hayWebp(); for (const [l, q] of [[360, .6], [240, .5], [140, .4]]) { const c = pinta(img, [0, 0, w, h], l, !wp), u = c.toDataURL(wp ? "image/webp" : "image/jpeg", q); if (u.length < 55000) return u } return "" }
/* Baja calidad y tamaño por pasos hasta que cabe; se queda con la mejor versión que cumpla el límite. */
async function comprime(img, rect) { const wp = await hayWebp(), t = wp ? "image/webp" : "image/jpeg";
  for (const lado of [2600, 2200, 1800, 1500, 1200, 900]) { const c = pinta(img, rect, lado, !wp); for (const q of [.84, .72, .6, .48]) { const b = await aBlob(c, t, q); if (b && b.size <= LIM) return { blob: b, w: c.width, h: c.height }; if (b && b.size > LIM * 2) break } /* ni con la calidad mínima cabría: menos tamaño */ }
  throw new Error("No se ha podido reducir la imagen") }
async function filasImagen(f, trozos = 1) {
  const img = await abreImagen(f), W = img.naturalWidth, H = img.naturalHeight, base = sinExt(f.name), filas = []; if (!W) throw new Error("vacía");
  try { const nx = trozos === 4 ? 2 : trozos === 2 && W >= H ? 2 : 1, ny = trozos === 4 ? 2 : trozos === 2 && W < H ? 2 : 1, noms = trozos === 4 ? ["arriba izquierda", "arriba derecha", "abajo izquierda", "abajo derecha"] : nx === 2 ? ["izquierda", "derecha"] : ["arriba", "abajo"];
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      // Los trozos se solapan un 4 % para que no se pierda nada en el corte.
      const m = trozos > 1 ? .04 : 0, x0 = Math.max(0, (x / nx - (x ? m : 0)) * W), y0 = Math.max(0, (y / ny - (y ? m : 0)) * H), rect = [x0, y0, Math.min(W, ((x + 1) / nx + (x < nx - 1 ? m : 0)) * W) - x0, Math.min(H, ((y + 1) / ny + (y < ny - 1 ? m : 0)) * H) - y0];
      let r = await comprime(img, rect), mime = r.blob.type; const cabe = f.size <= LIM && /^image\/(webp|jpeg|png|gif)$/.test(f.type);
      if (trozos === 1 && cabe && (f.size <= r.blob.size || f.type === "image/gif")) { r = { blob: f, w: W, h: H }; mime = f.type }   // ya era pequeña (o es un GIF animado): se deja igual
      const im = trozos === 1 ? await miniatura(img, W, H) : await (async () => { const z = await abreImagen(r.blob); const u = await miniatura(z, r.w, r.h); z.suelta(); return u })();
      filas.push({ titulo: base + (trozos > 1 ? " – " + noms[y * nx + x] : ""), tipo: "imagen", mime, blob: r.blob, mini: im, sub: trozos > 1 ? base : "", nota: trozos === 1 ? (r.blob === f ? `${peso(f.size)}: ya era pequeña, se sube tal cual` : `${peso(f.size)} → <b>${peso(r.blob.size)}</b> (${Math.round((1 - r.blob.size / f.size) * 100)} % menos) · ${r.w}×${r.h}`) : `<b>${peso(r.blob.size)}</b> · ${r.w}×${r.h}`, grande: trozos === 1 && Math.max(W, H) > 1.25 * Math.max(r.w, r.h) }) }
    return filas } finally { img.suelta() }
}

/* ---------- PDF: abrir, reducir, partir y pasar a texto ---------- */
const sinExt = n => n.replace(/\.[^.]+$/, "").trim().slice(0, 110) || "Archivo";
const carga = {}; const unaVez = (k, f) => carga[k] ||= f().catch(e => { delete carga[k]; throw e });
const guion = src => new Promise((ok, ko) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); ko(new Error("No se pudo cargar una pieza de la app (¿sin internet?)")) }; document.head.append(s) });
const conPdfjs = () => unaVez("pdfjs", async () => { const m = await import("./lib/pdf.min.mjs"); m.GlobalWorkerOptions.workerSrc = "lib/pdf.worker.min.mjs"; return m });
const conPdfLib = () => unaVez("pdflib", async () => { await guion("lib/pdf-lib.min.js"); return window.PDFLib });
const conMammoth = () => unaVez("mammoth", async () => { await guion("lib/mammoth.browser.min.js"); return window.mammoth });
const abrePdf = async blob => (await conPdfjs()).getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
async function hoja(doc, n, lado, modo) { const p = await doc.getPage(n), a = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: lado / Math.max(a.width, a.height) }), c = lienzo(v.width, v.height), g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  await p.render({ canvasContext: g, viewport: v, intent: modo || "print" }).promise; p.cleanup(); c.pw = a.width; c.ph = a.height; return c }   // «print» no se para si la pestaña queda en segundo plano
async function hojaJpg(doc, n) { let b, c; for (const [l, q] of [[1500, .55], [1300, .45], [1000, .4]]) { c = await hoja(doc, n, l); b = await aBlob(c, "image/jpeg", q); if (b.size <= LIM * .9) break } const o = { b, w: c.pw, h: c.ph, n }; c.width = c.height = 0; return o }
async function miniPdf(doc, n = 1) { const c = await hoja(doc, n, 500); return miniatura(c, c.width, c.height) }
const pags = l => { const o = []; for (const n of l) { const u = o[o.length - 1]; if (u && n === u[1] + 1) u[1] = n; else o.push([n, n]) } return (l.length > 1 ? "págs. " : "pág. ") + o.map(([a, b]) => a === b ? a : a + "-" + b).join(", ") };
function leeRango(s, max) { const o = new Set(); for (const t of s.split(/[,;y]+/)) { if (!t.trim()) continue; const m = t.trim().match(/^(\d+)(?:\s*(?:-|–|a)\s*(\d+))?$/); if (!m) return null; const a = +m[1], b = +(m[2] || m[1]); if (a < 1 || b > max || a > b) return null; for (let i = a; i <= b; i++) o.add(i) } return o.size ? [...o].sort((a, b) => a - b) : null }
class Cancelado extends Error { }
/* Páginas convertidas en foto más ligera, agrupadas hasta llenar cada parte. */
async function pdfReducido(ctx, lista) {
  const { PDFDocument } = await conPdfLib(), partes = []; let g = [], s = 5000;
  const cierra = async () => { if (!g.length) return; const d = await PDFDocument.create(); for (const h of g) { const j = await d.embedJpg(await h.b.arrayBuffer()); d.addPage([h.w, h.h]).drawImage(j, { x: 0, y: 0, width: h.w, height: h.h }) } partes.push({ blob: new Blob([await d.save()], { type: "application/pdf" }), l: g.map(h => h.n) }); g = []; s = 5000 };
  for (const n of lista) { ctx.paso(); const h = await hojaJpg(ctx.doc, n); if (s + h.b.size + 1500 > LIM) await cierra(); g.push(h); s += h.b.size + 1500 }
  await cierra(); return partes;
}
/* Copia las páginas tal cual. Si una sola página no cabe, solo esa se reduce. */
async function pdfPartido(ctx, lista) {
  const { PDFDocument } = await conPdfLib(); let src; try { src = ctx.src ||= await PDFDocument.load(await ctx.file.arrayBuffer()) } catch { return pdfReducido(ctx, lista) }   // protegido contra edición
  const parte = async l => { ctx.mira(); const d = await PDFDocument.create(); (await d.copyPages(src, l.map(n => n - 1))).forEach(p => d.addPage(p)); const b = new Blob([await d.save()], { type: "application/pdf" }); await new Promise(r => setTimeout(r));
    if (b.size <= LIM) { l.forEach(() => ctx.paso()); return [{ blob: b, l }] } if (l.length === 1) return pdfReducido(ctx, l);
    const k = Math.min(l.length, Math.max(2, Math.ceil(b.size / LIM * 1.08))), o = []; for (let i = 0; i < k; i++) o.push(...await parte(l.slice(Math.round(i * l.length / k), Math.round((i + 1) * l.length / k)))); return o };
  const bruto = await parte(lista); return bruto;
}
async function pdfTexto(ctx, lista) { const o = []; for (const n of lista) { ctx.paso(); const p = await ctx.doc.getPage(n), c = await p.getTextContent(); let s = ""; for (const i of c.items) s += (i.str || "") + (i.hasEOL ? "\n" : ""); p.cleanup(); o.push({ n, t: s.replace(/-\n(?=[a-záéíóúñ])/g, "").replace(/[ \t]+/g, " ").trim() }) } return o }
async function filasPdf(partes, base, sub) { const o = []; for (let i = 0; i < partes.length; i++) { const p = partes[i]; let m = ""; try { const d = await abrePdf(p.blob); m = await miniPdf(d); d.destroy() } catch (e) { console.error(e) }
  o.push({ titulo: base + (partes.length > 1 ? ` – parte ${i + 1} de ${partes.length}` : "") + ` (${pags(p.l)})`, tipo: "pdf", mime: "application/pdf", blob: p.blob, mini: m, sub, nota: `<b>${peso(p.blob.size)}</b> · ${p.l.length} página${p.l.length === 1 ? "" : "s"}` }) } return o }

/* ---------- Pantalla de subida ---------- */
function eligeArchivos() { if (!conRed()) return; const i = el("input"); i.type = "file"; i.multiple = true; i.onchange = () => i.files.length && subir([...i.files]); i.click() }
function subir(files) {
  if (document.querySelector("#msub")) return; const d = dialogo("Subir material", true); d.o.id = "msub";
  let filas = [], ocupado = false, corta = false, fin = false; const lista = el("div"), est = el("p"), dest = selCarpeta(mat.donde), q0 = el("div"); const q = eligeQuien(PRIV); est.setAttribute("aria-live", "polite"); q0.append(q);
  d.cu.append(est, lista, el("label", "t", "¿En qué carpeta?"), dest, el("label", "t", "¿Quién puede verlo?"), q0); dest.setAttribute("aria-label", "Carpeta");
  const mas = bot("＋ Añadir otro", "", () => { const i = el("input"); i.type = "file"; i.multiple = true; i.onchange = () => anade([...i.files]); i.click() });
  const can = bot("Cancelar", "", async () => { if (ocupado) { corta = true; est.textContent = "Parando…"; return } if (!filas.length || await pregunta("¿Salir sin subir nada?", "Se pierde lo que has preparado aquí. Tus archivos originales no se tocan.", "Salir", true)) { fin = true; d.cierra() } });
  const ok = bot("Subir", "pri", () => { if (!ocupado && conRed()) sube().catch(falla) }); d.pi.append(can, mas, ok);
  const estado = () => { const l = filas.filter(f => f.tipo), n = l.length; ok.textContent = n ? `Subir ${n} archivo${n === 1 ? "" : "s"}` : "Subir"; ok.disabled = ocupado || !n; mas.disabled = ocupado; can.textContent = ocupado ? "Parar" : "Cancelar" };
  const cambia = (vieja, nuevas) => { const i = filas.indexOf(vieja); if (i >= 0) filas.splice(i, 1, ...nuevas); pintaFilas() };
  const trabaja = async f => { ocupado = true; corta = false; est.textContent = "Preparando…"; estado(); lista.querySelectorAll("button,input,textarea").forEach(x => x.disabled = true); try { await f() } catch (e) { if (e instanceof Cancelado) toast("Parado"); else falla(e) } ocupado = false; est.textContent = ""; pintaFilas() };
  const contexto = (p, total) => { let k = 0; return { ...p, src: null, mira() { if (corta || fin) throw new Cancelado() }, paso() { this.mira(); est.textContent = `Preparando página ${Math.min(++k, total)} de ${total}…` } } };

  function pintaFilas() { lista.innerHTML = ""; if (!filas.length && !ocupado) lista.append(el("p", "", "Elige un archivo para empezar.")); filas.forEach(f => lista.append(f.tipo ? filaBien(f) : filaMal(f))); estado() }
  function filaBien(f) { const c = el("div", "mfi"), a = el("div", "mfa"), m = el("button", "mmini", f.mini ? `<img src="${esc(f.mini)}" alt="">` : ICONO[f.tipo]), x = el("div"), t = texto(f.titulo); m.type = "button"; m.title = "Ver cómo queda"; m.setAttribute("aria-label", "Ver cómo queda"); m.onclick = () => ver(f, f); t.setAttribute("aria-label", "Nombre"); t.oninput = () => f.titulo = t.value;
    x.append(t, el("small", "", f.nota)); a.append(m, x); c.append(a); const bs = el("div", "mbt"); bs.style.padding = "8px 0 0"; bs.append(bot("👁 Ver cómo queda", "", () => ver(f, f)), bot("✕ No subir", "", () => cambia(f, []))); c.append(bs);
    if (f.grande) { c.append(el("small", "", "Era muy grande y ha perdido detalle. Mira cómo queda; si no se lee la letra pequeña, pártela:")); const b2 = el("div", "mbt"); for (const n of [2, 4]) b2.append(bot(`✂ En ${n} trozos`, "", () => trabaja(async () => cambia(f, await filasImagen(f.file, n))))); b2.style.padding = "6px 0 0"; c.append(b2) } return c }
  function filaMal(f) { const c = el("div", "mfi mal"); c.append(el("b", "", "⚠ " + esc(f.file.name)), el("p", "", f.msg)); (f.pdf ? solucionesPdf(f, c) : (f.sol || []).forEach(s => c.append(solucion(...s)))); c.append(solucion("✕ Quitar este archivo", "No subirlo", () => cambia(f, []))); return c }
  const solucion = (t, s, f, pri) => { const b = el("button", "mso" + (pri ? " pri" : ""), `<b>${t}</b><small>${s}</small>`); b.type = "button"; b.onclick = f; return b };
  const otro = f => ["🔁 Elegir otro archivo", "Cuando lo tengas convertido", () => { const i = el("input"); i.type = "file"; i.onchange = () => { cambia(f, []); anade([...i.files]) }; i.click() }];
  const aNota = (f, tx, por) => [por || "📝 Escribirlo en una nota", "Puedes copiar y pegar el texto y las tablas: se conserva el formato", () => editorNota({ titulo: sinExt(f.file.name), txt: tx || "", alGuardar: (t, x) => cambia(f, [filaNota(t, x)]) })];
  const filaNota = (t, x, sub = "") => ({ titulo: t, tipo: "nota", mime: "text/plain", texto: x, mini: "", sub, nota: `Nota de texto · <b>${peso(new Blob([x]).size)}</b>` });
  const notasDe = (t, x) => { const o = []; let r = x; while (r.length > LIM_TXT) { let k = r.lastIndexOf("\n\n", LIM_TXT); if (k < LIM_TXT / 2) k = LIM_TXT; o.push(r.slice(0, k)); r = r.slice(k).trim() } o.push(r); return o.map((p, i) => filaNota(t + (o.length > 1 ? ` – parte ${i + 1} de ${o.length}` : ""), p, o.length > 2 ? t : "")) };

  function solucionesPdf(f, c) {
    const p = f.pdf, r = campo(c, `Páginas que quieres subir (tiene ${p.n})`, texto(f.rango || "1-" + p.n, "1-20, 35")), av = el("small"), caja = el("div"), ops = el("div"); r.style.textAlign = "center"; c.append(av, ops, caja);
    const con = fn => () => { const l = leeRango(r.value, p.n); if (!l) return toast(`Escribe las páginas así: 1-20, 35 (de 1 a ${p.n})`); f.rango = r.value; trabaja(async () => { const base = sinExt(f.file.name), ctx = contexto(p, l.length), nuevas = await fn(ctx, l, base); cambia(f, nuevas) }) };
    const sub = (x, base) => x.length > 2 ? base : "", red = con(async (ctx, l, b) => { const x = await pdfReducido(ctx, l); return filasPdf(x, b, sub(x, b)) }), par = con(async (ctx, l, b) => { const x = await pdfPartido(ctx, l); return filasPdf(x, b, sub(x, b)) });
    const calc = () => { const l = leeRango(r.value, p.n); ops.innerHTML = ""; if (!l) { av.textContent = "Escribe las páginas así: 1-20, 35"; return }
      const k = l.length, nr = Math.max(1, Math.ceil(p.jpg * k / (LIM * .93))), np = Math.max(1, Math.ceil(f.file.size / p.n * k / (LIM * .85))), un = n => n === 1 ? "Cabe en 1 solo archivo" : `Salen unos ${n} archivos`; const mejor = nr <= np;
      av.innerHTML = Math.min(nr, np) > 12 ? "⚠ Son muchos archivos para los jugadores. Mejor pon arriba solo las páginas que necesitéis." : ""; if (!mejor) av.innerHTML += (av.innerHTML ? "<br>" : "") + "Este PDF ya viene muy comprimido: reducirlo más no ahorraría nada.";
      const A = solucion((mejor ? "⭐ " : "") + "Reducirlo" + (nr > 1 ? " y partirlo solo" : ""), un(nr) + ". Cada página pasa a ser una imagen más ligera." + (nr > 1 ? " Con nombre, número de parte y páginas." : ""), red, mejor), B = solucion((mejor ? "" : "⭐ ") + "Partirlo sin perder calidad", un(np) + ", numerados y con sus páginas.", par, !mejor);
      ops.append(...(!mejor ? [B] : f.file.size / p.n > LIM ? [A] : [A, B]), solucion("✋ Partirlo yo por capítulos", "Tú pones el nombre y las páginas de cada trozo", porCapitulos)); if (p.hayTexto) ops.append(solucion("📝 Pasarlo a texto", "Una nota que pesa poquísimo y se lee bien en el móvil. Se pierden dibujos y tablas.", con(async (ctx, l, b) => notasDe(b, (await pdfTexto(ctx, l)).map(x => x.t).filter(Boolean).join("\n\n"))))) };
    const porCapitulos = () => { caja.innerHTML = ""; const t = campo(caja, "Un trozo por línea: nombre y páginas", el("textarea", "mf")); t.style.minHeight = "120px"; t.placeholder = "Combate: 207-215\nSalud: 215-218"; t.value = f.caps || ""; t.oninput = () => f.caps = t.value;
      caja.append(solucion("✂ Partir así", "Si un trozo no cabe, se divide o se reduce solo", () => { const cs = []; for (const s of t.value.split("\n")) { if (!s.trim()) continue; const m = s.match(/^(.+?)\s*[:=]\s*(.+)$/), l = m && leeRango(m[2], p.n); if (!l) return toast(`No entiendo la línea «${s.trim()}». Ejemplo: Combate: 207-215 (el PDF tiene ${p.n} páginas)`, 6000); cs.push([m[1].trim().slice(0, 110), l]) } if (!cs.length) return toast("Escribe al menos una línea");
        trabaja(async () => { const ctx = contexto(p, cs.reduce((s, x) => s + x[1].length, 0)), o = []; for (const [n, l] of cs) o.push(...await filasPdf(await pdfPartido(ctx, l), n, cs.length > 2 ? sinExt(f.file.name) : "")); cambia(f, o) }) }, true)); t.focus(); caja.scrollIntoView({ block: "nearest" }) };
    r.oninput = calc; calc();
  }
  async function preparaPdf(f) {
    let doc; try { doc = await abrePdf(f.file) } catch (e) { if (e.name === "PasswordException") { f.msg = "Este PDF tiene contraseña y no se puede abrir."; f.sol = [["🔓 Cómo quitarla", "Ábrelo con su contraseña, elige Imprimir → «Guardar como PDF» y sube la copia", otro(f)[2]], aNota(f)]; return [f] } if (e.name !== "InvalidPDFException") throw e; f.msg = "El PDF está dañado o no es un PDF de verdad."; f.sol = [otro(f), aNota(f)]; return [f] }
    if (f.file.size <= LIM) { const m = await miniPdf(doc).catch(() => ""), n = doc.numPages; doc.destroy(); return [{ titulo: sinExt(f.file.name), tipo: "pdf", mime: "application/pdf", blob: f.file, mini: m, sub: "", nota: `<b>${peso(f.file.size)}</b> · ${n} página${n === 1 ? "" : "s"}: cabe tal cual` }] }
    const n = doc.numPages, mu = [...new Set([Math.ceil(n * .25), Math.ceil(n * .5), Math.ceil(n * .8)])]; let s = 0, ch = 0; for (const k of mu) { s += (await hojaJpg(doc, k)).b.size; const c = await (await doc.getPage(k)).getTextContent(); ch += c.items.reduce((a, i) => a + (i.str || "").length, 0) }
    f.pdf = { file: f.file, doc, n, jpg: s / mu.length + 1500, hayTexto: ch / mu.length > 200 }; f.msg = `Pesa <b>${peso(f.file.size)}</b> y el máximo por archivo es ${peso(LIM)}. No pasa nada, elige cómo lo subimos:`; return [f];
  }
  async function prepara(f) {
    const F = f.file, x = (F.name.match(/\.([^.]+)$/) || [, ""])[1].toLowerCase(), t = F.type;
    if (x === "pdf" || t === "application/pdf") return preparaPdf(f);
    if (x === "docx") { try { const r = await (await conMammoth()).convertToHtml({ arrayBuffer: await F.arrayBuffer() }), h = r.value, tx = deHtml(h); if (!tx.trim()) throw new Error("vacío"); const l = notasDe(sinExt(F.name), tx); l[0].nota += " · convertido desde Word" + (/<img/.test(h) ? ". ⚠ Las imágenes del documento no se incluyen: súbelas aparte o guárdalo como PDF" : ""); return l } catch (e) { console.error(e); f.msg = "No se ha podido leer este Word."; f.sol = [["📄 Guárdalo como PDF", "En Word: Archivo → Guardar como → PDF, y sube el PDF", otro(f)[2]], aNota(f)]; return [f] } }
    if (["txt", "md", "markdown"].includes(x)) return notasDe(sinExt(F.name), await leeTexto(F)); if (x === "csv" || x === "tsv") return notasDe(sinExt(F.name), deCsv(await leeTexto(F)));
    if (t.startsWith("image/") || ["heic", "heif", "tif", "tiff", "jpg", "jpeg", "png", "webp", "gif", "bmp", "svg"].includes(x)) { try { return (await filasImagen(F)).map(r => ({ ...r, file: F })) } catch (e) { console.error(e); f.msg = "El navegador no sabe abrir esta imagen."; f.sol = [["📸 Haz una captura de pantalla", "Abre la imagen, captura la pantalla y sube la captura", otro(f)[2]], ["🔄 Guárdala como JPG", "En iPhone: Ajustes → Cámara → Formatos → «El más compatible»", otro(f)[2]]]; return [f] } }
    if (["doc", "odt", "rtf", "ppt", "pptx", "odp", "pages", "key"].includes(x)) { f.msg = "Este formato no se puede abrir en la app."; f.sol = [["📄 Guárdalo como PDF", "En el programa: Archivo → Guardar como (o Exportar) → PDF, y súbelo", otro(f)[2]], aNota(f)] }
    else if (["xls", "xlsx", "ods", "numbers"].includes(x)) { f.msg = "Las hojas de cálculo no se suben enteras, pero la tabla sí se puede compartir."; f.sol = [aNota(f, "", "▦ Pegar la tabla en una nota"), ["📄 Guárdala como CSV", "En Excel: Archivo → Guardar como → CSV. Se convierte sola en tabla", otro(f)[2]]] }
    else if (/^(video|audio)\//.test(t) || ["mp4", "mov", "mp3", "wav", "m4a", "avi", "mkv"].includes(x)) { f.msg = "Los vídeos y audios pesan demasiado para la nube gratuita."; f.sol = [aNota(f, "Pega aquí el enlace (YouTube, Drive…):\n\nhttps://", "🔗 Compartir un enlace en una nota"), ["📸 Subir una imagen", "Una captura del momento importante", otro(f)[2]]] }
    else if (["zip", "rar", "7z"].includes(x)) { f.msg = "Los archivos comprimidos no se pueden ver en la app."; f.sol = [["📂 Descomprímelo", "Saca los archivos de dentro y súbelos (puedes elegir varios a la vez)", otro(f)[2]]] }
    else { f.msg = "La app admite imágenes, PDF, Word (.docx), CSV y texto."; f.sol = [["📄 Conviértelo en PDF", "Ábrelo e imprímelo como PDF, y súbelo", otro(f)[2]], aNota(f)] } return [f];
  }
  const anade = files => files.length && !ocupado && trabaja(async () => { let i = 0; for (const file of files) { if (corta || fin) break; est.textContent = `Preparando y reduciendo «${file.name}» (${++i} de ${files.length})…`; let l; try { l = await prepara({ file }) } catch (e) { console.error(e); const f = { file, msg: "No se ha podido preparar este archivo: " + esc(e.message || e) }; f.sol = [otro(f), aNota(f)]; l = [f] } filas.push(...l) } });
  async function sube() {
    const l = filas.filter(f => f.tipo); if (l.some(f => !f.titulo.trim())) return toast("Hay un archivo sin nombre");
    const nuevo = l.reduce((s, f) => s + (f.blob ? f.blob.size : f.texto.length), 0), uso = mat.items.reduce((s, r) => s + r.bytes, 0);
    if (uso + nuevo > TOPE && !await pregunta("Vas a pasar del espacio recomendado", `Usarías ${peso(uso + nuevo)} de ${peso(TOPE)}. La nube gratuita tiene un límite total: borra lo que ya no uséis o sube menos páginas.`, "Subir igualmente")) return;
    const v = q.valor(), padre = dest.value || null, subs = {}; ocupado = true; estado(); let n = 0;
    try { for (const f of [...l]) { ok.textContent = `Subiendo ${++n} de ${l.length}…`; let carpeta = padre;
        if (f.sub) { if (!subs[f.sub]) { const ya = hijas(padre).find(c => c.nombre === f.sub); if (ya) subs[f.sub] = ya.id; else { const c = { id: N.nuevoId(), nombre: f.sub.slice(0, 80), padre, creada: Date.now(), ...v }; await N.setCarpeta(c); if (!carp(c.id)) mat.carpetas = [...mat.carpetas, c]; subs[f.sub] = c.id } } carpeta = subs[f.sub] }
        const ahora = Date.now(), r = { id: N.nuevoId(), titulo: f.titulo.trim(), desc: "", tipo: f.tipo, mime: f.mime, bytes: f.blob ? f.blob.size : new Blob([f.texto]).size, mini: f.mini || "", carpeta, creado: ahora, rev: ahora, ...v };
        await N.guardaRecursos([{ r, ruta: ruta(carpeta), contenido: f.blob ? { blob: f.blob } : { texto: f.texto } }]); filas.splice(filas.indexOf(f), 1) }   // lo ya subido sale de la lista: si algo falla, se reintenta solo el resto
    } finally { ocupado = false; pintaFilas() }
    toast((n === 1 ? "Subido" : n + " archivos subidos") + (v.todos || v.para.length ? " y compartido" + (n === 1 ? "" : "s") + " ✓" : " ✓ (de momento solo lo ves tú)"), 4500); if (!filas.length) { fin = true; d.cierra() }
  }
  pintaFilas(); anade(files);
}

/* ---------- Visor y descarga ---------- */
async function guardaEnMovil(blob, nombre) {
  const f = new File([blob], nombre, { type: blob.type });
  if (isIOS && navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: nombre }); return } catch (e) { if (e.name === "AbortError") return } }
  const a = el("a"); a.href = URL.createObjectURL(blob); a.download = nombre; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 3000); toast("Descargado");
}
const EXT = { "image/webp": ".webp", "image/jpeg": ".jpg", "image/png": ".png", "image/gif": ".gif", "application/pdf": ".pdf" };
async function descarga(r, c) { try { c = c || await N.getArchivo(r.id); marcaVisto(r); const n = r.titulo.replace(/[\\/:*?"<>|]+/g, "-"); await guardaEnMovil(c.blob || new Blob([c.texto], { type: "text/plain;charset=utf-8" }), n + (c.blob ? EXT[c.blob.type] || "" : ".txt")) } catch (e) { falla(e) } }
/* Abre un recurso guardado, o uno aún sin subir si se pasa su contenido (vista previa). */
async function ver(r, previo) {
  const v = el("div", "mvi"), h = el("header", "", `<b>${esc(r.titulo)}</b>`), c = el("div", "mvc", "<p>Abriendo…</p>"); v.append(h, c); document.body.append(v); v.setAttribute("role", "dialog"); v.setAttribute("aria-label", r.titulo);
  let limpia = () => { }, zoom = 1, aplica = () => { }; const cierra = () => { limpia(); v.remove(); removeEventListener("keydown", k, true) }, k = e => { if (e.key === "Escape") { e.stopImmediatePropagation(); cierra() } }; addEventListener("keydown", k, true);
  const b = (t, l, f) => { const x = el("button", "", t); x.setAttribute("aria-label", l); x.title = l; x.onclick = f; h.append(x); return x }, z = f => { const x = (c.scrollLeft + c.clientWidth / 2) / c.scrollWidth, y = (c.scrollTop + c.clientHeight / 2) / c.scrollHeight; zoom = f ? Math.min(6, Math.max(.5, zoom * f)) : 1; aplica(); c.scrollLeft = x * c.scrollWidth - c.clientWidth / 2; c.scrollTop = y * c.scrollHeight - c.clientHeight / 2 };
  let cont; if (r.tipo !== "nota") { b("−", "Alejar", () => z(1 / 1.4)); b("⤢", "Ajustar", () => z(0)); b("＋", "Acercar", () => z(1.4)) } if (!previo) b("⬇<span> Descargar</span>", "Descargar", () => descarga(r, cont)); b("✕<span> Cerrar</span>", "Cerrar", cierra);
  try {
    cont = previo ? (previo.blob ? { blob: previo.blob } : { texto: previo.texto }) : await N.getArchivo(r.id); if (!v.isConnected) return; if (!previo) marcaVisto(r); c.innerHTML = "";
    if (cont.texto != null) { c.append(el("div", "mno", formato(cont.texto))); return }
    if (cont.blob.type !== "application/pdf") { const i = await abreImagen(cont.blob); limpia = i.suelta; i.alt = r.titulo; aplica = () => { const f = Math.min((c.clientWidth - 20) / i.naturalWidth, (c.clientHeight - 20) / i.naturalHeight, 1); i.style.width = Math.round(i.naturalWidth * f * zoom) + "px" }; i.onclick = () => z(zoom > 1 ? 0 : 2.5); c.append(i); aplica(); return }
    const doc = await abrePdf(cont.blob), hs = []; limpia = () => { io.disconnect(); doc.destroy() };
    const ancho = () => Math.min(c.clientWidth - 20, 900) * zoom, p1 = (await doc.getPage(1)).getViewport({ scale: 1 });
    const dib = async x => { const w = Math.round(ancho() * Math.min(2, devicePixelRatio || 1)); if (x.w === w || x.haz) return; x.haz = true; try { const p = await doc.getPage(x.n), a = p.getViewport({ scale: 1 }), k2 = Math.min(w, 2600) / a.width, n = await hoja(doc, x.n, Math.max(a.width, a.height) * k2); n.style.width = ancho() + "px"; x.e.replaceWith(n); io.unobserve(x.e); x.e = n; n.x = x; x.w = w; io.observe(n) } catch (e) { console.error(e) } x.haz = false };
    const io = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && dib(e.target.x)), { root: c, rootMargin: "400px" });
    for (let n = 1; n <= doc.numPages; n++) { const e = el("canvas"); e.width = 10; e.height = Math.round(10 * p1.height / p1.width); const x = { n, e }; e.x = x; hs.push(x); c.append(e); io.observe(e) }
    aplica = () => hs.forEach(x => { x.e.style.width = ancho() + "px"; io.unobserve(x.e); io.observe(x.e) }); aplica();
  } catch (e) { console.error(e); const co = e && e.code || ""; c.innerHTML = ""; c.append(el("p", "", co.includes("permission") ? "El GM ha dejado de compartir este archivo." : co === "unavailable" || !navigator.onLine ? "Sin conexión. Este archivo aún no se había abierto en este dispositivo: ábrelo una vez con internet y quedará guardado." : "No se pudo abrir: " + esc(e.message || co))) }
}

window.matEstado = matEstado; window.matAbrir = matAbrir;
})();
