/* Sincronización con la mesa (Firebase). Se carga SOLO si el jugador pulsa "Nube" o ya había entrado.
   Si no hay internet o falla, la ficha local sigue funcionando igual (este módulo es opcional). */
const V = "11.10.0", G = `https://www.gstatic.com/firebasejs/${V}/`;
const { initializeApp } = await import(G + "firebase-app.js");
const { getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider, signOut } = await import(G + "firebase-auth.js");
const { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, setDoc, getDoc, getDocs, collection, onSnapshot, deleteDoc, query, where, writeBatch, Bytes } = await import(G + "firebase-firestore.js");

// No es un secreto: identifica el proyecto. La seguridad la dan las reglas de Firestore.
const firebaseConfig = {
  apiKey: "AIzaSyD1L7uKw4TXeXCjMjEl9FjGR8uesY3pLco",
  authDomain: "rolaso-espionaje.firebaseapp.com",
  projectId: "rolaso-espionaje",
  storageBucket: "rolaso-espionaje.firebasestorage.app",
  messagingSenderId: "157165814165",
  appId: "1:157165814165:web:3e9fe1e5086e6157a7b69c"
};

const MESA_KEY = "ficha-mesa";
let app, auth, db, user = null;

const readMesa = () => { try { const m = JSON.parse(localStorage.getItem(MESA_KEY)); return m && user && m.uid === user.uid ? m : null } catch { return null } };
const saveMesa = m => localStorage.setItem(MESA_KEY, JSON.stringify({ ...m, uid: user.uid }));

const leerVistas = () => { try { return JSON.parse(localStorage.getItem("ficha-inv-vistas")) || [] } catch { return [] } };
const marcarVista = ids => localStorage.setItem("ficha-inv-vistas", JSON.stringify([...new Set([...leerVistas(), ...ids])]));

const N = {
  get user() { return user },
  get mesa() { return readMesa() },
  init() {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    auth.languageCode = "es";
    // Caché persistente: los cambios hechos sin conexión se guardan y se envían al volver internet.
    db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
    return new Promise(res => { let first = true; onAuthStateChanged(auth, u => { user = u; if (first) { first = false; res() } else N.onChange && N.onChange() }) });
  },
  async signIn() { await signInWithPopup(auth, new GoogleAuthProvider()) },
  async signOut() { await signOut(auth) },

  async createMesa(nombre) {
    const ref = doc(collection(db, "mesas"));
    await setDoc(ref, { nombre, gmUid: user.uid, creada: Date.now() });
    return ref.id;   // el administrador NO entra como miembro: solo administra (y puede jugar con su propia invitación)
  },
  async joinMesa(code) {
    code = code.trim();
    const inv = await getDoc(doc(db, `mesas/${code}/invitaciones/${user.email.toLowerCase()}`));
    if (!inv.exists()) throw new Error("No hay invitación para tu email en esa mesa (o el código es incorrecto).");
    const rol = inv.data().rol;   // 'jugador' o 'gm' (este último solo lo concede el administrador)
    await setDoc(doc(db, `mesas/${code}/miembros/${user.uid}`), { rol, nombre: user.displayName || "Jugador", unido: Date.now() });
    const m = await getDoc(doc(db, `mesas/${code}`));
    saveMesa({ id: code, nombre: m.data().nombre, rol });
  },
  // ¿Soy el administrador? (documento admins/<email>, creado a mano en la consola)
  async esAdmin() { try { return (await getDoc(doc(db, `admins/${user.email.toLowerCase()}`))).exists() } catch { return false } },
  // Unión automática: busca en mi buzón (invitados/<email>/mesas) la mesa más reciente a la que me han invitado.
  // Devuelve null si no hay nada nuevo, o {nombre, cambio} si me he unido (cambio = ya estaba en otra mesa).
  async autoJoin() {
    if (!user) return null;
    const lista = [];
    (await getDocs(collection(db, `invitados/${user.email.toLowerCase()}/mesas`))).forEach(d => { const v = d.data(); if (v.rol === "jugador" || v.rol === "gm") lista.push({ id: d.id, ...v }) });
    if (!lista.length) return null;
    const vistas = leerVistas(), cur = readMesa();
    const nuevas = lista.filter(x => !vistas.includes(x.id));
    marcarVista(lista.map(x => x.id));
    // Solo se salta a una invitación NUEVA (o si aún no hay mesa): así no se pisa la mesa que elija el administrador.
    const cand = (cur ? nuevas : lista).sort((a, b) => (b.creada || 0) - (a.creada || 0))[0];
    if (!cand || (cur && cur.id === cand.id)) return null;
    await N.joinMesa(cand.id);
    return { nombre: cand.nombre, cambio: !!cur };
  },
  leaveLocal() { localStorage.removeItem(MESA_KEY) },

  // ---- Panel de administrador ----
  // Mis mesas (la consulta lleva where gmUid == mi uid: así lo exigen las reglas).
  async adminMesas() {
    const out = [];
    (await getDocs(query(collection(db, "mesas"), where("gmUid", "==", user.uid)))).forEach(d => out.push({ id: d.id, ...d.data() }));
    return out.sort((a, b) => (b.creada || 0) - (a.creada || 0));
  },
  async adminDetalle(id) {
    const inv = [], mie = [];
    (await getDocs(collection(db, `mesas/${id}/invitaciones`))).forEach(d => inv.push({ email: d.id, ...d.data() }));
    (await getDocs(collection(db, `mesas/${id}/miembros`))).forEach(d => mie.push({ uid: d.id, ...d.data() }));
    return { inv, mie };
  },
  async adminInvite(id, nombre, email, rol) {
    email = (email || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Escribe un Gmail válido");
    await setDoc(doc(db, `mesas/${id}/invitaciones/${email}`), { rol, creada: Date.now() });
    await setDoc(doc(db, `invitados/${email}/mesas/${id}`), { rol, nombre, creada: Date.now() });
  },
  async adminQuitarInv(id, email) {
    email = email.toLowerCase();
    await deleteDoc(doc(db, `mesas/${id}/invitaciones/${email}`));
    await deleteDoc(doc(db, `invitados/${email}/mesas/${id}`));
  },
  // El administrador elige su papel en SU mesa (jugador o GM) y puede cambiarlo.
  async adminEntrar(id, nombre, rol) {
    await N.adminInvite(id, nombre, user.email, rol);
    const mref = doc(db, `mesas/${id}/miembros/${user.uid}`);
    const ya = await getDoc(mref);
    if (ya.exists() && ya.data().rol !== rol) await deleteDoc(mref);   // las reglas no permiten editar el rol: se borra y se recrea
    if (!ya.exists() || ya.data().rol !== rol) await setDoc(mref, { rol, nombre: user.displayName || "Administrador", unido: Date.now() });
    marcarVista([id]);
    saveMesa({ id, nombre, rol });
  },
  async adminExpulsar(id, uid) { await deleteDoc(doc(db, `mesas/${id}/miembros/${uid}`)) },
  async invite(email, rol = "jugador") {
    const m = readMesa();
    email = email.trim().toLowerCase();
    await setDoc(doc(db, `mesas/${m.id}/invitaciones/${email}`), { rol, creada: Date.now() });
    await setDoc(doc(db, `invitados/${email}/mesas/${m.id}`), { rol, nombre: m.nombre, creada: Date.now() });   // buzón: el jugador la encuentra solo
  },

  pushFicha(c) {   // no esperar: sin conexión la promesa queda pendiente y Firestore la envía al volver internet
    const m = readMesa();
    return setDoc(doc(db, `mesas/${m.id}/fichas/${c.id}`), {
      ownerUid: user.uid, updated: c.updated || Date.now(), schema: c.schema || 1,
      data: { t: c.t || {}, n: c.n || {}, b: c.b || {}, lock: !!c.lock }
    });
  },
  pushFichaGM(f) {   // el GM modifica la ficha de otro: se conserva el dueño original
    const m = readMesa();
    return setDoc(doc(db, `mesas/${m.id}/fichas/${f.id}`), {
      ownerUid: f.ownerUid, updated: f.updated || Date.now(), schema: f.schema || 1,
      data: { t: f.t || {}, n: f.n || {}, b: f.b || {}, lock: !!f.lockJ, pnj: !!f.pnj }   // pnj: personaje del GM, los jugadores no lo ven
    });
  },
  async getFicha(id) { const m = readMesa(); const s = await getDoc(doc(db, `mesas/${m.id}/fichas/${id}`)); return s.exists() ? s.data() : null },
  watchOwn(id, cb) {   // el jugador escucha SU ficha para recibir cambios del GM
    const m = readMesa();
    return onSnapshot(doc(db, `mesas/${m.id}/fichas/${id}`), s => { if (s.exists() && !s.metadata.hasPendingWrites) cb(s.data()) }, () => {});
  },
  setPresencia(f) { const m = readMesa(); return setDoc(doc(db, `mesas/${m.id}/presencia/${f.id}`), { gmUid: user.uid, ownerUid: f.ownerUid, ts: Date.now() }) },
  clearPresencia(id) { const m = readMesa(); return deleteDoc(doc(db, `mesas/${m.id}/presencia/${id}`)) },
  watchPresencia(id, cb) {   // jugador: ¿el GM está viendo mi ficha?
    const m = readMesa();
    return onSnapshot(doc(db, `mesas/${m.id}/presencia/${id}`), s => cb(s.exists() ? s.data() : null), () => {});
  },
  removePNJ(id) { const m = readMesa(); return deleteDoc(doc(db, `mesas/${m.id}/fichas/${id}`)) },   // las reglas solo dejan borrar fichas propias: los PNJ son del GM
  // Orden de las tarjetas del panel del GM (se guarda en la nube para verlo igual en PC, tablet y móvil).
  watchOrden(cb) { const m = readMesa(); return onSnapshot(doc(db, `mesas/${m.id}/orden/gm`), s => cb(s.exists() ? (s.data().ids || []) : []), () => {}) },
  setOrden(ids) { const m = readMesa(); return setDoc(doc(db, `mesas/${m.id}/orden/gm`), { ids }) },
  removeFicha(id) { const m = readMesa(); return deleteDoc(doc(db, `mesas/${m.id}/fichas/${id}`)) },
  watchFichas(cb) {   // solo el GM obtiene todas; un jugador recibiría error de permisos (así deben ser las reglas)
    const m = readMesa();
    return onSnapshot(collection(db, `mesas/${m.id}/fichas`), s => cb(s.docs.map(d => ({ id: d.id, ...d.data() })), null, s.metadata.fromCache), e => cb(null, e));
  },
  // ---- Material (biblioteca del GM). Los permisos reales los ponen las reglas de Firestore. ----
  nuevoId() { return doc(collection(db, "x")).id },
  watchCol(ruta, cb) {   // ruta: "carpetas", "biblioteca" o "entregas/<destino>/items"
    const m = readMesa();
    return onSnapshot(collection(db, `mesas/${m.id}/${ruta}`), s => cb(s.docs.map(d => ({ id: d.id, ...d.data() })), null, s.metadata.fromCache), e => cb(null, e));
  },
  // Guarda recursos: cada uno {r, antes?, ruta, contenido?}. Biblioteca, contenido y entregas van en el MISMO lote:
  // o se guarda todo o nada. "antes" es la versión anterior, para retirar a quien ya no deba verlo.
  async guardaRecursos(lista, alAvanzar) {
    const P = `mesas/${readMesa().id}`, dest = r => !r ? [] : r.todos ? ["todos"] : r.para;
    const grupos = []; let g = [];
    for (const x of lista) { if (x.contenido) grupos.push([x]); else { g.push(x); if (g.length === 20) { grupos.push(g); g = [] } } }
    if (g.length) grupos.push(g);
    let n = 0;
    for (const gr of grupos) {
      const b = writeBatch(db);
      for (const { r, antes, ruta, contenido } of gr) {
        const { id, ...datos } = r, { carpeta, todos, para, creado, ...pub } = datos;
        b.set(doc(db, `${P}/biblioteca/${id}`), datos);
        if (contenido) b.set(doc(db, `${P}/archivos/${id}`), contenido.texto != null ? { texto: contenido.texto }
          : { mime: r.mime, datos: Bytes.fromUint8Array(new Uint8Array(await contenido.blob.arrayBuffer())) });
        const ahora = dest(r);
        for (const d of dest(antes)) if (!ahora.includes(d)) b.delete(doc(db, `${P}/entregas/${d}/items/${id}`));
        for (const d of ahora) b.set(doc(db, `${P}/entregas/${d}/items/${id}`), { ...pub, ruta });
      }
      await b.commit(); n += gr.length; alAvanzar && alAvanzar(n);
    }
  },
  async borraRecurso(r) {
    const P = `mesas/${readMesa().id}`, b = writeBatch(db);
    for (const d of r.todos ? ["todos"] : r.para) b.delete(doc(db, `${P}/entregas/${d}/items/${r.id}`));
    b.delete(doc(db, `${P}/archivos/${r.id}`)); b.delete(doc(db, `${P}/biblioteca/${r.id}`));
    await b.commit();
  },
  async getArchivo(id) {
    const s = await getDoc(doc(db, `mesas/${readMesa().id}/archivos/${id}`));
    if (!s.exists()) throw new Error("Este archivo ya no existe");
    const d = s.data(); return d.texto != null ? { texto: d.texto } : { blob: new Blob([d.datos.toUint8Array()], { type: d.mime }) };
  },
  async setCarpeta({ id, ...c }) { await setDoc(doc(db, `mesas/${readMesa().id}/carpetas/${id}`), c) },
  async delCarpeta(id) { await deleteDoc(doc(db, `mesas/${readMesa().id}/carpetas/${id}`)) },
  async members() {
    const m = readMesa(); const out = {};
    (await getDocs(collection(db, `mesas/${m.id}/miembros`))).forEach(d => out[d.id] = d.data());
    return out;
  }
};
export default N;
