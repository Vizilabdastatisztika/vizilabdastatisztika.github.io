// Javaslatok egy meccsre a csapatok és a játékosok jelzéseiből (felkeszules.py: jelzes, proba, jatekosjelzesek).
// Egy csapatjelzésből csak akkor lesz javaslat, ha legalább 10%-os az eltérés, és a jelzés az eddigi meccseken be is vált:
// legalább 30 esetben, utána a következő meccsen is legalább 10%-os átlagos eltéréssel.
globalThis.Javaslat=(()=>{
const KUSZOB=1.5,MIN_ESET=30,DB=4;
// mit mér a jelzés: meccsenkénti darabszámnál [mi, a darab neve], aránynál mondat a százalékból
const LEIR={
  kap_A:['kapott akciógól','gól'],kap_X:['kapott gól az ellenfél emberelőnyéből','gól'],kap_T:['kapott ziccergól','gól'],kap_P:['kapott büntetőgól','gól'],
  lo_A:['lőtt akciógól','gól'],lo_X:['emberelőnyös gól','gól'],lo_T:['ziccergól','gól'],lo_P:['büntetőgól','gól'],lo_C:['centergól','gól'],lo_F:['szabaddobásgól','gól'],
  kiall:['kiállítás','kiállítás'],kihar:['kiharcolt emberelőny','emberelőny'],okbunt:['okozott büntető','büntető'],kihbunt:['kiharcolt büntető','büntető'],szerzes:['labdaszerzés','labdaszerzés'],
  kapus:p=>`a kaput eltaláló lövések ${p}-a gól ellene`,elony:p=>`az emberelőnyei ${p}-ából gólt lő`,hatrany:p=>`a kiállításai ${p}-ából gólt kap`};
// k: az első beváló jelzés számít; i: -1, ha az átlag alatti érték a jelzés; s: a másik csapat ugyanide illő jelzései;
// r: a meccsterv melyik részébe való (tam: támadás, ved: védekezés, elo: emberelőny, hat: emberhátrány)
const TAMADAS=[
  {k:['kap_T'],s:['lo_T'],c:'Indítsatok gyorsan, ziccerre'},
  {r:'elo',k:['hatrany','kap_X'],s:['elony','lo_X'],c:'Emberhátrányban sebezhetők: készüljetek az emberelőnyökre'},
  {k:['kiall'],s:['kihar'],c:'Harcoljatok ki kiállítást'},
  {k:['okbunt','kap_P'],s:['kihbunt','lo_P'],c:'Keressétek a büntetőt'},
  {k:['kap_A'],s:['lo_A'],c:'Merjetek akcióból lőni'},
  {k:['kapus'],c:'Tartsátok kapura a lövéseket'},
  {k:['szerzes'],c:'Vigyázzatok a labdára, sokat szereznek'},
  {k:['kapus'],i:-1,c:'Csak jó helyzetből lőjetek, nehéz gólt lőni nekik'},
  {k:['kap_A'],i:-1,c:'Ne csak az akciólövésre építsetek'},
  {k:['kap_T'],i:-1,c:'Kevés ziccerre számítsatok'}];
const VEDEKEZES=[
  {k:['lo_T'],s:['kap_T'],c:'Ússzatok vissza azonnal'},
  {r:'hat',k:['elony','lo_X','kihar'],s:['kiall','hatrany','kap_X'],c:'Kerüljétek a kiállítást'},
  {k:['kihbunt','lo_P'],s:['okbunt','kap_P'],c:'Ne adjatok büntetőt'},
  {k:['lo_A'],s:['kap_A'],c:'Zavarjátok a lövőket'},
  {k:['lo_C'],c:'Zárjátok le a centert'},
  {k:['lo_F'],c:'Figyeljetek a szabaddobásokra'}];
const SAJAT=[
  {k:['lo_T'],c:'Erősség: a ziccerek'},{r:'elo',k:['elony','lo_X'],c:'Erősség: az emberelőny'},{r:'elo',k:['kihar'],c:'Erősség: sok emberelőnyt harcoltok ki'},{k:['lo_C'],c:'Erősség: a centerjáték'},{k:['lo_A'],c:'Erősség: az akciólövés'},
  {r:'ved',k:['kap_T'],c:'Javítandó: sok ziccergólt kaptok'},{r:'hat',k:['hatrany','kap_X'],c:'Javítandó: emberhátrányban sok gólt kaptok'},{r:'ved',k:['kiall'],c:'Javítandó: sok a kiállítás ellenetek'},
  {r:'ved',k:['okbunt','kap_P'],c:'Javítandó: sok büntetőt okoztok'},{r:'ved',k:['kap_A'],c:'Javítandó: akcióból sok gólt kaptok'}];

// a mért érték neve a terv és a valóság összevetésénél
const NEV=k=>({kapus:'gól a kaput eltaláló lövésekből',elony:'emberelőny-kihasználás',hatrany:'kapott gól emberhátrányban'})[k]||LEIR[k][0];

const nf=(v,d=1)=>v.toLocaleString('hu-HU',{minimumFractionDigits:d,maximumFractionDigits:d});
const pc=v=>nf(100*v,0)+'%';

function keszit(A,miId,okId){
  const mi=A.csapatok[miId],ok=A.csapatok[okId],P=A.proba,arany=k=>typeof LEIR[k]==='function';
  const jel=(t,k,i=1)=>{const x=t.jel?.[k],p=P.cs[k]?.[i>0?'f':'l'];if(!x||!p||!x[1]||!x[2]||x[3]*i<KUSZOB||p[1]<MIN_ESET||p[0]==null)return null;
    return (x[0]/x[1]/x[2]-1)*i>=.1&&(p[0]-1)*i>=.1?x:null};
  const biz=(t,k)=>{const[x,n,c]=t.jel[k];return arany(k)?`${t.r}: ${LEIR[k](pc(x/n))} (${x}/${n}), a bajnoki átlag ${pc(c)}.`:`${t.r}: meccsenként ${nf(x/n)} ${LEIR[k][0]}, a bajnoki átlag ${nf(c)} (${x} ${LEIR[k][1]} ${n} meccsen).`};
  const proba=(k,i=1)=>{const[r,n]=P.cs[k][i>0?'f':'l'];return`Ilyen jelzés után a következő meccsen átlagosan ${nf(Math.abs(r-1)*100,0)}%-kal ${i>0?'magasabb':'alacsonyabb'} volt ez az érték a bajnoki átlagnál (${n} eset).`};
  const szed=(R,t,m,r0)=>R.flatMap(r=>{const i=r.i||1,k=r.k.find(k=>jel(t,k,i));if(!k)return[];
      const s=m&&r.s?.find(k=>jel(m,k)),z=Math.abs(t.jel[k][3]);
      return[{c:r.c,b:[biz(t,k),...(s?[biz(m,s)]:[])],p:proba(k,i),z,ketto:!!s,k:[k,...(s?[s]:[])],r:r.r||r0,m:{t:t===mi?+miId:+okId,k,v:t.jel[k].slice(0,2),c:t.jel[k][2]},sor:(i<0?0:10)+z+(s?m.jel[s][3]:0)}]})
    .sort((a,b)=>b.sor-a.sor).slice(0,DB);
  const tam=szed(TAMADAS,ok,mi,'tam'),ved=szed(VEDEKEZES,ok,mi,'ved');
  const volt=new Set([...tam,...ved].filter(j=>j.ketto).map(j=>j.k[1])),sajat=szed(SAJAT.map(r=>({...r,k:r.k.filter(k=>!volt.has(k))})),mi,null,'tam');

  // játékosok
  const jat=[],nev=j=>`${j.n||'név nélkül'} (${j.s})`,z=v=>v||0;
  const me=(j,t,f)=>({t:t===mi?+miId:+okId,j:j.id,f,v:[z(j.o[f]),j.o.m]});
  const szaz=(v,n)=>v!=null&&n>=MIN_ESET;
  for(const[t,ellen]of[[ok,true],[mi,false]]){const tg=z(t.o.g),tk=t.jatekosok.reduce((s,j)=>s+z(j.o.ki),0);
    for(const j of t.jatekosok)for(const k of j.jel||[]){const m=j.o.m;
      if(k==='gol'&&ellen&&szaz(...P.gol))jat.push({id:j.id,t:0,r:'ved',m:me(j,t,'g'),c:`Fogjátok szorosan: ${nev(j)}`,b:[`${t.r}: ${j.o.g} gól ${m} meccsen, a csapat góljainak ${pc(j.o.g/tg)}-a.`],p:`Az ilyen játékosok a következő meccsen is a csapat góljainak átlagosan ${pc(P.gol[0])}-át lőtték (${P.gol[1]} eset).`});
      if(k==='har'&&ellen&&szaz(...P.har))jat.push({id:j.id,t:0,r:'ved',m:me(j,t,'ki'),c:`Szereljetek tisztán ellene: ${nev(j)}`,b:[`${t.r}: ${j.o.ki} kiharcolt kiállítás és büntető ${m} meccsen, a csapaténak ${pc(j.o.ki/tk)}-a.`],p:`Az ilyen játékosok a következő meccsen is a csapat kiharcolt kiállításainak és büntetőinek átlagosan ${pc(P.har[0])}-át hozták (${P.har[1]} eset).`});
      if(k==='kip'&&szaz(...P.kip)&&P.kip[0]>=1.5*P.kip[2])jat.push({id:j.id,t:ellen?1:2,r:ellen?'tam':'ved',m:me(j,t,'k'),c:ellen?`Hamar kipontozódhat: ${nev(j)}`:`Vigyázzatok a személyi hibáira: ${nev(j)}`,b:[`${t.r}: ${m} meccsből ${j.o.k3} alkalommal jutott el a harmadik személyi hibáig.`],p:`Az ilyen játékosok a következő meccsek ${pc(P.kip[0])}-án pontozódtak ki, az összes játékos ${pc(P.kip[2])}-án (${P.kip[1]} eset).`})}}
  jat.sort((a,b)=>a.t-b.t);
  return{keves:[mi,ok].filter(t=>t.m<5),tam,ved,sajat,jat};
}
return{keszit,LEIR,NEV,TAMADAS,VEDEKEZES,SAJAT};
})();
