fetch('config.json',{cache:'no-cache'}).then(r=>r.json()).then(c=>{for(const k of ['adatkezelo','kapcsolat'])document.getElementById(k).textContent=c[k]||'(kitöltés alatt)'});
