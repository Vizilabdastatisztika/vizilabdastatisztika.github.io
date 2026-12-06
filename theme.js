// Világos/sötét kapcsoló (.theme gomb). A dashboard.py illeszti be mindkét sablon <head> részébe a __THEME_JS__ jel helyére,
// így a megjegyzett mód már az első kirajzoláskor érvényes. Alapból a készülék beállítása számít; csak az ettől eltérő választást jegyzi meg.
{
  const KEY='vl-theme',root=document.documentElement,sys=matchMedia('(prefers-color-scheme: dark)');
  const read=()=>{try{return localStorage.getItem(KEY)}catch(e){return null}};
  const dark=()=>root.dataset.theme?root.dataset.theme==='dark':sys.matches;
  const sync=()=>{for(const b of document.querySelectorAll('.theme'))b.setAttribute('aria-pressed',dark());document.dispatchEvent(new Event('vl-theme'))};
  const apply=t=>{if(t==='dark'||t==='light')root.dataset.theme=t;else delete root.dataset.theme;sync()};
  apply(read());
  document.addEventListener('DOMContentLoaded',sync);
  sys.addEventListener('change',sync);
  addEventListener('storage',e=>{if(e.key===KEY||e.key===null)apply(read())});
  document.addEventListener('click',e=>{if(!e.target.closest?.('.theme'))return;
    const want=!dark(),t=want===sys.matches?null:want?'dark':'light';
    try{t?localStorage.setItem(KEY,t):localStorage.removeItem(KEY)}catch(e){}
    apply(t)});
}
