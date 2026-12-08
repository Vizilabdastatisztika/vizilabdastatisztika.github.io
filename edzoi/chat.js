// Beszélgetés Claude-dal a meccstervről: kérdés-felelet, a döntések listája, és a végén új terv belőlük.
// A játékosok neve nem megy el: küldés előtt azonosító kerül a helyére ({#37828|Rocskát|t}), a válaszban itt lesz belőle újra név.
globalThis.Chat=(()=>{
const $=id=>document.getElementById(id),{esc}=Meccsek,HOSSZ=1000;
let rpc,why,claude,lejart,aktiv,ujratervez,keres,figyelo=0;   // keres(S): a kérés közös része (meccs, beállítások, a mostani terv)
const HIBA={ido:'Túl sokáig tartott, ezért leállt. Küldd el újra.',csonka:'Most nem született használható válasz. Küldd el újra.',elutasitva:'Claude erre nem válaszolt. Fogalmazd meg másképp.',
  kulcs:'A Claude-kapcsolat beállítása hibás. Szólj az oldal fejlesztőjének.',egyenleg:'Elfogyott a Claude-egyenleg. Szólj az oldal fejlesztőjének.',claude:'Claude most nem érhető el. Próbáld újra néhány perc múlva.'};

// ---------------------------------------------------------------- nevek
const TOK=/\{#(t?\d+(?:\/t?\d+)*)(?:\|([^|}]*)\|([^|}]*))?\}/g;
const sima=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
// ékezet nélkül is felismeri, és a tővéghangzó (Rocska – Rocskát) meg a hasonulás (Halász – Halásszal) sem zavarja
const BETU={a:'[aá]',e:'[eé]',i:'[ií]',o:'[oóöő]',u:'[uúüű]'},to=w=>[...w].map(c=>BETU[sima(c)]||(c==='-'?'\\s*-\\s*':c===' '?'\\s+':c==='.'?'\\.?\\s*':/\p{L}/u.test(c)?c:'.')).join('').replace(/(ly|gy|ny|ty|sz|cs|zs)$/i,x=>`${x[0]}?${x}`);
const RAG='(?:-?(?:[aáeéoö]?t|n[ae]k|r[ae]|r[óőoö]l|t[óőoö]l|h[oeö]z|b[ae]n?|b[óőoö]l|n[áéae]l|\\p{L}?[ae]l|[aeoö]?n|[ée]rt|ig|k[ée]nt|[ée]k?|[ée]kat|[ée]kkal))?';
// melléknévként is gyakori családnevek: magukban csak nagybetűvel, mondat közben számítanak névnek
const KOZNEV=new Set('nagy kis feher fekete voros zold nemet eros hosszu gyors szep jo hal den pap vak bator magas balos jobb bal elso'.split(' '));
function nevek(S){if(S.nevek)return S.nevek;const m=S.meccs,al=new Map(),ad=(f,id,e)=>{f=f.replace(/\s*-\s*/g,'-').replace(/\s+/g,' ').trim();if(f.length<3)return;const k=sima(f);if(!al.has(k))al.set(k,{f,ids:new Map()});al.get(k).ids.set(id,e)};
  for(const t of[S.adat.mi,S.adat.mi===m.h?m.v:m.h]){const cs=t===m.h?m.hn:m.vn;ad(cs,'t'+t,0);ad(cs.split(/\s+/).at(-1),'t'+t,0);
    for(const j of S.A?.csapatok[t]?.jatekosok||[]){if(!j.n)continue;
      // „Sebők - Papp Imre”: a kötőjeles családnév egy tag; keresztnévvel csak akkor azonosít, ha a saját csapatban van ilyen, vagy sehol máshol
      const r=j.n.replace(/\s*-\s*/g,'-').split(/\s+/),cs=r.length>2&&r[0].length<3?r.splice(0,2).join(' '):r.shift(),s=t===S.adat.mi?1:0;
      ad(j.n,j.id,2);ad(cs+(r.length?' '+r[0]:''),j.id,2);ad(cs,j.id,2);if(cs.includes('-'))ad(cs.split('-')[0],j.id,2);if(r[0])ad(r[0],j.id,s)}}
  const l=[...al.values()].sort((a,b)=>b.f.length-a.f.length);
  for(const x of l){const e=Math.max(...x.ids.values());x.ids=[...x.ids].filter(y=>y[1]===e).map(y=>y[0]);x.re=new RegExp(`(?<![\\p{L}\\d{#|])(${to(x.f)})(${RAG})(?!\\p{L})( \\(\\d+\\))?`,'giu')}
  return S.nevek=l}
function rejt(S,s){s=s.replace(/[{}|]/g,' ');const ki=[],tesz=(id,d,r)=>`{${ki.push(`{#${id}|${d}|${r}}`)-1}}`;
  for(const x of nevek(S))s=s.replace(x.re,(egesz,to,rag,sz,hol,mind)=>{
    if(sima(egesz)==='kisse'||KOZNEV.has(sima(x.f))&&(!/^\p{Lu}/u.test(to)||/(^|[.!?:]\s*)$/.test(mind.slice(0,hol))))return egesz;
    return tesz(x.ids.join('/'),egesz,rag.replace(/^-/,''))});
  return s.replace(/\{(\d+)\}/g,(_,i)=>ki[i])}
const jatekos=(S,id)=>[S.meccs.h,S.meccs.v].flatMap(t=>S.A?.csapatok[t]?.jatekosok||[]).find(j=>j.id===+id);
const nev=(S,ids)=>ids.split('/').map(i=>{if(i[0]==='t')return+i.slice(1)===S.meccs.h?S.meccs.hn:S.meccs.vn;const j=jatekos(S,i);return j?`${j.n||'név nélkül'} (${j.s})`:'?'}).join(' vagy ');
const nevvel=(S,s)=>String(s??'').replace(TOK,(_,i,d)=>d??nev(S,i));
// a gyors válasz küldéskor úgy néz ki, ahogy a gombon állt
const kesz=(S,s)=>s.replace(TOK,(x,i,d)=>d===undefined?`{#${i}|${nev(S,i)}|}`:x);

// ---------------------------------------------------------------- állapot
const szam=v=>typeof v==='number'&&Number.isFinite(v),lista=v=>Array.isArray(v)?v:[],szovegek=(v,n)=>lista(v).filter(x=>typeof x==='string').slice(0,n);
const uzenet=x=>({k:['e','c','t'].includes(x?.k)?x.k:'t',s:typeof x?.s==='string'?x.s:'',t:lista(x?.t).filter(y=>typeof y?.s==='string'),v:szovegek(x?.v,4),d:szovegek(x?.d,12),n:lista(x?.n).filter(szam),p:Object.fromEntries(Object.entries(x?.p||{}).filter(([i,p])=>/^\d+$/.test(i)&&Object.hasOwn(Meccsek.POSZT,String(p)))),i:x?.i});
function tolt(S,r){const C=S.ch??={uz:[],sz:'',hiba:'',fut:null};if(!r)return;
  C.uz=r.csapat===S.adat.mi?lista(r.uzenetek).map(uzenet):[];C.fut=r.fut?{sz:r.fut.sz||''}:null;
  if(r.hiba){C.hiba=HIBA[r.hiba]||'Most nem jött válasz. Küldd el újra.';if(!C.sz)C.sz=nevvel(S,r.sz)}else if(!C.fut)C.hiba=''}
const utolso=C=>C.uz.filter(x=>x.k==='c').at(-1);

// ---------------------------------------------------------------- rajzolás
const tenyek=(S,l)=>l.length?`<details class="szamok"><summary>Számok</summary><ul class="teny">${l.map(x=>`<li>${esc(x.ki==='M'||x.ki==='E'?(x.ki==='M')===(S.adat.mi===S.meccs.h)?S.meccs.hn:S.meccs.vn:/^#\d+$/.test(x.ki)?nev(S,x.ki.slice(1)):'Egymás ellen')}: ${esc(x.s)}.</li>`).join('')}</ul></details>`:'';
const ora=i=>{const d=new Date(i);return isNaN(d)?'':`, ${d.toLocaleString('hu-HU',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}`};
function belso(S){const C=S.ch,u=utolso(C),veg=C.uz.at(-1),van=C.uz.length||C.fut,beszelt=C.uz.some(x=>x.k==='e');
  const li=x=>x.k==='t'?`<li class="uj">Új terv készült a beszélgetésből${esc(ora(x.i))}</li>`:`<li class="${x.k==='e'?'en':'ai'}"><span class="rejt">${x.k==='e'?'Te':'Claude'}: </span><p>${esc(nevvel(S,x.s))}</p>${x.k==='c'?tenyek(S,x.t):''}</li>`;
  const posztok=u?Object.entries(u.p).filter(([i])=>{const j=jatekos(S,i);return j&&Meccsek.allithato(j,S.A)}):[],dont=u?[...u.d.map(x=>nevvel(S,x)),...(u.n.length?[`Nem játszik: ${u.n.map(i=>nev(S,String(i))).join(', ')}.`]:[]),...posztok.map(([i,p])=>`${nev(S,i)}: ${Meccsek.POSZT[p]}.`)]:[];
  return`${van?`<ol class="uzl">${C.uz.map(li).join('')}${C.fut?`${C.fut.sz?li({k:'e',s:C.fut.sz}):''}<li class="ai var"><p>Claude gondolkodik<i></i><i></i><i></i></p></li>`:''}</ol>`:''}
    ${!C.fut&&veg?.k==='c'&&veg.v.length?`<div class="gyors" role="group" aria-label="Gyors válaszok">${veg.v.map((x,i)=>`<button type="button" class="alt kis" data-a="chgyors" data-i="${i}">${esc(nevvel(S,x))}</button>`).join('')}</div>`:''}
    ${C.hiba?`<p class="rossz" role="alert">${esc(C.hiba)}</p>`:''}
    <div class="chir"><label for="t-chir" class="${van?'rejt':''}">${van?'Üzenet':'Kérdezz a tervről, vagy írd le, mit csinálnál másképp'}</label><textarea id="t-chir" rows="2" maxlength="${HOSSZ}" data-m="chat"${van?' placeholder="Válaszolj vagy kérdezz"':''}>${esc(C.sz)}</textarea>
    <div class="gombok"><button type="button" data-a="chkuld"${C.fut?' disabled':''}>Küldés</button>${van?'':'<button type="button" class="alt" data-a="chkezd">Claude kérdezzen</button>'}</div></div>
    ${dont.length?`<div class="dont"><h3>${veg.k==='t'?'Erre épül a mostani terv':'Ez kerül az új tervbe'}</h3><ul>${dont.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>${veg.k==='t'?'':'<p class="be">Ha valami nem így van, írd meg a beszélgetésben.</p>'}</div>`:''}
    ${van?`<div class="gombok chveg">${beszelt&&veg?.k!=='t'?`<button type="button" class="nagy" data-a="chterv"${C.fut?' disabled':''}>Újratervezés</button>`:''}<button type="button" class="alt" data-a="chtorol"${C.fut?' disabled':''}>Beszélgetés törlése</button></div>`:''}`}
const resz=S=>`<section class="chat" id="t-chat"><h2>Beszélgetés</h2><p class="rejt" role="status" id="t-chall"></p><div id="t-chb">${belso(S)}</div>
    <p class="note">Claude megkapja, amit ide írsz, a tervet és a két csapat számait. A játékosok nevét küldés előtt sapkaszámra cseréljük; becenevet ne írj, mert azt nem ismerjük fel. Sérülést és más egészségi adatot se írj: elég annyi, hogy valaki nem játszik. A beszélgetést más edző nem látja, akkor sem, ha a tervet megosztod vele. A döntéseid az új tervben látszanak.</p></section>`;
const no=()=>{const e=$('t-chir');if(e?.offsetParent){e.style.height='auto';e.style.height=e.scrollHeight+2+'px'}};
function frissit(S,szol){const b=$('t-chb');if(aktiv()!==S||!b)return;const f=b.contains(document.activeElement);b.innerHTML=belso(S);no();
  if(f&&matchMedia('(hover:hover)').matches){const e=$('t-chir');e.focus({preventScroll:true});e.setSelectionRange(e.value.length,e.value.length)}
  if(szol){$('t-chall').textContent=szol;b.querySelector('.uzl>li:last-child')?.scrollIntoView({block:'nearest'})}}

// ---------------------------------------------------------------- küldés
function figyel(S){clearTimeout(figyelo);if(aktiv()!==S||!S.ch?.fut)return;
  figyelo=setTimeout(async()=>{let r;try{r=await rpc('beszelgetes',{p_meccs:S.meccs.id})}catch(e){if(e?.message==='nincs_jogosultsag'){lejart();return}figyel(S);return}
    if(r?.fut){figyel(S);return}
    tolt(S,r);frissit(S,S.ch.hiba?' ':'Claude válaszolt.')},1500)}
async function kuld(S,s,eredeti=''){const C=S.ch;if(C.fut)return;C.fut={sz:s};C.hiba='';C.sz='';frissit(S,'Claude gondolkodik.');
  try{await claude({mod:'chat',...keres(S),sz:s})}
  catch(e){if(e?.message==='nincs_jogosultsag'){lejart();return}
    C.fut=null;C.hiba=why(e);C.sz=eredeti;frissit(S);return}
  figyel(S)}
const MUV={
  chkuld(S){const e=S.ch.sz.trim();if(e)kuld(S,rejt(S,e),e);else $('t-chir').focus()},
  chkezd(S){kuld(S,'')},
  chgyors(S,d){const x=S.ch.uz.at(-1)?.v[d.i];if(x)kuld(S,kesz(S,x),nevvel(S,x))},
  chterv(S){const u=utolso(S.ch);ujratervez(S,u)},
  async chtorol(S){if(!confirm('Törlöd a beszélgetést? A terv megmarad.'))return;try{await rpc('chat_torles',{p_meccs:S.meccs.id});S.ch={uz:[],sz:'',hiba:'',fut:null}}catch(e){S.ch.hiba=why(e)}frissit(S)}};
function ir(S,e){S.ch.sz=e.value;no()}
function bill(S,e){if(e.target.id==='t-chir'&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&matchMedia('(hover:hover)').matches){e.preventDefault();if(!S.ch.fut)MUV.chkuld(S)}}

return{init(o){({rpc,why,claude,lejart,aktiv,ujratervez,keres}=o)},resz,tolt,figyel,MUV,ir,bill,rejt,nevvel,elhagy(){clearTimeout(figyelo)}};
})();
