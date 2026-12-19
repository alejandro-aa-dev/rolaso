/* Sincronización con la mesa (Firebase). Se carga SOLO si el jugador pulsa "Nube" o ya había entrado.
   Si no hay internet o falla, la ficha local sigue funcionando igual (este módulo es opcional). */
const V = "11.10.0", G = `https://www.gstatic.com/firebasejs/${V}/`;
const { initializeApp } = await import(G + "firebase-app.js");
const { getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider, signOut } = await import(G + "firebase-auth.js");
const { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, setDoc, getDoc, getDocs, collection, onSnapshot, deleteDoc } = await import(G + "firebase-firestore.js");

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
    await setDoc(doc(db, `mesas/${ref.id}/miembros/${user.uid}`), { rol: "gm", nombre: user.displayName || "GM", unido: Date.now() });
    saveMesa({ id: ref.id, nombre, rol: "gm" });
    return ref.id;
  },
  async joinMesa(code) {
    code = code.trim();
    const inv = await getDoc(doc(db, `mesas/${code}/invitaciones/${user.email.toLowerCase()}`));
    if (!inv.exists()) throw new Error("No hay invitación para tu email en esa mesa (o el código es incorrecto).");
    const rol = inv.data().rol;
    await setDoc(doc(db, `mesas/${code}/miembros/${user.uid}`), { rol, nombre: user.displayName || "Jugador", unido: Date.now() });
    const m = await getDoc(doc(db, `mesas/${code}`));
    saveMesa({ id: code, nombre: m.data().nombre, rol });
  },
  leaveLocal() { localStorage.removeItem(MESA_KEY) },
  async invite(email, rol = "jugador") {
    const m = readMesa();
    await setDoc(doc(db, `mesas/${m.id}/invitaciones/${email.trim().toLowerCase()}`), { rol, creada: Date.now() });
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
      data: { t: f.t || {}, n: f.n || {}, b: f.b || {}, lock: !!f.lockJ }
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
  removeFicha(id) { const m = readMesa(); return deleteDoc(doc(db, `mesas/${m.id}/fichas/${id}`)) },
  watchFichas(cb) {   // solo el GM obtiene todas; un jugador recibiría error de permisos (así deben ser las reglas)
    const m = readMesa();
    return onSnapshot(collection(db, `mesas/${m.id}/fichas`), s => cb(s.docs.map(d => ({ id: d.id, ...d.data() })), null, s.metadata.fromCache), e => cb(null, e));
  },
  async members() {
    const m = readMesa(); const out = {};
    (await getDocs(collection(db, `mesas/${m.id}/miembros`))).forEach(d => out[d.id] = d.data());
    return out;
  }
};
export default N;
