// A következő meccsek listája és egy meccs felkészülési oldala. Az adatot a felkeszules.py állítja elő, az adatbázis csak jóváhagyott
// felhasználónak adja ki. A szigorú CSP miatt nincs style="" attribútum: az ábrák SVG-k, százalékos helyekkel.
globalThis.Meccsek=(()=>{
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const nf=(v,d=1)=>v==null?'–':(Math.abs(v)<.5/10**d?0:v).toLocaleString('hu-HU',{minimumFractionDigits:d,maximumFractionDigits:d}).replace('-','−');
const z=v=>v||0,KEY='vl-edzoi-szuro';
// 'ÉÉÉÉ-HH-NN' és 'ÉÉÉÉ-HH-NNTóó:pp' helyi idő: UTC-ként értelmezve a böngésző időzónája nem tolja el
const fmt=o=>new Intl.DateTimeFormat('hu-HU',{timeZone:'UTC',...o}),LONG=fmt({month:'long',day:'numeric',weekday:'long'}),LONGY=fmt({year:'numeric',month:'long',day:'numeric',weekday:'long'}),SHORT=fmt({month:'short',day:'numeric'});
const dt=s=>new Date(s.slice(0,10)+'T00:00Z'),today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Budapest'}).format(new Date());
const napHosszu=s=>(s.slice(0,4)===today().slice(0,4)?LONG:LONGY).format(dt(s)),napRovid=s=>s?SHORT.format(dt(s)):'';
const RES={gy:['Gy','győzelem'],ogy:['ÖGy','győzelem ötösdobással'],d:['D','döntetlen'],ov:['ÖV','vereség ötösdobással'],ve:['V','vereség']};

let rpc,lista=null,lekert=0,cache=new Map(),szuro={b:'',q:'',sajat:[]},par={};
try{szuro={...szuro,...JSON.parse(localStorage.getItem(KEY)||'{}')}}catch(e){}
const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const rovidBaj=n=>n.replace(/^(Telekom|E\.ON|MOL) /,'').replace(/^Országos /,'').replace(/ Bajnokság$/,'');

// a sokáig nyitva hagyott lap félóránként újra lekéri a kiírást, és ha közben frissült, a bajnokságok számait is
async function tolt(){if(!lista||Date.now()-lekert>18e5){const l=await rpc('edzoi_meccsek');if(lista?.[0]?.frissitve!==l[0]?.frissitve)cache.clear();lista=l;lekert=Date.now()}return lista}

// ---------------------------------------------------------------- lista
function rajzolLista(){
  const ma=today(),q=norm(szuro.q.trim()),ul=$('m-lista');
  if(szuro.b&&!lista.some(b=>String(b.id)===szuro.b))szuro.b='';
  $('m-baj').innerHTML=`<option value="">Minden bajnokság</option>`+lista.map(b=>`<option value="${b.id}">${esc(rovidBaj(b.nev))} (${b.meccsek.filter(m=>!m.ido||m.ido.slice(0,10)>=ma).length})</option>`).join('');
  $('m-baj').value=szuro.b;
  const R=lista.filter(b=>!szuro.b||String(b.id)===szuro.b).flatMap(b=>b.meccsek.map(m=>({...m,b}))).filter(m=>(!m.ido||m.ido.slice(0,10)>=ma)&&(!q||norm(m.hn+' '+m.vn).includes(q)))
    .sort((x,y)=>(x.ido.slice(0,10)||'9').localeCompare(y.ido.slice(0,10)||'9')||x.nincs_ido-y.nincs_ido||x.ido.localeCompare(y.ido)||x.id-y.id);
  const napok=new Map();for(const m of R){const k=m.ido.slice(0,10);napok.has(k)?napok.get(k).push(m):napok.set(k,[m])}
  ul.innerHTML=R.length?[...napok].map(([nap,ms])=>`<section class="nap"><h3>${nap?esc(napHosszu(nap)):'Nincs kitűzött nap'}</h3><ul>${ms.map(m=>
    `<li><a href="#meccs-${m.b.id}-${m.id}"><span class="ora">${m.halasztva?'halasztva':m.nincs_ido?'–':esc(m.ido.slice(11))}</span><b>${esc(m.hn)} <i>–</i> ${esc(m.vn)}</b><span class="hol">${esc(rovidBaj(m.b.nev))}${m.hely?`<br>${esc(m.hely)}`:''}</span></a></li>`).join('')}</ul>${
    ms.some(m=>m.nincs_ido)?'<p class="note">A „–” jelű meccseknél a kezdés még nincs meg, és a nap is változhat.</p>':''}</section>`).join('')
    :`<p>${lista.length?(q?'Nincs ilyen csapat a kiírt meccsek között.':'Nincs kiírt következő meccs.'):'Az adatok a következő napi frissítéskor jelennek meg.'}</p>`;
  const fr=lista[0]?.frissitve,d=fr&&new Date(fr);
  $('m-friss').textContent=d?`Frissítve: ${d.toLocaleString('hu-HU',{dateStyle:'medium',timeStyle:'short'})}. ${Date.now()-d>2*864e5?'A napi frissítés elmaradt, a kiírás azóta változhatott. ':''}Forrás: MVLSZ IVR.`:'';
}

// ---------------------------------------------------------------- egy meccs
const sapka=(c,k,f)=>`<svg class="sapka" viewBox="0 0 200 206" aria-hidden="true"><path class="${c}z" d="M112 146C112 172 104 186 92 200M134 146C136 172 130 188 120 202"/><path class="${c}" d="M16 122C10 48 54 8 104 8s92 40 84 112c-1 16-8 24-22 24H38c-14 0-21-8-22-22z"/><path class="${c}v" d="M104 8C84 40 80 92 86 144M104 8c38 24 54 62 56 100"/><circle class="${c}f" cx="130" cy="116" r="35"/><circle class="${c}l" cx="130" cy="116" r="21"/></svg>`;
const eredm=(j,t)=>{const h=j.h===t,f=h?j.hg:j.vg,a=h?j.vg:j.hg;return{f,a,r:f===a?'d':f>a?(j.ot?'ogy':'gy'):(j.ot?'ov':'ve'),e:h?j.v:j.h,h}};

// az oldal a tervvel nyílik; a számok a Részletek alatt vannak
const RESZEK={terv:'Terv',csapatok:'Csapatok',jatekosok:'Játékosok',javaslatok:'Javaslatok'};

// Poszt a szövetségi adatlapról (j.pz). Felnőttnél rögzített, csak a hiányzó adható meg; utánpótlásban az edző átállíthatja, mert az adatlap gyakran elavult.
const POSZT={C:'center',B:'bekk',KH:'kapás hátsó',KS:'kapás szélső',RH:'rosszkéz hátsó',RS:'rosszkéz szélső'},posztok=()=>szuro.poszt||={};
const allithato=(j,A)=>!j.kapus&&(A.utanpotlas||!j.pz),posztBe=(j,A)=>{const k=posztok()[j.id];return allithato(j,A)&&Object.hasOwn(POSZT,k||'')?k:''};
const posztKod=(j,A)=>j.kapus?'G':posztBe(j,A)||j.pz||'',posztSzo=(j,A)=>(k=>k==='G'?'kapus':POSZT[k]||'')(posztKod(j,A)),lapSzo=j=>j.pz==='G'?'kapus':POSZT[j.pz]||'';
// amit a számok mutatnak, ha az adatlap mást mond, és az edző még nem döntött (felkeszules.py: POSZTOK)
const szamSzo=(j,A)=>!allithato(j,A)||posztBe(j,A)?'':[['C','centerben játszik'],['B','ő fogja a centert']].filter(([k])=>j.p?.includes(k)&&j.pz!==k&&(k!=='B'||A.posztproba?.B?.[3])).map(x=>x[1]).join(', ');
const felallas=t=>(t.fel||[]).map(i=>t.jatekosok.find(j=>j.id===i)).filter(Boolean);

// egy mutató sora: a két érték és a helyezésük a mezőnyben (jobbra a jobb). x, y: {v: kiírt érték, d: darabszámok, h: helyezés}
const P=(n,h)=>(n>1?3+(n-h)/(n-1)*94:50).toFixed(2)+'%';
const mutSor=(nev,sugo,x,y,n,A1,B1,atl)=>{const jobb=x.h&&y.h&&x.h!==y.h?(x.h<y.h?0:1):-1,egy=x.h===y.h;
  return`<div class="mut"><span class="mn">${esc(nev)}${sugo?`<small>${esc(sugo)}</small>`:''}</span><span class="v${jobb===0?' jo':''}">${x.v}<small>${x.d||''}</small></span>
    <svg height="30" role="img" aria-label="${esc(`${nev}: ${A1} ${x.v}, ${x.h??'–'}. hely; ${B1} ${y.v}, ${y.h??'–'}. hely, ${n} közül`)}"><line class="ten" x1="3%" x2="97%" y1="15" y2="15"/>${x.h&&y.h?`<line class="ossz" x1="${P(n,x.h)}" x2="${P(n,y.h)}" y1="15" y2="15"/>`:''}${y.h?`<circle class="p1" cx="${P(n,y.h)}" cy="${egy?20:15}" r="7"><title>${esc(B1)}: ${y.h}. hely</title></circle>`:''}${x.h?`<circle class="p0" cx="${P(n,x.h)}" cy="${egy?10:15}" r="7"><title>${esc(A1)}: ${x.h}. hely</title></circle>`:''}</svg>
    <span class="v${jobb===1?' jo':''}">${y.v}<small>${y.d||''}</small></span><span class="v halk atlc">${atl??''}</span></div>`};
const mutFej=(n,A1,B1,atl)=>`<div class="mut fejl"><span></span><span class="v"><i class="p0"></i><span class="vh">${esc(A1)}</span></span><span class="sk"><em>${n}. hely</em><em>1. hely</em></span><span class="v"><i class="p1"></i><span class="vh">${esc(B1)}</span></span><span class="v halk atlc">${atl||''}</span></div>`;

// a meccs fejléce. allas: a csapatnevek alatti szöveg (HTML), er: az eredmény, ha már lejátszották, nav: a fülek
function fejlec(bn,m,{allas=()=>'',er='',ot=false,nav=''}){
  $('fej').innerHTML=`<p class="mit">${esc(bn)}<br>${esc([m.cs.replace(/ – 1\. csoport$/,''),m.fordulo.toLowerCase()].filter(Boolean).join(', '))}</p>
    <div class="par"><div class="cs">${sapka('w')}<h1>${esc(m.hn)}</h1><p>${allas(m.h)}</p></div>
    <div class="mikor"><b${!er&&(m.halasztva||m.nincs_ido)?' class="sz0"':''}>${er?esc(er):m.halasztva?'halasztva':m.nincs_ido?esc(napRovid(m.ido)||'?'):esc(m.ido.slice(11))}</b><span>${m.ido?esc(napHosszu(m.ido)):'nincs kitűzött nap'}${!er&&m.nincs_ido&&!m.halasztva?'<br>az időpont még nincs meg':''}${ot?'<br>ötösdobással':''}</span>${m.hely?`<span>${esc(m.hely)}</span>`:''}</div>
    <div class="cs">${sapka('k')}<h1>${esc(m.vn)}</h1><p>${allas(m.v)}</p></div></div>${nav}`;
}

let al='';
function rajzolMeccs(b,m,A,r){
  const H=A.csapatok[m.h],V=A.csapatok[m.v],T=[H,V],ID=[m.h,m.v],cid=b.id;
  const url=j=>`../${cid}/#meccs-${j.id}`,nev=t=>A.csapatok[t]?.r??'?';
  const pill=(r)=>`<span class="er ${r}" title="${RES[r][1]}">${RES[r][0]}</span>`;
  const jat=t=>A.jatszott.filter(j=>j.h===t||j.v===t);
  // helyezés: a meccs csoportjában, ha ott már játszott, különben a legutóbbi csoportjában
  const allas=t=>{const cs=A.tabella[m.cs]?.[t]?m.cs:jat(t).at(-1)?.cs,s=cs&&A.tabella[cs][t];if(!s)return'Még nem játszott ebben a bajnokságban.';
    const gy=s.gy+s.ogy,v=s.ve+s.ov;return`<b>${s.hely}. hely</b> ${s.n} csapatból, ${s.pont} pont${cs!==m.cs?` (${esc(cs)})`:''}<br>${[gy&&gy+' győzelem',s.d&&s.d+' döntetlen',v&&v+' vereség'].filter(Boolean).join(', ')}, gólok ${s.lg}–${s.kg}`};
  fejlec(b.nev,m,{allas,nav:`<nav class="ful" aria-label="A felkészülés részei">${[['','Terv',r==='terv'],['-csapatok','Részletek',r!=='terv']].map(([k,n,a])=>`<a href="#meccs-${cid}-${m.id}${k}"${a?' aria-current="page"':''}>${n}</a>`).join('')}</nav>`});
  document.title=`${H.r} – ${V.r}, felkészülés`;

  if(r==='terv')return;   // a tartalmát a terv.js rajzolja
  al=`<nav class="alful" aria-label="Részletek">${Object.entries(RESZEK).filter(([k])=>k!=='terv').map(([k,n])=>`<a href="#meccs-${cid}-${m.id}-${k}"${k===r?' aria-current="page"':''}>${n}</a>`).join('')}</nav>`;
  if(r==='javaslatok')return javaslatok(b,m,A,T,ID);
  if(r==='jatekosok')return jatekosok(b,m,A,T,ID);
  const keves=T.filter(t=>t.m<5),out=[];
  out.push(`<div class="jel"><span><i class="p0"></i>${esc(H.r)}</span><span><i class="p1"></i>${esc(V.r)}</span></div>`);
  if(keves.length)out.push(`<p class="figy">Kevés az adat: ${keves.map(t=>`${esc(t.r)} ${t.m} meccset`).join(', ')} játszott. Az alábbi számok egy-két meccstől is sokat változhatnak.</p>`);

  // forma, egymás ellen
  const forma=k=>{const l=jat(ID[k]).slice(-5).reverse();return`<div><h3><i class="p${k}"></i>${esc(T[k].r)}</h3>${l.length?`<ul class="forma">${l.map(j=>{const e=eredm(j,ID[k]);return`<li><a href="${url(j)}">${pill(e.r)}<span class="halk">${esc(napRovid(j.nap))}</span><span>${esc(nev(e.e))}<small>${e.h?'otthon':'idegenben'}</small></span><b>${e.f}–${e.a}</b></a></li>`}).join('')}</ul>`:'<p>Még nincs lejátszott meccse.</p>'}</div>`};
  const egy=A.jatszott.filter(j=>(j.h===m.h&&j.v===m.v)||(j.h===m.v&&j.v===m.h)).reverse();
  out.push(`<section><h2>Utolsó öt meccs</h2><div class="ket">${forma(0)}${forma(1)}</div></section>`);
  out.push(`<section><h2>Egymás ellen ebben a bajnokságban</h2>${egy.length?`<ul class="forma egy">${egy.map(j=>`<li><a href="${url(j)}"><span class="halk">${esc(napRovid(j.nap))}</span><span>${esc(nev(j.h))} – ${esc(nev(j.v))}${j.ot?'<small>ötösdobással</small>':''}</span><b>${j.hg}–${j.vg}</b></a></li>`).join('')}</ul>`:'<p>Ebben az idényben még nem játszottak egymással.</p>'}</section>`);

  if(H.m&&V.m){
    // honnan jönnek a gólok: a támadó csapat lőtt góljai és a védekező csapat kapott góljai helyzetenként
    const per=(t,s,k)=>z(t[s]['g'+k])/t.m,atl=k=>z(A.liga.o['g'+k])/A.liga.m,tip=Object.entries(A.tipusok).filter(([k])=>k!=='H').sort((x,y)=>atl(y[0])-atl(x[0]));
    const mx=Math.max(1,...tip.flatMap(([k])=>T.flatMap(t=>[per(t,'o',k),per(t,'p',k)])))*1.04;
    const tam=k=>{const a=T[k],d=T[1-k],X=v=>(2+v/mx*96).toFixed(2)+'%';
      return`<div><h3>${esc(a.r)} támad</h3><div class="jel kis"><span><i class="p${k}"></i>${esc(a.r)} lő</span><span><i class="g${1-k}"></i>${esc(d.r)} kap</span><span><i class="at"></i>bajnoki átlag</span></div>
        ${tip.map(([t,n])=>{const x=per(a,'o',t),y=per(d,'p',t),c=atl(t),res='AXTP'.includes(t)&&Math.min(x,y)>=Math.max(c*1.1,c+.3);
          return`<div class="sor${res?' res':''}"><span>${esc(n)}</span><svg height="26" role="img" aria-label="${esc(`${n}: ${a.r} ${nf(x)} gólt lő, ${d.r} ${nf(y)} gólt kap meccsenként, a bajnoki átlag ${nf(c)}`)}"><line class="ten" x1="2%" x2="98%" y1="13" y2="13"/><line class="ossz" x1="${X(x)}" x2="${X(y)}" y1="13" y2="13"/><line class="atl" x1="${X(c)}" x2="${X(c)}" y1="3" y2="23"/><circle class="g${1-k}" cx="${X(y)}" cy="13" r="7"/><circle class="p${k}" cx="${X(x)}" cy="13" r="5.5"/></svg><span class="sz"><b>${nf(x)}</b><span>${nf(y)}</span></span></div>`}).join('')}</div>`};
    out.push(`<section><h2>Honnan jönnek a gólok</h2><p class="be">Meccsenkénti gól helyzet szerint. Sárga sor: a támadó csapat érezhetően többet lő így a bajnoki átlagnál, és a másik csapat is többet kap (legalább 10%-kal és meccsenként 0,3 góllal). Centernél és szabaddobásnál nincs kiemelés, mert ott a kapott gólok száma az eddigi meccseken nem jelezte előre a következőt.</p><div class="ket">${tam(0)}${tam(1)}</div></section>`);

    // mutatók: helyezés a bajnokságban, jobbra a jobb
    const n=Object.values(A.csapatok).filter(t=>t.m).length,o=(x,q)=>({v:val(x,q),d:cnt(x,q),h:x?.[3]});let cs='';
    const val=(x,q)=>x?nf(x[0],q.pc?0:1)+(q.pc?'%':''):'–',cnt=(x,q)=>x&&q.pc?`${x[1]}/${x[2]}`:'';
    out.push(`<section><h2>A két csapat a mezőnyben</h2><p class="be">Meccsenkénti átlag vagy arány. A pont a ${n} csapat közötti helyezést mutatja: minél jobbra van, annál jobb a csapat abban a mutatóban.</p>
      ${mutFej(n,H.r,V.r,'átlag')}
      ${A.mutatok.map(q=>{const uj=q.cs!==cs;cs=q.cs;return(uj?`<h3 class="mcs">${esc(q.cs)}</h3>`:'')+mutSor(q.n,q.s,o(q.t[m.h],q),o(q.t[m.v],q),n,H.r,V.r,q.atlag==null?'–':nf(q.atlag,q.pc?0:1)+(q.pc?'%':''))}).join('')}</section>`);

    // negyedek: átlagos gólkülönbség
    const Q=T.map(t=>[1,2,3,4].map(i=>({l:z(t.o['q'+i])/t.m,k:z(t.p['q'+i])/t.m}))),mq=Math.max(1,...Q.flat().map(q=>Math.abs(q.l-q.k))),Y=v=>110-v/mq*76,sg=v=>(v>0.049?'+':'')+nf(Math.abs(v)<.05?0:v);
    out.push(`<section><h2>Negyedek</h2><p class="be">Átlagos gólkülönbség negyedenként: felfelé többet lő a csapat, mint amennyit kap. Tájékoztató adat: az eddigi meccseken nem volt tartós, hogy egy csapat melyik negyedben jobb vagy gyengébb a saját átlagánál.</p><svg class="neg" height="248" role="img" aria-label="${esc(T.map((t,k)=>`${t.r}: `+Q[k].map((q,i)=>`${i+1}. negyed ${sg(q.l-q.k)}`).join(', ')).join('. '))}"><line class="nul" x1="0" x2="100%" y1="110" y2="110"/>${
      [0,1,2,3].map(i=>T.map((t,k)=>{const v=Q[k][i].l-Q[k][i].k,x=i*25+(k?13:5),y=Math.min(Y(v),110);return`<rect class="p${k}" x="${x}%" width="7%" y="${y}" height="${Math.max(2,Math.abs(Y(v)-110))}" rx="4"><title>${esc(t.r)}, ${i+1}. negyed: ${nf(Q[k][i].l)} lőtt, ${nf(Q[k][i].k)} kapott gól meccsenként</title></rect><text x="${x+3.5}%" y="${v>=0?y-7:Y(v)+18}">${sg(v)}</text>`}).join('')+`<text class="ax" x="${i*25+12.5}%" y="240">${i+1}. negyed</text>`).join('')}</svg></section>`);
  }

  // közös ellenfelek
  const ell=t=>{const M=new Map();for(const j of jat(t)){const e=eredm(j,t);M.has(e.e)?M.get(e.e).push([j,e]):M.set(e.e,[[j,e]])}return M},E=[ell(m.h),ell(m.v)],kozos=[...E[0].keys()].filter(t=>E[1].has(t)&&t!==m.h&&t!==m.v).sort((x,y)=>nev(x).localeCompare(nev(y),'hu'));
  if(kozos.length)out.push(`<section><h2>Közös ellenfelek</h2><div class="gorg"><table><thead><tr><th>Ellenfél</th><th><i class="p0"></i>${esc(H.r)}</th><th><i class="p1"></i>${esc(V.r)}</th></tr></thead><tbody>${kozos.map(t=>`<tr><td>${esc(nev(t))}</td>${[0,1].map(k=>`<td>${E[k].get(t).map(([j,e])=>`<a href="${url(j)}">${pill(e.r)}<b>${e.f}–${e.a}</b></a>`).join(' ')}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`);
  out.push(`<p class="note">A számok a bajnokság lejátszott meccseinek eseménylistájából jönnek (${esc(H.r)}: ${H.m}, ${esc(V.r)}: ${V.m} meccs), az ötösdobás-párbaj gólja nélkül; az eredményekben benne van. Az emberelőnyök száma az ellenfél kiállításaiból jön. A helyezés számolt, nem hivatalos. A meccskeret előre nem ismert. Gy: győzelem, ÖGy és ÖV: győzelem és vereség ötösdobással, D: döntetlen, V: vereség.</p>
    <p class="tovabb"><a href="../${cid}/#csapat-${m.h}">${esc(H.r)} részletes statisztikája</a><a href="../${cid}/#csapat-${m.v}">${esc(V.r)} részletes statisztikája</a></p>`);
  $('m-meccs').innerHTML=al+out.join('');
}

// melyik csapatot készíti fel: a böngésző megjegyzi a választott csapatokat
const sajat=ID=>Math.max(0,ID.findIndex(i=>(szuro.sajat||[]).includes(i)));
const valaszt=(ID,i)=>{szuro.sajat=[...(szuro.sajat||[]).filter(x=>!ID.includes(x)),ID[i]].slice(-40);ment()};

// ---------------------------------------------------------------- javaslatok
function javaslatok(b,m,A,T,ID){
  const mi=sajat(ID),J=Javaslat.keszit(A,ID[mi],ID[1-mi]);
  const tetel=j=>`<li><h3>${esc(j.c)}</h3>${j.b.map(x=>`<p>${esc(x)}</p>`).join('')}<p class="proba">${esc(j.p)}</p></li>`;
  const blokk=(c,l,ures)=>`<section><h2>${c}</h2>${l.length?`<ol class="jav">${l.map(tetel).join('')}</ol>`:`<p>${ures}</p>`}</section>`;
  $('m-meccs').innerHTML=al+`<div class="kit" role="group" aria-label="Melyik csapatot készíted fel?"><span>Melyik csapatot készíted fel?</span><div class="seg">${T.map((t,i)=>`<button type="button" data-i="${i}" aria-pressed="${i===mi}">${esc(t.r)}</button>`).join('')}</div></div>`+
    (J.keves.length?`<p class="figy">Csapatjavaslat csak legalább 5 lejátszott meccsből készül. ${J.keves.map(t=>`${esc(t.r)}: ${t.m} meccs`).join(', ')}.</p>`:'')+
    `<div class="ket jk">${blokk('Támadásban',J.tam,'Az ellenfél védekezésében nincs olyan eltérés az átlagtól, amelyre megalapozottan lehetne építeni.')}${blokk('Védekezésben',J.ved,'Az ellenfél támadásában nincs olyan eltérés az átlagtól, amelyre megalapozottan lehetne építeni.')}</div>
    <div class="ket jk">${blokk('Játékosok',J.jat,'Egyik csapatban sincs kiugró játékosjelzés.')}${blokk('A saját csapatotok',J.sajat,'A további mutatóitok nem térnek el jelentősen a bajnoki átlagtól.')}</div>
    <p class="note">Minden javaslat számokból készül, szabályok alapján. Csapatnál akkor jelenik meg, ha az érték legalább 10%-kal és másfél szórással eltér a bajnoki átlagtól, és az ilyen jelzések az eddigi meccseken be is váltak. A próba a nyolc bajnokság lejátszott meccsein fut, minden meccs előtt csak az addigi adatokból. A számok nem veszik figyelembe az ellenfelek erejét, a hiányzókat és azt, amit csak a medence partjáról lehet látni.</p>`;
  for(const e of $('m-meccs').querySelectorAll('.kit button'))e.onclick=()=>{const i=+e.dataset.i;valaszt(ID,i);javaslatok(b,m,A,T,ID);$('m-meccs').querySelector('.kit [aria-pressed=true]').focus()};
}

// ---------------------------------------------------------------- játékosok
const JM=[['IVR-pont','pt',null,1],['Gól','g',null,1],['Lövéshatékonyság','g',['l'],1,10],['Emberelőnyös gól','gX',null,1],['Gólpassz','as',null,1],['Kiharcolt kiállítás és büntető','ki',null,1],['Labdaszerzés','ta',null,1],['Blokk','br',null,1],['Kiállítás','k',null,-1],['Támadóhiba','tf',null,-1]];
const KM=[['Védési arány','v',['v','b'],1,20],['Védés','v',null,1],['Kapott gól','b',null,-1],['Büntetővédés','vP',['vP','bP'],1,5]];
const ertek=(j,[,k,d,,min])=>{const n=d?d.reduce((s,x)=>s+z(j.o[x]),0):j.o.m;return n&&n>=(min||0)?{e:z(j.o[k])/n*(d?100:1),a:z(j.o[k]),n}:{e:null,a:z(j.o[k]),n}};
const pm=(j,k,s='o')=>j[s].m?z(j[s][k])/j[s].m:null;

function jatekosok(b,m,A,T,ID){
  const cid=b.id,nev=j=>`${j.s} ${j.n||'név nélkül'}`,link=j=>`../${cid}/#jatekos-${j.id}`;
  const biztos=A.proba.keret[5],mezo=k=>T[k].jatekosok.filter(j=>!j.kapus&&j.u5),kapus=k=>T[k].jatekosok.filter(j=>j.kapus&&j.u5).sort((x,y)=>z(y.f.v)+z(y.f.b)-z(x.f.v)-z(x.f.b));
  // kulcsszerepek: a legjobb meccsenkénti érték azok között, akik az utolsó ötből legalább hármon játszottak, és van 5 meccsük
  const jelolt=k=>mezo(k).filter(j=>j.u5>=3&&j.o.m>=Math.min(5,T[k].m)),leg=(k,f)=>jelolt(k).filter(j=>f(j)>0).sort((x,y)=>f(y)-f(x)||y.o.m-x.o.m)[0];
  const szerep=[['Legtöbb gól','g','gól'],['Emberelőny','gX','emberelőnyös gól'],['Legtöbbet harcol ki','ki','kiállítás és büntető'],['Labdaszerző','ta','labdaszerzés'],['Legtöbb kiállítás','k','kiállítás']];
  const kint=o=>`akcióból és szabaddobásból ${z(o.gA)+z(o.gF)} gól ${z(o.lA)+z(o.lF)} lövésből`;
  const posztSor=[['C',o=>`centerben ${z(o.hC)} kiharcolt kiállítás, ${z(o.gC)} gól ${z(o.lC)} lövésből`],['B',o=>`${z(o.kC)} kiállítás a center fogásakor`],['KH',kint],['KS',kint],['RH',kint],['RS',kint]],nagy=s=>s[0].toUpperCase()+s.slice(1);
  const ki=(j,t)=>j?`<a href="${link(j)}">${esc(nev(j))}</a><small>${t}</small>`:'<span class="halk">–</span>';
  const kt=j=>{const n=z(j.f.v)+z(j.f.b);return n?`utolsó öt meccs: ${nf(100*z(j.f.v)/n,0)}% védés (${z(j.f.v)}/${n})`:'az utolsó öt meccsen nem kapott lövést'};
  const pont=u=>`<span class="pk" role="img" aria-label="${u} az utolsó 5-ből">${[1,2,3,4,5].map(i=>`<i${i<=u?' class="van"':''}></i>`).join('')}</span>`;
  const th=(h,t,c='')=>`<th class="${c}"${t?` title="${t}"`:''}>${h}</th>`,d1=v=>v==null?'–':nf(v);
  const keret=k=>{const t=T[k],ks=kapus(k),ms=mezo(k),reg=t.jatekosok.filter(j=>!j.u5);
    if(!t.jatekosok.length)return`<div><h3><i class="p${k}"></i>${esc(t.r)}</h3><p>Még nincs lejátszott meccse.</p></div>`;
    const sor=(j,c)=>`<tr><td class="sp">${esc(j.s)}</td><td class="nv"><button type="button" class="jn" data-k="${k}" data-j="${j.id}">${esc(j.n||'név nélkül')}</button>${j.kapus?'':`<small>${esc([posztSzo(j,A),szamSzo(j,A)&&`a számok szerint ${szamSzo(j,A)}`].filter(Boolean).join('; '))}</small>`}</td><td>${pont(j.u5)}</td>${c}</tr>`;
    const fel=felallas(t);
    return`<div><h3><i class="p${k}"></i>${esc(t.r)}</h3>${fel.length?`<p class="be"><b>Legerősebb felállás:</b> ${fel.map(j=>esc(nev(j))).join(', ')}</p>`:''}<div class="gorg"><table class="ker"><thead><tr>${th('','Sapka')}${th('Kapus')}${th('Utolsó 5')}${th('Védés','védés a kaput eltaláló lövésekből','r')}${th('Kapott','kapott gól meccsenként','r')}${th('M','meccs','r opt')}<th class="opt"></th></tr></thead><tbody>${
      ks.map(j=>{const n=z(j.o.v)+z(j.o.b);return sor(j,`<td class="r">${n?nf(100*z(j.o.v)/n,0)+'%':'–'}</td><td class="r">${d1(pm(j,'b'))}</td><td class="r opt">${j.o.m}</td><td class="opt"></td>`)}).join('')||'<tr><td></td><td colspan="6">Nincs adat.</td></tr>'}</tbody>
      <thead><tr>${th('','Sapka')}${th('Mezőnyjátékos')}${th('Utolsó 5')}${th('Gól','gól meccsenként','r')}${th('Kiáll.','kiállítás meccsenként','r')}${th('Kih.','kiharcolt kiállítás és büntető meccsenként','r opt')}${th('Pont','IVR-pont meccsenként','r opt')}</tr></thead><tbody>${
      ms.map(j=>sor(j,`<td class="r">${d1(pm(j,'g'))}</td><td class="r">${d1(pm(j,'k'))}</td><td class="r opt">${d1(pm(j,'ki'))}</td><td class="r opt">${d1(pm(j,'pt'))}</td>`)).join('')}</tbody></table></div>${
      reg.length?`<details><summary>Az utolsó öt meccsen nem játszott (${reg.length})</summary><p>${reg.map(j=>`${esc(nev(j))} (${j.o.m} meccs, ${z(j.o.g)} gól)`).join(', ')}</p></details>`:''}</div>`};

  $('m-meccs').innerHTML=al+`<div class="jel"><span><i class="p0"></i>${esc(T[0].r)}</span><span><i class="p1"></i>${esc(T[1].r)}</span></div>
    <section><h2>Kulcsjátékosok</h2><p class="be">A posztok a szövetségi adatlapról valók.${A.utanpotlas?' Utánpótlásban ezek gyakran elavultak; a terv készítése előtt, a „Posztok és hiányzók” résznél átállíthatod őket.':''} Posztonként legfeljebb három játékos látszik, a meccsenkénti IVR-pont sorrendjében. A többi sor meccsenkénti átlag az idényben, azok közül, akik az utolsó öt meccsből legalább hármon játszottak.</p>
      <div class="gorg"><table class="kul"><thead><tr><th></th><th><i class="p0"></i>${esc(T[0].r)}</th><th><i class="p1"></i>${esc(T[1].r)}</th></tr></thead><tbody>
      <tr><th>Kapus</th>${[0,1].map(k=>`<td>${ki(kapus(k)[0],kapus(k)[0]&&kt(kapus(k)[0]))}</td>`).join('')}</tr>
      ${posztSor.map(([p,f])=>`<tr><th>${nagy(POSZT[p])}</th>${[0,1].map(k=>`<td>${mezo(k).filter(j=>posztKod(j,A)===p).sort((x,y)=>pm(y,'pt')-pm(x,'pt')).slice(0,3).map(j=>`<div>${ki(j,f(j.o))}</div>`).join('')||'<span class="halk">nincs ilyen posztú</span>'}</td>`).join('')}</tr>`).join('')}
      ${szerep.map(([c,f,n])=>`<tr><th>${c}</th>${[0,1].map(k=>{const j=leg(k,j=>pm(j,f));return`<td>${ki(j,j&&`${nf(pm(j,f))} ${n} (${j.o.m} meccsen ${j.o[f]})`)}</td>`}).join('')}</tr>`).join('')}</tbody></table></div></section>
    <section id="m-par"></section>
    <section><h2>Várható keret</h2><p class="be">A hivatalos keret a meccs előtt nem ismert. A legerősebb felállást a program állítja össze abból, ki hányszor volt kezdő és mennyi IVR-pontot szerez; van benne center és bekk is, ha a csapatnak van ilyen játékosa. A táblázat azt mutatja, ki hány meccsen játszott az utolsó ötből.${biztos[1]>=30?` Aki mind az ötön játszott, az eddigi adatok szerint ${nf(100*biztos[0],0)}%-ban a következőn is.`:''} Névre kattintva a játékos az összehasonlításba kerül.</p><div class="ket">${keret(0)}${keret(1)}</div></section>
    <p class="note">A sapkaszám a legutóbbi meccsről való, és változhat. Az ötösdobás-párbaj csak az IVR-pontban számít. A labdaszerzést, a gólpasszt és a blokkot a helyszíni rögzítő ítéli meg, ezért meccsenként eltérő lehet a pontossága.</p>`;

  // két játékos egymás mellett, a bajnokság azonos posztú játékosaihoz mérve
  const mind=k=>T[k].jatekosok,kulcs=`${cid}-${m.id}`,alap=k=>leg(k,j=>pm(j,'pt'))??mind(k)[0],v=par[kulcs]??=[0,1].map(k=>alap(k)?`${k}:${alap(k).id}`:''),leker=s=>{const[k,i]=s.split(':');return T[k]?.jatekosok.find(j=>String(j.id)===i)};
  const parRajz=()=>{const[x,y]=v.map(leker),el=$('m-par');if(!x||!y){el.hidden=true;return}
    const valaszt=i=>`<div><label for="m-j${i}"><i class="p${i}"></i>${i+1}. játékos</label><select id="m-j${i}">${[0,1].map(k=>`<optgroup label="${esc(T[k].r)}">${mind(k).map(j=>`<option value="${k}:${j.id}"${v[i]===`${k}:${j.id}`?' selected':''}>${esc(nev(j))}${j.kapus?' (kapus)':''}</option>`).join('')}</optgroup>`).join('')}</select></div>`;
    let t;if(x.kapus!==y.kapus)t='<p>Kapust csak kapussal, mezőnyjátékost csak mezőnyjátékossal lehet összevetni.</p>';
    else{const M=x.kapus?KM:JM,mez=Object.values(A.csapatok).flatMap(c=>c.jatekosok).filter(j=>j.kapus===x.kapus&&(j.o.m>=5||j===x||j===y)),n=mez.length;
      const o=(j,q)=>{const e=ertek(j,q);return{v:e.n&&(q[2]||e.e!=null)?nf(z(e.a)/e.n*(q[2]?100:1),q[2]?0:1)+(q[2]?'%':''):'–',d:q[2]&&e.n?`${e.a}/${e.n}`:'',h:e.e==null?null:1+mez.filter(w=>{const f=ertek(w,q).e;return f!=null&&(f-e.e)*q[3]>1e-9}).length}};
      const forma=j=>j.u5?(x.kapus?kt(j):`utolsó öt meccs: ${j.f.m} meccsen ${z(j.f.g)} gól, ${nf(pm(j,'pt','f'))} pont/meccs`):'az utolsó öt meccsen nem játszott';
      t=`<p class="be">${[x,y].map((j,i)=>`<i class="p${i}"></i> <a href="${link(j)}">${esc(j.n||'név nélkül')}</a>: ${j.o.m} meccs, ${forma(j)}`).join('<br>')}</p>
        <p class="be">Meccsenkénti átlag vagy arány. A pont a helyezést mutatja a bajnokság ${n} ${x.kapus?'kapusa':'mezőnyjátékosa'} között (legalább 5 meccsel): jobbra a jobb. Kevés lövésnél nincs helyezés.</p>${mutFej(n,x.n||'',y.n||'')}${M.map(q=>mutSor(q[0],'',o(x,q),o(y,q),n,x.n||'',y.n||'')).join('')}`}
    el.innerHTML=`<h2>Két játékos egymás mellett</h2><div class="valaszt">${valaszt(0)}${valaszt(1)}</div>${t}`;
    for(const i of [0,1])$('m-j'+i).onchange=e=>{v[i]=e.target.value;parRajz();$('m-j'+i).focus()}};
  parRajz();
  for(const e of $('m-meccs').querySelectorAll('.jn'))e.onclick=()=>{v[+e.dataset.k]=`${e.dataset.k}:${e.dataset.j}`;
    const a=v.map(leker);if(a[0].kapus!==a[1].kapus){const k=1-e.dataset.k,c=a[1-k].kapus?kapus(k)[0]:leg(k,j=>pm(j,'pt'));if(c)v[k]=`${k}:${c.id}`}
    parRajz();$('m-par').scrollIntoView({block:'start'});$('m-j'+e.dataset.k).focus({preventScroll:true})};
}

$('m-baj').onchange=e=>{szuro.b=e.target.value;ment();rajzolLista()};
$('m-keres').oninput=e=>{szuro.q=e.target.value;ment();rajzolLista()};
const ment=()=>{try{localStorage.setItem(KEY,JSON.stringify(szuro))}catch(e){}};

async function bajnoksag(id){const k=String(id);if(!cache.has(k)){const a=await rpc('edzoi_bajnoksag',{p_id:+id});if(!a)return null;cache.set(k,a)}return cache.get(k)}

return{esc,nf,today,napRovid,napHosszu,rovidBaj,fejlec,sajat,valaszt,bajnoksag,POSZT,posztok,allithato,posztBe,posztSzo,lapSzo,szamSzo,felallas,posztAd(id,v){v?posztok()[id]=v:delete posztok()[id];ment()},
  init(f){rpc=f},
  async kiirt(bid,mid){return(await tolt()).find(b=>String(b.id)===String(bid))?.meccsek.some(m=>String(m.id)===String(mid))},
  ures(){lista=null;cache.clear();szuro={b:'',q:'',sajat:[]};par={};try{localStorage.removeItem(KEY)}catch(e){}for(const i of ['m-lista','m-meccs','fej','m-friss'])$(i).textContent='';$('m-keres').value=''},
  async lista(){await tolt();$('m-keres').value=szuro.q;rajzolLista()},
  // false, ha a meccs már nincs a kiírtak között
  async meccs(bid,mid,r){const h=location.hash,b=(await tolt()).find(b=>String(b.id)===bid),m=b?.meccsek.find(m=>String(m.id)===mid);if(!m)return false;
    const A=await bajnoksag(b.id);if(!A)return false;
    r=Object.hasOwn(RESZEK,r||'')?r:'terv';const t=r==='terv'?await Terv.meccshez(b,m,A):null;if(location.hash!==h)return true;   // közben máshova lépett
    rajzolMeccs(b,m,A,r);if(t)Terv.rajzol(t);return true}};
})();
