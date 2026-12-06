// Névtelen látogatottság-mérés. A dashboard.py illeszti be mindkét sablonba a __COUNT_JS__ jel helyére; a fogadó oldal kódja: szamlalo/.
// Csak a bajnokságot, a nézet típusát, a forrásoldal nevét és azt küldi, hogy telefon-e. Azt nem, hogy melyik csapatról, meccsről vagy
// játékosról van szó. Helyben megnyitva, és ha a böngésző a követés tiltását kéri (Global Privacy Control), nem küld semmit.
const Count=(()=>{
  const URL_='https://vizilabda-szamlalo.vizilabdastat.workers.dev/h',on=location.hostname==='vizilabdastatisztika.github.io'&&!navigator.globalPrivacyControl;
  let last='',r='';try{r=new URL(document.referrer).hostname.replace(/^www\./,'')}catch(e){}if(r===location.hostname)r='';
  return{hit(c,v){if(!on||last===v)return;last=v;try{navigator.sendBeacon(URL_,JSON.stringify({c:String(c),v,r,m:matchMedia('(max-width:760px)').matches}))}catch(e){}r=''}}
})();
