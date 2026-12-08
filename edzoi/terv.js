// Meccstervek: szerkesztés önműködő mentéssel, megosztás, nyomtatás, meccs után a terv és a valóság.
// Hogy ki mit olvashat és írhat, azt az adatbázis dönti el (schema.sql). A megosztott tervet más írta, ezért minden terv átmegy a norm() szűrésén.
globalThis.Terv=(()=>{
const $=id=>document.getElementById(id),{esc,nf,today,napRovid,napHosszu,rovidBaj}=Meccsek;
const RESZ={tam:'Támadás',ved:'Védekezés',elo:'Emberelőny',hat:'Emberhátrány'},ITELET={i:'Sikerült',r:'Részben',n:'Nem sikerült'};
const PONT=10,PAR=20,HOSSZ=300,JEGYZET=3000,MEGJ=200,INDOK=600,LENYEG=1200;
const z=v=>v||0,pc=v=>nf(100*v,0)+'%',arany=k=>typeof Javaslat.LEIR[k]==='function';
const ora=d=>d.toLocaleTimeString('hu-HU',{hour:'2-digit',minute:'2-digit'}),
  most=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Budapest',dateStyle:'short',timeStyle:'short'}).format(new Date()).replace(' ','T'),mult=m=>!!m.ido&&(m.nincs_ido?m.ido.slice(0,10)<today():m.ido<most());

let rpc,say,why,busy,lejart,claude,akt=null;   // claude: a meccsterv függvény hívója, vagy null, ha nincs bekapcsolva
const nyitott=new Map();   // meccsazonosító → saját terv, amíg van benne nem mentett módosítás

// ---------------------------------------------------------------- a terv szerkezete
const szoveg=(v,n)=>typeof v==='string'?v.slice(0,n):'',szam=v=>typeof v==='number'&&Number.isFinite(v),ketto=v=>Array.isArray(v)&&v.length===2&&v.every(szam)&&v[1]>0;
const itel=e=>typeof e==='string'&&Object.hasOwn(ITELET,e)?{e}:{};
// amit Claude írt: i: indoklás, t: a tények, amelyekre épül (a számokat a program írta bele), ai: 1, amíg az edző át nem írja
const normAi=p=>({...(szoveg(p.i,INDOK).trim()?{i:szoveg(p.i,INDOK)}:{}),...(lista(p.t).some(x=>szoveg(x,250))?{t:lista(p.t).map(x=>szoveg(x,250)).filter(Boolean).slice(0,4)}:{}),...(p.ai===1?{ai:1}:{})});
// mit kell mérni a meccs után: csapatjelzés {t, k, v: [számláló, nevező], c: bajnoki átlag} vagy játékos {t, j, f, v: [darab, meccs]}
function normMer(x,m){if(!x||![m.h,m.v].includes(x.t)||!ketto(x.v))return{};
  if(typeof x.k==='string'&&Object.hasOwn(Javaslat.LEIR,x.k)&&szam(x.c))return{m:{t:x.t,k:x.k,v:[...x.v],c:x.c}};
  return szam(x.j)&&['g','ki','k'].includes(x.f)?{m:{t:x.t,j:x.j,f:x.f,v:[...x.v]}}:{}}
const normJat=j=>j&&szam(j.id)?{id:j.id,n:szoveg(j.n,80),s:szoveg(String(j.s??''),4),...(ketto(j.v)?{v:[...j.v]}:{})}:null;
const lista=v=>Array.isArray(v)?v:[];
// mivel készült Claude terve: kit jelölt hiányzónak az edző, kinek adott meg posztot, és mit döntött el a beszélgetésben (dont)
const normBe=b=>b&&typeof b==='object'?{be:{ki:lista(b.ki).map(normJat).filter(Boolean).slice(0,40),poszt:lista(b.poszt).filter(j=>normJat(j)&&Object.hasOwn(Meccsek.POSZT,String(j.p))).map(j=>({...normJat(j),p:j.p})).slice(0,80),...(lista(b.dont).some(x=>szoveg(x,400))?{dont:lista(b.dont).map(x=>szoveg(x,400)).filter(Boolean).slice(0,12)}:{})}}:{};
function norm(a,m){a=a&&typeof a==='object'?a:{};
  return{mi:a.mi===m.v?m.v:m.h,lenyeg:szoveg(a.lenyeg,LENYEG),...(szoveg(a.ai,40)?{ai:szoveg(a.ai,40),...normBe(a.be)}:{}),
    r:Object.fromEntries(Object.keys(RESZ).map(k=>[k,lista(a.r?.[k]).filter(p=>szoveg(p?.s,HOSSZ).trim()).slice(0,PONT).map(p=>({s:szoveg(p.s,HOSSZ),...normAi(p),...normMer(p.m,m),...itel(p.e)}))])),
    parok:lista(a.parok).filter(p=>p?.ok||p?.mi||szoveg(p?.j,MEGJ).trim()).slice(0,PAR).map(p=>({ok:normJat(p.ok),mi:normJat(p.mi),j:szoveg(p.j,MEGJ),...(p.ai===1?{ai:1}:{}),...itel(p.e)})),
    jegyzet:szoveg(a.jegyzet,JEGYZET),ertekeles:szoveg(a.ertekeles,JEGYZET)}}
const ures=a=>!Object.values(a.r).some(l=>l.length)&&!a.parok.length&&!a.lenyeg.trim()&&!a.jegyzet.trim()&&!a.ertekeles.trim();
const szerk=a=>JSON.stringify(a);
const valtozott=S=>{const a=norm(S.adat,S.meccs);return szerk(a)!==S.mentett&&!(S.valtozat===0&&ures(a))};

// ---------------------------------------------------------------- mentés
// Egyszerre egy mentés fut; ami közben változik, az a következő körben megy. Hiba után magától újrapróbálja.
function ment(S){clearTimeout(S.ido);S.ido=0;
  return S.fut??=(async()=>{await null;S.hiba=null;
    try{while(!S.torolt&&!S.utkozik&&valtozott(S)){const a=norm(S.adat,S.meccs),j=szerk(a);allapot(S);let r;
        try{r=await rpc('terv_mentes',{p_bajnoksag:S.meccs.b,p_meccs:S.meccs.id,p_adat:a,p_valtozat:S.valtozat})}
        catch(e){if(e?.message!=='kozben_valtozott')throw e;
          const o=await rpc('terv',{p_id:null,p_meccs:S.meccs.id});
          if(!o||szerk(norm(o.adat,o.meccs))!==j){S.utkozik=o||{valtozat:0};break}   // ha egyezik, csak a válasz veszett el
          r=o}
        S.id=r.id;S.valtozat=r.valtozat;S.mentett=j;S.mikor=new Date()}
    }catch(e){S.hiba=e;if(e?.message==='nincs_jogosultsag'){nyitott.delete(S.meccs.id);lejart()}else if(!['hibas_terv','nincs_meccs','sok_terv'].includes(e?.message))S.ido=setTimeout(()=>ment(S),15e3)}
    finally{S.fut=null;if(!valtozott(S))nyitott.delete(S.meccs.id);
      if(akt===S){allapot(S);if(S.utkozik)rajzol(S)}else if((S.hiba||S.utkozik)&&nyitott.has(S.meccs.id))say(`A(z) ${S.meccs.hn} – ${S.meccs.vn} meccs terve nincs elmentve. Nyisd meg, mielőtt bezárod az oldalt.`,true)}
    return!valtozott(S)})()}
function modosult(S){if(!S.sajat)return;if(valtozott(S))nyitott.set(S.meccs.id,S);allapot(S);clearTimeout(S.ido);S.ido=setTimeout(()=>ment(S),1200)}
function allapot(S){const e=$('t-all');if(!e||akt!==S)return;
  e.className=S.hiba||S.utkozik?'rossz':'';
  e.textContent=S.utkozik?'Nincs mentve':S.hiba?`Nincs mentve. ${why(S.hiba)}`:valtozott(S)||S.fut?'Mentés…':S.valtozat===0?'A terv az első módosításkor jön létre':S.mikor?`Mentve, ${ora(S.mikor)}`:'Mentve'}
const mindMent=async()=>{await Promise.all([...nyitott.values()].map(ment));return!nyitott.size};
addEventListener('beforeunload',e=>{if([...nyitott.values()].some(valtozott)){mindMent();e.preventDefault();e.returnValue=''}});
document.addEventListener('visibilitychange',()=>{if(document.hidden)mindMent()});

// ---------------------------------------------------------------- megnyitás
// velem: megosztották velem; ha se nem saját, se nem megosztott, akkor adminként látom
const allit=(o,A,sz)=>{const m=o.meccs,adat=norm(o.adat,m);return{id:o.id,sajat:o.sajat,velem:o.velem,tulaj:o.tulaj,klub:o.klub,meccs:m,adat,mentett:szerk(adat),valtozat:o.valtozat,megosztva:o.megosztva||[],mikor:o.modositva?new Date(o.modositva):null,mod:ures(adat)?'szerk':'olvas',A,sz}};
const meccsszam=(m,kell=mult(m))=>kell?rpc('edzoi_meccsszam',{p_bajnoksag:m.b,p_meccs:m.id}):null;
const parba=m=>[m.h,m.v];

// a saját terv egy kiírt meccshez, vagy egy új, még nem mentett
async function meccshez(b,m0,A){const van=nyitott.get(m0.id);if(van){van.A=A;return van}
  const m={...m0,b:b.id,bn:b.nev},[o,sz,f,ch]=await Promise.all([rpc('terv',{p_id:null,p_meccs:m.id}),meccsszam(m),claude?rpc('ai_allapot',{p_meccs:m.id}):null,claude?rpc('beszelgetes',{p_meccs:m.id}).catch(()=>null):null]);
  const S=o?allit({...o,meccs:m},A,sz):allit({id:null,sajat:true,meccs:m,adat:{mi:parba(m)[Meccsek.sajat(parba(m))]},valtozat:0},A,sz);
  S.mod=!ures(S.adat)?'olvas':claude?'indul':'szerk';Chat.tolt(S,ch);if(f&&!sz)futas(S,f);return S}

async function keres(mid){return/^\d+$/.test(mid)?(await rpc('terv',{p_id:null,p_meccs:+mid}))?.id:null}

// terv azonosító szerint: megosztott, vagy olyan saját, amelynek a meccse már nincs a kiírtak között
async function nyit(id){if(!/^[0-9a-f-]{36}$/i.test(id))return false;
  const h=location.hash,o=await rpc('terv',{p_id:id,p_meccs:null});if(!o)return false;
  const m=o.meccs,kiirt=await Meccsek.kiirt(m.b,m.id),[A,sz]=await Promise.all([Meccsek.bajnoksag(m.b),meccsszam(m,!kiirt||mult(m))]);
  if(location.hash!==h)return true;
  if(o.sajat&&kiirt&&A){location.replace(`#meccs-${m.b}-${m.id}`);return true}
  const S=(o.sajat&&nyitott.get(m.id))||allit(o,A,sz);S.A=A;S.sz=sz;S.kiirt=kiirt&&A;rajzol(S,true);return true}

function elhagy(){const S=akt;akt=null;clearTimeout(figyelo);Chat.elhagy();document.body.classList.remove('terv');$('nyomtat').textContent='';if(S?.sajat&&valtozott(S))ment(S)}

// ---------------------------------------------------------------- rajzolás
const IK={fel:'<path d="M12 19V6M6 11.5 12 5.5l6 6"/>',x:'<path d="M6 6l12 12M18 6 6 18"/>'};
const ikon=(i,cim,d)=>`<button type="button" class="ik" aria-label="${esc(cim)}" title="${esc(cim)}" ${d}><svg viewBox="0 0 24 24" aria-hidden="true">${IK[i]}</svg></button>`;
const nev=(m,t)=>t===m.h?m.hn:m.vn,masik=(m,t)=>t===m.h?m.v:m.h,jn=j=>`${j.s?j.s+' ':''}${j.n||'név nélkül'}`;

function rajzol(S,fej){
  akt=S;document.body.classList.add('terv');const m=S.meccs,uto=S.sz;
  if(fej){const nf1=S.kiirt?`<nav class="ful" aria-label="A meccs"><a href="#meccs-${+m.b}-${+m.id}">A meccs felkészülési oldala</a></nav>`:'';
    Meccsek.fejlec(m.bn,m,{er:uto?`${+uto.hg}–${+uto.vg}`:'',ot:!!uto?.ot,nav:nf1})}
  document.title=`${m.hn} – ${m.vn}, meccsterv`;
  const el=$('m-meccs');
  const szerk=S.sajat&&!uto,chat=szerk&&claude&&S.ch&&!mult(m)&&S.mod==='olvas'&&!S.utkozik&&!keves(S).length&&S.A,gomb=(a,n,c='alt')=>`<button type="button" class="${c}" data-a="${a}">${n}</button>`;
  el.innerHTML=(szerk&&S.mod==='indul'&&!S.utkozik?'':`<div class="tbar"><p id="t-all" role="status"></p><div class="gombok">${szerk&&S.mod==='olvas'?(chat?gomb('chugr','Beszélgetés'):'')+(claude&&!mult(m)?gomb('ujterv','Új terv'):'')+gomb('szerk','Szerkesztés'):szerk&&S.mod==='szerk'&&!ures(norm(S.adat,m))?gomb('olvas','Kész'):''}${gomb('nyomt','Nyomtatás')}</div></div>`)+
    (S.utkozik?utkozes(S):'')+(S.sajat?'':`<p class="tkit">${S.velem?`Ezt a tervet <b>${esc(S.tulaj)}</b> osztotta meg veled.`:`<b>${esc(S.tulaj)}</b>${S.klub?` (${esc(S.klub)})`:''} terve. Adminként látod.`} Csak olvasni tudod.${S.mikor?` Utoljára módosítva: ${esc(S.mikor.toLocaleString('hu-HU',{dateStyle:'medium',timeStyle:'short'}))}.`:''}</p>`)+
    (uto?utana(S):S.sajat?(S.mod==='indul'?indito(S):S.mod==='olvas'?`<p class="tkit">A terv ennek a csapatnak készült: <b>${esc(nev(m,S.adat.mi))}</b></p>${olvas(S)}${chat?Chat.resz(S):''}`:szerkeszto(S)):`<p class="tkit">A terv ennek a csapatnak készült: <b>${esc(nev(m,S.adat.mi))}</b></p>${olvas(S)}`)+(S.sajat?(S.mod==='indul'&&!uto?'':alja(S)):(S.megosztva.length?`<section><h2>Kivel van megosztva</h2><ul class="tosz">${S.megosztva.map(x=>`<li><div><b>${esc(x.nev)}</b>${x.klub?`<small>${esc(x.klub)}</small>`:''}</div></li>`).join('')}</ul></section>`:'')+(S.velem?`<section><button type="button" class="alt" data-a="levesz">Leveszem a listámról</button></section>`:''));
  if(S.sajat)allapot(S);else $('t-all').textContent=S.velem?'Megosztott terv':'Más edző terve';
  if(chat)Chat.figyel(S);
  noMind();requestAnimationFrame(noMind);   // az első rajzoláskor a nézet még rejtve lehet
  el.onclick=e=>{const g=e.target.closest('[data-a]');if(g&&el.contains(g)&&akt===S)MUV[g.dataset.a]?.(S,g.dataset,g)};
  el.oninput=e=>{if(akt===S&&e.target.dataset.m)ir(S,e.target)};
  el.onkeydown=e=>{if(akt===S)Chat.bill(S,e)};
  const f=$('t-oszt');if(f)f.onsubmit=e=>{e.preventDefault();megoszt(S)};
}
// a szövegdoboz a tartalmával nő
const no=e=>{if(!e.offsetParent)return;e.style.height='auto';e.style.height=e.scrollHeight+2+'px'},noMind=()=>{if(akt)$('m-meccs').querySelectorAll('textarea').forEach(no)};
addEventListener('resize',noMind);
const ujra=(S,fokusz)=>{rajzol(S);modosult(S);const f=fokusz&&$('m-meccs').querySelector(fokusz);f?.focus();if(f?.tagName==='TEXTAREA')f.setSelectionRange(f.value.length,f.value.length)};

// szerkesztés a meccs előtt
const merKulcs=x=>x&&(x.k?`${x.t}:${x.k}`:`j${x.j}:${x.f}`);
function merSzoveg(m,x){const n=nev(m,x.t);
  if(x.j)return`${n}: ${x.v[0]} ${JF[x.f]} ${x.v[1]} meccsen.`;
  const a=x.v[0]/x.v[1];return arany(x.k)?`${n}, ${Javaslat.NEV(x.k)}: ${pc(a)}, a bajnoki átlag ${pc(x.c)}.`:`${n}: meccsenként ${nf(a)} ${Javaslat.NEV(x.k)}, a bajnoki átlag ${nf(x.c)}.`}
const JF={g:'gól',ki:'kiharcolt kiállítás és büntető',k:'kiállítás'};

const csapatok=S=>`<div class="kit" role="group" aria-label="Melyik csapatnak készül a terv?"><span>Melyik csapatnak készül a terv?</span><div class="seg">${parba(S.meccs).map(t=>`<button type="button" data-a="csapat" data-t="${+t}" aria-pressed="${t===S.adat.mi}">${esc(nev(S.meccs,t))}</button>`).join('')}</div></div>`;

function szerkeszto(S){const m=S.meccs,a=S.adat,A=S.A,mi=a.mi,ok=masik(m,mi),van=A?.csapatok[mi]&&A?.csapatok[ok];
  const J=van?Javaslat.keszit(A,mi,ok):null,jav=J?[...J.tam,...J.ved,...J.jat,...J.sajat]:[],volt=new Set(Object.values(a.r).flat().map(p=>merKulcs(p.m)).filter(Boolean));
  S.jav=jav;
  const resz=([k,n])=>{const l=a.r[k],aj=jav.map((j,i)=>[j,i]).filter(([j])=>j.r===k&&!volt.has(merKulcs(j.m)));
    return`<section class="tresz"><h2>${n}</h2>${l.length?`<ol class="tp">${l.map((p,i)=>`<li><b>${i+1}</b><div><textarea rows="1" maxlength="${HOSSZ}" aria-label="${n}, ${i+1}. pont" data-m="p" data-r="${k}" data-i="${i}">${esc(p.s)}</textarea>${p.i||p.t?`<small>${esc([p.i,...(p.t||[])].filter(Boolean).join(' '))}</small>`:p.m?`<small>${esc(merSzoveg(m,p.m))}</small>`:''}</div>${i?ikon('fel','Előrébb',`data-a="fel" data-r="${k}" data-i="${i}"`):'<span></span>'}${ikon('x','Pont törlése',`data-a="ki" data-r="${k}" data-i="${i}"`)}</li>`).join('')}</ol>`:''}
      ${l.length<PONT?`<button type="button" class="alt kis" data-a="uj" data-r="${k}">Új pont</button>`:`<p class="note">Egy részben legfeljebb ${PONT} pont lehet.</p>`}
      ${aj.length&&l.length<PONT?`<details class="ajd"${a.ai?'':' open'}><summary>Javaslatok a számok alapján (${aj.length})</summary><ul class="aj" aria-label="Javaslatok: ${n}">${aj.map(([j,i])=>`<li><div><b>${esc(j.c)}</b>${j.b.map(x=>`<small>${esc(x)}</small>`).join('')}</div><button type="button" class="alt kis" data-a="atvesz" data-i="${i}" aria-label="${esc('Átveszem: '+j.c)}">Átveszem</button></li>`).join('')}</ul></details>`:''}</section>`};
  const jatek=t=>A?.csapatok[t]?.jatekosok||[];
  const valaszto=(p,i,o)=>{const t=o==='ok'?ok:mi,l=jatek(t),x=p[o],hianyzik=x&&!l.some(j=>j.id===x.id),op=j=>`<option value="${+j.id}"${x?.id===j.id?' selected':''}>${esc(jn(j))}${j.kapus?' (kapus)':''}</option>`,r=l.filter(j=>!j.u5);
    return`<div><label for="t-${o}${i}" class="${i?'vhm':''}">${esc(nev(m,t))}</label><select id="t-${o}${i}" data-m="par" data-o="${o}" data-i="${i}"><option value="">Válassz játékost</option>${hianyzik?op(x):''}${l.filter(j=>j.u5).map(op).join('')}${r.length?`<optgroup label="Az utolsó öt meccsen nem játszott">${r.map(op).join('')}</optgroup>`:''}</select></div>`};
  return`${csapatok(S)}
    ${mult(m)?'<p class="figy">Ehhez a meccshez még nincs feldolgozott adat. Ha a jegyzőkönyve bekerült az IVR-be, a napi frissítés után itt látod a terv és a valóság összevetését.</p>':''}
    ${a.lenyeg?`<section><h2><label for="t-lenyeg">A meccs lényege</label></h2><textarea id="t-lenyeg" rows="3" maxlength="${LENYEG}" data-m="lenyeg">${esc(a.lenyeg)}</textarea></section>`:''}
    <div class="tracs">${Object.entries(RESZ).map(resz).join('')}</div>
    <section><h2>Ki kit fog</h2>${a.parok.length?`<ul class="tpar">${a.parok.map((p,i)=>`<li>${valaszto(p,i,'ok')}${valaszto(p,i,'mi')}<div><label for="t-j${i}" class="${i?'vhm':''}">Megjegyzés</label><input id="t-j${i}" maxlength="${MEGJ}" autocomplete="off" data-m="j" data-i="${i}" value="${esc(p.j)}"></div>${ikon('x','Párosítás törlése',`data-a="parki" data-i="${i}"`)}</li>`).join('')}</ul>`:'<p class="be">Add meg, hogy az ellenfél fontos játékosait ki fogja.</p>'}
      ${a.parok.length<PAR?'<button type="button" class="alt kis" data-a="paruj">Új párosítás</button>':''}</section>
    <section><h2><label for="t-jegyzet">Jegyzet</label></h2><p class="be">Egészségi adatot (például sérülést) és más bizalmas személyes adatot ne írj a tervbe.</p><textarea id="t-jegyzet" rows="5" maxlength="${JEGYZET}" data-m="jegyzet">${esc(a.jegyzet)}</textarea></section>
    ${mult(m)||a.ertekeles?ertekeles(S):''}`}
const ertekeles=S=>S.sajat?`<section><h2><label for="t-ert">Értékelés</label></h2><textarea id="t-ert" rows="5" maxlength="${JEGYZET}" data-m="ertekeles">${esc(S.adat.ertekeles)}</textarea></section>`:S.adat.ertekeles.trim()?`<section><h2>Értékelés</h2><p class="sorok">${esc(S.adat.ertekeles)}</p></section>`:'';

const utkozes=S=>`<div class="figy utk" role="alert"><p><b>${S.utkozik.id?'Ezt a tervet közben máshol is módosították.':'Ezt a tervet közben máshol törölték.'}</b> Amit itt látsz, még nincs elmentve.</p><div class="gombok"><button type="button" data-a="enyem">Ezt a változatot mentem</button><button type="button" class="alt" data-a="ovek">${S.utkozik.id?'A másik változatot nyitom meg':'Elvetem ezt is'}</button></div></div>`;

// csak olvasható terv: megosztottnál és nyomtatásban
function olvas(S){const m=S.meccs,a=norm(S.adat,m),ok=masik(m,a.mi);
  if(ures(a))return'<p>A terv még üres.</p>';
  return`${a.lenyeg.trim()?`<section class="lenyeg"><h2>A meccs lényege</h2><p>${esc(a.lenyeg)}</p></section>`:''}
    <div class="tracs">${Object.entries(RESZ).filter(([k])=>a.r[k].length).map(([k,n])=>`<section class="tresz"><h2>${n}</h2><ol class="tp ol">${a.r[k].map((p,i)=>`<li><b>${i+1}</b><div><p>${esc(p.s)}</p>${p.i?`<p class="ind">${esc(p.i)}</p>`:''}${p.t?`<details class="szamok"><summary>Számok</summary><ul class="teny">${p.t.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></details>`:''}</div></li>`).join('')}</ol></section>`).join('')}</div>
    ${a.parok.length?`<section><h2>Ki kit fog</h2><table class="tpt"><thead><tr><th>${esc(nev(m,ok))}</th><th>${esc(nev(m,a.mi))}</th><th>Megjegyzés</th></tr></thead><tbody>${a.parok.map(p=>`<tr><td>${p.ok?esc(jn(p.ok)):'–'}</td><td>${p.mi?esc(jn(p.mi)):'–'}</td><td>${esc(p.j)}</td></tr>`).join('')}</tbody></table></section>`:''}
    ${a.jegyzet.trim()?`<section><h2>Jegyzet</h2><p class="sorok">${esc(a.jegyzet)}</p></section>`:''}
    ${a.be?`<section><h2>Beállítások a terv készítésekor</h2><p><b>Nem játszik:</b> ${a.be.ki.map(j=>esc(jn(j))).join(', ')||'senkit nem jelöltek hiányzónak'}.</p><p><b>Megadott poszt:</b> ${a.be.poszt.map(j=>`${esc(jn(j))}: ${Meccsek.POSZT[j.p]}`).join('; ')||'egy sem'}. A többi poszt az adatlapról való.</p>${a.be.dont?`<p><b>Az edző döntései a beszélgetésből:</b></p><ul class="dontl">${a.be.dont.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}</section>`:''}
    ${a.ai?`<p class="note">A tervet Claude, egy mesterséges intelligencia írta a két csapat idei számaiból; az edző átírhatta. A „Számok” alatti adatokat a program tette hozzá. A posztok a szövetségi adatlapról valók, vagy az edző adta meg őket. Az ellenfélnél a legerősebb felállással számolt. Claude nem látott meccset, nem ismeri a sérülteket és a begyakorolt figurákat, ezért a terv csak edzői átnézéssel használható.</p>`:''}`}

// ---------------------------------------------------------------- terv Claude-dal
const HIBA={ido:'Túl sokáig tartott, ezért leállt. Próbáld újra.',csonka:'Most nem született használható terv. Próbáld újra.',elutasitva:'Claude ezt a kérést nem teljesítette. Próbáld újra.',
  kulcs:'A Claude-kapcsolat beállítása hibás. Szólj az oldal fejlesztőjének.',egyenleg:'Elfogyott a Claude-egyenleg. Szólj az oldal fejlesztőjének.',claude:'Claude most nem érhető el. Próbáld újra néhány perc múlva.'};
let figyelo=0;
// f: az adatbázisban lévő futás (ai_allapot)
function futas(S,f){S.fut0=null;
  if(f?.allapot==='fut'){S.fut0=new Date(f.kezdve);S.mod='indul'}
  else if(f?.allapot==='kesz'&&f.terv)beir(S,f);
  else if(f?.allapot==='hiba'){const h=HIBA[f.hiba]||'A terv most nem készült el. Próbáld újra.';if(S.chterv&&S.ch){S.ch.hiba=h;S.mod='olvas'}else{S.aihiba=h;S.mod='indul'}S.chterv=false;rpc('ai_atveve',{p_id:f.id}).catch(()=>{})}}
function figyel(S){clearTimeout(figyelo);if(akt!==S||!S.fut0)return;
  figyelo=setTimeout(async()=>{let f;try{f=await rpc('ai_allapot',{p_meccs:S.meccs.id})}catch(e){if(e?.message==='nincs_jogosultsag'){lejart();return}figyel(S);return}
    if(akt!==S)return;
    if(f?.allapot==='fut'){figyel(S);return}
    if(f)futas(S,f);else{S.fut0=null;const o=await meccshez({id:S.meccs.b,nev:S.meccs.bn},S.meccs,S.A).catch(()=>null);if(akt===S&&o)rajzol(o);return}   // egy másik ablak már átvette
    rajzol(S);S.ch?.hiba&&S.mod==='olvas'?$('t-chat')?.scrollIntoView():scrollTo(0,0)},3000)}

// Claude terve a meccstervbe: a jelek helyére a nevek kerülnek. Amit az edző írt vagy átírt, megmarad; a változatlanul átvett szabályalapú javaslat nem,
// mert azt nem ő írta, és Claude pontjait ismételné
const atvett=(S,p)=>p.m&&!p.i&&!p.t&&(S.jszov??=new Set([...Javaslat.TAMADAS,...Javaslat.VEDEKEZES,...Javaslat.SAJAT,...parba(S.meccs).flatMap(t=>S.A?.csapatok[t]&&S.A.csapatok[masik(S.meccs,t)]?Javaslat.keszit(S.A,t,masik(S.meccs,t)).jat:[])].map(j=>j.c))).has(p.s);
function beir(S,f){const m=S.meccs,a=S.adat,T=f.terv,mind=parba(m).flatMap(t=>S.A?.csapatok[t]?.jatekosok||[]),J=k=>mind.find(j=>j.id===T.jatekos?.[k]),jel=k=>{const j=J(k);return j?`${j.n||'név nélkül'} (${j.s})`:'?'};
  const cs={M:nev(m,f.csapat),E:nev(m,masik(m,f.csapat))},ir=s=>Chat.nevvel(S,szoveg(s,2000).replace(/\{([ME]\w+)\}/g,(x,k)=>jel(k)));
  const teny=x=>{const s=ir(szoveg(x?.s,400)),k=szoveg(x?.ki,12),n=cs[k]||(J(k)?jel(k):/^D\d/.test(k)?'Az edző döntése':'Egymás ellen');return`${n}: ${s.replace(/\.$/,'')}.`};
  if(a.mi!==f.csapat){a.mi=f.csapat;a.parok=[];for(const k in a.r)a.r[k]=a.r[k].filter(p=>!p.m)}
  for(const k in RESZ){const en=a.r[k].filter(p=>!p.ai&&p.s.trim()&&!atvett(S,p));a.r[k]=[...lista(T.r?.[k]).slice(0,PONT-en.length).map(p=>({s:ir(p.s),i:ir(p.i),t:lista(p.t).map(teny),m:p.m,ai:1})),...en]}
  const par=j=>j&&{id:j.id,n:j.n||'',s:String(j.s??''),...(j.o.m&&!j.kapus?{v:[z(j.o.g),j.o.m]}:{})},en=a.parok.filter(p=>!p.ai&&(p.ok||p.mi||p.j.trim()));
  a.parok=[...en,...lista(T.parok).filter(p=>J(p.ok)&&!en.some(x=>x.ok?.id===J(p.ok).id)).map(p=>({ok:par(J(p.ok)),mi:p.mi&&J(p.mi)?(({v,...x})=>x)(par(J(p.mi))):null,j:ir(p.j),ai:1}))].slice(0,PAR);
  const rov=i=>{const j=mind.find(j=>j.id===+i);return j&&{id:j.id,n:j.n||'',s:String(j.s??'')}};
  if(T.be)a.be={ki:lista(T.be.ki).map(rov).filter(Boolean),poszt:Object.entries(T.be.poszt||{}).map(([i,p])=>rov(i)&&{...rov(i),p}).filter(Boolean),dont:lista(T.be.dont).map(ir)};else delete a.be;
  a.lenyeg=ir(T.lenyeg);a.ai=f.id;S.adat=norm(a,m);S.mod='olvas';S.aihiba='';S.chterv=false;delete S.be;
  if(S.ch)rpc('beszelgetes',{p_meccs:m.id}).then(r=>{Chat.tolt(S,r);if(akt===S&&S.mod==='olvas')rajzol(S)}).catch(()=>{});
  nyitott.set(m.id,S);ment(S).then(ok=>ok&&rpc('ai_atveve',{p_id:f.id})).catch(()=>{})}

const keves=S=>parba(S.meccs).filter(t=>z(S.A?.csapatok[t]?.m)<3);
// új tervnél az előző beállításai jönnek vissza; a posztok akkor is, ha a böngésző a kilépéskor elfelejtette őket
function beall(S){if(S.be)return;S.be={ki:new Set((S.adat.be?.ki||[]).map(j=>j.id))};for(const j of S.adat.be?.poszt||[])if(!Meccsek.posztok()[j.id])Meccsek.posztAd(j.id,j.p)}
// a kérés közös része a tervhez és a beszélgetéshez
function kerelem(S){beall(S);const m=S.meccs,sajat=new Set(S.A.csapatok[S.adat.mi].jatekosok.map(j=>j.id)),posztBe=j=>Meccsek.posztBe(j,S.A);
  return{b:m.b,m:m.id,mi:S.adat.mi,be:{ki:[...S.be.ki].filter(i=>sajat.has(i)),poszt:Object.fromEntries(parba(m).flatMap(t=>S.A.csapatok[t].jatekosok).filter(posztBe).map(j=>[j.id,posztBe(j)]))}}}
// a mostani terv szövege a beszélgetéshez, nevek helyett azonosítóval; a jegyzet nincs benne
function tervSzoveg(S){const a=norm(S.adat,S.meccs),r=s=>Chat.rejt(S,s.trim()),en=p=>p.ai?'':' (ezt az edző írta)',j=x=>x?`{#${x.id}}`:'nincs megadva';
  return[...(a.lenyeg.trim()?[`A meccs lényege: ${r(a.lenyeg)}`]:[]),...Object.entries(RESZ).flatMap(([k,n])=>a.r[k].length?[`## ${n}`,...a.r[k].map((p,i)=>`${i+1}. ${r(p.s)}${en(p)}${p.i&&p.ai?` Indoklás: ${r(p.i)}`:''}`)]:[]),
    ...(a.parok.length?['## Ki kit fog',...a.parok.map(p=>`- ellenfél: ${j(p.ok)}, fogja: ${j(p.mi)}${p.j.trim()?`. ${r(p.j)}`:''}${en(p)}`)]:[])].join('\n').slice(0,20000)}
// új terv a beszélgetésből: a hiányzók és a posztok abból jönnek, ahogy Claude utoljára összefoglalta
function ujratervez(S,u){beall(S);if(u){S.be.ki=new Set(u.n);for(const[i,p]of Object.entries(u.p)){const j=parba(S.meccs).flatMap(t=>S.A.csapatok[t].jatekosok).find(j=>j.id===+i);if(j&&Meccsek.allithato(j,S.A))Meccsek.posztAd(j.id,p)}}
  S.chterv=true;S.mod='indul';keszit(S);scrollTo(0,0)}

// kezdőképernyő: egy gomb, és ha kell, a posztok és a hiányzók pontosítása
function indito(S){const m=S.meccs,A=S.A,van=!ures(norm(S.adat,m)),kev=keves(S);beall(S);
  if(S.fut0){requestAnimationFrame(()=>figyel(S));return`<section class="indit" aria-busy="true"><h2>Készül a terv</h2><p>Claude most veti össze a két csapat és a játékosok számait. Ez nagyjából egy-két perc. Közben elmehetsz erről az oldalról: a kész tervet itt találod, amikor visszajössz.</p><div class="halad"><i></i></div></section>`}
  // a saját csapatnál a hiányzó is jelölhető; az ellenfél összeállítása előre nem ismert, ott a legerősebb felállás számít
  const ok=masik(m,S.adat.mi),fel=A?.csapatok[ok]?Meccsek.felallas(A.csapatok[ok]):[],lap=j=>Meccsek.lapSzo(j);
  const sor=(j,t)=>{const be=Meccsek.posztBe(j,A),sajat=t!==ok,ki=sajat&&S.be.ki.has(j.id),sz=Meccsek.szamSzo(j,A);return`<li${ki?' class="nincs"':''}><b>${esc(j.s)}</b><span>${esc(j.n||'név nélkül')}${sz?`<small>a számok szerint ${esc(sz)}</small>`:''}</span>${!Meccsek.allithato(j,A)?`<span class="halk">${esc(Meccsek.posztSzo(j,A))}</span>`:`<select aria-label="${esc('Poszt: '+(j.n||''))}" data-m="poszt" data-j="${+j.id}"><option value="">${esc(lap(j)?lap(j)+' (adatlap)':'nincs megadva')}</option>${Object.entries(Meccsek.POSZT).map(([k,n])=>`<option value="${k}"${be===k?' selected':''}>${n}</option>`).join('')}</select>`}${sajat?`<label class="chk"><input type="checkbox" data-m="nincs" data-j="${+j.id}"${ki?' checked':''}><span>Nem játszik</span></label>`:`<span class="hetes">${fel.includes(j)?'Kezdő':''}</span>`}</li>`};
  return`${csapatok(S)}<section class="indit"><h2>${van?'Új terv készítése':'Készítsd el a meccstervet'}</h2>
    <p>Claude, egy mesterséges intelligencia összeveti a két csapat és a játékosok idei számait, és konkrét tervet ír: min múlik a meccs, ki mit csináljon, ki kit fogjon. Utána szabadon átírhatod.</p>
    ${van?'<p>A Claude által írt és a javaslatokból átvett pontok helyére újak kerülnek. Amit te írtál vagy átírtál, és a jegyzeted, megmarad.</p>':''}
    ${S.aihiba?`<p class="rossz" role="alert">${esc(S.aihiba)}</p>`:''}
    ${kev.length?`<p class="figy">Ehhez mindkét csapatnak legalább 3 lejátszott meccse kell. ${kev.map(t=>`${esc(nev(m,t))}: ${z(A?.csapatok[t]?.m)} meccs`).join(', ')}.</p>`:''}
    ${fel.length&&!kev.length?`<p>Az ellenfél összeállítása előre nem ismert, ezért a terv a legerősebb felállásával számol: ${fel.map(j=>esc(`${j.s} ${j.n||'név nélkül'}`)).join(', ')}.</p>`:''}
    <div class="gombok"><button type="button" class="nagy" data-a="keszit"${kev.length||!A||mult(m)?' disabled':''}>Terv készítése</button>${van?'<button type="button" class="alt" data-a="olvas">Mégse</button>':'<button type="button" class="alt" data-a="szerk">Magam írom meg</button>'}</div>
    ${A&&!kev.length?`<details class="posztok"${S.pnyit?' open':''}><summary>Posztok és hiányzók pontosítása</summary><p class="be">${A.utanpotlas?'A posztok a szövetségi adatlapról valók, és utánpótlásban gyakran elavultak. Ha valaki máshol játszik, állítsd át.':'A posztok a szövetségi adatlapról valók, ezért rögzítettek. Csak azt adhatod meg, ami ott hiányzik.'} A megadott posztokat ez a böngésző megjegyzi. A saját csapatodnál jelöld be, ki nem játszik.</p><div class="ket">${[S.adat.mi,ok].map(t=>`<div><h3>${esc(nev(m,t))}</h3><ul class="posztl">${A.csapatok[t].jatekosok.filter(j=>!j.el&&(j.u5||t===ok&&fel.includes(j))).map(j=>sor(j,t)).join('')}</ul></div>`).join('')}</div></details>`:''}
    <p class="note">Claude-nak a két csapat és a játékosok számait küldjük el, sapkaszámmal, nevek nélkül. A jegyzeteidet nem kapja meg.</p></section>`}
async function keszit(S){S.aihiba='';S.pnyit=$('m-meccs').querySelector('.posztok')?.open;const k=kerelem(S);if(S.chterv){k.be.chat=true;k.terv=tervSzoveg(S);S.ch.hiba=''}
  S.fut0=new Date();rajzol(S);
  try{await claude(k)}
  catch(e){if(e?.message==='nincs_jogosultsag'){lejart();return}
    if(e?.message!=='mar_keszul'){S.fut0=null;if(S.chterv){S.chterv=false;S.mod='olvas';S.ch.hiba=why(e)}else S.aihiba=why(e)}}
  if(akt===S){rajzol(S);if(S.ch?.hiba&&S.mod==='olvas')$('t-chat')?.scrollIntoView()}}

// megosztás és törlés
const alja=S=>`<section><h2>Megosztás</h2><p class="be">A tervet te látod, az oldal fejlesztője, és akivel itt megosztod. Olyan edzővel oszthatod meg, aki már regisztrált, és megkapta a hozzáférést. A teljes tervet látja, a későbbi módosításokkal és az értékeléssel együtt, de nem írhat bele.</p>
    ${S.megosztva.length?`<ul class="tosz">${S.megosztva.map(x=>`<li><div><b>${esc(x.nev)}</b>${x.klub?`<small>${esc(x.klub)}</small>`:''}</div><button type="button" class="alt kis" data-a="vissza" data-u="${esc(x.id)}" aria-label="${esc('Megosztás visszavonása: '+x.nev)}">Visszavonás</button></li>`).join('')}</ul>`:''}
    <form id="t-oszt"><label for="t-mail">Az edző e-mail-címe</label><div class="egysor"><input id="t-mail" type="email" required maxlength="200" autocomplete="off"><button>Megosztás</button></div></form><p id="t-uz" role="status"></p></section>
    ${S.id?'<section><button type="button" class="bad" data-a="torol">Terv törlése</button></section>':''}`;

// ---------------------------------------------------------------- meccs után
const seged=(S,t)=>k=>z((S.sz.cs[k[0]==='o'?t:masik(S.meccs,t)]||{})[k.slice(2)]);
const ertek=(S,t,[szl,nev])=>{const f=seged(S,t),x=f(szl),n=nev.length?nev.reduce((s,k)=>s+f(k),0):null;return{x,n,e:n===null?x:n?x/n:null}};
const jatSor=(S,id)=>{const j=S.sz.j[id];if(!j)return null;const b=z(j.v)+z(j.b);
  return[`${z(j.g)} gól ${z(j.l)} lövésből`,`${z(j.k)} kiállítás`,`${z(j.ki)} kiharcolt kiállítás és büntető`,...(b?[`${z(j.v)} védés ${b} kaput eltaláló lövésből`]:[])].join(', ')};
function meres(S,x){const m=S.meccs;
  if(x.j){const s=jatSor(S,x.j);return`<p>${s?`A meccsen: <b>${esc(s)}</b>`:'Ezen a meccsen nem játszott.'}</p><small>A terv készítésekor: meccsenként ${nf(x.v[0]/x.v[1])} ${JF[x.f]}.</small>`}
  const d=S.A?.jeldef?.[x.k];if(!d)return'';
  const r=ertek(S,x.t,d),v=x.v[0]/x.v[1],p=arany(x.k),max=p?1:Math.max(1,r.e,v,x.c)*1.06,X=q=>(3+Math.min(1,q/max)*94).toFixed(2)+'%',F=q=>q==null?'–':p?pc(q):nf(q),k=x.t===m.h?0:1;
  return`<div class="mer"><span>${esc(nev(m,x.t))}: ${esc(Javaslat.NEV(x.k))}</span><svg height="26" role="img" aria-label="${esc(`A meccsen ${p?F(r.e):r.x}, idényátlag ${F(v)}, bajnoki átlag ${F(x.c)}`)}"><line class="ten" x1="3%" x2="97%" y1="13" y2="13"/>${r.e==null?'':`<line class="ossz" x1="${X(v)}" x2="${X(r.e)}" y1="13" y2="13"/>`}<line class="atl" x1="${X(x.c)}" x2="${X(x.c)}" y1="3" y2="23"/><circle class="g${k}" cx="${X(v)}" cy="13" r="7"/>${r.e==null?'':`<circle class="p${k}" cx="${X(r.e)}" cy="13" r="5.5"/>`}</svg>
    <span class="mersz"><b>${p?F(r.e):r.x}</b>${p?` (${r.x}/${r.n})`:''} a meccsen<small>előtte ${F(v)}, bajnoki átlag ${F(x.c)}</small></span></div>`}

function utana(S){const m=S.meccs,a=S.adat,A=S.A,sz=S.sz,ok=masik(m,a.mi);
  const itelet=(e,d)=>S.sajat?`<div class="seg it" role="group" aria-label="Hogy sikerült?">${Object.entries(ITELET).map(([k,n])=>`<button type="button" data-a="itel" data-e="${k}" ${d} aria-pressed="${e===k}">${n}</button>`).join('')}</div>`:e?`<p class="itx">${ITELET[e]}</p>`:'';
  const reszek=Object.entries(RESZ).filter(([k])=>a.r[k].length).map(([k,n])=>`<h3 class="mcs">${n}</h3><ol class="tp ert">${a.r[k].map((p,i)=>`<li><b>${i+1}</b><div><p class="cel">${esc(p.s)}</p>${p.i?`<p>${esc(p.i)}</p>`:''}${p.m?meres(S,p.m):''}${itelet(p.e,`data-r="${k}" data-i="${i}"`)}</div></li>`).join('')}</ol>`).join('');
  const par=a.parok.length?`<h3 class="mcs">Ki kit fog</h3><ul class="tp ert">${a.parok.map((p,i)=>`<li><div><p class="cel">${p.ok?esc(jn(p.ok)):'–'}${p.mi?`, fogta: ${esc(jn(p.mi))}`:''}</p>${p.j?`<p>${esc(p.j)}</p>`:''}${p.ok?`<p>${jatSor(S,p.ok.id)?`A meccsen: <b>${esc(jatSor(S,p.ok.id))}</b>`:'Ezen a meccsen nem játszott.'}</p>${p.ok.v?`<small>A terv készítésekor: meccsenként ${nf(p.ok.v[0]/p.ok.v[1])} gól.</small>`:''}`:''}${itelet(p.e,`data-r="parok" data-i="${i}"`)}</div></li>`).join('')}</ul>`:'';
  const van=Object.values(a.r).flat().some(p=>p.m?.k)&&A?.jeldef;
  const cella=(q,t)=>{const r=ertek(S,t,q.k),i=q.t[t];return`<td><b>${q.pc?(r.e==null?'–':pc(r.e)):r.x}</b>${q.pc?` ${r.x}/${r.n}`:''}<small>idény: ${i?nf(i[0],q.pc?0:1)+(q.pc?'%':''):'–'}</small></td>`};let cs='';
  return`<p class="tkit">A terv ennek a csapatnak készült: <b>${esc(nev(m,a.mi))}</b></p>
    <section><h2>Terv és valóság</h2>${reszek||par?`${van?`<p class="be">Teli pont: a meccsen. Karika: a csapat átlaga a terv készítésekor. Függőleges vonal: a bajnoki átlag. Egy meccsen a véletlen is okozhat nagy eltérést, ezért a számok mellett a saját megfigyelésed dönt.</p>`:''}${reszek}${par}`:'<p>A tervben nem volt pont vagy párosítás.</p>'}</section>
    ${a.jegyzet.trim()?`<section><h2>Jegyzet a meccs előtt</h2><p class="sorok">${esc(a.jegyzet)}</p></section>`:''}
    ${ertekeles(S)}
    ${A?.mutatok?.[0]?.k?`<section><h2>A meccs számokban</h2><div class="gorg"><table class="msz"><thead><tr><th></th><th><i class="p0"></i>${esc(m.hn)}</th><th><i class="p1"></i>${esc(m.vn)}</th></tr></thead><tbody>${A.mutatok.map(q=>{const uj=q.cs!==cs;cs=q.cs;return`${uj?`<tr class="cst"><th colspan="3">${esc(q.cs)}</th></tr>`:''}<tr><td>${esc(q.n)}</td>${cella(q,m.h)}${cella(q,m.v)}</tr>`}).join('')}</tbody></table></div>
    <p class="note">Az ötösdobás-párbaj nélkül. Az „idény” a csapat mostani átlaga, ebben már ez a meccs is benne van. <a href="../${+m.b}/#meccs-${+m.id}">A meccs részletes statisztikája</a></p></section>`:''}`}

// ---------------------------------------------------------------- műveletek
function ir(S,e){const d=e.dataset,a=S.adat;
  if(d.m==='chat'){Chat.ir(S,e);return}
  if(d.m==='poszt'){Meccsek.posztAd(+d.j,e.value);const j=parba(S.meccs).flatMap(t=>S.A.csapatok[t].jatekosok).find(j=>j.id===+d.j),sm=e.closest('li').querySelector('small');if(sm&&j)sm.hidden=!Meccsek.szamSzo(j,S.A);return}
  if(d.m==='nincs'){e.checked?S.be.ki.add(+d.j):S.be.ki.delete(+d.j);e.closest('li').classList.toggle('nincs',e.checked);return}
  if(d.m==='p'){a.r[d.r][d.i].s=e.value;delete a.r[d.r][d.i].ai;no(e)}
  else if(['jegyzet','ertekeles','lenyeg'].includes(d.m)){a[d.m]=e.value;no(e)}
  else if(d.m==='j'){a.parok[d.i].j=e.value;delete a.parok[d.i].ai}
  else if(d.m==='par'){delete a.parok[d.i].ai;const t=d.o==='ok'?masik(S.meccs,a.mi):a.mi,j=S.A?.csapatok[t]?.jatekosok.find(j=>j.id===+e.value);
    if(j||!e.value)a.parok[d.i][d.o]=j?{id:j.id,n:j.n||'',s:String(j.s??''),...(d.o==='ok'&&j.o.m&&!j.kapus?{v:[z(j.o.g),j.o.m]}:{})}:null}
  modosult(S)}
const MUV={...Chat.MUV,chugr(){$('t-chat').scrollIntoView();$('t-chir').focus({preventScroll:true})},
  keszit(S){S.chterv=false;keszit(S)},szerk(S){S.mod='szerk';rajzol(S)},olvas(S){S.mod='olvas';S.aihiba='';rajzol(S)},ujterv(S){S.mod='indul';rajzol(S);scrollTo(0,0)},
  uj(S,d){S.adat.r[d.r].push({s:''});ujra(S,`[data-m=p][data-r=${d.r}][data-i="${S.adat.r[d.r].length-1}"]`)},
  ki(S,d){const l=S.adat.r[d.r];if(l[d.i].s.trim()&&!l[d.i].m&&!confirm('Törlöd ezt a pontot?'))return;l.splice(d.i,1);ujra(S,`[data-a=uj][data-r=${d.r}]`)},
  fel(S,d){const l=S.adat.r[d.r],i=+d.i;[l[i-1],l[i]]=[l[i],l[i-1]];ujra(S,i>1?`[data-a=fel][data-r=${d.r}][data-i="${i-1}"]`:`[data-m=p][data-r=${d.r}][data-i="0"]`)},
  atvesz(S,d){const j=S.jav[d.i],l=S.adat.r[j.r];l.push({s:j.c,m:j.m});ujra(S,`[data-m=p][data-r=${j.r}][data-i="${l.length-1}"]`)},
  paruj(S){S.adat.parok.push({ok:null,mi:null,j:''});ujra(S,`#t-ok${S.adat.parok.length-1}`)},
  parki(S,d){const p=S.adat.parok[d.i];if((p.ok||p.mi||p.j.trim())&&!confirm('Törlöd ezt a párosítást?'))return;S.adat.parok.splice(d.i,1);ujra(S,'[data-a=paruj]')},
  csapat(S,d){const a=S.adat,t=+d.t,ID=parba(S.meccs);if(t===a.mi)return;
    if((a.parok.length||a.lenyeg||Object.values(a.r).flat().some(p=>p.m||p.ai))&&!confirm('A Claude által írt pontok, az átvett javaslatok és a párosítások a másik csapathoz készültek, ezért törlődnek. A saját pontjaid és a jegyzet megmaradnak. Átváltasz?'))return;
    a.mi=t;a.parok=[];a.lenyeg='';delete a.ai;delete S.nevek;if(S.ch)S.ch.uz=[];for(const k in a.r)a.r[k]=a.r[k].filter(p=>!p.m&&!p.ai);Meccsek.valaszt(ID,ID.indexOf(t));ujra(S,'.kit [aria-pressed=true]')},
  itel(S,d){const p=d.r==='parok'?S.adat.parok[d.i]:S.adat.r[d.r][d.i];p.e===d.e?delete p.e:p.e=d.e;ujra(S,`[data-a=itel][data-r=${d.r}][data-i="${d.i}"][data-e=${d.e}]`)},
  nyomt(){nyomtat();print()},
  async enyem(S){S.valtozat=S.utkozik.valtozat;S.id=S.utkozik.id||null;S.utkozik=null;rajzol(S);await ment(S)},
  ovek(S){const o=S.utkozik;nyitott.delete(S.meccs.id);S.torolt=true;if(o.id)rajzol(allit({...o,meccs:S.meccs},S.A,S.sz));else location.hash='tervek'},
  vissza(S,d){itt(async()=>{await rpc('terv_megosztas_vissza',{p_id:S.id,p_user:d.u});S.megosztva=S.megosztva.filter(x=>x.id!==d.u);if(akt===S){rajzol(S);uz('A megosztást visszavontad.')}})},
  levesz(S){if(confirm('Leveszed ezt a tervet a listádról? Újra csak akkor látod, ha a készítője megint megosztja veled.'))busy($('m-meccs'),async()=>{await rpc('terv_megosztas_vissza',{p_id:S.id,p_user:null});location.hash='tervek'})},
  torol(S){if(confirm(`Törlöd ezt a tervet? Nem lehet visszavonni.${S.megosztva.length?' Azoknál is eltűnik, akikkel megosztottad.':''}`))busy($('m-meccs'),async()=>{clearTimeout(S.ido);await S.fut;clearTimeout(S.ido);
    await rpc('terv_torles',{p_id:S.id});S.torolt=true;nyitott.delete(S.meccs.id);S.mentett=szerk(norm(S.adat,S.meccs));location.hash='tervek'})}};
// a megosztás üzenetei a doboz alatt jelennek meg, mert az oldal teteje ilyenkor nem látszik
const uz=(t,h)=>{const e=$('t-uz');if(e){e.textContent=t;e.className=h?'rossz':''}};
const itt=job=>{uz('');return busy($('m-meccs'),async()=>{try{await job()}catch(e){if(e?.message==='nincs_jogosultsag')throw e;uz(why(e),true)}})};
function megoszt(S){const cim=$('t-mail').value;itt(async()=>{
  if(ures(norm(S.adat,S.meccs))){uz('A terv még üres. Előbb írj bele valamit.',true);return}
  if(!await ment(S)){uz('A terv módosításai még nincsenek elmentve, ezért most nem osztható meg.',true);return}
  await rpc('terv_megosztas',{p_id:S.id,p_email:cim});S.megosztva=(await rpc('terv',{p_id:S.id,p_meccs:null}))?.megosztva||S.megosztva;
  if(akt===S){rajzol(S);$('t-mail').focus();uz('A tervet megosztottad. A másik edző a Tervek fülön találja.')}})}

// ---------------------------------------------------------------- nyomtatás
function nyomtat(){const S=akt,m=S?.meccs;if(!S)return;
  $('nyomtat').innerHTML=`<header><h1>${esc(m.hn)} – ${esc(m.vn)}</h1><p>${esc([m.ido?napHosszu(m.ido)+(m.nincs_ido?'':' '+m.ido.slice(11)):'',m.hely,rovidBaj(m.bn)].filter(Boolean).join(', '))}</p></header>${olvas(S)}`}
addEventListener('beforeprint',nyomtat);

// ---------------------------------------------------------------- a tervek listája
async function listaz(){const h=location.hash,l=await rpc('tervek');if(location.hash!==h)return;
  const ma=today(),sor=t=>{const m=t.meccs;return`<li><a href="#terv-${esc(t.id)}"><span class="ora">${esc(napRovid(m.ido))||'–'}</span><b>${esc(m.hn)} <i>–</i> ${esc(m.vn)}</b><span class="hol">${esc(rovidBaj(m.bn))}<br>${t.sajat?(nyitott.has(m.id)?'Nincs elmentve':t.megosztva?`Megosztva ${+t.megosztva} edzővel`:'Nincs megosztva'):`Készítette: ${esc(t.tulaj)}${t.klub?`, ${esc(t.klub)}`:''}`}</span></a></li>`};
  const kov=t=>!t.meccs.ido||t.meccs.ido.slice(0,10)>=ma,blokk=(c,x)=>x.length?`<section class="nap"><h3>${c}</h3><ul>${x.map(sor).join('')}</ul></section>`:'';
  const s=l.filter(t=>t.sajat),k=s.filter(kov).reverse();
  $('t-lista').innerHTML=blokk('Következő meccsek',k)+blokk('Korábbi meccsek',s.filter(t=>!kov(t)))+blokk('Velem megosztva',l.filter(t=>!t.sajat&&t.velem))+blokk('A többi edző tervei',l.filter(t=>!t.sajat&&!t.velem))||
    '<p>Még nincs terved. Válassz egy meccset a <a href="#meccsek">Meccsek</a> közül, és ott készítsd el a tervét.</p>'}

return{init(o){({rpc,say,why,busy,lejart,claude}=o);Chat.init({rpc,why,claude,lejart,aktiv:()=>akt,ujratervez,keres:S=>({...kerelem(S),terv:tervSzoveg(S)})})},meccshez,rajzol,nyit,keres,elhagy,mindMent,lista:listaz,
  ures(){for(const S of nyitott.values()){S.torolt=true;clearTimeout(S.ido)}nyitott.clear();elhagy();$('t-lista').textContent='';$('m-meccs').textContent=''}};
})();
