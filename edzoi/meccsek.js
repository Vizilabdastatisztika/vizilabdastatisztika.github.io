// A következő meccsek listája és egy meccs felkészülési oldala. Az adatot a felkeszules.py állítja elő, az adatbázis csak jóváhagyott
// felhasználónak adja ki. A szigorú CSP miatt nincs style="" attribútum: az ábrák SVG-k, százalékos helyekkel.
globalThis.Meccsek=(()=>{
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const nf=(v,d=1)=>v==null?'–':v.toLocaleString('hu-HU',{minimumFractionDigits:d,maximumFractionDigits:d}).replace('-','−');
const z=v=>v||0,KEY='vl-edzoi-szuro';
// 'ÉÉÉÉ-HH-NN' és 'ÉÉÉÉ-HH-NNTóó:pp' helyi idő: UTC-ként értelmezve a böngésző időzónája nem tolja el
const fmt=o=>new Intl.DateTimeFormat('hu-HU',{timeZone:'UTC',...o}),LONG=fmt({month:'long',day:'numeric',weekday:'long'}),LONGY=fmt({year:'numeric',month:'long',day:'numeric',weekday:'long'}),SHORT=fmt({month:'short',day:'numeric'});
const dt=s=>new Date(s.slice(0,10)+'T00:00Z'),today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Budapest'}).format(new Date());
const napHosszu=s=>(s.slice(0,4)===today().slice(0,4)?LONG:LONGY).format(dt(s)),napRovid=s=>s?SHORT.format(dt(s)):'';
const RES={gy:['Gy','győzelem'],ogy:['ÖGy','győzelem ötösdobással'],d:['D','döntetlen'],ov:['ÖV','vereség ötösdobással'],ve:['V','vereség']};

let rpc,lista=null,cache=new Map(),szuro={b:'',q:''};
try{szuro={...szuro,...JSON.parse(localStorage.getItem(KEY)||'{}')}}catch(e){}
const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const rovidBaj=n=>n.replace(/^(Telekom|E\.ON|MOL) /,'').replace(/^Országos /,'').replace(/ Bajnokság$/,'');

async function tolt(){if(!lista)lista=await rpc('edzoi_meccsek');return lista}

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

function rajzolMeccs(b,m,A){
  const H=A.csapatok[m.h],V=A.csapatok[m.v],T=[H,V],ID=[m.h,m.v],cid=b.id;
  const url=j=>`../${cid}/#meccs-${j.id}`,nev=t=>A.csapatok[t]?.r??'?';
  const pill=(r)=>`<span class="er ${r}" title="${RES[r][1]}">${RES[r][0]}</span>`;
  const jat=t=>A.jatszott.filter(j=>j.h===t||j.v===t);
  // helyezés: a meccs csoportjában, ha ott már játszott, különben a legutóbbi csoportjában
  const allas=t=>{const cs=A.tabella[m.cs]?.[t]?m.cs:jat(t).at(-1)?.cs,s=cs&&A.tabella[cs][t];if(!s)return'Még nem játszott ebben a bajnokságban.';
    const gy=s.gy+s.ogy,v=s.ve+s.ov;return`<b>${s.hely}. hely</b> ${s.n} csapatból, ${s.pont} pont${cs!==m.cs?` (${esc(cs)})`:''}<br>${[gy&&gy+' győzelem',s.d&&s.d+' döntetlen',v&&v+' vereség'].filter(Boolean).join(', ')}, gólok ${s.lg}–${s.kg}`};
  $('fej').innerHTML=`<p class="mit">${esc(b.nev)}<br>${esc([m.cs.replace(/ – 1\. csoport$/,''),m.fordulo.toLowerCase()].filter(Boolean).join(', '))}</p>
    <div class="par"><div class="cs">${sapka('w')}<h1>${esc(H.r)}</h1><p>${allas(m.h)}</p></div>
    <div class="mikor"><b${m.halasztva||m.nincs_ido?' class="sz0"':''}>${m.halasztva?'halasztva':m.nincs_ido?esc(napRovid(m.ido)||'?'):esc(m.ido.slice(11))}</b><span>${m.ido?esc(napHosszu(m.ido)):'nincs kitűzött nap'}${m.nincs_ido&&!m.halasztva?'<br>az időpont még nincs meg':''}</span>${m.hely?`<span>${esc(m.hely)}</span>`:''}</div>
    <div class="cs">${sapka('k')}<h1>${esc(V.r)}</h1><p>${allas(m.v)}</p></div></div>`;
  document.title=`${H.r} – ${V.r}, felkészülés`;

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
        ${tip.map(([t,n])=>{const x=per(a,'o',t),y=per(d,'p',t),c=atl(t),res=Math.min(x,y)>=Math.max(c*1.1,c+.3);
          return`<div class="sor${res?' res':''}"><span>${esc(n)}</span><svg height="26" role="img" aria-label="${esc(`${n}: ${a.r} ${nf(x)} gólt lő, ${d.r} ${nf(y)} gólt kap meccsenként, a bajnoki átlag ${nf(c)}`)}"><line class="ten" x1="2%" x2="98%" y1="13" y2="13"/><line class="ossz" x1="${X(x)}" x2="${X(y)}" y1="13" y2="13"/><line class="atl" x1="${X(c)}" x2="${X(c)}" y1="3" y2="23"/><circle class="g${1-k}" cx="${X(y)}" cy="13" r="7"/><circle class="p${k}" cx="${X(x)}" cy="13" r="5.5"/></svg><span class="sz"><b>${nf(x)}</b><span>${nf(y)}</span></span></div>`}).join('')}</div>`};
    out.push(`<section><h2>Honnan jönnek a gólok</h2><p class="be">Meccsenkénti gól helyzet szerint. Sárga sor: a támadó csapat érezhetően többet lő így a bajnoki átlagnál, és a másik csapat is többet kap (legalább 10%-kal és meccsenként 0,3 góllal).</p><div class="ket">${tam(0)}${tam(1)}</div></section>`);

    // mutatók: helyezés a bajnokságban, jobbra a jobb
    const n=Object.values(A.csapatok).filter(t=>t.m).length,P=r=>(n>1?3+(n-r)/(n-1)*94:50).toFixed(2)+'%';let cs='';
    const val=(x,q)=>x?nf(x[0],q.pc?0:1)+(q.pc?'%':''):'–',cnt=(x,q)=>x&&q.pc?`${x[1]}/${x[2]}`:'';
    out.push(`<section><h2>A két csapat a mezőnyben</h2><p class="be">Meccsenkénti átlag vagy arány. A pont a ${n} csapat közötti helyezést mutatja: minél jobbra van, annál jobb a csapat abban a mutatóban.</p>
      <div class="mut fejl"><span></span><span class="v"><i class="p0"></i><span class="vh">${esc(H.r)}</span></span><span class="sk"><em>${n}. hely</em><em>1. hely</em></span><span class="v"><i class="p1"></i><span class="vh">${esc(V.r)}</span></span><span class="v halk atlc">átlag</span></div>
      ${A.mutatok.map(q=>{const x=q.t[m.h],y=q.t[m.v],uj=q.cs!==cs;cs=q.cs;const jobb=x&&y&&x[3]!==y[3]?(x[3]<y[3]?0:1):-1;
        return`${uj?`<h3 class="mcs">${esc(q.cs)}</h3>`:''}<div class="mut"><span class="mn">${esc(q.n)}${q.s?`<small>${esc(q.s)}</small>`:''}</span><span class="v${jobb===0?' jo':''}">${val(x,q)}<small>${cnt(x,q)}</small></span>
          <svg height="30" role="img" aria-label="${esc(`${q.n}: ${H.r} ${val(x,q)}, ${x?.[3]??'–'}. hely; ${V.r} ${val(y,q)}, ${y?.[3]??'–'}. hely ${n} csapatból`)}"><line class="ten" x1="3%" x2="97%" y1="15" y2="15"/>${x&&y?`<line class="ossz" x1="${P(x[3])}" x2="${P(y[3])}" y1="15" y2="15"/>`:''}${y?`<circle class="p1" cx="${P(y[3])}" cy="${x&&x[3]===y[3]?20:15}" r="7"><title>${esc(V.r)}: ${y[3]}. hely</title></circle>`:''}${x?`<circle class="p0" cx="${P(x[3])}" cy="${y&&x[3]===y[3]?10:15}" r="7"><title>${esc(H.r)}: ${x[3]}. hely</title></circle>`:''}</svg>
          <span class="v${jobb===1?' jo':''}">${val(y,q)}<small>${cnt(y,q)}</small></span><span class="v halk atlc">${q.atlag==null?'–':nf(q.atlag,q.pc?0:1)+(q.pc?'%':'')}</span></div>`}).join('')}</section>`);

    // negyedek: átlagos gólkülönbség
    const Q=T.map(t=>[1,2,3,4].map(i=>({l:z(t.o['q'+i])/t.m,k:z(t.p['q'+i])/t.m}))),mq=Math.max(1,...Q.flat().map(q=>Math.abs(q.l-q.k))),Y=v=>110-v/mq*76,sg=v=>(v>0.049?'+':'')+nf(Math.abs(v)<.05?0:v);
    out.push(`<section><h2>Negyedek</h2><p class="be">Átlagos gólkülönbség negyedenként: felfelé többet lő a csapat, mint amennyit kap.</p><svg class="neg" height="248" role="img" aria-label="${esc(T.map((t,k)=>`${t.r}: `+Q[k].map((q,i)=>`${i+1}. negyed ${sg(q.l-q.k)}`).join(', ')).join('. '))}"><line class="nul" x1="0" x2="100%" y1="110" y2="110"/>${
      [0,1,2,3].map(i=>T.map((t,k)=>{const v=Q[k][i].l-Q[k][i].k,x=i*25+(k?13:5),y=Math.min(Y(v),110);return`<rect class="p${k}" x="${x}%" width="7%" y="${y}" height="${Math.max(2,Math.abs(Y(v)-110))}" rx="4"><title>${esc(t.r)}, ${i+1}. negyed: ${nf(Q[k][i].l)} lőtt, ${nf(Q[k][i].k)} kapott gól meccsenként</title></rect><text x="${x+3.5}%" y="${v>=0?y-7:Y(v)+18}">${sg(v)}</text>`}).join('')+`<text class="ax" x="${i*25+12.5}%" y="240">${i+1}. negyed</text>`).join('')}</svg></section>`);
  }

  // közös ellenfelek
  const ell=t=>{const M=new Map();for(const j of jat(t)){const e=eredm(j,t);M.has(e.e)?M.get(e.e).push([j,e]):M.set(e.e,[[j,e]])}return M},E=[ell(m.h),ell(m.v)],kozos=[...E[0].keys()].filter(t=>E[1].has(t)&&t!==m.h&&t!==m.v).sort((x,y)=>nev(x).localeCompare(nev(y),'hu'));
  if(kozos.length)out.push(`<section><h2>Közös ellenfelek</h2><div class="gorg"><table><thead><tr><th>Ellenfél</th><th><i class="p0"></i>${esc(H.r)}</th><th><i class="p1"></i>${esc(V.r)}</th></tr></thead><tbody>${kozos.map(t=>`<tr><td>${esc(nev(t))}</td>${[0,1].map(k=>`<td>${E[k].get(t).map(([j,e])=>`<a href="${url(j)}">${pill(e.r)}<b>${e.f}–${e.a}</b></a>`).join(' ')}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`);
  out.push(`<p class="note">A számok a bajnokság lejátszott meccseinek eseménylistájából jönnek (${esc(H.r)}: ${H.m}, ${esc(V.r)}: ${V.m} meccs), az ötösdobás-párbaj gólja nélkül; az eredményekben benne van. Az emberelőnyök számát az ellenfél kiállításaiból vesszük, ezért a kihasználás kissé eltérhet a nyilvános kimutatásétól. A helyezés számolt, nem hivatalos. A meccskeret előre nem ismert. Gy: győzelem, ÖGy és ÖV: győzelem és vereség ötösdobással, D: döntetlen, V: vereség.</p>
    <p class="tovabb"><a href="../${cid}/#csapat-${m.h}">${esc(H.r)} részletes statisztikája</a><a href="../${cid}/#csapat-${m.v}">${esc(V.r)} részletes statisztikája</a></p>`);
  $('m-meccs').innerHTML=out.join('');
}

$('m-baj').onchange=e=>{szuro.b=e.target.value;ment();rajzolLista()};
$('m-keres').oninput=e=>{szuro.q=e.target.value;ment();rajzolLista()};
const ment=()=>{try{localStorage.setItem(KEY,JSON.stringify(szuro))}catch(e){}};

return{
  init(f){rpc=f},
  ures(){lista=null;cache.clear();szuro={b:'',q:''};try{localStorage.removeItem(KEY)}catch(e){}for(const i of ['m-lista','m-meccs','fej','m-friss'])$(i).textContent='';$('m-keres').value=''},
  async lista(){await tolt();$('m-keres').value=szuro.q;rajzolLista()},
  // false, ha a meccs már nincs a kiírtak között
  async meccs(bid,mid){const b=(await tolt()).find(b=>String(b.id)===bid),m=b?.meccsek.find(m=>String(m.id)===mid);if(!m)return false;
    if(!cache.has(bid)){const a=await rpc('edzoi_bajnoksag',{p_id:b.id});if(!a)return false;cache.set(bid,a)}
    rajzolMeccs(b,m,cache.get(bid));return true}};
})();
