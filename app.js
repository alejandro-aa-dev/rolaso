"use strict";
const APP_VERSION="0.8-nube", SCHEMA=1;
/* ---------- Datos de la ficha ---------- */
const ATTR=[["FÍSICOS",["Fuerza","Destreza","Resistencia"]],["SOCIALES",["Carisma","Manipulación","Apariencia"]],["MENTALES",["Percepción","Inteligencia","Astucia"]]];
const SKILLS=[
 ["ACCIÓN",["Alerta","Armas C.C","Armas De Fuego","Artes Marciales","Atletismo","Conducir","Esquivar","Explosivos","Lanzamiento","Pelea","Pilotar"]],
 ["INTERPERSONALES",["Archivos","Empatía Y Psicología","Estabilidad","Idiomas","Intimidación","Jerga Policial","Negociación","Perfilado Social","Red De Contactos","Seducción/Encanto","Subterfugio"]],
 ["TÉCNICAS",["Antivigilancia","Camuflaje","Cerrajería","Electrónica","Informática","Mecánica","Medicina","Primeros Auxilios","Seguridad","Sigilo","Vigilancia"]],
 ["GENERALES",["Advertir","Anatomía","Arquitectura","Burocracia","Criminología","Falsificación","Farmacología","Fotografía","Hurto","Investigación","Rastreo"]]];
/* Habilidades retiradas: solo se muestran en las fichas que ya tenían puntos en ellas, para no perderlos. */
const RETIRADAS={"GENERALES":["Patología Forense"]};
const habs=(g,items,n)=>items.concat((RETIRADAS[g]||[]).filter(x=>n["h:"+x]>0));
const SALUD_EXTRA={0:-5,2:-2,4:-2,6:-1,8:-1};
const TABS=[["ficha","FICHA"],["hab","HABILIDADES"],["equipo","EQUIPO"],["notas","NOTAS"]];
const NOTAS=[["recursos","RECURSOS",5],["trasfondo","TRASFONDO",5],["contactos","CONTACTOS",5],["cuaderno","CUADERNO",12]];

/* ---------- Almacenamiento (IndexedDB) ---------- */
let _db;
function db(){return _db||(_db=new Promise((res,rej)=>{
  const r=indexedDB.open("ficha-espionaje",1);
  r.onupgradeneeded=()=>{r.result.createObjectStore("chars",{keyPath:"id"});r.result.createObjectStore("meta")};
  r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}))}
async function tx(store,mode,fn){const d=await db();return new Promise((res,rej)=>{
  const t=d.transaction(store,mode),s=t.objectStore(store),rq=fn(s);
  t.oncomplete=()=>res(rq&&rq.result);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error)})}
const putChar=c=>tx("chars","readwrite",s=>s.put(c));
const allChars=()=>tx("chars","readonly",s=>s.getAll());
const delChar=id=>tx("chars","readwrite",s=>s.delete(id));
const getMeta=k=>tx("meta","readonly",s=>s.get(k));
const setMeta=(k,v)=>tx("meta","readwrite",s=>s.put(v,k));

/* ---------- Modelo ---------- */
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const newChar=()=>({id:uid(),schema:SCHEMA,created:Date.now(),updated:Date.now(),t:{},n:{},b:{}});
/* Migración: nunca borra datos; solo completa lo que falte. Si cambia SCHEMA, añadir aquí el paso. */
function migrate(c){c.t=c.t||{};c.n=c.n||{};c.b=c.b||{};c.schema=c.schema||1;return c}

let chars=[],cur=null,tab="ficha",chip=0,saveTimer=null,lastExport=0,bkPending=false;
const $=s=>document.querySelector(s);
const el=(tag,cls,html)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(html!=null)e.innerHTML=html;return e};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

function locked(){if(cur&&cur.lock){toast("Ficha bloqueada 🔒 — toca el candado para editar");return true}return false}
function applyLock(){const l=!!cur.lock;document.body.classList.toggle("locked",l);$("#lockBtn").textContent=l?"🔒":"🔓";
  document.querySelectorAll("#app input[type=text],#app textarea").forEach(e=>e.readOnly=l)}
function touch(){cur.updated=Date.now();$("#saveState").textContent="Guardando…";clearTimeout(saveTimer);saveTimer=setTimeout(flush,250)}
async function flush(){clearTimeout(saveTimer);saveTimer=null;if(!cur)return;
  if(cur._gm){try{await N.pushFichaGM(cur);$("#saveState").textContent="Enviado al jugador ✓"}catch(e){$("#saveState").textContent="⚠ "+(e.code||"error");toast("No se pudo guardar: "+(e.code||e.message))}return}
  try{await putChar(cur);syncCur();$("#saveState").textContent="Guardado ✓ "+new Date().toLocaleTimeString("es-ES",{hour:"2-digit",minute:"2-digit"})}
  catch(e){$("#saveState").textContent="⚠ ERROR AL GUARDAR";toast("No se pudo guardar. Exporta una copia ya.")}}
addEventListener("visibilitychange",()=>{if(document.hidden&&saveTimer)flush()});
addEventListener("pagehide",()=>{if(saveTimer)flush()});

/* ---------- Componentes ---------- */
function textField(key,ph){const i=el("input");i.type="text";i.autocomplete="off";i.spellcheck=false;i.value=cur.t[key]||"";if(ph)i.placeholder=ph;
  i.oninput=()=>{cur.t[key]=i.value;if(key==="nombre"||key==="alias")head();touch()};return i}
function dots(key,max=5){const w=el("div","dots");const paint=()=>[...w.children].forEach((b,i)=>b.classList.toggle("on",i<(cur.n[key]||0)));
  for(let i=1;i<=max;i++){const b=el("button","dot","<i></i>");b.setAttribute("aria-label",key+" "+i);
    b.onclick=()=>{if(locked())return;cur.n[key]=(cur.n[key]||0)===i?i-1:i;paint();touch();navigator.vibrate&&navigator.vibrate(8)};w.appendChild(b)}
  paint();return w}
function checkbox(key){const b=el("button","chk");b.setAttribute("aria-label",key);const p=()=>b.classList.toggle("on",!!cur.b[key]);
  b.onclick=()=>{if(locked())return;cur.b[key]=!cur.b[key];p();touch();navigator.vibrate&&navigator.vibrate(8)};p();return b}
function skillRow(label,key){const r=el("div","row");r.appendChild(el("div","lb",esc(label)));r.appendChild(dots(key));return r}
function track(title,lo,hi,pre,extra){const b=el("section","box","<h2>"+title+"</h2>");const t=el("div","track"+(pre==="p"?" par":""));
  for(let v=lo;v<=hi;v++){const c=el("div","cell");c.appendChild(el("div","n",v));c.appendChild(checkbox(pre+v));c.appendChild(el("div","x",extra&&v in extra?extra[v]:""));t.appendChild(c)}
  /* Salud y paranoia/templanza: solo UN hueco ocupado a la vez (tocar el marcado lo quita) */
  const bs=[...t.querySelectorAll(".chk")];
  bs.forEach((btn,i)=>{btn.onclick=()=>{if(locked())return;const k=pre+(lo+i),was=!!cur.b[k];
    for(let v=lo;v<=hi;v++)delete cur.b[pre+v];if(!was)cur.b[k]=true;
    bs.forEach((x,j)=>x.classList.toggle("on",!!cur.b[pre+(lo+j)]));touch();navigator.vibrate&&navigator.vibrate(8)}});
  b.appendChild(t);return b}
function autosize(t){t.style.height="auto";t.style.height=Math.max(t.scrollHeight,t.dataset.min|0)+"px"}

/* ---------- Pestañas ---------- */
const views={
 ficha(){const f=document.createDocumentFragment();
  const h=el("section","box","<h2>Expediente</h2>");
  const hg=el("div","expg");for(const [k,l] of [["nombre","NOMBRE"],["alias","ALIAS"],["identidad","IDENTIDAD FALSA"],["cobertura","COBERTURA"]]){const w=el("div","expf");w.appendChild(el("label","f",l));w.appendChild(textField(k));hg.appendChild(w)}
  h.appendChild(hg);f.appendChild(h);
  f.appendChild(track("SALUD",-10,10,"s",SALUD_EXTRA));
  f.appendChild(track("PARANOIA / TEMPLANZA",-5,5,"p"));
  const a=el("section","box","<h2>Atributos principales</h2>");const ag=el("div","attg");
  for(const [g,items] of ATTR){const c=el("div","attc");c.appendChild(el("h3","",g));for(const n of items)c.appendChild(skillRow(n,"a:"+n));ag.appendChild(c)}a.appendChild(ag);
  f.appendChild(a);return f},
 hab(){const f=document.createDocumentFragment();const box=el("section","box wide","<h2>Habilidades</h2>");
  const chips=el("div","chips");const grid=el("div","grps");const grps=[];
  const show=()=>{[...chips.children].forEach((b,i)=>b.classList.toggle("on",i===chip));grps.forEach((g,i)=>g.classList.toggle("act",i===chip))};
  SKILLS.forEach(([g,items],i)=>{const b=el("button","",g);b.onclick=()=>{chip=i;show()};chips.appendChild(b);
    const col=el("div","grp");col.appendChild(el("h3","gh",g));for(const n of habs(g,items,cur.n))col.appendChild(skillRow(items.includes(n)?n:n+" (retirada)","h:"+n));grid.appendChild(col);grps.push(col)});
  box.appendChild(chips);box.appendChild(grid);f.appendChild(box);show();return f},
 equipo(){const f=document.createDocumentFragment();
  const d=el("section","box","<h2>Departamento operativo</h2>");
  d.appendChild(el("label","f","DEPARTAMENTO"));d.appendChild(textField("dep-nombre","Nuestro departamento"));
  for(let i=1;i<=5;i++){const l=el("div","deptline");l.appendChild(textField("dep-"+i,"Ayuda / especialidad "+i));l.appendChild(dots("dep-"+i));d.appendChild(l)}
  f.appendChild(d);
  const a=el("section","box","<h2>Armamento</h2>");
  for(let i=1;i<=6;i++){const r=el("div","arm");r.appendChild(textField("arm-n"+i,"Nombre / Modelo"));
    const two=el("div","two");two.appendChild(textField("arm-m"+i,"Munición"));two.appendChild(textField("arm-d"+i,"Daño / Bonif."));r.appendChild(two);a.appendChild(r)}
  f.appendChild(a);return f},
 notas(){const f=document.createDocumentFragment();
  for(const [k,title,min] of NOTAS){const b=el("section","box"+(k==="cuaderno"?" wide":""),"<h2>"+title+"</h2>");const t=el("textarea","lined");t.dataset.min=min*30;t.value=cur.t["nota-"+k]||"";t.setAttribute("aria-label",title);
    t.oninput=()=>{cur.t["nota-"+k]=t.value;autosize(t);touch()};b.appendChild(t);f.appendChild(b);requestAnimationFrame(()=>autosize(t))}
  return f}
};

function head(){const n=(cur.t.alias||cur.t.nombre||"").trim();$("#whoName").textContent=n||"Agente sin nombre";if(typeof paintEye==="function")paintEye()}
function render(){head();const app=$("#app");app.innerHTML="";if(isIOS&&!isStandalone()&&tab==="ficha")app.appendChild(el("div","warn","iPhone: pulsa Compartir → «Añadir a pantalla de inicio» y abre la ficha desde ese icono. Si usas Safari y el icono a la vez, tendrás dos fichas distintas."));
  const bk=backupWarning();if(bk)app.appendChild(bk);app.className="t-"+tab;app.appendChild(views[tab]());
  document.querySelectorAll("#tabs button").forEach(b=>b.classList.toggle("on",b.dataset.t===tab));applyLock()}
function buildTabs(){const n=$("#tabs");TABS.forEach(([k,l])=>{const b=el("button","",l);b.dataset.t=k;b.onclick=()=>{tab=k;render();scrollTo(0,0)};n.appendChild(b)});
  const m=el("button","","MATERIAL<i id='matN' hidden></i>");m.id="matTab";m.hidden=true;m.onclick=()=>matAbrir();n.appendChild(m)}
function backupWarning(){
  /* Solo la primera vez que se entra (bkPending). Después, solo en ☰ → Exportar. */
  if(!bkPending||lastExport||tab!=="ficha")return null;const w=el("div","warn","Aún no has hecho copia de seguridad.");
  const b=el("button","","Copiar ahora");b.onclick=()=>{bkPending=false;openMenu()};w.appendChild(b);
  const l=el("button","","Más tarde");l.onclick=()=>{bkPending=false;render();avisoOk("Puedes hacerlo más tarde: toca las tres rayas ☰ (arriba a la izquierda), en el menú, y elige «Exportar».")};w.appendChild(l);return w}

/* ---------- Menú, copias, importación ---------- */
/* Aviso que NO se quita solo: hay que pulsar «Entendido». */
function avisoOk(m){const o=el("div","");o.style.cssText="position:fixed;inset:0;z-index:99;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:20px";
  const b=el("div","");b.setAttribute("role","alertdialog");b.style.cssText="background:#f4ecd8;color:#1a1a1a;border:2px solid #1a1a1a;max-width:360px;width:100%;padding:18px;text-align:center;font-size:15px;line-height:1.4";
  b.appendChild(el("p","",esc(m)));const k=el("button","","Entendido");k.style.cssText="font:inherit;font-weight:bold;padding:10px 24px;margin-top:6px;border:2px solid #1a1a1a;background:#1a1a1a;color:#f4ecd8";k.onclick=()=>o.remove();
  b.appendChild(k);o.appendChild(b);document.body.appendChild(o);k.focus()}
function toast(m,ms){document.querySelectorAll(".toast").forEach(x=>x.remove());const t=el("div","toast",esc(m));document.body.appendChild(t);setTimeout(()=>t.remove(),ms||3200)}
const isIOS=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
const isStandalone=()=>navigator.standalone===true||matchMedia("(display-mode: standalone)").matches;
async function download(name,obj){const blob=new Blob([JSON.stringify(obj,null,1)],{type:"application/json"});
  const file=new File([blob],name,{type:"application/json"});
  if(isIOS&&navigator.canShare&&navigator.canShare({files:[file]})){   // iPhone: hoja Compartir -> "Guardar en Archivos"
    try{await navigator.share({files:[file],title:name});return true}catch(e){if(e.name==="AbortError")return false}}
  const a=el("a");a.href=URL.createObjectURL(blob);a.download=name;
  document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},2000);return true}
const stamp=()=>new Date().toISOString().slice(0,10);
const slug=s=>(s||"ficha").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/gi,"-").replace(/^-|-$/g,"").toLowerCase()||"ficha";
async function doExport(all){await flush();const list=all?chars:[cur];
  const ok=await download(all?`ficha-espionaje-copia-${stamp()}.json`:`ficha-${slug(cur.t.alias||cur.t.nombre)}-${stamp()}.json`,{app:"ficha-espionaje",appVersion:APP_VERSION,schema:SCHEMA,exported:Date.now(),chars:list});
  if(!ok)return;lastExport=Date.now();await setMeta("lastExport",lastExport);toast(isIOS?"Copia lista: guárdala en Archivos":"Copia descargada (carpeta Descargas)");render()}
async function doImport(file){let data;try{data=JSON.parse(await file.text())}catch(e){return toast("El archivo no es válido")}
  if(!data||data.app!=="ficha-espionaje"||!Array.isArray(data.chars))return toast("No es una copia de esta ficha");
  let n=0;for(let c of data.chars){c=migrate(c);c.nube=false;const ex=chars.find(x=>x.id===c.id);
    if(ex&&ex.updated===c.updated)continue;
    if(ex){c.id=uid();c.t.alias=(c.t.alias||c.t.nombre||"Ficha")+" (importada)"}   // nunca sobrescribe una ficha existente
    await putChar(c);chars.push(c);n++}
  toast(n?`${n} ficha(s) importada(s)`:"Nada nuevo que importar");closeMenu();if(n){await switchTo(chars[chars.length-1].id);syncAll()}}
function openMenu(){const p=$("#panel");p.innerHTML="<h2>MIS FICHAS</h2>";
  for(const c of chars){const b=el("button","btn"+(c.id===cur.id?" cur":""),esc(c.t.alias||c.t.nombre||"Agente sin nombre"));b.onclick=()=>{closeMenu();switchTo(c.id)};p.appendChild(b)}
  const add=(txt,cls,fn)=>{const b=el("button","btn "+cls,txt);b.onclick=fn;p.appendChild(b)};
  add("+ Nueva ficha","",async()=>{closeMenu();await createChar()});
  add("Duplicar esta ficha","",async()=>{await flush();const c=JSON.parse(JSON.stringify(cur));c.id=uid();c.created=c.updated=Date.now();c.t.alias=(c.t.alias||c.t.nombre||"Ficha")+" (copia)";await putChar(c);chars.push(c);closeMenu();await switchTo(c.id);syncAll()});
  p.appendChild(el("h2","","MESA (NUBE)"));
  add(N?(N.user?"Mesa: "+(N.mesa?N.mesa.nombre:"elegir…"):"Entrar con Google"):"Conectar con la mesa","",()=>{closeMenu();openNube()});
  p.appendChild(el("h2","","COPIA DE SEGURIDAD"));
  p.appendChild(el("p","",lastExport?"Última copia: "+new Date(lastExport).toLocaleDateString("es-ES"):"Aún no has hecho ninguna copia."));
  add("Exportar TODAS mis fichas","pri",()=>{closeMenu();doExport(true)});
  add("Exportar solo esta ficha","",()=>{closeMenu();doExport(false)});
  add("Importar copia…","",()=>$("#fileIn").click());
  if(isIOS)p.appendChild(el("p","",isStandalone()?"iPhone: al exportar elige «Guardar en Archivos» (iCloud Drive).":"⚠ iPhone: pulsa Compartir → «Añadir a pantalla de inicio» y usa SIEMPRE ese icono. Los datos de Safari y del icono son distintos."));
  p.appendChild(el("h2","","ZONA DE RIESGO"));
  add("Borrar esta ficha…","dng",async()=>{if(cur.lock){toast("Desbloquea la ficha (candado) para borrarla");closeMenu();return}if(!confirm("¿Borrar esta ficha del móvil? Si no tienes copia, no se podrá recuperar."))return;
    await delChar(cur.id);chars=chars.filter(c=>c.id!==cur.id);closeMenu();if(!chars.length)await createChar();else await switchTo(chars[0].id)});
  p.appendChild(el("p","","Ficha de Espionaje v"+APP_VERSION+" · tus datos se guardan en este móvil."+(N&&N.mesa&&cur.nube?" Estando en una mesa, tus fichas se copian también en la nube y las ve el GM.":" Si te unes a una mesa, tus fichas se compartirán con el GM.")));
  add("Cerrar","",closeMenu);$("#drawer").hidden=false}
function closeMenu(){$("#drawer").hidden=true}
async function createChar(){const c=newChar();await putChar(c);chars.push(c);await switchTo(c.id);syncAll()}
async function switchTo(id){await flush();cur=chars.find(c=>c.id===id);await setMeta("current",id);tab="ficha";chip=0;render();scrollTo(0,0)}


/* ---------- Nube (opcional): Firebase. Todo lo local sigue funcionando sin esto ---------- */
let N=null,unwatch=null,gmOk=null;
/* Unión automática por invitación del GM (sin código). */
async function autoMesa(manual){if(!N||!N.user)return;try{const r=await N.autoJoin();
  if(r){if(r.cambio){location.reload();return}toast("Te has unido a la mesa «"+r.nombre+"»");syncAll();if($("#nubeP"))openNube()}else if(manual)toast("Aún no hay invitación para "+N.user.email+". Avisa a tu GM.")}catch(e){console.error(e);if(manual)toast("No se pudo comprobar: "+(e.code||e.message))}}
async function loadNube(){if(N)return N;try{N=(await import("./nube.js")).default;await N.init();setTimeout(autoMesa,0);N.onChange=()=>{gmOk=null;autoMesa();syncAll();if($("#nubeP"))openNube()};return N}catch(e){console.error(e);N=null;toast("No se pudo cargar la nube (¿sin internet?). La ficha local sigue igual.");return null}}
const linked=()=>N&&N.user&&N.mesa&&N.mesa.rol==="jugador"||N&&N.user&&N.mesa&&N.mesa.rol==="gm";
function syncCur(){if(cur&&!cur.nube&&linked()&&N.mesa.rol==="jugador"){cur.nube=true;putChar(cur)}
  if(cur&&cur.nube&&linked()){N.pushFicha(cur).then(()=>cloudMark("☁ Sincronizado")).catch(e=>{console.error(e);cloudMark("☁ ⚠ "+(e.code||"error"))});cloudMark("☁ Enviando…")}}
const watching=new Set(),eye={};
/* Aviso discreto "el GM mira tu ficha": visible mientras llegue la marca del GM (latido cada 20 s; se apaga a los 60 s sin ella) */
function paintEye(){const e=$("#gmEye");if(!e)return;const t=cur&&!cur._gm&&eye[cur.id];e.hidden=!(t&&Date.now()-t<60000);document.body.classList.toggle("gmeye",!e.hidden)}
setInterval(paintEye,5000);
function applyRemote(c,r){if(!r||!(r.updated>c.updated)||(cur===c&&saveTimer))return;
  const d=r.data||{};c.t=d.t||{};c.n=d.n||{};c.b=d.b||{};c.updated=r.updated;putChar(c);if(cur===c){render();$("#saveState").textContent="Actualizada por el GM ✓";toast("El GM ha modificado tu ficha")}}
async function reconcile(c){let r=null;try{r=await N.getFicha(c.id)}catch(e){}
  if(r&&r.updated>c.updated)applyRemote(c,r);else N.pushFicha(c).catch(console.error);
  if(!watching.has(c.id)){watching.add(c.id);
    N.watchPresencia(c.id,p=>{if(p)eye[c.id]=Date.now();else delete eye[c.id];paintEye()});N.watchOwn(c.id,r=>{const k=chars.find(x=>x.id===c.id);if(k&&k.nube)applyRemote(k,r)})}}
/* Jugador en una mesa: TODAS sus fichas se comparten con el GM automáticamente (decisión de Ale: el GM las necesita para jugar y como copia de seguridad). */
async function syncAll(){matEstado();if(!linked()||N.mesa.rol==="gm")return;for(const c of chars)if(!c.nube){c.nube=true;await putChar(c)}chars.forEach(reconcile)}
function cloudMark(t){const s=$("#cloudState");if(s)s.textContent=t}
function nubeShell(){const p=$("#panel");p.innerHTML="";p.id="panel";const w=el("div");w.id="nubeP";p.appendChild(w);$("#drawer").hidden=false;return w}
async function openNube(){
  const w=nubeShell();const add=(t,c,f)=>{const b=el("button","btn "+c,t);b.onclick=f;w.appendChild(b)};
  w.appendChild(el("h2","","MESA (NUBE)"));
  if(!N){w.appendChild(el("p","","Sincroniza tu ficha con el Game Master. Es opcional: sin esto la ficha funciona igual en tu móvil."));
    add("Conectar","pri",async()=>{w.appendChild(el("p","","Conectando…"));if(await loadNube())openNube();else closeMenu()});add("Cerrar","",closeMenu);return}
  if(!N.user){w.appendChild(el("p","","Entra con tu cuenta de Google. No guardamos contraseña."));
    add("Entrar con Google","pri",async()=>{try{await N.signIn();openNube()}catch(e){toast("No se pudo entrar: "+(e.code||e.message))}});add("Cerrar","",closeMenu);return}
  w.appendChild(el("p","","Sesión: <b>"+esc(N.user.email)+"</b>"));
  const m=N.mesa;
  /* Solo el ADMINISTRADOR (email en admins/<email>, puesto a mano en la consola) tiene el panel. No ve fichas. */
  function adminBlock(){
    if(gmOk===null){N.esAdmin().then(v=>{gmOk=v;if(v&&$("#nubeP"))openNube()})}
    if(!gmOk)return;
    w.appendChild(el("h2","","ADMINISTRADOR"));
    add("🛠 Panel de administrador","pri",()=>openAdmin());
  }
  if(!m){
    w.appendChild(el("h2","","TU MESA"));w.appendChild(el("p","","Te invitan con este email y la app te une sola a la mesa. No necesitas ningún código."));
    add("Comprobar si ya me han invitado","pri",async()=>{await autoMesa(true);openNube()});
    adminBlock();
  }else{
    w.appendChild(el("p","","Mesa: <b>"+esc(m.nombre)+"</b> · rol: <b>"+m.rol.toUpperCase()+"</b>"));
    const code=el("p","","Código: <b style='user-select:all'>"+esc(m.id)+"</b>");w.appendChild(code);
    if(m.rol==="gm"){
      add("👁 Ver todas las fichas","pri",()=>openMesaView());
      add("📂 Material: subir y compartir archivos","pri",()=>{closeMenu();matAbrir()});
      w.appendChild(el("h2","","INVITAR"));
      const e=el("input");e.type="email";e.placeholder="email@gmail.com del jugador";e.style.cssText="width:100%;padding:10px;font:inherit;border:1.5px solid var(--ink);background:transparent";w.appendChild(e);
      add("Invitar jugador","",async()=>{try{await N.invite(e.value);toast("Invitado: "+e.value);e.value=""}catch(x){toast(x.code||x.message)}});
    }else{
      add("📂 Material que me ha pasado el GM","pri",()=>{closeMenu();matAbrir()});
      w.appendChild(el("h2","","TUS FICHAS"));
      w.appendChild(el("p","","Todas tus fichas se comparten automáticamente con el GM. <span id='cloudState'></span>"));
    }
    adminBlock();
    add("Salir de la mesa en este móvil","",()=>{N.leaveLocal();matEstado();openNube()});
  }
  add("Cerrar sesión","dng",async()=>{await N.signOut();openNube()});add("Cerrar","",closeMenu)}
const pips=(n,max=5)=>"●".repeat(Math.min(n||0,max))+"○".repeat(Math.max(max-(n||0),0));
const ago=ts=>{const m=Math.round((Date.now()-ts)/6e4);return m<1?"ahora mismo":m<60?"hace "+m+" min":m<1440?"hace "+Math.round(m/60)+" h":"hace "+Math.round(m/1440)+" d"};
function gmTrack(b,pre,lo,hi){let h="";for(let v=lo;v<=hi;v++)h+="<i class='gt"+(b[pre+v]?" on":"")+"' title='"+v+"'></i>";return "<div class='gtr"+(pre=="p"?" par":"")+"'>"+h+"</div><div class='gtl'><span>"+lo+"</span><span>"+hi+"</span></div>"}
function gmCard(f,mem){
  const d=f.data||{},t=d.t||{},n=d.n||{},b=d.b||{};const nm=t.alias||t.nombre||(d.pnj?"PNJ sin nombre":"Agente sin nombre");
  const attrs=ATTR.map(([g,it])=>"<div class='gg'><h4>"+g+"</h4>"+it.map(x=>"<div class='gr'><span>"+esc(x)+"</span><b>"+pips(n["a:"+x])+"</b></div>").join("")+"</div>").join("");
  const sk=SKILLS.map(([g,it])=>{const on=habs(g,it,n).filter(x=>n["h:"+x]>0);return on.length?"<div class='gg'><h4>"+g+"</h4>"+on.map(x=>"<div class='gr'><span>"+esc(x)+"</span><b>"+pips(n["h:"+x])+"</b></div>").join("")+"</div>":""}).join("")||"<p class='gm0'>Sin habilidades marcadas</p>";
  const dep=[1,2,3,4,5].filter(i=>t["dep-"+i]||n["dep-"+i]).map(i=>"<div class='gr'><span>"+esc(t["dep-"+i]||"—")+"</span><b>"+pips(n["dep-"+i])+"</b></div>").join("");
  const arm=[1,2,3,4,5,6].filter(i=>t["arm-n"+i]).map(i=>"<div class='gr'><span>"+esc(t["arm-n"+i])+"</span><b style='font-weight:400;font-size:12px'>"+esc([t["arm-m"+i],t["arm-d"+i]].filter(Boolean).join(" · "))+"</b></div>").join("");
  const notas=NOTAS.filter(([k])=>t["nota-"+k]).map(([k,l])=>"<h4>"+l+"</h4><div class='gn'>"+esc(t["nota-"+k])+"</div>").join("");
  const c=el("article","gc"+(d.pnj?" pnj":""));c.dataset.id=f.id;c.dataset.lk=gmLocks(f.id)?"1":"0";
  c.innerHTML="<header><div><b>"+esc(nm)+"</b><small>"+esc(t.alias&&t.nombre?t.nombre:"")+"</small></div><div class='gwho'>"+(d.pnj?"<span class='gpnj'>PNJ</span>":esc((mem[f.ownerUid]||{}).nombre||"Jugador"))+"<small>"+ago(f.updated)+"</small></div></header>"
   +(t.identidad||t.cobertura?"<div class='gcov'>"+(t.identidad?"<span>Identidad: "+esc(t.identidad)+"</span>":"")+(t.cobertura?"<span>Cobertura: "+esc(t.cobertura)+"</span>":"")+"</div>":"")
   +"<h4>SALUD</h4>"+gmTrack(b,"s",-10,10)+"<h4>PARANOIA / TEMPLANZA</h4>"+gmTrack(b,"p",-5,5)
   +"<h4 class='gsec'>ATRIBUTOS</h4><div class='gcols'>"+attrs+"</div><h4 class='gsec'>HABILIDADES</h4><div class='gcols'>"+sk+"</div>"
   +(dep||t["dep-nombre"]?"<h4 class='gsec'>DEPARTAMENTO"+(t["dep-nombre"]?": "+esc(t["dep-nombre"]):"")+"</h4>"+dep:"")+(arm?"<h4 class='gsec'>ARMAMENTO</h4>"+arm:"")
   +(notas?"<details class='gdet'"+(openIds.has(f.id)?" open":"")+"><summary>NOTAS</summary>"+notas+"</details>":"");
  /* Edición rápida desde la tarjeta (vista completa y compacta): salud y paranoia, un solo hueco. Con candado cerrado no deja. */
  [["s",-10],["p",-5]].forEach(([pre,lo],ti)=>{const tr=c.querySelectorAll(".gtr")[ti],cs=[...tr.querySelectorAll(".gt")];
    cs.forEach((g,i)=>{g.style.cursor="pointer";g.onclick=e=>{e.stopPropagation();
      if(gmLocks(f.id)){toast("Ficha bloqueada 🔒 — pulsa «Bloqueada» para editar");return}
      const k=pre+(lo+i),was=!!b[k];cs.forEach((_,j)=>delete b[pre+(lo+j)]);if(!was)b[k]=true;
      cs.forEach((x,j)=>x.classList.toggle("on",!!b[pre+(lo+j)]));d.b=b;f.updated=Date.now();
      N.pushFichaGM({id:f.id,ownerUid:f.ownerUid,schema:f.schema||1,updated:f.updated,lockJ:!!d.lock,t:t,n:n,b:b}).catch(x=>toast("No se pudo guardar: "+(x.code||x.message)))}})});
  const bar=el("div","gact");const lk=el("button","glk",gmLocks(f.id)?"🔒 Bloqueada":"🔓 Editable");lk.onclick=e=>{e.stopPropagation();const v=!gmLocks(f.id);gmLocks(f.id,v);gmLkPinta(c)};
  const op=el("button","gopen","Abrir ficha en grande ⤢");op.onclick=e=>{e.stopPropagation();gmOpen(f)};bar.appendChild(lk);bar.appendChild(op);
  if(d.pnj){const del=el("button","gdel","🗑 Eliminar");del.onclick=async e=>{e.stopPropagation();if(!confirm("¿Eliminar a «"+nm+"» para siempre? No se puede deshacer."))return;try{await N.removePNJ(f.id)}catch(x){toast("No se pudo eliminar: "+(x.code||x.message))}};bar.appendChild(del)}
  c.querySelector("header").after(bar);
  const dt=c.querySelector("details");if(dt)dt.ontoggle=()=>dt.open?openIds.add(f.id):openIds.delete(f.id);
  return c}
function gmLocks(id,v){let o={};try{o=JSON.parse(localStorage.getItem("gm-locks")||"{}")}catch(e){}
  if(v===undefined)return o[id]!==false;o[id]=!!v;localStorage.setItem("gm-locks",JSON.stringify(o))}
/* Refleja en una tarjeta si su ficha está bloqueada (marco naranja y botón). */
function gmLkPinta(c){const v=gmLocks(c.dataset.id||"");c.dataset.lk=v?"1":"0";const b=c.querySelector(".glk");if(b)b.textContent=v?"🔒 Bloqueada":"🔓 Editable"}
let gmPrev=null;
function gmOpen(f){const d=f.data||{};gmPrev={cur,tab,chip};
  cur={id:f.id,schema:f.schema||1,updated:f.updated||Date.now(),ownerUid:f.ownerUid,lockJ:!!d.lock,pnj:!!d.pnj,lock:gmLocks(f.id),_gm:true,t:JSON.parse(JSON.stringify(d.t||{})),n:JSON.parse(JSON.stringify(d.n||{})),b:JSON.parse(JSON.stringify(d.b||{}))};
  tab="ficha";chip=0;gmPresence(true);const v=$("#gmv");if(v)v.hidden=true;document.body.style.overflow="";
  let bar=$("#gmEditBar");if(bar)bar.remove();bar=el("div","gedit","<button id='gmBack'>← Volver al panel del GM</button><span>Ficha de <b>"+(d.pnj?"PNJ":esc((((window.__mem||{})[f.ownerUid]||{}).nombre)||"jugador"))+"</b> · "+(d.pnj?"solo lo ves tú":"los cambios llegan a su móvil")+"</span>");bar.id="gmEditBar";
  document.body.insertBefore(bar,$("#app"));$("#gmBack").onclick=gmClose;render();scrollTo(0,0)}
let gmBeat=null,gmSeen=null;
function gmPresence(on){clearInterval(gmBeat);gmBeat=null;
  if(on){gmSeen=cur;const go=()=>N.setPresencia(gmSeen).catch(console.error);go();gmBeat=setInterval(go,20000)}
  else if(gmSeen){const s=gmSeen;gmSeen=null;N.clearPresencia(s.id).catch(console.error)}}
addEventListener("pagehide",()=>{if(gmSeen)gmPresence(false)});
async function gmClose(){gmPresence(false);await flush();const b=$("#gmEditBar");if(b)b.remove();cur=gmPrev.cur;tab=gmPrev.tab;chip=gmPrev.chip;gmPrev=null;
  const v=$("#gmv");if(v){v.hidden=false;document.body.style.overflow="hidden";v.querySelectorAll(".gc").forEach(gmLkPinta)}render()}
const gmPref={get comp(){return localStorage.getItem("gm-comp")==="1"},set comp(v){localStorage.setItem("gm-comp",v?"1":"0")}};
const gmCol=new Set();
function openMesaView(){
  closeMenu();if(unwatch)unwatch();let v=$("#gmv");if(v)v.remove();
  v=el("div","gmv"+(gmPref.comp?" comp":""));v.id="gmv";
  v.innerHTML="<div class='gbar'><div><b>"+esc(N.mesa.nombre)+"</b><small id='gst'>Conectando…</small></div><div><button id='gmat'>📂 Material</button><button id='gpnj'>➕ Nuevo PNJ</button><button id='gsort'>↕ Ordenar</button><button id='gcomp'></button><button id='gall'>Plegar todo</button><button id='gback'>✕ Cerrar</button></div></div><nav class='gnav' id='gnav' aria-label='Ir a un agente'></nav><div class='ggrid' id='gbox'></div>";
  document.body.appendChild(v);document.body.style.overflow="hidden";
  const stop=()=>{if(unwatch)unwatch();unwatch=null;if(typeof unOrden==="function")unOrden();unOrden=null;v.remove();document.body.style.overflow="";removeEventListener("keydown",esc_)};
  const esc_=e=>{if(e.key==="Escape")stop()};addEventListener("keydown",esc_);$("#gback").onclick=stop;
  const lab=()=>$("#gcomp").textContent=gmPref.comp?"Vista completa":"Vista compacta";lab();
  $("#gcomp").onclick=()=>{gmPref.comp=!gmPref.comp;v.classList.toggle("comp",gmPref.comp);lab()};
  $("#gall").onclick=()=>{const cs=[...document.querySelectorAll(".gc")];const fold=cs.some(c=>!c.classList.contains("col"));
    cs.forEach(c=>{c.classList.toggle("col",fold);fold?gmCol.add(c.dataset.id):gmCol.delete(c.dataset.id)});$("#gall").textContent=fold?"Desplegar todo":"Plegar todo"};
  /* Orden de las tarjetas (guardado en la nube) y modo «Ordenar» con asa a la izquierda. */
  let orden=[],lastList=null,lastMem={},lastCache=false,sorting=false,dragging=false,unOrden=null;
  const sorted=list=>{const nm=f=>(f.data.t.alias||f.data.t.nombre||"");const ix=id=>{const k=orden.indexOf(id);return k<0?1e9:k};
    return [...list].sort((a,c)=>ix(a.id)-ix(c.id)||nm(a).localeCompare(nm(c)))};
  const prevStop=stop;
  const sortList=()=>{const ul=el("div","gsl");
    sorted(lastList).forEach(f=>{const d=f.data,nm=d.t.alias||d.t.nombre||(d.pnj?"PNJ sin nombre":"Agente sin nombre");
      const r=el("div","gsr"+(d.pnj?" pnj":""));r.dataset.id=f.id;
      r.innerHTML="<span class='gsh' title='Arrastra para ordenar'>⠿</span><span class='gsn'><b>"+esc(nm)+"</b><small>"+(d.pnj?"PNJ":esc((lastMem[f.ownerUid]||{}).nombre||"Jugador"))+"</small></span><button class='gsu' title='Subir al principio' aria-label='Subir al principio'>⤒</button>";
      r.querySelector(".gsu").onclick=()=>{ul.prepend(r);save()};ul.appendChild(r)});
    const save=()=>{orden=[...ul.children].map(x=>x.dataset.id);N.setOrden(orden).catch(e=>toast("No se pudo guardar el orden: "+(e.code||e.message)))};
    let pid=null,ty=0,tm=null,cur_=null;
    ul.addEventListener("pointerdown",e=>{const h=e.target.closest(".gsh");if(!h)return;e.preventDefault();cur_=h.parentNode;pid=e.pointerId;ty=e.clientY;dragging=true;
      ul.setPointerCapture(pid);cur_.classList.add("drag");
      tm=setInterval(()=>{const vr=v.getBoundingClientRect();if(ty<vr.top+110)v.scrollTop-=10;else if(ty>vr.bottom-50)v.scrollTop+=10},16)});
    ul.addEventListener("pointermove",e=>{if(!cur_||e.pointerId!==pid)return;ty=e.clientY;
      const over=[...ul.children].find(x=>{if(x===cur_)return false;const q=x.getBoundingClientRect();return ty>q.top&&ty<q.bottom});
      if(over){const q=over.getBoundingClientRect();ul.insertBefore(cur_,ty>q.top+q.height/2?over.nextSibling:over)}});
    const fin=e=>{if(!cur_||e.pointerId!==pid)return;clearInterval(tm);cur_.classList.remove("drag");cur_=null;dragging=false;save()};
    ul.addEventListener("pointerup",fin);ul.addEventListener("pointercancel",fin);return ul};
  const paint=()=>{if(!lastList||dragging)return;const list=lastList,mem=lastMem,box=$("#gbox"),nav=$("#gnav");
    $("#gst").textContent=list.length+" ficha(s)"+(lastCache?" · sin conexión (caché)":" · en directo");
    window.__lst={};list.forEach(f=>window.__lst[f.id]=f);const keep=v.scrollTop;box.innerHTML="";nav.innerHTML="";
    v.classList.toggle("sorting",sorting);$("#gsort").textContent=sorting?"✓ Listo":"↕ Ordenar";
    if(!list.length){box.appendChild(el("p","gm0","Aún nadie ha compartido su ficha. Puedes crear un PNJ con «➕ Nuevo PNJ»."));nav.hidden=true;return}
    if(sorting){box.appendChild(el("p","gm0","Arrastra el asa ⠿ de la izquierda para ordenar. Las primeras serán las que veas arriba."));box.appendChild(sortList());nav.hidden=true;v.scrollTop=keep;return}
    sorted(list).forEach(f=>{
      const card=gmCard(f,mem);card.dataset.id=f.id;if(gmCol.has(f.id))card.classList.add("col");
      card.querySelector("header").onclick=()=>{card.classList.toggle("col");card.classList.contains("col")?gmCol.add(f.id):gmCol.delete(f.id)};
      box.appendChild(card);const nm=f.data.t.alias||f.data.t.nombre||(f.data.pnj?"PNJ":"Agente");const b=el("button","",esc(nm));
      b.onclick=()=>{card.classList.remove("col");gmCol.delete(f.id);card.scrollIntoView({behavior:"smooth",block:"start"});card.classList.add("flash");setTimeout(()=>card.classList.remove("flash"),1200)};nav.appendChild(b)});
    nav.hidden=list.length<2;v.scrollTop=keep};
  $("#gmat").onclick=()=>matAbrir();
  $("#gsort").onclick=()=>{sorting=!sorting;paint()};
  $("#gpnj").onclick=async()=>{const id=uid();gmLocks(id,false);const base={id,ownerUid:N.user.uid,schema:SCHEMA,updated:Date.now(),pnj:true,t:{},n:{},b:{},lockJ:false};
    try{await N.pushFichaGM(base)}catch(e){return toast("No se pudo crear: "+(e.code||e.message))}
    orden=[id,...orden.filter(x=>x!==id)];N.setOrden(orden).catch(()=>{});
    gmOpen({id,ownerUid:base.ownerUid,schema:SCHEMA,updated:base.updated,data:{t:{},n:{},b:{},lock:false,pnj:true}})};
  unOrden=N.watchOrden(o=>{orden=o;paint()});
  N.members().catch(()=>({})).then(mem=>{window.__mem=mem;lastMem=mem;
    unwatch=N.watchFichas((list,err,cache)=>{
      if(err){$("#gst").textContent="Error: "+(err.code||err.message);return}
      lastList=list;lastCache=cache;paint()})})}
const openIds=new Set();
setInterval(()=>{document.querySelectorAll(".gc[data-id]").forEach(c=>{const f=window.__lst&&window.__lst[c.dataset.id],s=c.querySelector(".gwho small");if(f&&s)s.textContent=ago(f.updated)})},30000);

/* ---------- Arranque ---------- */
(async function init(){
  buildTabs();$("#menuBtn").onclick=openMenu;
  $("#lockBtn").onclick=()=>{cur.lock=!cur.lock;if(cur._gm)gmLocks(cur.id,cur.lock);applyLock();if(!cur._gm)touch();toast(cur.lock?"Ficha bloqueada 🔒":"Ficha desbloqueada 🔓")};
  $("#app").addEventListener("click",e=>{if(cur&&cur.lock&&e.target.matches("input,textarea"))locked()});
  $("#drawer").onclick=e=>{if(e.target.id==="drawer")closeMenu()};
  /* Con el menú abierto, lo de atrás no se mueve: se bloquea el scroll del fondo mientras el cajón esté visible. */
  (()=>{const d=$("#drawer");let y=0,on=false;
    const lock=()=>{const open=!d.hidden;if(open===on)return;on=open;
      if(open){y=scrollY;document.body.style.cssText+=";position:fixed;left:0;right:0;width:100%;top:"+(-y)+"px"}
      else{document.body.style.position=document.body.style.left=document.body.style.right=document.body.style.width=document.body.style.top="";scrollTo(0,y)}};
    new MutationObserver(lock).observe(d,{attributes:true,attributeFilter:["hidden"]});lock()})();
  $("#fileIn").onchange=e=>{const f=e.target.files[0];e.target.value="";if(f)doImport(f)};
  try{
    chars=(await allChars()).map(migrate);lastExport=(await getMeta("lastExport"))||0;
    bkPending=!(await getMeta("bkSeen"));if(bkPending)await setMeta("bkSeen",1);
    if(!chars.length){const c=newChar();await putChar(c);chars=[c]}
    const id=await getMeta("current");cur=chars.find(c=>c.id===id)||chars[0];
    render();$("#saveState").textContent="Listo";
    if(navigator.storage&&navigator.storage.persist)navigator.storage.persist();
  }catch(e){$("#app").innerHTML='<div class="warn">No se pudo abrir el almacenamiento del navegador. Abre la ficha en Chrome (no en modo incógnito).</div>';console.error(e)}
  if(localStorage.getItem("ficha-mesa")){await loadNube();syncAll()}   // ya estaba en una mesa: reconectar
  if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js").catch(()=>{});
})();

/* ---- Panel de administrador: crear partidas, nombrar GM e invitar jugadores. No muestra fichas. ---- */
async function openAdmin(sel){
  const w=nubeShell();const add=(t,c,f,p=w)=>{const b=el("button","btn "+c,t);b.onclick=f;p.appendChild(b);return b};
  const st="width:100%;padding:10px;font:inherit;border:1.5px solid var(--ink);background:transparent;margin:4px 0";
  w.appendChild(el("h2","","PANEL DE ADMINISTRADOR"));
  w.appendChild(el("p","","Aquí creas las partidas y eliges a su GM y a sus jugadores por su Gmail. No ves las fichas: tú juegas como un jugador más (invítate a ti mismo como jugador)."));
  let mesas;try{mesas=await N.adminMesas()}catch(e){w.appendChild(el("p","warn","No se pudo cargar: "+esc(e.code||e.message)));add("Cerrar","",closeMenu);return}
  w.appendChild(el("h2","","NUEVA PARTIDA"));
  const j=el("input");j.type="text";j.placeholder="Nombre (p. ej. el juego)";j.style.cssText=st;w.appendChild(j);
  add("Crear partida","pri",async()=>{if(!j.value.trim())return toast("Pon un nombre");try{const id=await N.createMesa(j.value.trim());openAdmin(id)}catch(e){toast(e.code||e.message)}});
  w.appendChild(el("h2","","TUS PARTIDAS ("+mesas.length+")"));
  if(!mesas.length)w.appendChild(el("p","","Aún no has creado ninguna."));
  for(const m of mesas){
    const box=el("div","");box.style.cssText="border:1.5px solid var(--ink);padding:10px;margin:8px 0;text-align:center";w.appendChild(box);
    box.appendChild(el("p","","<b>"+esc(m.nombre)+"</b>"));
    const cm=N.mesa,aqui=cm&&cm.id===m.id;
    if(aqui)box.appendChild(el("p","","<small>Estás dentro como <b>"+cm.rol.toUpperCase()+"</b></small>"));
    const entrar=(rol,txt)=>add(txt,aqui&&cm.rol===rol?"":"pri",async()=>{if(aqui&&cm.rol===rol)return toast("Ya estás como "+rol);try{await N.adminEntrar(m.id,m.nombre,rol);location.reload()}catch(e){toast(e.code||e.message)}},box);
    entrar("jugador","Jugar aquí como jugador");entrar("gm","Llevarla como GM");
    if(m.id!==sel){add("Administrar","",()=>openAdmin(m.id),box);continue}
    const body=el("div","","Cargando…");box.appendChild(body);
    let d;try{d=await N.adminDetalle(m.id)}catch(e){body.textContent="Error: "+(e.code||e.message);continue}
    body.innerHTML="";
    const lista=(t,arr,f)=>{body.appendChild(el("h2","",t));if(!arr.length)body.appendChild(el("p","","—"));arr.forEach(x=>{const r=el("p","",f(x));body.appendChild(r)})};
    const quita=(x)=>{const b=el("button","","Quitar");b.style.marginLeft="8px";b.onclick=async()=>{if(!confirm("¿Quitar a "+x.email+"?"))return;try{await N.adminQuitarInv(m.id,x.email);openAdmin(m.id)}catch(e){toast(e.code||e.message)}};return b};
    body.appendChild(el("h2","","GM"));
    const gms=d.inv.filter(x=>x.rol==="gm");if(!gms.length)body.appendChild(el("p","","Sin GM todavía."));
    gms.forEach(x=>{const r=el("p","",esc(x.email));r.appendChild(quita(x));body.appendChild(r)});
    const g=el("input");g.type="email";g.placeholder="Gmail del GM";g.style.cssText=st;body.appendChild(g);
    add("Nombrar GM","",async()=>{try{await N.adminInvite(m.id,m.nombre,g.value,"gm");openAdmin(m.id)}catch(e){toast(e.code||e.message)}},body);
    body.appendChild(el("h2","","JUGADORES"));
    const jug=d.inv.filter(x=>x.rol==="jugador");if(!jug.length)body.appendChild(el("p","","Sin jugadores todavía."));
    jug.forEach(x=>{const r=el("p","",esc(x.email));r.appendChild(quita(x));body.appendChild(r)});
    const p=el("input");p.type="email";p.placeholder="Gmail del jugador (o el tuyo)";p.style.cssText=st;body.appendChild(p);
    add("Invitar jugador","",async()=>{try{await N.adminInvite(m.id,m.nombre,p.value,"jugador");openAdmin(m.id)}catch(e){toast(e.code||e.message)}},body);
    body.appendChild(el("h2","","DENTRO DE LA PARTIDA"));
    if(!d.mie.length)body.appendChild(el("p","","Nadie ha entrado aún."));
    d.mie.forEach(x=>{const r=el("p","",esc(x.nombre)+" · "+esc(x.rol));const b=el("button","","Expulsar");b.style.marginLeft="8px";b.onclick=async()=>{if(!confirm("¿Expulsar a "+x.nombre+"?"))return;try{await N.adminExpulsar(m.id,x.uid);openAdmin(m.id)}catch(e){toast(e.code||e.message)}};r.appendChild(b);body.appendChild(r)});
  }
  add("Volver","",()=>openNube());add("Cerrar","",closeMenu);
}
