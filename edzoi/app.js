// Edzői felület: regisztráció, jelszavas belépés, hozzáférés-kérelem, admin elbírálás.
// A jogosultságot az adatbázis ellenőrzi (schema.sql); ez a fájl csak megjeleníti, amit a kiszolgáló visszaad.
(async()=>{
const $=id=>document.getElementById(id),CIM=document.title;let allapot=null;
const VIEWS=['tolt','nincs','hiba','belepes','regisztracio','kerelem','fuggoben','elutasitva','visszavonva','meccsek','meccs','tervek','admin','fiok'];
const show=(...v)=>{for(const x of VIEWS)$('v-'+x).hidden=!v.includes(x);const m=v.includes('meccs');$('fej').hidden=!m;$('cim').hidden=m;$('ful').hidden=m||!allapot;if(!m)document.title=CIM};
const say=(t,err)=>{const m=$('msg');m.hidden=!t;m.textContent=t||'';m.className=err?'err':''};
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
const NAMES={fuggoben:'Függőben',jovahagyva:'Jóváhagyva',elutasitva:'Elutasítva',visszavonva:'Visszavonva'};
const ERR={invalid_credentials:'Hibás e-mail-cím vagy jelszó.',user_already_exists:'Ezzel a címmel már van fiók. Lépj be, vagy kérj új jelszót.',weak_password:'Ez a jelszó túl gyenge. Adj meg hosszabbat.',regi_hibas:'A jelenlegi jelszó hibás.',same_password:'Az új jelszó megegyezik a régivel.',over_request_rate_limit:'Túl sok próbálkozás. Várj pár percet, és próbáld újra.',
  email_address_invalid:'Ez az e-mail-cím nem használható.',signup_disabled:'A regisztráció most nem elérhető.',regisztracio_zarva:'A regisztráció most nem elérhető.',
  mar_van_kerelem:'Már van beküldött kérelmed.',nincs_jogosultsag:'Ehhez nincs jogosultságod.',nincs_belepve:'Lejárt a belépésed. Lépj be újra.',nincs_elfogadva:'A kérelemhez el kell fogadnod a tájékoztatót.',
  nincs_ilyen_edzo:'Ezzel a címmel nincs jóváhagyott edző. Csak olyannal oszthatod meg, aki már regisztrált, és megkapta a hozzáférést.',sajat_cim:'Ez a saját címed.',nincs_terv:'Ez a terv már nem létezik.',
  nincs_meccs:'Ez a meccs már nincs a kiírtak között, ezért új terv nem menthető hozzá.',hibas_terv:'A terv túl hosszú, rövidíts rajta.',sok_terv:'Elérted az 500 tervet. Törölj régieket, hogy újat menthess.',
  napi_keret:'Elérted a napi 10 tervet. Holnap újra készíthetsz.',kozos_keret:'Elfogyott a Claude-kérések közös kerete. Próbáld holnap, vagy szólj az oldal fejlesztőjének.',napi_uzenet:'Elérted a napi 40 üzenetet. Holnap folytathatod.',sok_uzenet:'Ez a beszélgetés elérte a hosszkorlátot. Készíts belőle új tervet, vagy töröld, és kezdj újat.',hosszu_uzenet:'Az üzenet túl hosszú. Küldd el két részben.',
  mar_valaszol:'Claude még az előző üzenetedre válaszol.',mar_keszul:'Most éppen egy terved készül. Várd meg, amíg kész.',keves_meccs:'Mindkét csapatnak legalább 3 lejátszott meccse kell hozzá.',
  nincs_beallitva:'A Claude-kapcsolat még nincs beállítva. Szólj az oldal fejlesztőjének.',nincs_fuggveny:'A tervkészítő most nem érhető el. Próbáld újra néhány perc múlva.'};
const why=e=>ERR[e?.code]||ERR[e?.message]||(e?.code==='23514'?'Valamelyik mező túl rövid vagy túl hosszú.':'Nem sikerült. Ellenőrizd az internetkapcsolatot, és próbáld újra.');

let cfg={};try{cfg=await(await fetch('config.json',{cache:'no-cache'})).json()}catch(e){}
if(!cfg.supabase_url||!cfg.supabase_key){show('nincs');return}
const sb=supabase.createClient(cfg.supabase_url,cfg.supabase_key,{auth:{detectSessionInUrl:false,storageKey:'vl-edzoi'}});
const rpc=async(f,a)=>{const{data,error}=await sb.rpc(f,a);if(error)throw error;return data};
const claude=async body=>{const{error}=await sb.functions.invoke('meccsterv',{body});if(!error)return;let h;try{h=(await error.context.json()).hiba}catch(e){}throw{message:h||'nincs_fuggveny'}};
// gombot tilt, amíg a művelet fut, és kiírja a hibát
const busy=async(root,job)=>{const b=[...root.querySelectorAll('button')];b.forEach(x=>x.disabled=true);say('');try{await job()}catch(e){say(why(e),true)}finally{b.forEach(x=>x.disabled=false)}};

let filter='fuggoben';Meccsek.init(rpc);Terv.init({rpc,say,why,busy,lejart:()=>refresh(),claude:cfg.claude?claude:null});$('kapcsolat').textContent=cfg.kapcsolat||'';
async function refresh(){
  const{data:{session}}=await sb.auth.getSession();
  allapot=null;$('ful').hidden=true;$('who').hidden=!session;$('mail').textContent=session?.user.email||'';
  if(!session){show('belepes');return}
  let s;try{s=await rpc('sajat_allapot')}catch(e){show('hiba');return}
  if(!s.ervenyes){await sb.auth.signOut({scope:'local'});$('who').hidden=true;show('belepes');say('Lejárt a belépésed. Lépj be újra.',true);return}
  if(s.admin||s.allapot==='jovahagyva'){allapot=s;$('ful').hidden=false;$('ful').lastElementChild.hidden=!s.admin;if(s.admin)rpc('admin_kerelmek').then(jelez,()=>{});await nezet();return}
  show(s.allapot||'kerelem','fiok');
}

// nézetek a cím # utáni része szerint: meccsek, meccs-<bajnokság>-<meccs>[-csapatok|-jatekosok|-javaslatok] (magában a terv), tervek, terv-<azonosító>, kerelmek (csak admin)
async function nezet(){
  Terv.elhagy();if(!allapot)return;
  const h=location.hash.slice(1),[v,b,m,r]=h.split('-'),adm=allapot.admin&&v==='kerelmek',ful=adm?'#kerelmek':/^terv/.test(v)?'#tervek':'#meccsek',itt=()=>location.hash.slice(1)===h;
  for(const a of $('ful').children)a.hash===ful?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current');
  if(adm){show('admin','fiok');await list();return}
  $('vissza').href=ful;$('vissza').textContent=v==='terv'?'Minden terv':'Minden meccs';
  const meccsre=uj=>{show('meccs');if(uj)scrollTo(0,0)};
  try{
    const uj=$('v-meccs').hidden;
    if(v==='terv'){if(await Terv.nyit(h.slice(5))){if(itt())meccsre(uj);return}if(!itt())return;say('Ez a terv nem érhető el: törölték, vagy már nincs megosztva veled.')}
    if(v==='terv'||v==='tervek'){await Terv.lista();if(itt())show('tervek','fiok');return}
    if(v==='meccs'){if(await Meccsek.meccs(b,m,r)){if(itt())meccsre(uj);return}if(!itt())return;
      const t=(!r||r==='terv')&&await Terv.keres(m||'');if(!itt())return;if(t){location.replace('#terv-'+t);return}say('Ez a meccs már nincs a kiírtak között.')}
    await Meccsek.lista();if(itt())show('meccsek','fiok');
  }catch(e){if(e?.message==='nincs_jogosultsag'){allapot=null;await refresh()}else show('hiba')}
}

// értesítő levél nincs, ezért a fül mutatja a függő kérelmek számát
const jelez=rows=>{const n=rows.filter(r=>r.allapot==='fuggoben').length;$('ful').lastElementChild.textContent=n?`Kérelmek (${n})`:'Kérelmek'};
async function list(){
  let rows;try{rows=await rpc('admin_kerelmek')}catch(e){say(why(e),true);return}
  jelez(rows);const seg=$('szuro'),ul=$('lista');seg.replaceChildren();ul.replaceChildren();
  for(const[k,n]of Object.entries(NAMES)){const b=el('button','',`${n} (${rows.filter(r=>r.allapot===k).length})`);b.type='button';b.setAttribute('aria-pressed',k===filter);b.onclick=()=>{filter=k;list()};seg.append(b)}
  const vis=rows.filter(r=>r.allapot===filter);
  if(!vis.length)ul.append(el('li','',filter==='fuggoben'?'Nincs elbírálásra váró kérelem.':'Nincs ilyen kérelem.'));
  for(const r of vis){const li=el('li'),d=el('div'),act=el('div','act'),day=t=>new Date(t).toLocaleString('hu-HU',{dateStyle:'medium',timeStyle:'short'});
    d.append(el('b','',r.nev),el('div','meta',`${r.klub} · ${r.email}`),el('div','meta',`Beküldve: ${day(r.letrehozva)}${r.dontve?` · Elbírálva: ${day(r.dontve)}`:''}`),el('p','',r.indok));
    const add=(t,to,cls,ask)=>{const b=el('button',cls,t);b.type='button';b.onclick=()=>{if(ask&&!confirm(ask))return;busy(li,async()=>{await rpc('admin_dontes',{p_user:r.user_id,p_allapot:to});await list();say(`${r.nev}: ${NAMES[to].toLowerCase()}.`)})};act.append(b)};
    if(r.allapot!=='jovahagyva')add('Jóváhagyás','jovahagyva','',`Jóváhagyod ${r.nev} kérelmét? Az e-mail-cím nincs igazolva, ezért előbb kérdezd meg tőle (például telefonon), hogy tényleg ő regisztrált-e ezzel a címmel: ${r.email}`);
    if(r.allapot==='fuggoben')add('Elutasítás','elutasitva','alt',`Elutasítod ${r.nev} kérelmét?`);
    if(r.allapot==='jovahagyva')add('Visszavonás','visszavonva','bad',`Visszavonod ${r.nev} hozzáférését?`);
    if(r.allapot==='jovahagyva'){const b=el('button','alt','Új jelszó');b.type='button';b.onclick=()=>{if(confirm(`Új jelszót adsz ${r.nev} fiókjának? A régi jelszava megszűnik. Csak akkor tedd, ha tényleg ő kérte.`))busy(li,async()=>{const j=await rpc('admin_uj_jelszo',{p_user:r.user_id});say(`${r.nev} új jelszava: ${j} – most írd fel, többet nem jelenik meg. Belépés után módosítsa.`);scrollTo(0,0)})};act.append(b)}
    li.append(d,act);ul.append(li)}
}

const cred=(m,j)=>({email:$(m).value.trim(),password:$(j).value});
$('f-belepes').onsubmit=e=>{e.preventDefault();busy(e.target,async()=>{
  const{error}=await sb.auth.signInWithPassword(cred('email','jelszo'));if(error)throw error;$('jelszo').value='';await refresh()})};
$('f-regisztracio').onsubmit=e=>{e.preventDefault();busy(e.target,async()=>{
  const{data,error}=await sb.auth.signUp(cred('r-email','r-jelszo'));if(error)throw error;
  if(!data.session)throw{code:'regisztracio_zarva'};   // a Supabase-ben bekapcsolva maradt a „Confirm email”
  e.target.reset();hide();await refresh()})};
// előbb a régi jelszóval belép: ez igazolja, hogy a fiók gazdája ül a gépnél
$('f-jelszo').onsubmit=e=>{e.preventDefault();busy(e.target,async()=>{
  const{data:{session}}=await sb.auth.getSession(),regi=$('regi').value;
  const a=await sb.auth.signInWithPassword({email:session?.user.email||'',password:regi});if(a.error)throw a.error.code==='invalid_credentials'?{code:'regi_hibas'}:a.error;
  const{error}=await sb.auth.updateUser({password:$('ujjelszo').value,current_password:regi});if(error)throw error;
  await sb.auth.signOut({scope:'others'});e.target.reset();hide();$('d-jelszo').open=false;say('A jelszavad megváltozott.')})};
const hide=()=>document.querySelectorAll('.mutat').forEach(c=>{c.checked=false;c.onchange()});
document.querySelectorAll('.mutat').forEach(c=>c.onchange=()=>c.form.querySelectorAll('[autocomplete$=password]').forEach(i=>i.type=c.checked?'text':'password'));
$('uj').onclick=()=>{say('');show('regisztracio');$('r-email').focus()};
$('van').onclick=()=>{say('');show('belepes');$('email').focus()};
$('f-kerelem').onsubmit=e=>{e.preventDefault();busy(e.target,async()=>{
  await rpc('kerelem_bekuldes',{p_nev:$('nev').value,p_klub:$('klub').value,p_indok:$('indok').value,p_elfogadva:$('ok').checked});await refresh()})};
const ki=async()=>{await sb.auth.signOut({scope:'local'});Meccsek.ures();Terv.ures();history.replaceState(null,'',location.pathname);await refresh()};
$('out').onclick=async()=>{say('');if(await Terv.mindMent()||confirm('A terved utolsó módosításai nincsenek elmentve. Így is kilépsz?'))ki()};
addEventListener('hashchange',()=>{say('');nezet()});
$('ujra').onclick=()=>{show('tolt');refresh()};
$('torol').onclick=()=>{if(confirm('Biztosan törlöd a fiókodat? Ezt nem lehet visszavonni.'))busy($('v-fiok'),async()=>{await rpc('fiok_torles');$('d-torles').open=false;await ki();say('A fiókodat töröltük.')})};
await refresh();
})();
