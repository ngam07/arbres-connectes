import { getStudent } from "@/lib/auth/dal";
import { getLang } from "@/lib/i18n/server";
import { dirOf, translator } from "@/lib/i18n/core";
import { app } from "@/lib/i18n/dict/app";
import { common } from "@/lib/i18n/dict/common";

/**
 * Page hors-ligne AUTONOME (HTML + petit script, sans dépendance au JavaScript de Next).
 * Le service worker la garde en cache et la sert quand un QR code jamais ouvert
 * est scanné sans réseau : le collégien peut quand même noter son arrosage,
 * qui part dans la file IndexedDB (même format que src/components/app/offline-queue.ts).
 * Le serveur re-vérifiera tout (parrain, jeton, canWater) à l'envoi.
 */
export async function GET() {
  const student = await getStudent();
  if (!student) {
    return new Response(null, { status: 307, headers: { Location: "/app/login" } });
  }
  const lang = await getLang();
  const t = translator(app, lang);
  const c = translator(common, lang);
  const L = {
    title: t("offline"),
    help: t("offlinePageHelp"),
    noToken: t("offlineNoToken"),
    quantity: t("quantity"),
    litersDefault: t("litersDefault"),
    photo: t("photoOptional"),
    submit: t("iWatered"),
    saved: t("queuedOk"),
    errLiters: t("errLiters"),
    error: t("errGeneric"),
    home: t("backHome"),
    appName: c("appName"),
  };
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const data = JSON.stringify({ studentId: student.id, L }).replace(/</g, "\\u003c");

  const html = `<!DOCTYPE html>
<html lang="${lang}" dir="${dirOf(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#16a34a">
<title>${esc(L.title)} · ${esc(L.appName)}</title>
<style>
  body{margin:0;font-family:system-ui,sans-serif;background:#f7faf7;color:#14281d}
  main{max-width:28rem;margin:0 auto;padding:1.25rem}
  .badge{display:inline-block;background:#f59e0b;color:#fff;border-radius:999px;padding:.35rem .9rem;font-weight:600}
  h1{font-size:1.6rem;margin:.8rem 0 .4rem}
  p{font-size:1.1rem;line-height:1.5}
  label{display:block;font-size:1.1rem;font-weight:600;margin-top:1rem}
  input{display:block;width:100%;box-sizing:border-box;margin-top:.4rem;font-size:1.3rem;padding:.8rem;border:2px solid #d1d5db;border-radius:1rem;background:#fff}
  button{display:block;width:100%;margin-top:1.4rem;font-size:1.5rem;font-weight:700;padding:1.1rem;border:0;border-radius:1rem;background:#16a34a;color:#fff}
  .msg{margin-top:1rem;padding:1rem;border-radius:1rem;font-weight:600}
  .ok{background:#dcfce7;color:#14532d}.err{background:#fee2e2;color:#991b1b}
  a{display:block;margin-top:1.2rem;text-align:center;color:#166534;font-size:1.1rem;font-weight:600}
</style>
</head>
<body>
<main>
  <span class="badge">${esc(L.title)}</span>
  <h1>${esc(L.appName)}</h1>
  <p id="help">${esc(L.help)}</p>
  <form id="f" hidden>
    <label>${esc(L.quantity)}<input name="liters" type="number" inputmode="decimal" step="0.5" min="0.5" max="200" placeholder="${esc(L.litersDefault)}" dir="ltr"></label>
    <label>${esc(L.photo)}<input name="photo" type="file" accept="image/*" capture="environment"></label>
    <button type="submit">${esc(L.submit)}</button>
  </form>
  <div id="msg"></div>
  <a href="/app">${esc(L.home)}</a>
</main>
<script>
(function(){
  var D=${data};
  var m=location.pathname.match(/^\\/t\\/([A-Za-z0-9_-]{1,64})$/);
  var token=m?m[1]:new URLSearchParams(location.search).get("t");
  var f=document.getElementById("f"),msg=document.getElementById("msg");
  function show(text,ok){msg.className="msg "+(ok?"ok":"err");msg.textContent=text;}
  if(!token||!/^[A-Za-z0-9_-]{1,64}$/.test(token)){show(D.L.noToken,false);return;}
  f.hidden=false;
  function openDb(){return new Promise(function(res,rej){var r=indexedDB.open("ac-offline",1);
    r.onupgradeneeded=function(){var db=r.result;
      if(!db.objectStoreNames.contains("waterings"))db.createObjectStore("waterings",{keyPath:"clientUuid"});
      if(!db.objectStoreNames.contains("meta"))db.createObjectStore("meta");};
    r.onsuccess=function(){res(r.result)};r.onerror=function(){rej(r.error)};});}
  function shrink(file){
    if(!file||!window.createImageBitmap)return Promise.resolve(file||null);
    return createImageBitmap(file).then(function(b){var s=Math.min(1,1600/Math.max(b.width,b.height));
      var c=document.createElement("canvas");c.width=Math.round(b.width*s);c.height=Math.round(b.height*s);
      c.getContext("2d").drawImage(b,0,0,c.width,c.height);
      return new Promise(function(r){c.toBlob(function(x){r(x||file)},"image/jpeg",0.82)});}).catch(function(){return file;});}
  f.addEventListener("submit",function(e){
    e.preventDefault();
    var liters=f.liters.value.trim();
    if(liters&&!(Number(liters)>=0.5&&Number(liters)<=200)){show(D.L.errLiters,false);return;}
    var file=f.photo.files&&f.photo.files[0];
    shrink(file&&file.size?file:null).then(function(photo){
      var item={clientUuid:crypto.randomUUID(),token:token,liters:liters||null,clientTime:new Date().toISOString(),
        photo:photo,studentId:D.studentId,createdAt:Date.now()};
      return openDb().then(function(db){return new Promise(function(res,rej){
        var tx=db.transaction(["waterings","meta"],"readwrite");
        tx.objectStore("waterings").put(item);tx.objectStore("meta").put(D.studentId,"studentId");
        tx.oncomplete=function(){db.close();res()};tx.onerror=function(){db.close();rej(tx.error)};});});
    }).then(function(){
      f.hidden=true;show(D.L.saved,true);
      if(navigator.serviceWorker)navigator.serviceWorker.ready.then(function(r){if(r.sync)r.sync.register("ac-waterings").catch(function(){});});
    }).catch(function(){show(D.L.error,false);});
  });
})();
</script>
</body>
</html>`;

  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-cache" },
  });
}
