/* Inicio de sesión primero: no depende de librerías visuales. */
(function(){
  var doc=document, msg=doc.getElementById("loginMessage"), form=doc.getElementById("loginForm"), retry=doc.getElementById("loginRetry"), mod=doc.getElementById("opsAppModule");
  var android=/Android/i.test(navigator.userAgent||""), mobile=window.matchMedia("(max-width: 760px)").matches;
  if(android||mobile){doc.documentElement.classList.add("ops-lite","effects-paused");}
  function show(text){if(window.tfLoginReady)return;msg.textContent=text;retry.hidden=false;}
  form.addEventListener("submit",function(e){if(!window.tfLoginReady)e.preventDefault();});
  if(!("noModule" in doc.createElement("script"))){show("Este navegador no es compatible. Abre el enlace en Google Chrome actualizado.");return;}
  mod.addEventListener("error",function(){show("No pudimos cargar el acceso. Revisa internet, abre en Chrome y pulsa Recargar acceso.");});
  var timer=window.setTimeout(function(){show("La conexión está tardando. Revisa internet o pulsa Recargar acceso.");},12000);
  window.tfSetLoginReady=function(){
    window.clearTimeout(timer);window.tfLoginReady=true;retry.hidden=true;
    if(!android&&!mobile&&!window.matchMedia("(prefers-reduced-motion: reduce)").matches){
      var visual=doc.createElement("script");visual.type="module";visual.src="./atmosphere.js?v=final-20261111-1";doc.head.appendChild(visual);
    }
  };
})();
