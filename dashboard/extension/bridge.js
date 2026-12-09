// Runs on the Талбар dashboard pages only. The dashboard's «Идэвхжүүлэх» switch turns the
// extension on or off; the page and this script talk through attributes on <html> and DOM events:
//   page → extension: data-talbar-want="on"|"off", then the "talbar-extension-toggle" event
//   extension → page: data-talbar-ext="on"|"off" (missing = not installed), then "talbar-extension-state"
(()=>{
 if(!document.querySelector('meta[name="talbar-root"]'))return;   // not a Талбар page
 const html=document.documentElement;
 html.dataset.talbarExtVersion=chrome.runtime.getManifest().version;
 const show=enabled=>{html.dataset.talbarExt=enabled?"on":"off";document.dispatchEvent(new Event("talbar-extension-state"))};
 chrome.storage.local.get("enabled").then(({enabled=false})=>show(enabled));
 chrome.storage.onChanged.addListener((changes,area)=>{if(area==="local"&&"enabled" in changes)show(!!changes.enabled.newValue)});
 document.addEventListener("talbar-extension-toggle",()=>{
   const want=html.dataset.talbarWant;
   if(want==="on"||want==="off")chrome.storage.local.set({enabled:want==="on"});
 });
})();
