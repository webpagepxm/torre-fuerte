// TORRE FUERTE · Operación V1 · Supabase Auth + RLS
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.95.0/+esm";
import {
  readLines,
  persistLines,
  validateLines,
  totalCents,
  lineTotal,
  saveError,
} from "./service-lines.mjs?v=unslop-20261111-1";
const $ = (id) => document.getElementById(id);
function newUuid(){
  if(typeof crypto.randomUUID==="function")return crypto.randomUUID();
  const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
  const h=Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
  return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20);
}

// La dirección de correo de Auth nunca forma parte del código público.
const STAFF_USERNAME = "mecanicolider";
const TOUR_SEEN_KEY = "tf-portal-recorrido-v1";
const cfg = window.TF_CONFIG || {};
const configured =
  /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(cfg.supabaseUrl || "") &&
  typeof cfg.supabasePublishableKey === "string" &&
  cfg.supabasePublishableKey.length > 25;
const db = configured
  ? createClient(cfg.supabaseUrl, cfg.supabasePublishableKey)
  : null;
let finState=null,finBusy=false,cashBusy=false,cashVersion=0,commercialOrder=null,commercialState=null,commercialVersion=0,financeListLimit=30,cashEligible=null,cashListVersion=0;
let records = [],
  grid = null,
  calendar = null,
  selected = null,
  serviceLines = [];
let currentUser = null;
let recordsLoaded = false;
let recordsFailed = false;
const mobileCalendar = matchMedia("(max-width: 760px)");
let savedLines = [],
  linesLoaded = false,
  linesDirty = false,
  savingLines = false;
let orderLoadVersion = 0,
  mobileLimit = 10,
  documentBusy = false,
  savingOrder = false;
const states = {
  pendiente: "Pendiente",
  confirmada: "Confirmada",
  en_reparacion: "En reparación",
  lista: "Lista",
  entregada: "Entregada",
  cancelada: "Cancelada",
};
const currency = (value) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(
    Number(value) || 0,
  );
const formatDate = (input) => {
  const p = String(input || "")
    .slice(0, 10)
    .split("-");
  return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : input || "—";
};
const value = (obj, field) => String(obj[field] ?? "");
function message(content, bad = false) {
  $("statusMessage").textContent = content;
  $("statusMessage").className = content ? "alert" + (bad ? " err" : "") : "";
}
function showOrderFeedback(target, content, bad = false) {
  const node = $(target);
  node.textContent = content;
  node.className = "inline-feedback" + (bad ? " is-error" : "");
  node.hidden = !content;
}
// El foco nativo no descuenta las barras fijas de un diálogo. Mantener el
// campo fuera de ellas también cuando el teclado reduce el área visible.
function revealDialogField() {
  const field = document.activeElement;
  if (!field?.matches("input,select,textarea")) return;
  const dialog = field.closest("dialog[open]");
  if (!dialog) return;
  const frame = dialog.getBoundingClientRect();
  const top =
    dialog.querySelector(".dialoghead").getBoundingClientRect().bottom + 12;
  const actions = dialog.querySelector(".dialogactions");
  const viewportBottom = window.visualViewport
    ? visualViewport.offsetTop + visualViewport.height
    : innerHeight;
  const bottom =
    Math.min(
      actions?.getBoundingClientRect().top ?? frame.bottom,
      viewportBottom,
    ) - 12;
  const box = field.getBoundingClientRect();
  if (box.bottom > bottom) dialog.scrollTop += box.bottom - bottom;
  else if (box.top < top) dialog.scrollTop -= top - box.top;
}
document.addEventListener("focusin", revealDialogField);
window.visualViewport?.addEventListener("resize", revealDialogField);
function textRow(parent, title, content) {
  const p = document.createElement("p"),
    strong = document.createElement("strong");
  strong.textContent = title;
  p.append(strong, document.createTextNode(" "+String(content ?? "—")));
  parent.append(p);
  return p;
}
function updateConnectionState() {
  $("connectionMessage").hidden = navigator.onLine || !currentUser;
  $("connectionMessage").textContent =
    "Sin conexión. La lista puede estar desactualizada; los cambios necesitan internet para guardarse.";
}
window.addEventListener("offline", updateConnectionState);
window.addEventListener("online", () => {
  updateConnectionState();
  if (currentUser)
    message("La conexión volvió. Pulsa Actualizar para consultar las órdenes.");
});
function todayLocal() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const data = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return data.year + "-" + data.month + "-" + data.day;
}
async function loginStaff(username, password) {
  if (!db || !configured) throw Error("No se ha configurado la base de datos.");
  const baseUrl = cfg.supabaseUrl.endsWith("/")
    ? cfg.supabaseUrl.slice(0, -1)
    : cfg.supabaseUrl;
  if (navigator.onLine === false) throw Error("Sin internet. Conéctate y vuelve a intentar.");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  let response;
  try {
  response = await fetch(baseUrl + "/functions/v1/tf-staff-login", {
    signal: controller.signal,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: cfg.supabasePublishableKey,
    },
    cache: "no-store",
    body: JSON.stringify({ username, password }),
  });
  } catch (error) {
    throw Error(error && error.name === "AbortError" ? "La conexión tardó demasiado. Intenta nuevamente." : "No se pudo conectar. Revisa internet o abre en Chrome.");
  } finally { clearTimeout(timeout); }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.access_token || !payload.refresh_token) {
    throw Error(
      response.status === 401
        ? "Usuario o contraseña incorrectos."
        : response.status === 429
          ? "Demasiados intentos. Intenta de nuevo en 15 minutos."
          : "No se pudo iniciar sesión. Verifica la conexión.",
    );
  }
  const { error } = await db.auth.setSession({
    access_token: payload.access_token,
    refresh_token: payload.refresh_token,
  });
  if (error) throw error;
}
async function hasAccess() {
  if (!db) return false;
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) return false;
  const { data: role, error: roleError } = await db
    .from("tf_staff")
    .select("user_id")
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (roleError || !role) {
    $("loginMessage").textContent = "Esta cuenta no tiene acceso al taller.";
    await db.auth.signOut();
    return false;
  }
  currentUser = data.user;
  return true;
}
async function enter() {
  if (!(await hasAccess())) return false;
  $("gate").hidden = true;
  $("workspace").hidden = false;
  document.documentElement.classList.add("ops-signed-in");
  $("signout").hidden = false;
  $("accountMenu").hidden = false;
  $("restartTour").hidden = false;
  $("changePass").hidden = false;
  $("password").value = "";
  updateConnectionState();
  $("workspaceDate").textContent = new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
  await loadRecords();
  return true;
}
function leave() {
  currentUser = null;
  records = [];
  recordsLoaded = false;
  recordsFailed = false;
  selected = null;
  serviceLines = [];
  savedLines = [];
  orderLoadVersion++;
  document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
  grid?.clearData();
  calendar?.removeAllEvents();
  $("mobileOrders").replaceChildren();
  $("todayOrders").replaceChildren();
  clearCommercial();finState=null;
  if($("ordersSection").hidden){document.querySelector('[data-tab="orders"]').click();}
  $("gate").hidden = false;
  $("workspace").hidden = true;
  document.documentElement.classList.remove("ops-signed-in");
  $("signout").hidden = true;
  $("accountMenu").hidden = true;
  $("accountMenu").open = false;
  $("restartTour").hidden = true;
  $("changePass").hidden = true;
  updateConnectionState();
}
$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!db) return;
  const submit = $("loginForm").querySelector("button");
  submit.disabled = true;
  submit.textContent = "Entrando…";
  $("loginMessage").textContent = "Verificando acceso…";
  try {
    const username = $("username").value.trim().toLocaleLowerCase("es-MX");
    if (username !== STAFF_USERNAME) throw Error("Usuario no válido.");
    await loginStaff(username, $("password").value);
    if (!(await enter())) {
      if (!$("loginMessage").textContent || $("loginMessage").textContent === "Verificando acceso…")
        $("loginMessage").textContent = "No autorizado para este taller.";
    } else $("loginMessage").textContent = "";
  } catch (error) {
    $("loginMessage").textContent =
      error?.message ||
      "No se pudo iniciar sesión. Revisa tus datos y conexión.";
  } finally {
    submit.disabled = false;
    submit.textContent = "Entrar al portal";
  }
});
$("signout").addEventListener("click", async () => {
  if (db) await db.auth.signOut();
  leave();
});

document.addEventListener("click", (event) => {
  if ($("accountMenu").open && !$("accountMenu").contains(event.target))
    $("accountMenu").open = false;
});
document.addEventListener("keydown", (event) => {
  if (
    event.key === "Escape" &&
    $("accountMenu").open &&
    !document.querySelector("dialog[open]")
  ) {
    $("accountMenu").open = false;
    $("accountMenu").querySelector("summary").focus();
  }
});
async function startWelcomeTour(auto = false) {
  const user = currentUser;
  try { await ensureTourAssets(); } catch {}
  if (!user || user !== currentUser) return;
  const driverFactory = window.driver?.js?.driver;
  if (typeof driverFactory !== "function") {
    if (!auto)
      message(
        "La guía interactiva no pudo cargarse. Revisa la conexión a internet.",
        true,
      );
    return;
  }
  // Todas las referencias de la guía apuntan a controles visibles, aun con cero solicitudes.
  document.querySelector('[data-tab="orders"]')?.click();
  const tour = driverFactory({
    showProgress: true,
    animate: !matchMedia("(prefers-reduced-motion: reduce)").matches,
    allowClose: true,
    nextBtnText: "Siguiente",
    prevBtnText: "Atrás",
    doneBtnText: "Terminar",
    progressText: "Paso {{current}} de {{total}}",
    steps: [
      {
        element: ".workspacehead",
        popover: {
          title: "Bienvenido a tu taller",
          description:
            "Aquí encuentras las motos registradas, su estado y las solicitudes del día.",
        },
      },
      {
        element: "#newOrder",
        popover: {
          title: "Crear una orden",
          description:
            "Usa este botón cuando una moto llegue directamente al taller. Ingresa cliente, moto y servicio; el folio se crea automáticamente.",
        },
      },
      {
        element: ".activity-summary",
        popover: {
          title: "Cada moto, en su etapa",
          description:
            "Estos números vienen de tus órdenes. Toca un estado para ver solo las motos que necesitan esa atención.",
        },
      },
      {
        element: '[data-tab="orders"]',
        popover: {
          title: "Todas tus órdenes",
          description:
            "Abre la tabla de órdenes para ver datos, modificar estados y generar documentos.",
        },
      },
      {
        element: "#search",
        popover: {
          title: "Encontrar un cliente",
          description:
            "Busca por folio, nombre, teléfono o motocicleta. También puedes filtrar por fecha y estado.",
        },
      },
      {
        element: "#exportCsv",
        popover: {
          title: "Guardar una lista",
          description:
            "Descarga un archivo compatible con Excel. Solo exporta las órdenes visibles según los filtros.",
        },
      },
      {
        element: '[data-tab="calendar"]',
        popover: {
          title: "Tu calendario",
          description:
            "Cambia a Calendario para consultar las fechas solicitadas. Recuerda confirmar las citas antes de recibir la moto.",
        },
      },
      {
        element: "#refresh",
        popover: {
          title: "Actualizar información",
          description:
            "Pulsa aquí para cargar nuevas citas. En el detalle de una orden puedes imprimir la comanda y crear la nota PDF.",
        },
      },
      {
        element: "#restartTour",
        popover: {
          title: "Vuelve cuando quieras",
          description:
            "Con este botón puedes repetir la guía todas las veces que necesites. ¡Listo!",
        },
      },
    ],
  });
  try {
    tour.drive();
    localStorage.setItem(TOUR_SEEN_KEY, "1");
  } catch {
    if (!auto) message("No fue posible iniciar la guía.", true);
  }
}
$("restartTour").addEventListener("click", () => startWelcomeTour());
$("changePass").addEventListener("click", () => {
  $("changePasswordForm").reset();
  $("passwordFeedback").textContent = "";
  $("accountMenu").open = false;
  $("passwordDialog").showModal();
});
$("changePasswordForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!db || !currentUser) return;
  const current = $("currentPassword").value;
  const next = $("newPassword").value;
  const feedback = $("passwordFeedback");
  feedback.textContent = "";
  if (next.length < 12 || /^\d+$/.test(next)) {
    feedback.textContent =
      "Usa al menos 12 caracteres y combina palabras, letras o símbolos. Evita claves solo numéricas.";
    return;
  }
  if (next !== $("confirmNewPassword").value) {
    feedback.textContent = "La confirmación no coincide.";
    return;
  }
  if (current === next) {
    feedback.textContent = "La nueva contraseña debe ser distinta a la actual.";
    return;
  }
  const button = event.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    // Revalidar la clave vigente antes de intentar cambiarla.
    try {
      await loginStaff(STAFF_USERNAME, current);
    } catch {
      throw Error("La contraseña actual es incorrecta.");
    }
    const { error } = await db.auth.updateUser({ password: next });
    if (error)
      throw Error(
        "Supabase no permitió cambiar la contraseña. Inténtalo de nuevo.",
      );
    await db.auth.signOut();
    $("passwordDialog").close();
    leave();
    $("loginMessage").textContent =
      "Contraseña actualizada. Vuelve a entrar con tu nueva clave.";
    $("password").value = "";
  } catch (error) {
    feedback.textContent =
      error?.message || "No se pudo guardar la contraseña.";
  } finally {
    button.disabled = false;
  }
});

function syncWebPendingVisibility(){
 const count=records.filter(r=>r.source==="web"&&r.status==="pendiente").length;
 const isOrders=$("ordersTab").getAttribute("aria-selected")==="true";
 $("webPendingSection").hidden=!isOrders||!count;
 const badge=$("ordersWebBadge");badge.textContent=count>99?"99+":String(count);badge.hidden=!count;
 $("ordersTab").setAttribute("aria-label",count?"Órdenes · "+count+" solicitudes web por aprobar":"Órdenes");
}
function renderActivity() {
  const pendingWeb = records.filter(r => r.source === "web" && r.status === "pendiente");
  $("webPendingCount").textContent = String(pendingWeb.length);
  syncWebPendingVisibility();
  const pendingHolder = $("webPendingList");
  pendingHolder.replaceChildren();
  if (!pendingWeb.length) pendingHolder.textContent = "No hay solicitudes web pendientes.";
  for (const record of pendingWeb) {
    const button = document.createElement("button");
    button.type="button";button.className = "web-pending-row";
    const copy=document.createElement("span");copy.className="web-pending-copy";
    const title=document.createElement("strong");title.textContent=record.motorcycle;
    const meta=document.createElement("small");meta.textContent=record.folio+" · "+formatDate(record.requested_date);
    const detail=document.createElement("small");detail.textContent=webCustomerHistory(record,records).label;
    copy.append(title,meta,detail);const arrow=document.createElement("span");arrow.textContent="›";arrow.setAttribute("aria-hidden","true");button.append(copy,arrow);
    button.addEventListener("click", () => openOrder(record.id));
    pendingHolder.append(button);
  }
  $("kpiAll").textContent = String(records.length);
  for (const [id, state] of [
    ["kpiPending", "pendiente"],
    ["kpiConfirmed", "confirmada"],
    ["kpiWorking", "en_reparacion"],
    ["kpiReady", "lista"],
  ]) {
    $(id).textContent = String(
      records.filter((r) => r.status === state).length,
    );
  }
  const today = records.filter(
    (r) =>
      r.requested_date === todayLocal() &&
      !["cancelada", "entregada"].includes(r.status),
  );
  $("todayCount").textContent = today.length
    ? today.length + (today.length === 1 ? " solicitud" : " solicitudes")
    : "Sin solicitudes";
  const holder = $("todayOrders");
  holder.replaceChildren();
  if (!today.length) {
    const p = document.createElement("p");
    p.className = "empty-state";
    p.textContent = "No hay citas solicitadas para hoy.";
    // TF_RULO_ART_V1: mostrar arte únicamente después de cargar correctamente.
    if (recordsLoaded && !recordsFailed) {
      const wrap = document.createElement("div");
      wrap.className = "ops-mini-empty";
      const picture = document.createElement("picture");
      picture.setAttribute("aria-hidden", "true");
      const source = document.createElement("source");
      source.type = "image/webp";
      source.srcset = "../assets/ops/rulo-sin-solicitudes.webp";
      const img = document.createElement("img");
      img.src = "../assets/ops/rulo-sin-solicitudes.png";
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      img.width = 112;
      img.height = 112;
      picture.append(source, img);
      wrap.append(picture, p);
      holder.append(wrap);
    } else holder.append(p);
  }
  today.slice(0, 3).forEach((record) => {
    const button = document.createElement("button");
    button.className = "day-order";
    const folio = document.createElement("small");
    folio.textContent = record.folio;
    const moto = document.createElement("strong");
    moto.textContent = record.motorcycle;
    const detail = document.createElement("span");
    detail.textContent =
      (states[record.status] || record.status) + " · " + record.requested_slot;
    button.append(folio, moto, detail);
    button.addEventListener("click", () => openOrder(record.id));
    holder.append(button);
  });
}
document.querySelectorAll("[data-state]").forEach((button) =>
  button.addEventListener("click", () => {
    document.querySelector('[data-tab="orders"]').click();
    $("filterStatus").value = button.dataset.state;
    grid?.setFilter(filterRow);
    renderMobileOrders();
    $("ordersSection").scrollIntoView({ block: "start", behavior: "instant" });
  }),
);

async function loadRecords() {
  const user = currentUser;
  if (!user) return;
  $("refresh").disabled = true;
  $("refresh").querySelector(".refresh-label").textContent = "Actualizando…";
  $("refresh").setAttribute("aria-label", "Actualizando órdenes");
  $("ordersSection").setAttribute("aria-busy", "true");
  try {
    const { data, error } = await db
      .from("tf_requests")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1000);
    if (currentUser !== user) return;
    if (error) {
      throw error;
    }
    records = data || [];
    recordsLoaded = true;
    recordsFailed = false;
    if(!$("customersSection").hidden) renderUnlinkedCustomerOrders();
    renderActivity();
    if(!$("financeSection").hidden&&!commercialOrder)renderFinanceOrders();
    renderMobileOrders();
    renderGrid();
    if (calendar || !$("calendarSection").hidden) renderCalendar();
    if (!recordsFailed)
      message(
        records.length === 1000
          ? "Se muestran las últimas 1000 órdenes; los contadores corresponden a esa lista."
          : "",
      );
  } catch {
    recordsFailed = true;
    renderMobileOrders();
    message(
      recordsLoaded
        ? "No pudimos actualizar. Se conserva la última lista cargada; pulsa Actualizar para reintentar."
        : "No pudimos consultar las órdenes. Revisa la conexión y pulsa Actualizar para reintentar.",
      true,
    );
  } finally {
    $("refresh").disabled = false;
    $("refresh").querySelector(".refresh-label").textContent = "Actualizar";
    $("refresh").setAttribute("aria-label", "Actualizar órdenes");
    $("ordersSection").setAttribute("aria-busy", "false");
  }
}
function filterRow(row) {
  const term = $("search").value.trim().toLocaleLowerCase("es");
  const matches =
    !term ||
    ["folio", "client_name", "client_phone", "motorcycle", "service"].some(
      (k) => value(row, k).toLocaleLowerCase("es").includes(term),
    );
  return (
    matches &&
    (!$("filterStatus").value || row.status === $("filterStatus").value) &&
    (!$("filterDate").value || row.requested_date === $("filterDate").value)
  );
}
// Las librerías visuales no son requisito para iniciar sesión.
const isAndroid = /Android/i.test(navigator.userAgent || "");
const lightOrders = () => mobileCalendar.matches || isAndroid;
const assetPromises = new Map();
function loadOptionalAsset(url, style=false) {
  if (!assetPromises.has(url)) {
    const promise = new Promise((resolve,reject)=>{
      const element=document.createElement(style?"link":"script");
      if(style){element.rel="stylesheet";element.href=url;}else{element.src=url;element.async=true;}
      const timer=setTimeout(()=>{element.remove();reject(Error("Carga agotada"));},18000);
      element.onload=()=>{clearTimeout(timer);resolve();};
      element.onerror=()=>{clearTimeout(timer);element.remove();reject(Error("Recurso no disponible"));};
      document.head.append(element);
    }).catch(error=>{assetPromises.delete(url);throw error;});
    assetPromises.set(url,promise);
  }
  return assetPromises.get(url);
}
function ensureTourAssets(){
  return Promise.all([loadOptionalAsset("https://cdn.jsdelivr.net/npm/driver.js@1.10.2/dist/driver.css",true),loadOptionalAsset("https://cdn.jsdelivr.net/npm/driver.js@1.10.2/dist/driver.js.iife.js")]);
}
let gridLoading=false;
function ensureDesktopGrid(){
  if(lightOrders()||!currentUser||gridLoading)return;
  if(window.Tabulator){renderGrid();return;}
  gridLoading=true;const user=currentUser;
  Promise.all([loadOptionalAsset("https://cdn.jsdelivr.net/npm/tabulator-tables@6.3.1/dist/css/tabulator.min.css",true),loadOptionalAsset("https://cdn.jsdelivr.net/npm/tabulator-tables@6.3.1/dist/js/tabulator.min.js")]).then(()=>{
    if(currentUser===user&&!lightOrders())renderGrid();
  }).catch(()=>{ /* La lista ligera permanece disponible. */ }).finally(()=>{gridLoading=false;});
}
function renderGrid() {
  const section=$("ordersSection");
  if(lightOrders()||!window.Tabulator){section.classList.add("orders-light");if(!lightOrders())ensureDesktopGrid();return;}
  section.classList.remove("orders-light");
  if (!grid) {
    grid = new Tabulator("#ordersTable", {
      data: records,
      layout: "fitColumns",
      responsiveLayout: "collapse",
      pagination: true,
      paginationSize: 10,
      paginationElement: $("ordersPagination"),
      placeholder:
        "Sin órdenes para estos filtros. Puedes limpiarlos o recibir una moto.",
      paginationCounter: "rows",
      locale: "es",
      langs: {
        es: {
          pagination: {
            first: "Primera",
            last: "Última",
            prev: "Anterior",
            next: "Siguiente",
            counter: {
              showing: "Mostrando",
              of: "de",
              rows: "órdenes",
              pages: "páginas",
            },
          },
        },
      },
      columns: [
        {
          title: "Folio",
          field: "folio",
          responsive: 0,
          minWidth: 110,
          width: 140,
          formatter: "plaintext",
        },
        {
          title: "Motocicleta",
          field: "motorcycle",
          responsive: 0,
          minWidth: 155,
          formatter: "plaintext",
        },
        {
          title: "Cliente",
          field: "client_name",
          minWidth: 130,
          formatter: "plaintext",
        },
        {
          title: "Fecha",
          field: "requested_date",
          width: 125,
          formatter: (cell) => formatDate(cell.getValue()),
        },
        {
          title: "Estado",
          field: "status",
          width: 150,
          formatter: (cell) => stateBadge(cell.getValue()),
        },
        {
          title: "Abrir",
          responsive: 0,
          width: 86,
          headerSort: false,
          formatter: () => {
            const b = document.createElement("button");
            b.textContent = "Abrir";
            b.type = "button";
            return b;
          },
          cellClick: (_, cell) => openOrder(cell.getRow().getData().id),
        },
      ],
    });
    const labelGrid = () => {
      $("ordersTable").setAttribute(
        "aria-label",
        "Órdenes y solicitudes del taller",
      );
      // Tabulator 6.3.1 anida dos rowgroup en su cabecera. El contenedor interior es solo estructural.
      $("ordersTable")
        .querySelector(".tabulator-header-contents")
        ?.removeAttribute("role");
      $("ordersTable")
        .querySelector(".tabulator-tableholder")
        ?.setAttribute("role", "rowgroup");
      $("ordersTable")
        .querySelector(".tabulator-table")
        ?.setAttribute("role", "presentation");
      const names = {
        first: "Primera página",
        prev: "Página anterior",
        next: "Página siguiente",
        last: "Última página",
      };
      $("ordersPagination")
        .querySelectorAll("button[data-page]")
        .forEach((button) => {
          const name =
            names[button.dataset.page] || "Página " + button.dataset.page;
          button.setAttribute("aria-label", name);
          button.title = name;
        });
    };
    grid.on("tableBuilt", labelGrid);
    grid.on("renderComplete", labelGrid);
  } else grid.replaceData(records);
  grid.setFilter(filterRow);
  renderMobileOrders();
}
function stateBadge(state) {
  const badge = document.createElement("span");
  badge.className =
    "state-badge state--" + (Object.prototype.hasOwnProperty.call(states, state) ? state : "unknown");
  badge.textContent = states[state] || "Sin estado";
  return badge;
}
function renderMobileOrders() {
  const holder = $("mobileOrders");
  holder.replaceChildren();
  const rows = records.filter(filterRow);
  // TF_RULO_ART_V1: estados exclusivamente visuales, nunca mientras carga o falla la consulta.
  $("ordersSection").dataset.recordsState = recordsFailed
    ? "error"
    : recordsLoaded
      ? "ready"
      : "loading";
  const showEmptyOrders = recordsLoaded && !recordsFailed && !records.length;
  const showEmptySearch =
    recordsLoaded && !recordsFailed && records.length > 0 && !rows.length;
  $("opsEmptyOrders").hidden = !showEmptyOrders;
  $("opsEmptySearch").hidden = !showEmptySearch;
  $("ordersSection").classList.toggle(
    "ops-illustrated-zero",
    showEmptyOrders || showEmptySearch,
  );
  $("listCount").textContent = rows.length
    ? rows.length + (rows.length === 1 ? " orden" : " órdenes")
    : records.length
      ? "Sin coincidencias"
      : "Aún no hay órdenes";
  if (recordsFailed)
    $("listCount").textContent = recordsLoaded
      ? $("listCount").textContent + " · sin actualizar"
      : "Órdenes no disponibles";
  $("ordersLoadError").hidden = recordsLoaded || !recordsFailed;
  const activeFilters = ["filterStatus", "filterDate"].filter(
    (id) => $(id).value,
  ).length;
  $("toggleFilters").textContent = activeFilters
    ? "Filtros (" + activeFilters + ")"
    : "Filtros";
  $("toggleFilters")
    .closest(".filters")
    .classList.toggle(
      "has-filter",
      Boolean(activeFilters || $("search").value.trim()),
    );
  document.querySelectorAll("[data-state]").forEach((button) => {
    const current = button.dataset.state === $("filterStatus").value;
    button.classList.toggle("is-current", current);
    button.setAttribute("aria-pressed", String(current));
  });
  if (!rows.length && recordsLoaded) {
    const p = document.createElement("p");
    p.className = "empty-state";
    p.textContent = records.length
      ? "No encontramos esa moto. Prueba otro dato o pulsa Limpiar para quitar los filtros."
      : "Aún no hay motos registradas. Pulsa Recibir moto para crear la primera orden.";
    holder.append(p);
  }
  rows.slice(0, mobileLimit).forEach((record) => {
    const article = document.createElement("article");
    article.className = "order-card";
    const header = document.createElement("div");
    header.className = "order-card-head";
    const folio = document.createElement("strong");
    folio.textContent = record.folio;
    header.append(folio, stateBadge(record.status));
    const title = document.createElement("h3");
    title.textContent = record.motorcycle;
    const client = document.createElement("p");
    client.textContent =
      record.client_name + " · " + formatDate(record.requested_date);
    const service = document.createElement("p");
    service.textContent = record.service;
    const open = document.createElement("button");
    open.textContent = record.source === "web" && record.status === "pendiente" ? "Revisar cita" : "Abrir";
    open.setAttribute("aria-label", "Abrir orden " + record.folio);
    open.addEventListener("click", () => openOrder(record.id));
    article.append(header, title, client, service, open);
    holder.append(article);
  });
  $("moreOrders").hidden = rows.length <= mobileLimit;
}
$("moreOrders").addEventListener("click", () => {
  mobileLimit += 10;
  renderMobileOrders();
});
let calendarAssets;
function ensureCalendarAssets() {
  if (!calendarAssets) {
    const load = (src) =>
      new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = src;
        script.onload = resolve;
        script.onerror = () => {
          script.remove();
          reject(Error("Calendario no disponible"));
        };
        document.head.append(script);
      });
    calendarAssets = (async () => {
      if (!window.FullCalendar)
        await load(
          "https://cdn.jsdelivr.net/npm/fullcalendar@6.1.19/index.global.min.js",
        );
      await load(
        "https://cdn.jsdelivr.net/npm/@fullcalendar/core@6.1.19/locales/es.global.min.js",
      );
    })().catch((error) => {
      calendarAssets = null;
      throw error;
    });
  }
  return calendarAssets;
}
// El calendario presenta las mismas órdenes; no crea citas ni reserva horarios.
let calendarSelectedDay = todayLocal();
const calendarDateKey = (date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
function calendarDayRecords(key) {
  return records.filter(
    (record) => record.status !== "cancelada" && record.requested_date === key,
  );
}
function renderCalendarDay() {
  const date = new Date(calendarSelectedDay + "T12:00:00");
  $("calendarDayTitle").textContent = new Intl.DateTimeFormat("es-MX", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);
  $("calendarDayTitle").textContent =
    $("calendarDayTitle").textContent.charAt(0).toLocaleUpperCase("es") +
    $("calendarDayTitle").textContent.slice(1);
  const day = calendarDayRecords(calendarSelectedDay);
  $("calendarDayCount").textContent = recordsLoaded
    ? day.length +
      (day.length === 1 ? " orden" : " órdenes") +
      (recordsFailed ? " · sin actualizar" : "")
    : "Órdenes no disponibles";
  const holder = $("calendarDayOrders");
  holder.replaceChildren();
  if (!recordsLoaded || !day.length) {
    const empty = document.createElement("p");
    empty.className = "calendar-day-empty";
    empty.textContent = !recordsLoaded
      ? "No pudimos consultar las órdenes. Pulsa Actualizar para reintentar."
      : "No hay órdenes para este día. Elige otra fecha o usa Recibir moto para registrar una orden.";
    holder.append(empty);
  }
  for (const record of day) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "calendar-day-order";
    button.setAttribute(
      "aria-label",
      "Abrir orden " + record.folio + ", " + record.motorcycle,
    );
    const folio = document.createElement("span");
    folio.className = "calendar-order-folio";
    folio.textContent = record.folio;
    const title = document.createElement("strong");
    title.textContent = record.motorcycle;
    const client = document.createElement("span");
    client.textContent = record.client_name;
    const slot = document.createElement("span");
    slot.className = "calendar-order-slot";
    slot.textContent = "Franja: " + (record.requested_slot || "Por acordar");
    const action = document.createElement("span");
    action.className = "calendar-order-open";
    action.textContent = "Abrir orden";
    button.append(
      folio,
      title,
      client,
      stateBadge(record.status),
      slot,
      action,
    );
    button.addEventListener("click", () => openOrder(record.id));
    holder.append(button);
  }
  const counts = new Map();
  for (const record of records)
    if (record.status !== "cancelada")
      counts.set(
        record.requested_date,
        (counts.get(record.requested_date) || 0) + 1,
      );
  document.querySelectorAll(".calendar-day-number").forEach((button) => {
    const key = button.dataset.date;
    const selected = key === calendarSelectedDay;
    button.tabIndex = selected ? 0 : -1;
    button.setAttribute("aria-pressed", String(selected));
    button
      .closest(".fc-daygrid-day")
      .classList.toggle("calendar-day-selected", selected);
    const count = counts.get(key) || 0;
    button.querySelector(".calendar-day-count").textContent = count
      ? String(count)
      : "";
    button.setAttribute(
      "aria-label",
      new Intl.DateTimeFormat("es-MX", { dateStyle: "full" }).format(
        new Date(key + "T12:00:00"),
      ) +
        ", " +
        count +
        (count === 1 ? " orden" : " órdenes"),
    );
  });
}
function selectCalendarDay(key, focus = false) {
  calendarSelectedDay = key;
  if (
    calendar &&
    (key < calendarDateKey(calendar.view.currentStart) ||
      key >= calendarDateKey(calendar.view.currentEnd))
  )
    calendar.gotoDate(key);
  renderCalendarDay();
  if (focus)
    requestAnimationFrame(() =>
      document
        .querySelector('.calendar-day-number[data-date="' + key + '"]')
        ?.focus(),
    );
}
function calendarDayContent(info) {
  const key = calendarDateKey(info.date);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "calendar-day-number";
  button.dataset.date = key;
  button.tabIndex = key === calendarSelectedDay ? 0 : -1;
  const number = document.createElement("span");
  number.className = "calendar-date-value";
  number.textContent = String(info.date.getDate());
  const count = document.createElement("small");
  count.className = "calendar-day-count";
  count.setAttribute("aria-hidden", "true");
  button.append(number, count);
  button.addEventListener("click", () => selectCalendarDay(key));
  button.addEventListener("keydown", (event) => {
    const shifts = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let shift = shifts[event.key];
    if (event.key === "Home") shift = -((info.date.getDay() + 6) % 7);
    if (event.key === "End") shift = 6 - ((info.date.getDay() + 6) % 7);
    if (shift === undefined) return;
    event.preventDefault();
    const next = new Date(
      info.date.getFullYear(),
      info.date.getMonth(),
      info.date.getDate() + shift,
      12,
    );
    selectCalendarDay(calendarDateKey(next), true);
  });
  return { domNodes: [button] };
}
function calendarEventContent(info) {
  const data = info.event.extendedProps;
  const content = document.createElement("div");
  content.className = "calendar-event-copy";
  const motorcycle = document.createElement("strong");
  motorcycle.textContent = data.motorcycle;
  const detail = document.createElement("span");
  detail.textContent =
    (states[data.status] || "Sin estado") +
    (info.view.type === "listWeek" ? " · " + (data.slot || "Por acordar") : "");
  content.append(motorcycle, detail);
  if (info.view.type === "listWeek") {
    const service = document.createElement("span");
    service.className = "calendar-event-service";
    service.textContent = data.client + " · " + data.service;
    content.append(service);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "calendar-event-button";
    button.append(content);
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      openOrder(info.event.id);
    });
    return { domNodes: [button] };
  }
  return { domNodes: [content] };
}
function syncCalendarView(info) {
  if (
    calendarSelectedDay < calendarDateKey(info.view.currentStart) ||
    calendarSelectedDay >= calendarDateKey(info.view.currentEnd)
  )
    calendarSelectedDay = calendarDateKey(info.view.currentStart);
  $("calendarPeriod").textContent =
    info.view.title.charAt(0).toLocaleUpperCase("es") +
    info.view.title.slice(1);
  const count = records.filter(
    (r) =>
      r.status !== "cancelada" &&
      r.requested_date >= calendarDateKey(info.view.currentStart) &&
      r.requested_date < calendarDateKey(info.view.currentEnd),
  ).length;
  $("calendarPeriodSummary").textContent = recordsLoaded
    ? count +
      (count === 1 ? " orden en este periodo" : " órdenes en este periodo") +
      (recordsFailed ? " · sin actualizar" : "")
    : "Órdenes no disponibles";
  $("calendarWorkspace").dataset.view = info.view.type;
  $("calendarMonth").setAttribute(
    "aria-pressed",
    String(info.view.type === "dayGridMonth"),
  );
  $("calendarAgenda").setAttribute(
    "aria-pressed",
    String(info.view.type === "listWeek"),
  );
  for (const id of [
    "calendarPrev",
    "calendarToday",
    "calendarNext",
    "calendarMonth",
    "calendarAgenda",
  ])
    $(id).disabled = false;
  renderCalendarDay();
}
function wireCalendarPopover(trigger) {
  let cleanup;
  const attach = () => {
    const close = $("calendar").querySelector(".fc-popover-close");
    if (!close) return false;
    if (!close.dataset.keyboardReady) {
      close.dataset.keyboardReady = "true";
      close.tabIndex = 0;
      close.setAttribute("role", "button");
      close.setAttribute("aria-label", "Cerrar órdenes adicionales");
      close.addEventListener("keydown", (event) => {
        if (!["Enter", " "].includes(event.key)) return;
        event.preventDefault();
        close.click();
      });
      close.addEventListener("click", () => trigger?.focus());
    }
    return true;
  };
  if (attach()) return;
  // FullCalendar monta el panel después del callback, también al usar teclado.
  const observer = new MutationObserver(() => {
    if (attach()) {
      observer.disconnect();
      clearTimeout(cleanup);
    }
  });
  observer.observe($("calendar"), { childList: true, subtree: true });
  cleanup = setTimeout(() => observer.disconnect(), 2000);
}
$("calendar").addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
  const close = $("calendar").querySelector(".fc-popover-close");
  if (close) {
    event.preventDefault();
    event.stopPropagation();
    close.click();
  }
});
function calendarTransition() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  $("calendar")
    .getAnimations()
    .forEach((animation) => animation.cancel());
  $("calendar").animate([{ opacity: 0.65 }, { opacity: 1 }], {
    duration: 180,
    easing: "cubic-bezier(.22,1,.36,1)",
  });
}
$("calendarPrev").addEventListener("click", () => {
  calendar?.prev();
  calendarTransition();
});
$("calendarNext").addEventListener("click", () => {
  calendar?.next();
  calendarTransition();
});
$("calendarToday").addEventListener("click", () => {
  calendarSelectedDay = todayLocal();
  calendar?.today();
  renderCalendarDay();
  calendarTransition();
});
$("calendarMonth").addEventListener("click", () => {
  calendar?.changeView("dayGridMonth", calendarSelectedDay);
  calendarTransition();
});
$("calendarAgenda").addEventListener("click", () => {
  calendar?.changeView("listWeek", calendarSelectedDay);
  calendarTransition();
});

async function renderCalendar() {
  if (!currentUser) return;
  if (!recordsLoaded && recordsFailed) {
    $("calendarState").hidden = false;
    $("calendarState").textContent =
      "No pudimos consultar las órdenes. Pulsa Actualizar para reintentar.";
    $("calendarPeriodSummary").textContent = "Órdenes no disponibles";
    $("calendarWorkspace").hidden = true;
    for (const id of [
      "calendarPrev",
      "calendarToday",
      "calendarNext",
      "calendarMonth",
      "calendarAgenda",
    ])
      $(id).disabled = true;
    return;
  }
  if (!calendar) {
    $("calendarState").hidden = false;
    $("calendarState").textContent = "Cargando calendario…";
    $("calendarSection").setAttribute("aria-busy", "true");
  }
  try {
    await ensureCalendarAssets();
  } catch {
    $("calendarState").hidden = false;
    $("calendarState").textContent =
      "No pudimos cargar el calendario. Revisa la conexión y pulsa Actualizar para reintentar.";
    $("calendarPeriodSummary").textContent = "Calendario no disponible";
    $("calendarSection").setAttribute("aria-busy", "false");
    return;
  }
  $("calendarSection").setAttribute("aria-busy", "false");
  $("calendarState").hidden = true;
  if (!currentUser) return;
  $("calendarWorkspace").hidden = false;
  const theme = getComputedStyle(document.documentElement);
  const calendarColors = Object.fromEntries(
    [
      ["pendiente", "--pending"],
      ["confirmada", "--confirmed"],
      ["en_reparacion", "--working"],
      ["lista", "--ready"],
    ].map(([state, token]) => [state, theme.getPropertyValue(token).trim()]),
  );
  const events = records
    .filter((r) => r.status !== "cancelada")
    .map((r) => ({
      id: r.id,
      title:
        r.motorcycle +
        " · " +
        r.client_name +
        " · " +
        r.service +
        " · " +
        (states[r.status] || "Sin estado") +
        " · " +
        r.requested_slot,
      start: r.requested_date,
      allDay: true,
      backgroundColor:
        calendarColors[r.status] || theme.getPropertyValue("--muted").trim(),
      textColor:
        calendarColors[r.status] || theme.getPropertyValue("--muted").trim(),
      borderColor: "transparent",
      extendedProps: {
        motorcycle: r.motorcycle,
        client: r.client_name,
        service: r.service,
        status: r.status,
        slot: r.requested_slot,
        folio: r.folio,
      },
    }));
  if (!calendar) {
    calendar = new FullCalendar.Calendar($("calendar"), {
      initialView: mobileCalendar.matches ? "listWeek" : "dayGridMonth",
      locale: "es",
      firstDay: 1,
      initialDate: calendarSelectedDay,
      fixedWeekCount: false,
      dayMaxEvents: 2,
      moreLinkClick: (info) => {
        wireCalendarPopover(
          info.jsEvent.target.closest(".fc-daygrid-more-link"),
        );
        return "popover";
      },
      moreLinkDidMount: (info) => {
        info.el.setAttribute("role", "button");
        info.el.setAttribute(
          "aria-label",
          info.el.textContent + ". Ver órdenes del día.",
        );
        if (!info.el.getAttribute("aria-controls"))
          info.el.removeAttribute("aria-controls");
        info.el.addEventListener("keydown", (event) => {
          if (!["Enter", " "].includes(event.key) || event.defaultPrevented)
            return;
          event.preventDefault();
          event.stopPropagation();
          info.el.click();
        });
      },
      dayHeaderFormat: { weekday: "short" },
      dayCellContent: calendarDayContent,
      eventContent: calendarEventContent,
      eventClassNames: (info) => [
        "calendar-entry",
        "calendar-entry--" +
          (Object.prototype.hasOwnProperty.call(states, info.event.extendedProps.status)
            ? info.event.extendedProps.status
            : "unknown"),
      ],
      eventDidMount: (info) => {
        const target = info.el.matches("tr")
          ? info.el.querySelector(".calendar-event-button")
          : info.el;
        if (!target) return;
        target.setAttribute("role", "button");
        target.tabIndex = 0;
        target.setAttribute("aria-label", info.event.title + ". Abrir orden.");
        target.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          event.stopPropagation();
          openOrder(info.event.id);
        });
      },
      datesSet: syncCalendarView,
      buttonText: { today: "Hoy", month: "Mes", list: "Semana" },
      noEventsContent: "No hay citas solicitadas para esta semana",
      allDayText: "Franja",
      viewDidMount: () =>
        $("calendar")
          .querySelectorAll(".fc-icon")
          .forEach((icon) => icon.setAttribute("aria-hidden", "true")),
      height: "auto",
      headerToolbar: false,
      eventClick: (e) => openOrder(e.event.id),
      events,
    });
    calendar.render();
  } else {
    calendar.removeAllEvents();
    calendar.addEventSource(events);
  }
  syncCalendarView({ view: calendar.view });
}
const viewportChanged = () => {
  if(currentUser)renderGrid();
  calendar?.changeView(mobileCalendar.matches ? "listWeek" : "dayGridMonth");
};
if(mobileCalendar.addEventListener)mobileCalendar.addEventListener("change",viewportChanged);
else if(mobileCalendar.addListener)mobileCalendar.addListener(viewportChanged);
document.querySelectorAll("[data-tab]").forEach((button) =>
  button.addEventListener("click", () => {
    const changed=button.getAttribute("aria-selected")!=="true";
    if(changed&&currentUser&&(finBusy||cashBusy)&&!$("financeSection").hidden){message("Espera a que se confirme la operación financiera.");return;}
    document.querySelectorAll("[data-tab]").forEach((b) => {
      b.classList.toggle("active", b === button);
      b.setAttribute("aria-selected", String(b === button));
      b.tabIndex = b === button ? 0 : -1;
    });
    $("workspaceViewName").textContent =
      ({orders:"Órdenes",calendar:"Calendario",customers:"Clientes",finance:"Caja"})[button.dataset.tab];
    $("workspaceModuleHint").textContent=({orders:"Solicitudes y seguimiento de servicios.",calendar:"Agenda y citas del taller.",customers:"Directorio, motos e historial de servicios.",finance:"Cobros y control de efectivo."})[button.dataset.tab];
    document.querySelector(".activity-summary").hidden =
      button.dataset.tab !== "orders";
    $("ordersSection").hidden = button.dataset.tab !== "orders";
    $("workspaceInstallGuide").hidden = button.dataset.tab !== "orders";
    syncWebPendingVisibility();
    $("calendarSection").hidden = button.dataset.tab !== "calendar";
    $("customersSection").hidden = button.dataset.tab !== "customers";
    $("financeSection").hidden=button.dataset.tab!=="finance";
    $("newOrder").hidden=button.dataset.tab==="finance";
    if(button.dataset.tab==="finance"){if(changed){clearCommercial();switchFinanceView("cash");}}else if(changed)clearCommercial();
    if(button.dataset.tab==="customers") void loadCustomerTab();
    else clearCustomerTab();
    if (button.dataset.tab === "calendar") {
      calendar?.updateSize();
      renderCalendar();
    }
    if(changed&&mobileCalendar.matches){$("workspaceScroll").scrollTop=0;window.scrollTo({top:0,behavior:"instant"});}
  }),
);
document.querySelectorAll('[role="tab"]').forEach((tab) =>
  tab.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const tabs=Array.from(document.querySelectorAll('[data-tab]'));
    const i=tabs.indexOf(tab);
    const next=tabs[event.key==="Home"?0:event.key==="End"?tabs.length-1:(i+(event.key==="ArrowRight"?1:-1)+tabs.length)%tabs.length];
    next.click();
    next.focus();
  }),
);
["search", "filterStatus", "filterDate"].forEach((id) =>
  $(id).addEventListener("input", () => {
    mobileLimit = 10;
    grid?.setFilter(filterRow);
    renderMobileOrders();
  }),
);
$("toggleFilters").addEventListener("click", () => {
  const expanded = $("toggleFilters").getAttribute("aria-expanded") !== "true";
  $("toggleFilters").setAttribute("aria-expanded", String(expanded));
  $("toggleFilters")
    .closest(".filters")
    .classList.toggle("is-expanded", expanded);
});
$("resetFilters").addEventListener("click", () => {
  ["search", "filterStatus", "filterDate"].forEach((id) => ($(id).value = ""));
  grid?.setFilter(filterRow);
  renderMobileOrders();
});
$("refresh").addEventListener("click",async()=>{if(finBusy||cashBusy)return;await loadRecords();if(!$("financeSection").hidden){if(!$("financeCashPanel").hidden)void loadCash();else if(commercialOrder)void loadCommercialOrder(commercialOrder.id);else void loadCashEligible();}});
// Actualizar solicitudes nuevas sin interrumpir al mecánico.
let lastAutomaticRefresh = Date.now();
let automaticRefreshBusy = false;
async function checkIncomingRequests() {
  if (
    automaticRefreshBusy ||
    !currentUser ||
    document.hidden ||
    $("orderDialog").open ||
    $("newDialog").open ||
    $("passwordDialog").open
  )
    return;
  if (Date.now() - lastAutomaticRefresh < 4000 || $("refresh").disabled) return;
  lastAutomaticRefresh = Date.now();
  automaticRefreshBusy = true;
  try {
    await loadRecords();
  } finally {
    automaticRefreshBusy = false;
  }
}
window.setInterval(checkIncomingRequests, 8000);
window.addEventListener("focus", checkIncomingRequests);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) checkIncomingRequests();
});
function csvCell(input) {
  const val = String(input ?? "");
  const neutralized = /^[\s]*[=+\-@\t\r]/.test(val) ? "'" + val : val;
  return '"' + neutralized.replace(/"/g, '""') + '"';
}
$("exportCsv").addEventListener("click", () => {
  const keys = [
    "folio",
    "client_name",
    "client_phone",
    "motorcycle",
    "motorcycle_year",
    "service",
    "requested_date",
    "requested_slot",
    "details",
    "status",
    "created_at",
  ];
  const headings = [
    "Folio",
    "Cliente",
    "Teléfono",
    "Motocicleta",
    "Año",
    "Servicio",
    "Fecha",
    "Horario",
    "Observaciones",
    "Estado",
    "Registro",
  ];
  const content = [
    headings.map(csvCell).join(","),
    ...records
      .filter(filterRow)
      .map((record) => keys.map((k) => csvCell(record[k])).join(",")),
  ].join("\r\n");
  const file = new Blob(["\ufeff" + content], {
    type: "text/csv;charset=utf-8;",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "torre-fuerte-comandas.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
function hasUnsavedOrderChanges() {
  return (
    linesDirty ||
    Boolean(
      selected &&
        ($("orderStatus").value !== selected.status ||
          $("internalNotes").value !== (selected.internal_notes || "")),
    )
  );
}
function hasNewOrderDraft() {
  return [
    "client_name",
    "client_phone",
    "motorcycle",
    "motorcycle_year",
    "service",
    "details",
  ].some((name) => String($("newForm").elements.namedItem(name).value).trim());
}
$("newDialog").addEventListener("cancel", (event) => {
  if (
    $("saveNew").disabled ||
    (hasNewOrderDraft() &&
      !confirm("Hay una orden sin guardar. ¿Cerrar y descartar esos datos?"))
  )
    event.preventDefault();
});
document.querySelectorAll("[data-close]").forEach((b) =>
  b.addEventListener("click", () => {
    if (
      b.dataset.close === "orderDialog" &&
      (savingLines ||
        documentBusy || finBusy ||
        savingOrder ||
        (hasUnsavedOrderChanges() &&
          !confirm("Hay cambios sin guardar. ¿Cerrar y descartarlos?")))
    )
      return;
    if (
      b.dataset.close === "newDialog" &&
      ($("saveNew").disabled ||
        (hasNewOrderDraft() &&
          !confirm(
            "Hay una orden sin guardar. ¿Cerrar y descartar esos datos?",
          )))
    )
      return;
    $(b.dataset.close).close();
  }),
);
function customerPhoneKey(value) {
  const digits=String(value || "").replace(/\D/g,"");
  if (digits.length===10) return digits;
  if (digits.length===12 && digits.startsWith("52")) return digits.slice(2);
  if (digits.length===13 && digits.startsWith("521")) return digits.slice(3);
  return digits.length>=11 && digits.length<=15 ? digits : "";
}
function customerNameKey(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("es").replace(/[^\p{L}\p{N}]+/gu," ").trim();
}
let directoryBusy=false;
let customerTabVersion=0,customerProfileVersion=0,customerTabRows=[],customerTabMotos=[],customerTabOrders=[],customerTabMerges=[],newOrderIdentity=null;
function clearCustomerTab(){
  ++customerTabVersion;++customerProfileVersion;
  customerTabRows=[];customerTabMotos=[];customerTabOrders=[];customerTabMerges=[];
  $("customerList").replaceChildren();$("customerProfile").replaceChildren();$("customerProfile").hidden=true;
  $("unlinkedCustomerOrders").replaceChildren();$("customerListStatus").textContent="";
  $("customerSearch").value="";$("customerFilter").value="";
  for(const id of ["customerTotal","customerRepeat","customerDuplicates","customerBacklogCount"])$(id).textContent="—";
}
function customerButton(label,action,subtitle="",tag=""){
  const b=document.createElement("button");b.type="button";b.className="customer-row";
  const body=document.createElement("span");body.className="customer-row-body";
  const title=document.createElement("strong");title.textContent=label;body.append(title);
  if(subtitle){const detail=document.createElement("small");detail.textContent=subtitle;body.append(detail);}
  b.append(body);
  if(tag){const mark=document.createElement("span");mark.className="customer-row-tag";mark.textContent=tag;b.append(mark);}
  const arrow=document.createElement("span");arrow.className="customer-row-arrow";arrow.textContent="›";arrow.setAttribute("aria-hidden","true");b.append(arrow);
  b.addEventListener("click",action);return b;
}
async function loadCustomerTab(){
  const v=++customerTabVersion,user=currentUser;
  $("customerListStatus").textContent="Cargando clientes…";
  $("customerList").replaceChildren();$("customerProfile").hidden=true;++customerProfileVersion;
  try{
    const [c,m,o,g]=await Promise.all([
      db.from("tf_customers").select("*").order("full_name").limit(1000),
      db.from("tf_motorcycles").select("id,customer_id,model,model_year,plate,archived_at").limit(1000),
      db.from("tf_requests").select("id,customer_id,folio,motorcycle,service,status").not("customer_id","is",null).order("created_at",{ascending:false}).limit(1000),
      db.from("tf_customer_merges").select("id,source_id,target_id,created_at").is("undone_at",null).limit(1000)
    ]);
    if(v!==customerTabVersion||user!==currentUser||$("customersSection").hidden)return;
    if(c.error||m.error||o.error||g.error)throw c.error||m.error||o.error||g.error;
    customerTabRows=c.data;customerTabMotos=m.data;customerTabOrders=o.data;customerTabMerges=g.data;
    renderCustomerTab();renderUnlinkedCustomerOrders();
  }catch{if(v===customerTabVersion&&user===currentUser)$("customerListStatus").textContent="No pudimos consultar clientes. Vuelve a abrir la pestaña para reintentar.";}
}
function renderUnlinkedCustomerOrders(){
  const holder=$("unlinkedCustomerOrders");holder.replaceChildren();
  const rows=records.filter(r=>!r.customer_id);
  $("customerBacklogCount").textContent=recordsLoaded?String(rows.length):"—";
  if(!rows.length){holder.textContent=recordsLoaded?"No hay órdenes sin vincular en la lista cargada.":"Cargando órdenes…";return;}
  const p=document.createElement("p");p.textContent=rows.length+" orden(es) sin vincular"+(rows.length>30?" · primeras 30":"");holder.append(p);
  for(const r of rows.slice(0,30))holder.append(customerButton(r.client_name,()=>openOrder(r.id),r.folio+" · "+r.motorcycle,"Vincular"));
}
function renderCustomerTab(){
  const term=customerNameKey($("customerSearch").value),digits=$("customerSearch").value.replace(/\D/g,""),filter=$("customerFilter").value;
  const holder=$("customerList");holder.replaceChildren();
  const rows=customerTabRows.map(c=>{
    const motos=customerTabMotos.filter(m=>m.customer_id===c.id),orders=customerTabOrders.filter(o=>o.customer_id===c.id);
    const duplicate=!c.archived_at&&customerTabRows.some(x=>!x.archived_at&&x.id!==c.id&&(x.phone_key===c.phone_key||customerNameSimilar(x.full_name,c.full_name)));
    return {c,motos,orders,duplicate,repeat:orders.filter(o=>o.status==="entregada").length>=2};
  });
  const active=rows.filter(x=>!x.c.archived_at);
  const visible=(filter==="archived"?rows.filter(x=>x.c.archived_at):active).filter(x=>(!term||customerNameKey([x.c.full_name,x.c.phone,x.c.alternate_phone,x.c.email,x.c.locality,...x.motos.map(m=>m.model+" "+(m.plate||""))].join(" ")).includes(term)||(digits.length>=3&&(x.c.phone_key.includes(digits)||(x.c.alternate_phone||"").includes(digits))))&&(!filter||filter==="archived"||(filter==="repeat"?x.repeat:x.duplicate)));
  $("customerTotal").textContent=String(active.length);$("customerRepeat").textContent=String(active.filter(x=>x.repeat).length);$("customerDuplicates").textContent=String(active.filter(x=>x.duplicate).length);
  $("customerListStatus").textContent=visible.length+" de "+(filter==="archived"?rows.length-active.length:active.length)+(filter==="archived"?" archivados":" clientes activos")+" · "+active.filter(x=>x.repeat).length+" recurrentes · "+active.filter(x=>x.duplicate).length+" por revisar"+([customerTabRows,customerTabMotos,customerTabOrders].some(a=>a.length>=1000)?" · listado limitado a 1000 registros por consulta":"");
  if(!visible.length){const empty=document.createElement("div");empty.className="customer-empty";const title=document.createElement("strong");title.textContent=rows.length?"No hay coincidencias":"Todavía no hay clientes vinculados";const note=document.createElement("p");note.textContent=rows.length?"Prueba otro nombre, teléfono o filtro.":"Registra un cliente o vincula una orden de la lista inferior.";empty.append(title,note);holder.append(empty);return;}
  for(const x of visible){const row=customerButton(x.c.full_name,()=>openCustomerProfile(x.c),crmPhone(x.c.phone)+" · "+x.motos.length+(x.motos.length===1?" moto":" motos")+" · "+x.orders.length+(x.orders.length===1?" orden":" órdenes"),x.c.archived_at?"Archivado":x.duplicate?"Revisar":x.repeat?"Recurrente":"");row.dataset.customerId=x.c.id;holder.append(row);}
  if(!$("customerProfile").hidden)markCrmSelection($("customerProfile").dataset.customerId);
}
function crmNode(tag,cls,text){
 const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;
}
function crmAction(label,action,variant=""){
 const b=crmNode("button","crm-action "+variant,label);b.type="button";b.addEventListener("click",action);return b;
}
function crmField(parent,label,value){
 const field=crmNode("div","crm-field");field.append(crmNode("dt","",label),crmNode("dd","",String(value??"—")));parent.append(field);
}
function crmSection(holder,title,count,action){
 const section=crmNode("section","crm-section"),head=crmNode("div","crm-section-head"),heading=crmNode("h4","",title);
 head.append(heading);if(count!==undefined)head.append(crmNode("span","crm-count",String(count)));
 if(action)head.append(action);section.append(head);holder.append(section);return section;
}
function crmPhone(value){const k=customerPhoneKey(value);return k&&k.length===10?k.slice(0,3)+" "+k.slice(3,6)+" "+k.slice(6):value;}
function markCrmSelection(id){
 for(const row of $("customerList").querySelectorAll("[data-customer-id]")){
  if(row.dataset.customerId===id)row.setAttribute("aria-current","true");else row.removeAttribute("aria-current");
 }
}
function closeCrmProfile(){
 ++customerProfileVersion;const holder=$("customerProfile");holder.hidden=true;holder.replaceChildren();delete holder.dataset.customerId;markCrmSelection(null);
}
async function openCustomerProfile(c){
  const v=++customerProfileVersion,user=currentUser,holder=$("customerProfile");holder.dataset.customerId=c.id;markCrmSelection(c.id);holder.hidden=false;holder.textContent="Cargando expediente…";
  try{
    const [m,o,fresh]=await Promise.all([db.from("tf_motorcycles").select("*").eq("customer_id",c.id).limit(100),db.from("tf_requests").select("id,folio,motorcycle,service,status").eq("customer_id",c.id).order("created_at",{ascending:false}).limit(50),db.from("tf_customers").select("*").eq("id",c.id).single()]);
    if(v!==customerProfileVersion||user!==currentUser||$("customersSection").hidden)return;
    if(m.error||o.error||fresh.error)throw m.error||o.error||fresh.error;
    c=fresh.data;holder.replaceChildren();
    const header=crmNode("header","crm-profile-head"),identity=crmNode("div","crm-identity");
    identity.append(crmNode("span","crm-eyebrow","Expediente del cliente"),crmNode("h3","crm-name",c.full_name));
    if(c.archived_at)identity.append(crmNode("span","crm-status","Archivado"));
    const close=crmAction("×",()=>{closeCrmProfile();const row=[...$("customerList").querySelectorAll("[data-customer-id]")].find(x=>x.dataset.customerId===c.id);(row||$("customerSearch")).focus();},"crm-close");close.setAttribute("aria-label","Cerrar expediente");
    header.append(identity,close);holder.append(header);
    const contact=crmNode("dl","crm-fields");crmField(contact,"Teléfono / WhatsApp",crmPhone(c.phone));crmField(contact,"ID de cliente",c.id.slice(0,8).toUpperCase());holder.append(contact);
    const actions=crmNode("div","crm-actions");
    const phone=customerPhoneKey(c.phone);if(phone){const wa=crmNode("a","crm-action crm-whatsapp","WhatsApp");wa.href="https://wa.me/"+(phone.length===10?"52"+phone:phone);wa.target="_blank";wa.rel="noopener noreferrer";actions.append(wa);}
    if(!c.archived_at)actions.append(crmAction("Editar cliente",()=>openCustomerEditor(c)));
    if(actions.childElementCount)holder.append(actions);
    const labels={email:"Correo",alternate_phone:"Teléfono alternativo",locality:"Localidad",customer_type:"Tipo de cliente",referral_source:"Procedencia",notes:"Notas internas"};
    const choices={particular:"Particular",empresa:"Empresa",repartidor:"Repartidor",renta:"Renta de motos",otro:"Otro",recomendacion:"Recomendación",google:"Google Maps",redes:"Redes sociales",web:"Página web",local:"Pasó frente al taller"};
    const extras=Object.entries(labels).filter(([key])=>c[key]);
    if(extras.length){const sec=crmSection(holder,"Información adicional"),fields=crmNode("dl","crm-fields");for(const [key,label] of extras)crmField(fields,label,key==="alternate_phone"?crmPhone(c[key]):choices[c[key]]||c[key]);sec.append(fields);}
    const activeMerge=customerTabMerges.find(g=>g.source_id===c.id||g.target_id===c.id);
    const motos=crmSection(holder,"Motocicletas",String(m.data.length)+(m.data.length===100?"+":""),!c.archived_at?crmAction("+ Agregar moto",()=>openAddBike(c),"crm-accent"):null);
    if(!m.data.length)motos.append(crmNode("p","crm-empty","Todavía no hay motocicletas registradas."));
    for(const bike of m.data){
      const card=crmNode("article","crm-bike"),info=crmNode("div","crm-bike-info");info.append(crmNode("h5","",bike.model));
      const detail=[bike.model_year,bike.plate&&"Placa "+bike.plate,bike.vin&&"NIV "+bike.vin].filter(Boolean).join(" · ");if(detail)info.append(crmNode("p","",detail));if(bike.archived_at)info.append(crmNode("span","crm-status","Archivada"));card.append(info);
      if(!c.archived_at){const bar=crmNode("div","crm-actions");if(!bike.archived_at){bar.append(crmAction("Nuevo servicio",()=>startCustomerService(c,bike),"crm-accent"),crmAction("Editar",()=>openAddBike(c,bike)));}bar.append(crmAction(bike.archived_at?"Restaurar":"Archivar",()=>setCrmArchive(c,"motorcycle",bike.id,!bike.archived_at),"crm-quiet"));card.append(bar);}motos.append(card);
    }
    const history=crmSection(holder,"Historial de servicios",o.data.length===50?"50 recientes":o.data.length);
    if(!o.data.length)history.append(crmNode("p","crm-empty","Aún no hay órdenes de servicio."));
    for(const r of o.data){history.append(customerButton(r.service,async()=>{if(!records.some(x=>x.id===r.id)){const {data,error}=await db.from("tf_requests").select("*").eq("id",r.id).single();if(error||!data||user!==currentUser)return;records.push(data);}openOrder(r.id);},r.folio+" · "+r.motorcycle,states[r.status]||r.status));}
    const dupes=!c.archived_at&&!activeMerge?customerTabRows.filter(x=>!x.archived_at&&x.id!==c.id&&(x.phone_key===c.phone_key||customerNameSimilar(x.full_name,c.full_name))):[];
    if(activeMerge||dupes.length){const sec=crmSection(holder,"Revisión de expedientes");if(activeMerge){const other=customerTabRows.find(x=>x.id===(activeMerge.source_id===c.id?activeMerge.target_id:activeMerge.source_id));sec.append(crmNode("p","crm-empty","Expediente fusionado: "+(other?.full_name||"Otro expediente")),crmAction("Deshacer fusión",()=>undoCrmMerge(c,activeMerge)));}for(const other of dupes)sec.append(customerButton("Comparar posible duplicado",()=>compareCrmMerge(c,other),other.full_name+" · "+other.phone,"Revisar"));}
    if(!activeMerge||activeMerge.target_id===c.id){const footer=crmNode("footer","crm-profile-footer");footer.append(crmAction(c.archived_at?"Restaurar cliente":"Borrar cliente",()=>setCrmArchive(c,"customer",c.id,!c.archived_at),c.archived_at?"":"crm-danger"));holder.append(footer);}
    holder.scrollIntoView({block:"nearest"});
  }catch{if(v===customerProfileVersion&&user===currentUser){holder.replaceChildren(crmNode("p","crm-empty","No pudimos abrir el expediente."),crmAction("Reintentar",()=>openCustomerProfile(c)),crmAction("Cerrar",closeCrmProfile));}}
}
function startCustomerService(c,bike){
  $("newOrder").click();
  if(!$("newDialog").open)return;
  const f=$("newForm").elements;
  f.namedItem("client_name").value=c.full_name;f.namedItem("client_phone").value=c.phone;
  f.namedItem("motorcycle").value=bike.model;f.namedItem("motorcycle_year").value=bike.model_year||"";
  newOrderIdentity={customer_id:c.id,motorcycle_id:bike.id};
  for(const name of ["client_name","client_phone","motorcycle","motorcycle_year"])f.namedItem(name).readOnly=true;
  $("customerMatches").hidden=true;
}
let bikeOwner=null,bikeSaving=false,bikeDraftId=null,manualDraftKey=null,manualChoice=null;
let editingBike=false;
function openAddBike(c,bike=null){
 if(bikeSaving||!currentUser||c.archived_at)return;
 editingBike=!!bike;bikeOwner=c;bikeDraftId=bike?.id||newUuid();$("addBikeForm").reset();$("addBikeOwner").textContent=c.full_name;
 $("addBikeTitle").textContent=bike?"Editar motocicleta":"Agregar motocicleta";
 if(bike)for(const name of ["model","model_year","plate","vin"])$("addBikeForm").elements.namedItem(name).value=bike[name]??"";
 showOrderFeedback("addBikeMessage","");$("addBikeDialog").showModal();
}
for(const id of ["closeAddBike","cancelAddBike"])$(id).addEventListener("click",()=>{if(!bikeSaving)$("addBikeDialog").close();});
$("addBikeDialog").addEventListener("cancel",e=>{if(bikeSaving)e.preventDefault();});
$("addBikeForm").addEventListener("submit",async e=>{
 e.preventDefault();if(bikeSaving||!bikeOwner||!currentUser)return;
 const owner=bikeOwner,user=currentUser,fields=Object.fromEntries(new FormData(e.currentTarget)),model=String(fields.model||"").trim();
 if(model.length<2){showOrderFeedback("addBikeMessage","Indica marca y modelo.",true);return;}
 const plate=String(fields.plate||"").trim().toUpperCase()||null,vin=String(fields.vin||"").trim().toUpperCase()||null;
 bikeSaving=true;$("saveBike").disabled=true;
 try{
   const {data:prior,error:pe}=await db.from("tf_motorcycles").select("id,model,model_year,plate,vin").eq("customer_id",owner.id).limit(1000);
   if(pe)throw pe;
   if(prior.some(m=>m.id!==bikeDraftId&&((vin&&m.vin===vin)||(plate&&m.plate===plate)))){showOrderFeedback("addBikeMessage","Ya existe una moto con esa placa o serie en este expediente.",true);return;}
   if(prior.some(m=>m.id!==bikeDraftId&&customerNameKey(m.model)===customerNameKey(model)&&!plate&&!vin)&&!confirm("Hay una moto del mismo modelo. ¿Confirmas que es otra motocicleta?"))return;
   const values={model,model_year:fields.model_year?Number(fields.model_year):null,plate,vin};
   if(editingBike){const {data,error}=await db.from("tf_motorcycles").update(values).eq("id",bikeDraftId).eq("customer_id",owner.id).is("archived_at",null).select("id").single();if(error||!data)throw error||Error("Sin confirmación");}
   else if(!prior.some(m=>m.id===bikeDraftId)){const {error}=await db.from("tf_motorcycles").insert({id:bikeDraftId,customer_id:owner.id,...values});if(error)throw error;}
   if(user!==currentUser)return;
   $("addBikeDialog").close();await loadCustomerTab();if(user===currentUser)await openCustomerProfile(owner);
 }catch{if(user===currentUser)showOrderFeedback("addBikeMessage","No pudimos confirmar el registro. Revisa el expediente antes de repetir.",true);}
 finally{bikeSaving=false;$("saveBike").disabled=false;}
});
let crmActionBusy=false;
async function setCrmArchive(c,kind,id,archived){
 const deletingCustomer=kind==="customer"&&archived;
 if(crmActionBusy||!confirm(deletingCustomer?"¿Seguro que deseas borrar este cliente? Se conservará su historial.":archived?"¿Archivar este registro? Se conservará su historial.":"¿Restaurar este registro?"))return;
 crmActionBusy=true;const user=currentUser;
 try{const {error}=await db.rpc("tf_set_crm_archived",{p_kind:kind,p_id:id,p_archived:archived});if(error)throw error;if(user!==currentUser)return;await loadCustomerTab();if(user!==currentUser)return;if(!deletingCustomer)await openCustomerProfile(c);message(deletingCustomer?"Cliente borrado del directorio activo.":archived?"Registro archivado.":"Registro restaurado.");}
 catch(e){if(user===currentUser)message(e?.message||"No se pudo actualizar el registro.",true);}finally{crmActionBusy=false;}
}
async function compareCrmMerge(target,source){
 if(crmActionBusy||!currentUser)return;
 const holder=$("customerProfile"),user=currentUser,v=customerProfileVersion;crmActionBusy=true;
 try{
  const [a,b,m,o]=await Promise.all([db.from("tf_customers").select("*").eq("id",target.id).single(),db.from("tf_customers").select("*").eq("id",source.id).single(),db.from("tf_motorcycles").select("id,model,customer_id,plate,model_year").in("customer_id",[target.id,source.id]).limit(1000),db.from("tf_requests").select("id,customer_id,folio,status").in("customer_id",[target.id,source.id]).limit(1000)]);
  if(a.error||b.error||m.error||o.error)throw a.error||b.error||m.error||o.error;
  if(user!==currentUser||v!==customerProfileVersion)return;
  const panel=document.createElement("section");panel.className="customer-backlog";panel.id="crmMergeComparison";
  const heading=document.createElement("h3");heading.textContent="Comparar expedientes";panel.append(heading);
  for(const [role,c] of [["Conservar",a.data],["Fusionar en el anterior",b.data]]){textRow(panel,role,c.full_name+" · "+c.phone);for(const [key,label] of [["email","Correo"],["alternate_phone","Teléfono alternativo"],["locality","Localidad"],["notes","Notas"]])if(c[key])textRow(panel,label,c[key]);for(const bike of m.data.filter(x=>x.customer_id===c.id))textRow(panel,"Moto",bike.model+(bike.plate?" · "+bike.plate:""));textRow(panel,"Órdenes consultadas",String(o.data.filter(x=>x.customer_id===c.id).length));}
  const note=document.createElement("p");note.textContent="Se conservan los datos del expediente principal. Se trasladan motos y órdenes; el otro perfil queda archivado. No se fusionan motos entre sí. Si se registra una nueva orden en una moto trasladada, deshacer requerirá revisión manual.";panel.append(note);
  panel.append(customerButton("Cambiar expediente principal",()=>{panel.remove();void compareCrmMerge(source,target);}));
  panel.append(customerButton("Confirmar fusión",async()=>{if(crmActionBusy||user!==currentUser||!confirm("¿Confirmas que ambos expedientes son de la misma persona?"))return;crmActionBusy=true;try{const {error}=await db.rpc("tf_merge_customers",{p_source:source.id,p_target:target.id});if(error)throw error;if(user!==currentUser)return;await loadRecords();await loadCustomerTab();if(user===currentUser)await openCustomerProfile(target);message("Expedientes fusionados.");}catch(e){if(user===currentUser)message(e?.message||"No se pudo fusionar.",true);}finally{crmActionBusy=false;}}));
  $("crmMergeComparison")?.remove();holder.append(panel);panel.scrollIntoView({block:"nearest"});
 }catch(e){if(user===currentUser)message(e?.message||"No se pudieron comparar los expedientes.",true);}finally{crmActionBusy=false;}
}
async function undoCrmMerge(c,merge){
 if(crmActionBusy||!confirm("¿Deshacer la fusión y devolver motos y órdenes a su expediente original?"))return;
 crmActionBusy=true;const user=currentUser;try{const {error}=await db.rpc("tf_undo_customer_merge",{p_merge:merge.id});if(error)throw error;if(user!==currentUser)return;await loadRecords();await loadCustomerTab();if(user===currentUser)await openCustomerProfile(c);message("Fusión revertida.");}catch(e){if(user===currentUser)message(e?.message||"No se pudo deshacer.",true);}finally{crmActionBusy=false;}
}
async function expandCrmCandidates(candidates){
 const archived=candidates.filter(c=>c.archived_at).map(c=>c.id);
 if(!archived.length)return candidates;
 const {data,error}=await db.from("tf_customer_merges").select("source_id,target_id").in("source_id",archived).is("undone_at",null);
 if(error)throw error;
 if(!data.length)return candidates;
 const {data:targets,error:te}=await db.from("tf_customers").select("id,full_name,phone,phone_key,archived_at").in("id",data.map(x=>x.target_id));
 if(te)throw te;
 return [...new Map([...candidates,...targets].map(c=>[c.id,c])).values()];
}
function resetManualChoice(){
 manualChoice=null;$("manualIdentityReview").hidden=true;$("manualIdentityReview").replaceChildren();
}
function manualFingerprint(fields){return JSON.stringify([customerNameKey(fields.client_name),customerPhoneKey(fields.client_phone),customerNameKey(fields.motorcycle),String(fields.motorcycle_year||"")]);}
function crmIdentityField(parent,title,control){
 const label=document.createElement("label");label.className="identity-field";
 const caption=document.createElement("span");caption.textContent=title;
 label.append(caption,control);parent.append(label);
}
function crmIdentityConfirm(parent,copy){
 const label=document.createElement("label");label.className="identity-confirm";
 const check=document.createElement("input");check.type="checkbox";
 const text=document.createElement("span");text.textContent=copy;
 label.append(check,text);parent.append(label);return check;
}
async function resolveManualIdentity(fields){
 if(newOrderIdentity)return {...newOrderIdentity,shared:false};
 const fingerprint=manualFingerprint(fields);
 if(manualChoice?.fingerprint===fingerprint&&manualChoice.ready)return manualChoice;
 const key=customerPhoneKey(fields.client_phone);
 const [a,b]=await Promise.all([db.from("tf_customers").select("id,full_name,phone,phone_key,archived_at").eq("phone_key",key),db.from("tf_customers").select("id,full_name,phone,phone_key,archived_at").limit(1000)]);
 if(a.error||b.error)throw a.error||b.error;
 const candidates=await expandCrmCandidates([...new Map([...a.data,...b.data.filter(c=>customerNameSimilar(c.full_name,fields.client_name))].map(c=>[c.id,c])).values()]);
 const old=records.filter(r=>!r.customer_id&&(customerPhoneKey(r.client_phone)===key||customerNameSimilar(r.client_name,fields.client_name)));
 if(!candidates.length&&!old.length)return {customer_id:null,motorcycle_id:null,shared:false};
 const holder=$("manualIdentityReview");holder.hidden=false;holder.replaceChildren();
 const title=document.createElement("h3");title.textContent="Confirma el cliente y su moto";holder.append(title);
 const note=document.createElement("p");note.textContent="Encontramos coincidencias. Selecciona el expediente correcto o confirma que es otra persona."+(old.length?" Hay "+old.length+" orden(es) anteriores sin expediente; se podrán vincular después.":"");holder.append(note);
 const select=document.createElement("select");select.setAttribute("aria-label","Cliente");select.add(new Option("Seleccionar cliente",""));
 const knownBikes=new Map();
 for(const c of candidates){const option=new Option(c.full_name+" · "+c.phone+(c.archived_at?" · Archivado":""),c.id);option.disabled=!!c.archived_at;select.add(option);}
 if(!candidates.some(c=>c.phone_key===key&&customerNameKey(c.full_name)===customerNameKey(fields.client_name)))select.add(new Option("Crear cliente nuevo","new"));
 const grid=crmNode("div","identity-fields");holder.append(grid);crmIdentityField(grid,"Cliente",select);
 const moto=document.createElement("select");moto.setAttribute("aria-label","Motocicleta");moto.disabled=true;moto.add(new Option("Selecciona primero al cliente",""));crmIdentityField(grid,"Motocicleta",moto);
 const check=crmIdentityConfirm(holder,"Confirmo que el cliente y la motocicleta son correctos.");
 let version=0;
 function update(){manualChoice={fingerprint,ready:!!select.value&&!!moto.value&&check.checked&&!moto.disabled,customer_id:select.value==="new"?null:select.value,motorcycle_id:moto.value==="new"?null:moto.value,shared:select.value==="new"&&check.checked,bike:knownBikes.get(moto.value)||null,customer:candidates.find(c=>c.id===select.value)||null};}
 select.addEventListener("change",async()=>{
  const v=++version;check.checked=false;moto.replaceChildren(new Option(select.value?"Cargando motocicletas…":"Selecciona primero al cliente",""));moto.disabled=true;update();if(!select.value)return;
  if(select.value!=="new"){
   const {data,error}=await db.from("tf_motorcycles").select("id,model,model_year,plate").eq("customer_id",select.value).is("archived_at",null).limit(1000);
   if(v!==version||!holder.contains(moto))return;
   if(error){showOrderFeedback("newMessage","No se pudieron consultar las motos.",true);return;}
   moto.replaceChildren(new Option("Seleccionar moto",""));for(const m of data){knownBikes.set(m.id,m);moto.add(new Option(m.model+(m.model_year?" · "+m.model_year:"")+(m.plate?" · "+m.plate:""),m.id));}
  }
  if(select.value==="new")moto.replaceChildren();moto.add(new Option("Registrar moto nueva","new"));if(moto.options.length===1)moto.value="new";moto.disabled=false;update();
 });
 moto.addEventListener("change",()=>{check.checked=false;update();});check.addEventListener("change",update);
 holder.scrollIntoView({block:"nearest"});return null;
}
let creatingCustomer=false,editingCustomer=null;
const customerFields=["full_name","phone","email","alternate_phone","locality","customer_type","referral_source","notes"];
function openCustomerEditor(c=null){
  if(!currentUser||creatingCustomer)return;
  editingCustomer=c;$("newCustomerForm").reset();$("customerExtra").open=false;
  $("newCustomerTitle").textContent=c?"Editar cliente":"Nuevo cliente";
  if(c){for(const key of customerFields)$("newCustomerForm").elements.namedItem(key).value=c[key]??"";}
  showOrderFeedback("newCustomerMessage","");renderNewCustomerMatches();$("newCustomerDialog").showModal();
}
function newCustomerCandidates(){
  const f=$("newCustomerForm").elements,key=customerPhoneKey(f.namedItem("phone").value),name=f.namedItem("full_name").value,alt=customerPhoneKey(f.namedItem("alternate_phone").value);
  return {key,customers:customerTabRows.filter(c=>c.id!==editingCustomer?.id&&((key&&(c.phone_key===key||c.alternate_phone===key))||(alt&&(c.phone_key===alt||c.alternate_phone===alt))||customerNameSimilar(c.full_name,name))),orders:editingCustomer?[]:records.filter(r=>!r.customer_id&&((key&&customerPhoneKey(r.client_phone)===key)||customerNameSimilar(r.client_name,name)))};
}
function renderNewCustomerMatches(){
  const result=newCustomerCandidates(),holder=$("newCustomerMatches");
  holder.replaceChildren();$("newCustomerConfirm").checked=false;
  const count=result.customers.length+result.orders.length;
  holder.hidden=!count;$("newCustomerConfirmLabel").hidden=!count;
  if(!count)return;
  const note=document.createElement("p");note.textContent="Posibles coincidencias. Abre un registro si es la misma persona.";holder.append(note);
  for(const c of result.customers.slice(0,8))holder.append(customerButton(c.full_name,()=>{$("newCustomerDialog").close();void openCustomerProfile(c);},c.phone,"Ver cliente"));
  for(const r of result.orders.slice(0,8))holder.append(customerButton(r.client_name,()=>{$("newCustomerDialog").close();void openOrder(r.id);},r.folio+" · "+r.motorcycle,"Vincular orden"));
}
$("newCustomer").addEventListener("click",()=>openCustomerEditor());
for(const n of ["full_name","phone","alternate_phone"])$("newCustomerForm").elements.namedItem(n).addEventListener("input",renderNewCustomerMatches);
for(const id of ["closeNewCustomer","cancelNewCustomer"])$(id).addEventListener("click",()=>{if(!creatingCustomer)$("newCustomerDialog").close();});
$("newCustomerDialog").addEventListener("cancel",e=>{if(creatingCustomer)e.preventDefault();});
$("newCustomerForm").addEventListener("submit",async e=>{
  e.preventDefault();if(creatingCustomer||!currentUser)return;
  const f=e.currentTarget,fields=Object.fromEntries(new FormData(f)),candidate=newCustomerCandidates(),user=currentUser;
  const name=String(fields.full_name||"").trim();
  if(name.length<2||!candidate.key||(fields.alternate_phone&&!customerPhoneKey(fields.alternate_phone))){showOrderFeedback("newCustomerMessage","Revisa nombre y teléfonos.",true);return;}
  if((candidate.customers.length||candidate.orders.length)&&!$("newCustomerConfirm").checked){showOrderFeedback("newCustomerMessage","Revisa las coincidencias y confirma si es una persona distinta.",true);return;}
  creatingCustomer=true;$("saveCustomer").disabled=true;$("saveCustomer").textContent="Guardando…";
  const inputs=f.querySelectorAll("input,button,select,textarea");inputs.forEach(x=>x.disabled=true);
  try{
    const {data,error}=await db.rpc("tf_save_customer_profile",{p_id:editingCustomer?.id||null,p_fields:{...fields,full_name:name,phone:candidate.key,alternate_phone:fields.alternate_phone?customerPhoneKey(fields.alternate_phone):null},p_shared:$("newCustomerConfirm").checked});
    if(error||!data?.id)throw error||Error("Sin confirmación");
    if(user!==currentUser)return;
    $("newCustomerDialog").close();$("customerSearch").value="";$("customerFilter").value="";
    await loadCustomerTab();if(user===currentUser&&!$("customersSection").hidden)await openCustomerProfile(data);
    message(editingCustomer?"Cliente actualizado.":"Cliente registrado.");
  }catch(err){if(user===currentUser)showOrderFeedback("newCustomerMessage",/ya existe|Teléfono existente/i.test(err?.message||"")?"Ya existe un cliente con esos datos. Cierra y actualiza el directorio antes de reintentar.":"No pudimos confirmar el registro. Revisa el directorio antes de repetir.",true);}
  finally{creatingCustomer=false;inputs.forEach(x=>x.disabled=false);$("saveCustomer").textContent="Guardar cliente";}
});
$("customerSearch").addEventListener("input",renderCustomerTab);
$("customerFilter").addEventListener("change",renderCustomerTab);
function customerNameSimilar(a,b) {
  a=customerNameKey(a); b=customerNameKey(b);
  if(a===b) return a.length>=4;
  if(Math.min(a.length,b.length)<5) return false;
  const x=a.split(" "),y=b.split(" ");
  if(x.length>=2 && y.length>=2 && (x.every(t=>y.includes(t))||y.every(t=>x.includes(t)))) return true;
  if(Math.abs(a.length-b.length)>2) return false;
  let row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){let next=[i];for(let j=1;j<=b.length;j++) next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));row=next;}
  return row[b.length]<=1 || (Math.min(a.length,b.length)>=12 && row[b.length]<=2);
}
async function renderCustomerDirectory(order,version){
  const holder=$("customerDirectoryBody"), active=()=>selected?.id===order.id && version===orderLoadVersion && $("orderDialog").open;
  holder.textContent="Consultando expediente…";
  setDirectoryStatus(order.customer_id?"loading":"pending");
  showOrderFeedback("customerDirectoryMessage","");
  try{
    const phone=customerPhoneKey(order.client_phone);
    const {data:customers,error}=await db.from("tf_customers").select("id,full_name,phone,phone_key,archived_at").order("full_name").limit(1000);
    if(error)throw error;
    if(!active())return;
    holder.replaceChildren();
    if(order.customer_id){
      const {data:c,error:ce}=await db.from("tf_customers").select("id,full_name,phone").eq("id",order.customer_id).single();
      const {data:history,error:he}=await db.from("tf_requests").select("id,folio,motorcycle,service,status").eq("customer_id",order.customer_id).order("created_at",{ascending:false}).limit(50);
      if(ce||he)throw ce||he;
      if(!active())return;
      setDirectoryStatus("linked");
      const fields=crmNode("dl","crm-fields");crmField(fields,"Cliente",c.full_name);crmField(fields,"Teléfono",crmPhone(c.phone));crmField(fields,"ID",c.id.slice(0,8).toUpperCase());holder.append(fields);
      const details=crmNode("details","identity-history");details.append(crmNode("summary","",history.length===50?"Historial · 50 órdenes recientes":"Historial · "+history.length+(history.length===1?" orden":" órdenes")));
      for(const r of history)textRow(details,r.folio,r.motorcycle+" · "+r.service+" · "+(states[r.status]||r.status));holder.append(details);
      return;
    }
    const candidates=await expandCrmCandidates(customers.filter(c=>(phone && c.phone_key===phone)||customerNameSimilar(c.full_name,order.client_name)));if(!active())return;setDirectoryStatus("pending");
    const note=crmNode("p","identity-notice",candidates.length?"Revisa las coincidencias antes de crear otro cliente.":"No encontramos un cliente registrado. Confirma los datos para crear su expediente.");holder.append(note);
    const summary=crmNode("dl","crm-fields identity-summary");crmField(summary,"Cliente de la orden",order.client_name);crmField(summary,"Teléfono",crmPhone(order.client_phone));crmField(summary,"Motocicleta",order.motorcycle+(order.motorcycle_year?" · "+order.motorcycle_year:""));holder.append(summary);
    const grid=crmNode("div","identity-fields");holder.append(grid);
    const select=document.createElement("select");select.setAttribute("aria-label","Cliente del expediente");
    select.add(new Option("Selecciona cliente",""));
    for(const c of candidates){const option=new Option(c.full_name+" · "+c.phone+(c.archived_at?" · Archivado":c.phone_key===phone?" · mismo teléfono":" · nombre similar"),c.id);option.disabled=!!c.archived_at;select.add(option);}
    if(!candidates.some(c=>c.phone_key===phone&&customerNameKey(c.full_name)===customerNameKey(order.client_name)))select.add(new Option("Registrar cliente nuevo","new"));crmIdentityField(grid,"Cliente",select);
    const moto=document.createElement("select");moto.setAttribute("aria-label","Motocicleta del expediente");moto.disabled=true;moto.add(new Option("Selecciona primero al cliente",""));crmIdentityField(grid,"Motocicleta",moto);
    const confirm=crmIdentityConfirm(holder,"Confirmo que el cliente y la motocicleta son correctos. Si el teléfono está compartido, verifiqué su identidad.");
    const save=document.createElement("button");save.type="button";save.className="primary identity-save";save.textContent="Vincular expediente";save.disabled=true;holder.append(save);
    let choiceVersion=0;
    function update(){save.disabled=directoryBusy||!select.value||!moto.value||!confirm.checked||moto.disabled;}
    select.addEventListener("change",async()=>{
      const v=++choiceVersion;confirm.checked=false;moto.replaceChildren(new Option(select.value?"Cargando motocicletas…":"Selecciona primero al cliente",""));moto.disabled=true;update();
      if(!select.value)return;
      if(select.value!=="new"){
        const {data,error}=await db.from("tf_motorcycles").select("id,model,model_year,plate").eq("customer_id",select.value).is("archived_at",null).order("created_at");
        if(!active()||v!==choiceVersion)return;
        if(error){showOrderFeedback("customerDirectoryMessage","No pudimos consultar las motos.",true);return;}
        moto.replaceChildren(new Option("Selecciona motocicleta",""));
        for(const m of data)moto.add(new Option(m.model+(m.model_year?" · "+m.model_year:"")+(m.plate?" · "+m.plate:""),m.id));
      }
      if(select.value==="new")moto.replaceChildren();moto.add(new Option(select.value==="new"?"Registrar moto de la orden":"Registrar otra motocicleta","new"));if(moto.options.length===1)moto.value="new";moto.disabled=false;update();
    });
    moto.addEventListener("change",()=>{confirm.checked=false;update()});confirm.addEventListener("change",update);
    if(!candidates.length){select.value="new";select.dispatchEvent(new Event("change"));save.textContent="Crear y vincular expediente";}
    save.addEventListener("click",async()=>{
      if(!active()||save.disabled||savingOrder||directoryBusy)return;
      directoryBusy=true;save.disabled=true;select.disabled=true;moto.disabled=true;confirm.disabled=true;
      try{
        const {data,error}=await db.rpc("tf_link_customer_order",{p_order:order.id,p_customer:select.value==="new"?null:select.value,p_motorcycle:moto.value==="new"?null:moto.value,p_new_customer:select.value==="new",p_new_motorcycle:moto.value==="new",p_confirm_shared_phone:confirm.checked});
        if(error||!data?.customer_id)throw error||Error("Sin confirmación");
        if(!active())return;
        selected={...selected,...data};records=records.map(r=>r.id===data.id?data:r);renderManualTag();
        if(!$("customersSection").hidden)void loadCustomerTab();
        await renderCustomerDirectory(selected,version);
        showOrderFeedback("customerDirectoryMessage","Expediente vinculado.");
      }catch(e){if(active())showOrderFeedback("customerDirectoryMessage","No se pudo vincular. Revisa los datos y vuelve a abrir la orden.",true);}
      finally{directoryBusy=false;if(active()){select.disabled=false;moto.disabled=false;confirm.disabled=false;update();}}
    });
  }catch(e){if(active()){setDirectoryStatus("error");holder.textContent="Expediente no disponible. Cierra y abre de nuevo la orden.";}}
}
function webCustomerHistory(record, allRecords) {
  const phone=customerPhoneKey(record.client_phone), name=customerNameKey(record.client_name);
  const earlier=allRecords.filter(r=>r.id!==record.id && r.status!=="cancelada" && Date.parse(r.created_at)<Date.parse(record.created_at));
  const byPhone=phone ? earlier.filter(r=>customerPhoneKey(r.client_phone)===phone) : [];
  const byName=name.length>=4 ? earlier.filter(r=>customerNameSimilar(r.client_name,record.client_name)) : [];
  const matches=byPhone.length ? byPhone : byName;
  const conflict=byPhone.some(r=>customerNameKey(r.client_name)!==name);
  const completed=byPhone.filter(r=>r.status==="entregada");
  const label=byPhone.length ? (conflict ? "Teléfono conocido · verificar nombre" : completed.length ? "Cliente recurrente probable" : "Teléfono con historial") : byName.length ? "Posible coincidencia por nombre" : "Sin coincidencias en el historial";
  return {label,matches,conflict,byPhone,completed};
}
function renderWebCustomerHistory(record) {
  const holder=$("webCustomerHistory");
  holder.replaceChildren();
  const result=webCustomerHistory(record,records);
  const title=document.createElement("strong");
  title.textContent=result.label;
  holder.append(title);
  const note=document.createElement("p");
  note.textContent=result.matches.length ? result.matches.length+" orden(es) anterior(es) coincidente(s). Verifica la identidad antes de vincular datos." : "No se encontraron órdenes anteriores en la lista cargada; no confirma que sea un cliente nuevo.";
  holder.append(note);
  for(const r of result.matches.slice(0,5)){
    const p=document.createElement("p");
    p.textContent=r.folio+" · "+r.client_name+" · "+r.motorcycle+" · "+(states[r.status]||r.status);
    holder.append(p);
  }
  if(result.matches.length>5){const p=document.createElement("small");p.textContent="Se muestran las 5 coincidencias más recientes.";holder.append(p);}
}
function renderCustomerMatches() {
  const form=$("newForm"), holder=$("customerMatches");
  holder.replaceChildren();
  const key=customerPhoneKey(form.elements.namedItem("client_phone").value);
  const matches=key ? records.filter(r=>customerPhoneKey(r.client_phone)===key) : [];
  holder.hidden=!matches.length;
  if (!matches.length) return;
  const names=new Map();
  for(const r of matches) {
    const nameKey=String(r.client_name).trim().replace(/\s+/g," ").toLocaleLowerCase("es");
    if(!names.has(nameKey)) names.set(nameKey,new Map());
    const motos=names.get(nameKey), motoKey=String(r.motorcycle).trim().toLocaleLowerCase("es")+"|"+(r.motorcycle_year||"");
    if(!motos.has(motoKey)) motos.set(motoKey,r);
  }
  const title=document.createElement("p");
  title.textContent=names.size>1 ? "Este teléfono tiene nombres distintos. Comprueba quién es el cliente antes de elegir." : "Encontramos servicios anteriores. Selecciona los datos si corresponden al mismo cliente y moto.";
  holder.append(title);
  for(const motos of names.values()) for(const r of motos.values()) {
    const button=document.createElement("button");
    button.type="button";
    button.className="day-order";
    button.textContent=r.client_name+" · "+r.motorcycle+(r.motorcycle_year?" · "+r.motorcycle_year:"");
    button.addEventListener("click",()=>{
      form.elements.namedItem("client_name").value=r.client_name;
      form.elements.namedItem("motorcycle").value=r.motorcycle;
      form.elements.namedItem("motorcycle_year").value=r.motorcycle_year||"";
      holder.hidden=true;resetManualChoice();
    });
    holder.append(button);
  }
  const note=document.createElement("small");
  note.textContent="Si es otra persona o motocicleta, continúa con los datos correctos. No se fusionan registros.";
  holder.append(note);
}
$("newForm").elements.namedItem("client_phone").addEventListener("input",renderCustomerMatches);
$("newOrder").addEventListener("click", () => {
  newOrderIdentity=null;manualDraftKey=newUuid();resetManualChoice();
  for(const name of ["client_name","client_phone","motorcycle","motorcycle_year"])$("newForm").elements.namedItem(name).readOnly=false;
  $("customerMatches").hidden=true;
  showOrderFeedback("newMessage", "");
  $("newForm").reset();
  $("newForm")
    .querySelectorAll("[aria-invalid]")
    .forEach((input) => input.removeAttribute("aria-invalid"));
  $("newForm").elements.namedItem("requested_date").value = todayLocal();
  $("newDialog").showModal();
});
$("newForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("saveNew");
  if (btn.disabled) return;
  btn.disabled = true;
  const fields = Object.fromEntries(new FormData(e.currentTarget).entries());
  for (const name of ["client_name", "motorcycle", "service"]) {
    fields[name] = String(fields[name] || "").trim();
    if (fields[name].length < 2) {
      showOrderFeedback(
        "newMessage",
        "Completa el nombre, la moto y el servicio con al menos 2 caracteres.",
        true,
      );
      const input = $("newForm").elements.namedItem(name);
      input.setAttribute("aria-invalid", "true");
      input.focus();
      btn.disabled = false;
      return;
    }
  }
  const phone = String(fields.client_phone || "").replace(/\D/g, "");
  if (phone.length < 10 || phone.length > 15) {
    showOrderFeedback(
      "newMessage",
      "El teléfono debe tener entre 10 y 15 dígitos.",
      true,
    );
    $("newForm")
      .elements.namedItem("client_phone")
      .setAttribute("aria-invalid", "true");
    $("newForm").elements.namedItem("client_phone").focus();
    btn.disabled = false;
    return;
  }
  const payload = {
    ...fields,
    client_phone: phone,
    source: "manual",
    motorcycle_year: fields.motorcycle_year
      ? Number(fields.motorcycle_year)
      : null,
  };
  btn.textContent = "Guardando…";
  $("newForm").setAttribute("aria-busy", "true");
  const inputs = $("newForm").querySelectorAll("input,select,textarea");
  inputs.forEach((input) => (input.disabled = true));
  try {
    const identity=await resolveManualIdentity(payload);
    if(!identity){showOrderFeedback("newMessage","Confirma el expediente y vuelve a pulsar Guardar orden.");return;}
    if(identity.customer){payload.client_name=identity.customer.full_name;payload.client_phone=identity.customer.phone;}
    if(identity.bike){payload.motorcycle=identity.bike.model;payload.motorcycle_year=identity.bike.model_year;}
    const {data,error}=await db.rpc("tf_create_linked_manual_order",{p_payload:payload,p_key:manualDraftKey,p_customer:identity.customer_id,p_motorcycle:identity.motorcycle_id,p_shared_phone:identity.shared});
    if (error || !data?.id || !data?.folio)
      throw error || Error("Sin confirmación");
    $("newDialog").close();
    await loadRecords();
    message("Orden " + data.folio + " guardada.");
    if(!$("customersSection").hidden)void loadCustomerTab();
    await openOrder(data.id);
  } catch {
    showOrderFeedback(
      "newMessage",
      "No pudimos confirmar el guardado. Antes de repetir, cierra y actualiza la lista para comprobar si la moto ya aparece.",
      true,
    );
  } finally {
    btn.disabled = false;
    btn.textContent = "Guardar orden";
    inputs.forEach((input) => (input.disabled = false));
    $("newForm").setAttribute("aria-busy", "false");
  }
});
$("newForm").addEventListener("input", (event) => {
  event.target.removeAttribute("aria-invalid");
  if(["client_name","client_phone","motorcycle","motorcycle_year"].includes(event.target.name))resetManualChoice();
});

const ORDER_TOUR_SEEN_KEY = "tf-orden-recorrido-v1";
const orderTourSteps = [
  {
    id: "orderInfo",
    title: "Datos de la orden",
    text: "El folio y nombre aparecen arriba, listos para la comanda de papel. Aquí puedes comprobar la motocicleta, teléfono, servicio y cita.",
  },
  {
    id: "orderStatus",
    title: "Estado de la moto",
    text: "Selecciona si está pendiente, en reparación, lista o entregada. El cambio no se guarda hasta pulsar el botón siguiente.",
  },
  {
    id: "internalNotes",
    title: "Anota los avances",
    text: "Escribe aquí lo que encontraste al revisar la moto o las indicaciones para el trabajo.",
  },
  {
    id: "saveOrder",
    title: "Guardar cambios",
    text: "Pulsa aquí cuando hayas cambiado el estado o las notas internas de la moto.",
  },
  {
    id: "printOrder",
    title: "Comanda para la moto",
    text: "Es el ticket interno que pegas o sujetas a la moto para identificar el trabajo. No lleva precios.",
  },
  {
    id: "addItem",
    title: "Nota · Agregar trabajos",
    text: "La nota es para el cliente. Aquí escribes cada trabajo o refacción, cantidad y precio.",
  },
  {
    id: "saveItems",
    title: "Guardar precios de la nota",
    text: "Guarda los conceptos y el total que verá el cliente. La comanda se imprime desde su propio botón.",
  },
  {
    id: "pdfDownload",
    title: "Descargar nota para el cliente",
    text: "Genera el PDF con los conceptos y el total. No es una factura fiscal.",
  },
  {
    id: "pdfShare",
    title: "Compartir nota con el cliente",
    text: "En teléfonos compatibles puedes compartir el PDF a WhatsApp u otra app. Si no, descárgalo y adjúntalo.",
  },
];
let orderGuideIndex = 0;
function hideOrderGuide() {
  $("orderTourPanel").hidden = true;
  document
    .querySelectorAll(".guide-highlight")
    .forEach((el) => el.classList.remove("guide-highlight"));
}
function renderOrderGuide() {
  const step = orderTourSteps[orderGuideIndex];
  if (!step) return;
  $("orderTourPanel").hidden = false;
  $("orderTourTitle").textContent = step.title;
  $("orderTourText").textContent = step.text;
  $("orderTourCounter").textContent =
    orderGuideIndex + 1 + " / " + orderTourSteps.length;
  $("orderTourPrev").disabled = orderGuideIndex === 0;
  $("orderTourNext").textContent =
    orderGuideIndex === orderTourSteps.length - 1 ? "Terminar" : "Siguiente";
  document
    .querySelectorAll(".guide-highlight")
    .forEach((el) => el.classList.remove("guide-highlight"));
  const highlight = $(step.id);
  if (highlight) {
    highlight.classList.add("guide-highlight");
    highlight.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "nearest",
      inline: "nearest",
    });
  }
}
function startOrderGuide(auto = false) {
  if (!$("orderDialog").open) return;
  orderGuideIndex = 0;
  renderOrderGuide();
  if (auto) localStorage.setItem(ORDER_TOUR_SEEN_KEY, "1");
}
$("orderTutorialButton").addEventListener("click", () => startOrderGuide());
$("orderTourNext").addEventListener("click", () => {
  if (orderGuideIndex === orderTourSteps.length - 1) {
    hideOrderGuide();
    return;
  }
  orderGuideIndex++;
  renderOrderGuide();
});
$("orderTourPrev").addEventListener("click", () => {
  orderGuideIndex = Math.max(0, orderGuideIndex - 1);
  renderOrderGuide();
});
$("orderTourClose").addEventListener("click", hideOrderGuide);
$("orderDialog").addEventListener("close", hideOrderGuide);

function renderManualTag(){
  const active=!!selected?.folio && !!selected?.client_name &&
    !["entregada","cancelada"].includes(selected.status) &&
    !(selected.source==="web" && selected.status==="pendiente");
  $("manualTag").classList.toggle("is-reference-only",!active);
  $("manualTagHeading").textContent=active?"Comanda manual":"Datos de la orden";
  $("orderTitle").textContent=selected?.folio||"Orden";
  $("manualTagName").textContent=selected?.client_name||"—";
  $("manualTagHint").hidden=!active;
}
function setDirectoryStatus(state){
  const status=$("customerDirectoryStatus");
  status.textContent=({linked:"Vinculado",pending:"Pendiente de vincular",loading:"Consultando…",error:"No disponible"})[state];
  status.dataset.state=state;
}

async function openOrder(id) {
  selected = records.find((record) => record.id === id);
  if (!selected) {
    message("La orden ya no está disponible; actualiza el panel.", true);
    return;
  }
  renderManualTag();
  $("customerDirectoryPanel").open=false;
  setDirectoryStatus(selected.customer_id?"loading":"pending");
  const container = $("orderInfo");
  container.replaceChildren();
  textRow(
    container,
    "Motocicleta",
    selected.motorcycle +
      (selected.motorcycle_year ? " · " + selected.motorcycle_year : ""),
  ).className = "order-motorcycle";
  textRow(container, "Teléfono", crmPhone(selected.client_phone));
  textRow(container, "Servicio solicitado", selected.service).className =
    "order-service";
  textRow(
    container,
    "Fecha solicitada",
    formatDate(selected.requested_date) + " · " + selected.requested_slot,
  ).className = "order-service";
  if (selected.details)
    textRow(container, "Observaciones", selected.details).className =
      "order-details";
  $("orderStatus").value = selected.status;
  $("bookingProposal").hidden = true;
  showOrderFeedback("bookingActionMessage", "");
  renderBookingApproval();
  $("internalNotes").value = selected.internal_notes || "";
  updateOrderSaveState();
  $("items").replaceChildren();
  showOrderFeedback("itemsMessage", "");
  showOrderFeedback("orderMessage", "");
  showOrderFeedback("pdfMessage", "");
  showOrderFeedback("printMessage", "");
  $("orderCompletion").hidden = true;
  finState=null;$("orderQuoteDetails").open=false;$("orderQuoteStatus").textContent="Consultando…";$("orderQuoteContent").replaceChildren();
  linesLoaded = false;
  linesDirty = false;
  savedLines = [];
  serviceLines = [];
  const version = ++orderLoadVersion;
  $("linesState").textContent = "Cargando desglose…";
  setLineControls(true);
  hideOrderGuide();
  $("orderDialog").showModal();
  $("orderDialog").scrollTop = 0;
  void renderCustomerDirectory(selected,version);
  void loadOrderFinance(id,version);
  try {
    const data = await readLines(db, id);
    if (version !== orderLoadVersion || !$("orderDialog").open) return;
    serviceLines = data;
    savedLines = JSON.parse(JSON.stringify(data));
    linesLoaded = true;
    renderLines();
    setLineControls(false);syncFinanceLineLock();
  } catch (error) {
    if (version !== orderLoadVersion) return;
    $("linesState").textContent =
      "Desglose no disponible. Cierra y vuelve a abrir la orden para reintentar.";
    showOrderFeedback("itemsMessage", saveError(error), true);
  }
}
// Las propuestas conservan la fecha original hasta que el cliente acepta.
// Se almacenan como una nota estructurada en el campo existente de notas internas.
function bookingProposalData(record) {
  const matches = [...String(record.internal_notes || "").matchAll(/^\[TF_PROPUESTA (\d{4}-\d{2}-\d{2}) \| ([^\]\n]+)\]$/gm)];
  const last = matches[matches.length-1];
  return last ? {date:last[1],slot:last[2]} : null;
}
function renderBookingApproval() {
  const web = selected?.source === "web";
  $("bookingApproval").hidden = !web;
  if (!web) return;
  renderWebCustomerHistory(selected);
  const pending = selected.status === "pendiente";
  const proposal = pending ? bookingProposalData(selected) : null;
  for (const id of ["approveBooking","proposeBooking","rejectBooking"]) $(id).hidden = !pending;
  $("approveBooking").textContent = proposal ? "Confirmar fecha propuesta" : "Aceptar cita";
  $("bookingApprovalText").textContent = proposal
    ? "Esperando respuesta del cliente · Propuesta: " + formatDate(proposal.date) + " · " + proposal.slot
    : pending ? "Solicitud web pendiente de aprobación. Verifica la disponibilidad antes de confirmar."
    : "Estado registrado: " + (states[selected.status] || selected.status);
  const phone = String(selected.client_phone || "").replace(/\D/g, "");
  const destination = phone.length === 10 ? "52" + phone : phone;
  const intro = "Hola, " + selected.client_name + ". Torre Fuerte: ";
  const text = selected.status === "confirmada"
    ? intro + "confirmamos tu cita " + selected.folio + " para " + formatDate(selected.requested_date) + " · " + selected.requested_slot + "."
    : selected.status === "cancelada" ? intro + "no podremos atender tu solicitud " + selected.folio + " en esta ocasión. Gracias por contactarnos."
    : proposal ? intro + "te proponemos " + formatDate(proposal.date) + " · " + proposal.slot + " para tu solicitud " + selected.folio + ". ¿Nos confirmas si te funciona?"
    : intro + "te contactamos por tu solicitud " + selected.folio + " para revisar disponibilidad.";
  $("bookingContact").href = "https://wa.me/" + destination + "?text=" + encodeURIComponent(text);
  $("bookingContact").textContent = selected.status === "confirmada" ? "Enviar confirmación por WhatsApp" : selected.status === "cancelada" ? "Avisar rechazo por WhatsApp" : proposal ? "Enviar propuesta por WhatsApp" : "Contactar por WhatsApp";
}
async function saveBookingDecision(changes, success) {
  if (!selected || selected.source !== "web" || selected.status !== "pendiente" || savingOrder) return;
  if ($("internalNotes").value !== (selected.internal_notes || "") || $("orderStatus").value !== selected.status) {
    showOrderFeedback("bookingActionMessage", "Guarda o descarta los cambios de estado y notas antes de continuar.", true); return;
  }
  savingOrder = true;
  const ids = ["approveBooking","proposeBooking","rejectBooking","saveProposal","saveOrder","internalNotes","orderStatus","proposalDate","proposalSlot"];
  ids.forEach(id=>$(id).disabled=true);
  showOrderFeedback("bookingActionMessage","Guardando…");
  try {
    const {data,error} = await db.from("tf_requests").update(changes).eq("id",selected.id).eq("status","pendiente").eq("updated_at",selected.updated_at).select("*").single();
    if (error || !data?.id) throw error || Error("Sin confirmación");
    selected=data;
    renderManualTag();
    $("orderStatus").value=data.status;
    $("internalNotes").value=data.internal_notes || "";
    $("bookingProposal").hidden=true;
    renderBookingApproval();
    await loadRecords();
    showOrderFeedback("bookingActionMessage",success);
  } catch {
    showOrderFeedback("bookingActionMessage","No pudimos confirmar el cambio. Cierra la orden y actualiza antes de repetir.",true);
  } finally {
    savingOrder=false;
    ids.forEach(id=>$(id).disabled=false);
    updateOrderSaveState();
  }
}
$("approveBooking").addEventListener("click", () => {
  if(selected && !selected.customer_id){showOrderFeedback("bookingActionMessage","Vincula primero el expediente del cliente y su motocicleta en el apartado superior.",true);$("customerDirectoryPanel").open=true;$("customerDirectoryPanel").scrollIntoView({block:"nearest"});return;}
  const proposal = bookingProposalData(selected || {});
  if (!confirm(proposal ? "¿El cliente ya aceptó la fecha propuesta por WhatsApp?" : "¿Confirmar la fecha y horario solicitados?")) return;
  const changes = {status:"confirmada"};
  if (proposal) {
    changes.requested_date=proposal.date;
    changes.requested_slot=proposal.slot;
  }
  saveBookingDecision(changes,"Cita confirmada. Ahora puedes avisar al cliente por WhatsApp.");
});
$("proposeBooking").addEventListener("click", () => {
  if (!selected || savingOrder || finBusy) return;
  const proposal=bookingProposalData(selected);
  $("proposalDate").min=todayLocal();
  $("proposalDate").value=proposal?.date || selected.requested_date;
  $("proposalSlot").value=proposal?.slot || selected.requested_slot;
  $("bookingProposal").hidden=false;
});
$("saveProposal").addEventListener("click", () => {
  const date=$("proposalDate").value,slot=$("proposalSlot").value;
  if (!date || date<todayLocal() || new Date(date+"T12:00:00").getDay()===0) {
    showOrderFeedback("bookingActionMessage","Selecciona una fecha válida de lunes a sábado, a partir de hoy.",true); return;
  }
  const notes=String(selected.internal_notes || "").replace(/^\[TF_PROPUESTA [^\n]*\]\n?/gm,"").trim();
  const updated=(notes ? notes+"\n" : "")+"[TF_PROPUESTA "+date+" | "+slot+"]";
  if(updated.length>2000){showOrderFeedback("bookingActionMessage","Las notas internas están llenas. Reduce su longitud antes de guardar la propuesta.",true);return;}
  saveBookingDecision({internal_notes:updated},"Propuesta guardada. Envía el mensaje y espera la respuesta del cliente.");
});
$("rejectBooking").addEventListener("click", () => {
  if (!confirm("¿Rechazar esta solicitud? La cita quedará cancelada.")) return;
  saveBookingDecision({status:"cancelada"},"Solicitud cancelada. Puedes avisar al cliente por WhatsApp.");
});
function updateOrderSaveState() {
  const changed =
    selected &&
    ($("orderStatus").value !== selected.status ||
      $("internalNotes").value !== (selected.internal_notes || ""));
  $("orderSaveState").textContent = savingOrder
    ? "Guardando…"
    : changed
      ? "Cambios sin guardar"
      : "Sin cambios pendientes";
}
for (const id of ["orderStatus", "internalNotes"]) {
  $(id).addEventListener("input", () => {
    showOrderFeedback("orderMessage", "");
    $("orderCompletion").hidden = true;
    updateOrderSaveState();
  });
}
$("jumpToNote").addEventListener("click", (event) => {
  event.preventDefault();
  $("docClientHeading").focus({ preventScroll: true });
  $("docClientHeading").scrollIntoView({ block: "start", behavior: "instant" });
});
$("completionNote").addEventListener("click", () => $("jumpToNote").click());
$("saveOrder").addEventListener("click", async () => {
  if (!selected || savingOrder || finBusy) return;
  savingOrder = true;
  const previousStatus = selected.status;
  $("orderCompletion").hidden = true;
  updateOrderSaveState();
  $("orderEditing").setAttribute("aria-busy", "true");
  showOrderFeedback("orderMessage", "");
  $("orderStatus").disabled = true;
  $("internalNotes").disabled = true;
  $("saveOrder").disabled = true;
  for (const id of ["approveBooking","proposeBooking","rejectBooking","saveProposal"]) $(id).disabled = true;
  try {
    const { data, error } = await db
      .from("tf_requests")
      .update({
        status: $("orderStatus").value,
        internal_notes: $("internalNotes").value,
      })
      .eq("id", selected.id)
      .select("*")
      .single();
    if (error || !data?.id) {
      showOrderFeedback(
        "orderMessage",
        "No se pudo actualizar la orden. Revisa la conexión.",
        true,
      );
      return;
    }
    selected = data;
    renderManualTag();
    renderBookingApproval();
    if(finState)renderOrderQuotes();
    await loadRecords();
    showOrderFeedback("orderMessage", "Estado y notas guardados");
    if (
      selected.status !== previousStatus &&
      ["lista", "entregada"].includes(selected.status)
    ) {
      const ready = selected.status === "lista";
      $("completionTitle").textContent = ready
        ? "Lista para entregar"
        : "Entrega registrada";
      $("completionSummary").textContent =
        selected.folio + " · " + selected.motorcycle + " · " + selected.service;
      $("orderCompletion").hidden = false;
      showOrderFeedback(
        "orderMessage",
        ready
          ? "Estado y notas guardados. La orden está lista para entregar."
          : "Estado y notas guardados. La entrega quedó registrada.",
      );
      $("orderCompletion").scrollIntoView({
        block: "nearest",
        behavior: "instant",
      });
    }
    message("Cambios guardados en " + selected.folio + ".");
  } catch {
    showOrderFeedback(
      "orderMessage",
      "No se pudo conectar para guardar los cambios.",
      true,
    );
  } finally {
    savingOrder = false;
    updateOrderSaveState();
    $("orderEditing").setAttribute("aria-busy", "false");
    $("orderStatus").disabled = false;
    $("internalNotes").disabled = false;
    $("saveOrder").disabled = false;
    for (const id of ["approveBooking","proposeBooking","rejectBooking","saveProposal"]) $(id).disabled = false;
  }
});
function lineElement(line, i) {
  const div = document.createElement("div");
  div.className = "itemrow";
  const make = (title, el) => {
    const label = document.createElement("label");
    label.textContent = title;
    label.appendChild(el);
    div.appendChild(label);
  };
  const type = document.createElement("select");
  [
    ["mano_obra", "Mano de obra"],
    ["refaccion", "Refacción"],
  ].forEach(([v, t]) => {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = t;
    type.appendChild(o);
  });
  type.value = line.kind;
  type.addEventListener("change", () => {
    serviceLines[i].kind = type.value;
    markLinesDirty();
  });
  make("Tipo", type);
  const description = document.createElement("input");
  description.placeholder = "Descripción";
  description.maxLength = 200;
  description.minLength = 2;
  description.required = true;
  description.value = line.description;
  description.addEventListener("input", () => {
    serviceLines[i].description = description.value;
    markLinesDirty();
  });
  make("Concepto", description);
  const quantity = document.createElement("input");
  quantity.type = "number";
  quantity.step = "0.01";
  quantity.required = true;
  quantity.inputMode = "decimal";
  quantity.min = "0.01";
  quantity.max = "999999";
  quantity.value = Number.isFinite(line.quantity) ? line.quantity : "";
  quantity.addEventListener("input", () => {
    serviceLines[i].quantity =
      quantity.value === "" ? NaN : Number(quantity.value);
    markLinesDirty();
    updateTotal();
  });
  make("Cantidad", quantity);
  const price = document.createElement("input");
  price.type = "number";
  price.min = "0";
  price.step = "0.01";
  price.required = true;
  price.inputMode = "decimal";
  price.max = "99999999";
  price.value = Number.isFinite(line.unit_price) ? line.unit_price : "";
  price.addEventListener("input", () => {
    serviceLines[i].unit_price = price.value === "" ? NaN : Number(price.value);
    markLinesDirty();
    updateTotal();
  });
  make("Precio", price);
  const remove = document.createElement("button");
  remove.type = "button";
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("class", "icon");
  icon.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", "#icon-close");
  icon.append(use);
  remove.append(icon);
  remove.setAttribute("aria-label", "Quitar concepto");
  remove.addEventListener("click", () => {
    serviceLines.splice(i, 1);
    markLinesDirty();
    renderLines();
    const adjacent = $("items").children[Math.min(i, serviceLines.length - 1)];
    (adjacent?.querySelector("button") || $("addItem")).focus();
  });
  div.appendChild(remove);
  return div;
}
function renderLines() {
  const holder = $("items");
  holder.replaceChildren();
  serviceLines.forEach((line, i) => holder.append(lineElement(line, i)));
  $("linesState").textContent = serviceLines.length
    ? "Importes en MXN · hasta dos decimales"
    : "Aún sin conceptos. Agrega el primer trabajo o refacción.";
  updateTotal();
}
function updateTotal() {
  const total = totalCents(serviceLines) / 100;
  $("total").textContent = Number.isFinite(total)
    ? currency(total)
    : "Importes pendientes";
  $("total").classList.toggle("is-incomplete", !Number.isFinite(total));
}
$("addItem").addEventListener("click", () => {
  if (!linesLoaded || savingLines || finState?.charge) return;
  markLinesDirty();
  serviceLines.push({
    kind: "mano_obra",
    description: "",
    quantity: 1,
    unit_price: 0,
  });
  showOrderFeedback("itemsMessage", "");
  renderLines();
  $("items").lastElementChild?.querySelector("input")?.focus();
});
$("saveItems").addEventListener("click", saveLines);
function markLinesDirty() {
  linesDirty = true;
  showOrderFeedback("itemsMessage", "");
  showOrderFeedback("pdfMessage", "");
  $("linesState").textContent = "Cambios sin guardar · importes en MXN";
}
function setLineControls(disabled) {
  document
    .querySelectorAll(
      ".document-panel--client button:not(#orderQuoteContent button),.document-panel--client input:not(#orderQuoteContent input),.document-panel--client select:not(#orderQuoteContent select)",
    )
    .forEach((control) => (control.disabled = disabled));
}
$("orderDialog").addEventListener("cancel", (event) => {
  if (
    savingLines ||
    documentBusy || finBusy ||
    savingOrder ||
    (hasUnsavedOrderChanges() &&
      !confirm("Hay cambios sin guardar. ¿Cerrar y descartarlos?"))
  )
    event.preventDefault();
});
async function saveLines() {
  if (!selected || !linesLoaded || savingLines || finState?.charge) return false;
  if (!serviceLines.length && !savedLines.length) {
    showOrderFeedback(
      "itemsMessage",
      "Agrega un trabajo o refacción antes de guardar o generar la nota.",
      true,
    );
    return false;
  }
  if (!validateLines(serviceLines)) {
    const invalid = Array.from($("items").querySelectorAll("input")).find(
      (input) =>
        !input.checkValidity() ||
        (input.type === "text" && input.value.trim().length < 2),
    );
    invalid?.focus();
    showOrderFeedback(
      "itemsMessage",
      "Completa la descripción (mínimo 2 letras), cantidad mayor que cero y precio válido. Usa como máximo dos decimales.",
      true,
    );
    return false;
  }
  if (!linesDirty) return true;
  showOrderFeedback("itemsMessage", "");
  savingLines = true;
  setLineControls(true);
  $("saveItems").textContent = "Guardando y verificando…";
  try {
    serviceLines = await persistLines(
      db,
      selected.id,
      serviceLines,
      savedLines,
    );
    savedLines = JSON.parse(JSON.stringify(serviceLines));
    linesDirty = false;
    showOrderFeedback("pdfMessage", "");
    renderLines();
    showOrderFeedback(
      "itemsMessage",
      serviceLines.length
        ? "Desglose guardado y verificado. Total: " +
            currency(totalCents(serviceLines) / 100) +
            "."
        : "Desglose eliminado y verificado.",
    );
    return true;
  } catch (error) {
    // REST no es transaccional. Bloquear reintentos a ciegas tras un resultado parcial o incierto.
    linesLoaded = false;
    showOrderFeedback(
      "itemsMessage",
      saveError(error) +
        " Tus cambios siguen visibles; revísalos antes de cerrar. Es posible que algunos conceptos sí se hayan guardado.",
      true,
    );
    return false;
  } finally {
    savingLines = false;
    setLineControls(!linesLoaded);syncFinanceLineLock();
    $("saveItems").textContent = "Guardar desglose de precios";
  }
}

function generateTicket() {
  if (!selected) return;
  const div = $("printReceipt");
  div.replaceChildren();
  const add = (tag, txt, cl = "") => {
    const el = document.createElement(tag);
    el.textContent = txt;
    if (cl) el.className = cl;
    div.append(el);
  };
  add("h1", "TORRE FUERTE");
  add("p", "TALLER DE MOTOCICLETAS · PUERTO ESCONDIDO", "center");
  add("hr", "");
  add("p", "COMANDA PARA LA MOTO", "center");
  add("p", "USO INTERNO · SIN PRECIOS", "center");
  add("p", "FOLIO: " + selected.folio);
  add(
    "p",
    "Registrada: " +
      new Date(selected.created_at).toLocaleString("es-MX", {
        timeZone: "America/Mexico_City",
      }),
  );
  add("hr", "");
  add("p", "CLIENTE: " + selected.client_name);
  add("p", "TELÉFONO: " + selected.client_phone);
  add(
    "p",
    "MOTO: " +
      selected.motorcycle +
      (selected.motorcycle_year ? " (" + selected.motorcycle_year + ")" : ""),
  );
  add("p", "SERVICIO: " + selected.service);
  add("p", "FECHA SOLICITADA: " + formatDate(selected.requested_date));
  add("p", "HORARIO SOLICITADO: " + selected.requested_slot);
  if (selected.details) add("p", "OBSERVACIONES: " + selected.details);
  add("hr", "");
  add("p", "ESTADO: " + (states[selected.status] || selected.status));
  add("p", "PARA SUJETAR A LA MOTO DURANTE EL SERVICIO", "center");
  add("p", "No es nota de cobro ni factura.", "center");
  if (selected.status === "pendiente")
    add("p", "Cita pendiente de confirmar.", "center");
}
$("printOrder").addEventListener("click", () => {
  if (!selected) return;
  generateTicket();
  showOrderFeedback(
    "printMessage",
    "Comanda preparada. Elige tu impresora en el diálogo del navegador; comprueba la impresión en la impresora.",
  );
  window.print();
});
let pdfLibrary;
async function ensurePdfLibrary() {
  if (window.pdfMake?.vfs) return;
  if (!pdfLibrary) {
    const load = (src) =>
      new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = src;
        script.onload = resolve;
        script.onerror = () => {
          script.remove();
          reject(
            Error(
              "No se pudo cargar la herramienta PDF. Revisa internet y reintenta.",
            ),
          );
        };
        document.head.append(script);
      });
    pdfLibrary = (async () => {
      if (!window.pdfMake)
        await load(
          "https://cdn.jsdelivr.net/npm/pdfmake@0.2.20/build/pdfmake.min.js",
        );
      if (!window.pdfMake.vfs)
        await load(
          "https://cdn.jsdelivr.net/npm/pdfmake@0.2.20/build/vfs_fonts.min.js",
        );
    })().catch((error) => {
      pdfLibrary = null;
      throw error;
    });
  }
  await pdfLibrary;
}

function moneyCents(n){return currency(Number(n)/100);}
function finButton(label,fn,primary=false){const b=crmNode("button",primary?"primary":"",label);b.type="button";b.addEventListener("click",fn);return b;}
function finField(parent,label,type="number",value=""){const input=crmNode("input");input.type=type;input.value=value;if(type==="number"){input.min="0";input.step=".01";input.inputMode="decimal";}else input.maxLength=300;crmIdentityField(parent,label,input);return input;}
function finMethod(parent){const el=crmNode("select");for(const [v,t] of [["efectivo","Efectivo"],["transferencia","Transferencia"],["tarjeta","Tarjeta"]])el.add(new Option(t,v));crmIdentityField(parent,"Método de pago",el);return el;}
function finAmount(input){const v=Number(input.value);if(!input.value.trim()||!Number.isFinite(v)||v<0||v>1000000000||Math.abs(v*100-Math.round(v*100))>.00001)throw Error("Indica un importe válido con hasta dos decimales.");return Math.round(v*100);}
function finMetrics(parent,values){const dl=crmNode("dl","crm-fields finance-metrics");for(const [label,val] of values)crmField(dl,label,val);parent.append(dl);}
function finFeedback(parent,msg,bad=false){let p=parent.querySelector(".fin-feedback");if(!p){p=crmNode("p","fin-feedback");parent.prepend(p);}p.textContent=msg;p.classList.toggle("is-error",bad);}
async function finCall(action,order,data){const {data:result,error}=await db.rpc("tf_fin_command",{p_action:action,p_order:order,p_data:data});if(error)throw error;return result;}
function syncFinanceLineLock(){if(finState?.charge){for(const c of $("items").querySelectorAll("input,select,button"))c.disabled=true;$("addItem").disabled=true;$("saveItems").disabled=true;$("total").textContent=moneyCents(finState.charge.total_cents);$("linesState").textContent="Importe final cerrado. Los conceptos ya no se pueden modificar.";}}
async function loadOrderFinance(id,version){
 const user=currentUser,holder=$("orderQuoteContent");
 try{const [c,q]=await Promise.all([db.from("tf_charges").select("*").eq("request_id",id).maybeSingle(),db.from("tf_quotes").select("*").eq("request_id",id).order("revision",{ascending:false}).limit(1000)]);
 if(user!==currentUser||version!==orderLoadVersion||!$("orderDialog").open)return false;
 if(c.error||q.error)throw c.error||q.error;finState={id,charge:c.data,quotes:q.data};renderOrderQuotes();syncFinanceLineLock();return true;
 }catch{if(user===currentUser&&version===orderLoadVersion){finState=null;$("orderQuoteStatus").textContent="No disponible";holder.replaceChildren(crmNode("p","fin-feedback is-error","No se pudo consultar la cotización."),finButton("Reintentar",()=>void loadOrderFinance(id,version)));showOrderFeedback("pdfMessage","No se pudo comprobar el importe final. Reabre la orden antes de generar la nota.",true);}return false;}
}
async function runQuoteAction(action,data){
 if(!["quote","finalize","approve","reject"].includes(action)||finBusy||savingLines||savingOrder||documentBusy||!selected||!finState||!$("orderDialog").open)return;
 const id=selected.id,v=orderLoadVersion,user=currentUser,holder=$("orderQuoteContent"),active=()=>user===currentUser&&v===orderLoadVersion&&$("orderDialog").open&&selected?.id===id;
 finBusy=true;const controls=[...holder.querySelectorAll("button,input,select")];controls.forEach(x=>x.disabled=true);
 try{
  if(["quote","finalize"].includes(action)){if(!(await saveLines()))throw Error("Guarda un desglose válido antes de continuar.");if(!active())return;}
  setLineControls(true);await finCall(action,id,data);if(!active())return;
  const verified=await loadOrderFinance(id,v);if(verified&&active())finFeedback(holder,"Guardado y verificado.");
 }catch(e){if(active())finFeedback(holder,e?.message||"No se pudo confirmar. Revisa la cotización antes de repetir.",true);}
 finally{finBusy=false;controls.forEach(x=>x.disabled=false);if(active()){setLineControls(!linesLoaded);syncFinanceLineLock();}}
}
function renderOrderQuotes(){
 const holder=$("orderQuoteContent"),f=finState;if(!f||!selected)return;holder.replaceChildren();
 const pending=f.quotes.find(q=>q.status==="pendiente"),approved=f.quotes.find(q=>q.status==="autorizada"),charge=f.charge,canceled=selected.status==="cancelada";
 $("orderQuoteStatus").textContent=charge?"Importe final":pending?"Por autorizar":approved?"Autorizada":f.quotes.length?"Sin autorización":"Sin cotizar";
 if(charge||approved||pending){const q=charge||pending||approved;finMetrics(holder,[[charge?"Importe final":pending?"Presupuesto pendiente":"Importe autorizado",moneyCents(q.total_cents)]]);}
 if(!charge&&!canceled){
  const discount=finField(holder,"Descuento en MXN","number",String(Number(pending?.discount_cents??approved?.discount_cents??0)/100));const key=newUuid();
  holder.append(crmNode("p","crm-empty","Se utilizará el desglose de trabajos y refacciones de esta orden."));
  const bar=crmNode("div","crm-actions");
  bar.append(finButton(pending?"Nueva versión":"Crear cotización",()=>{try{const d=finAmount(discount);if(pending&&!confirm("¿Sustituir la cotización pendiente por una nueva versión?"))return;void runQuoteAction("quote",{key,discount_cents:d});}catch(e){finFeedback(holder,e.message,true);}},true));
  if(!pending)bar.append(finButton("Cerrar importe final",()=>{try{const d=finAmount(discount);if(confirm("¿Cerrar el importe final? Ya no podrás modificar los conceptos."))void runQuoteAction("finalize",{discount_cents:d});}catch(e){finFeedback(holder,e.message,true);}}));holder.append(bar);
 }
 if(f.quotes.length){
  const list=crmSection(holder,"Cotizaciones");const labels={pendiente:"Por autorizar",autorizada:"Autorizada",rechazada:"Rechazada",sustituida:"Sustituida"};
  for(const q of f.quotes){
   const card=crmNode("div","crm-bike");card.append(crmNode("strong","","Cotización v"+q.revision+" · "+moneyCents(q.total_cents)),crmNode("p","crm-empty",(labels[q.status]||q.status)+(q.decision_note?" · "+q.decision_note:"")));
   if(q.status==="pendiente"&&!charge&&!canceled){const phone=customerPhoneKey(selected.client_phone);if(phone){const link=crmNode("a","crm-action crm-whatsapp","Enviar por WhatsApp");const msg="TORRE FUERTE · Cotización "+selected.folio+" v"+q.revision+"\n"+q.lines.map(x=>x.description+" × "+x.quantity+" · "+moneyCents(x.total_cents)).join("\n")+"\nDescuento: "+moneyCents(q.discount_cents)+"\nTotal: "+moneyCents(q.total_cents)+"\nPor favor confirma si autorizas este presupuesto.";link.href="https://wa.me/"+(phone.length===10?"52"+phone:phone)+"?text="+encodeURIComponent(msg);link.target="_blank";link.rel="noopener noreferrer";card.append(link);}
    const note=finField(card,"Confirmación del cliente (WhatsApp, verbal, etc.)","text"),bar=crmNode("div","crm-actions");
    for(const [action,label] of [["approve","Autorizar"],["reject","Rechazar"]])bar.append(finButton(label,()=>{if(note.value.trim().length<3){finFeedback(holder,"Indica cómo respondió el cliente.",true);return;}if(confirm("¿Confirmas la respuesta del cliente?"))void runQuoteAction(action,{quote_id:q.id,note:note.value.trim()});},action==="approve"));card.append(bar);
   }list.append(card);
  }
 }
 holder.append(crmNode("p","crm-empty","Los pagos y anticipos se registran exclusivamente desde Caja."));
}
function commercialVisible(){return !!currentUser&&!$("financeSection").hidden&&!$("financeSalesPanel").hidden;}
function cashVisible(){return !!currentUser&&!$("financeSection").hidden&&!$("financeCashPanel").hidden;}
function clearCommercial(){
 ++commercialVersion;++cashVersion;++cashListVersion;commercialOrder=null;commercialState=null;cashEligible=null;financeListLimit=30;$("financePaymentFilter").value="pending";
 $("financeSearch").value="";$("financeOrderList").replaceChildren();$("financeOrderHeading").replaceChildren();$("commercialFinance").replaceChildren();$("cashContent").replaceChildren();$("financeDetail").hidden=true;$("financePicker").hidden=false;
}
function switchFinanceView(view){
 if(finBusy||cashBusy)return;
 const sales=view==="sales";$("financeSalesPanel").hidden=!sales;$("financeCashPanel").hidden=sales;
 if(sales){++cashVersion;commercialOrder=null;commercialState=null;$("financeDetail").hidden=true;$("financePicker").hidden=false;void loadCashEligible();}else{++commercialVersion;++cashListVersion;void loadCash();}
}
async function fetchFinanceRows(table,fields,filter){
 const all=[];for(let offset=0;;offset+=500){let query=db.from(table).select(fields).order(table==="tf_charges"?"request_id":"id",{ascending:true}).range(offset,offset+499);if(filter)query=filter(query);const {data,error}=await query;if(error)throw error;all.push(...data);if(data.length<500)return all;}
}
async function loadCashEligible(){
 if(!commercialVisible()||commercialOrder)return;
 const user=currentUser,v=++cashListVersion,active=()=>user===currentUser&&v===cashListVersion&&commercialVisible()&&!commercialOrder;
 cashEligible=null;renderFinanceOrders();
 try{const [quotes,charges,payments]=await Promise.all([fetchFinanceRows("tf_quotes","id,request_id,total_cents,revision",q=>q.eq("status","autorizada")),fetchFinanceRows("tf_charges","request_id,total_cents"),fetchFinanceRows("tf_payments","id,request_id,amount_cents,reversed_at")]);if(!active())return;
 const map=new Map();function item(id){if(!map.has(id))map.set(id,{due:null,paid:0,revision:0,hasPayments:false});return map.get(id);}
 for(const q of quotes){const x=item(q.request_id);if(q.revision>=x.revision){x.due=Number(q.total_cents);x.revision=q.revision;}}
 for(const c of charges)item(c.request_id).due=Number(c.total_cents);
 for(const p of payments){const x=item(p.request_id);x.hasPayments=true;if(!p.reversed_at)x.paid+=Number(p.amount_cents);}
 cashEligible=map;renderFinanceOrders();
 }catch(e){if(active()){$("financeListStatus").textContent="No se pudieron consultar los saldos.";$("financeOrderList").replaceChildren(finButton("Reintentar",loadCashEligible));}}
}
function renderFinanceOrders(){
 if(!commercialVisible()||commercialOrder)return;
 const term=String($("financeSearch").value||"").trim().toLocaleLowerCase("es"),holder=$("financeOrderList");holder.replaceChildren();
 if(!cashEligible){$("financeListStatus").textContent="Consultando saldos…";$("financeMore").hidden=true;return;}
 const all=$("financePaymentFilter").value==="all";
 const matches=records.filter(r=>{const f=cashEligible.get(r.id);return f&&(all?(f.due!==null||f.hasPayments):(r.status!=="cancelada"&&f.due!==null&&f.due>f.paid))&&(!term||[r.folio,r.client_name,r.client_phone,r.motorcycle].some(v=>String(v||"").toLocaleLowerCase("es").includes(term)));});
 $("financeListStatus").textContent=matches.length+" órdenes encontradas"+(records.length>=1000?" · últimas 1000 órdenes cargadas":"");
 if(!matches.length)holder.append(crmNode("p","crm-empty",all?"No hay órdenes que coincidan.":"No hay saldos pendientes. Autoriza una cotización o cierra el importe desde Órdenes."));
 for(const r of matches.slice(0,financeListLimit)){const f=cashEligible.get(r.id),tag=r.status==="cancelada"?"Cancelada":f.due===null?"Sin importe":f.due>f.paid?"Saldo "+moneyCents(f.due-f.paid):"Liquidada";holder.append(customerButton(r.folio+" · "+r.client_name,()=>void loadCommercialOrder(r.id),r.motorcycle+" · "+r.service,tag));}
 $("financeMore").hidden=matches.length<=financeListLimit;
}
async function loadCommercialOrder(id){
 if(!commercialVisible())return;
 const user=currentUser,v=++commercialVersion,holder=$("commercialFinance");commercialState=null;commercialOrder=records.find(r=>r.id===id)||{id};
 $("financePicker").hidden=true;$("financeDetail").hidden=false;$("financeOrderHeading").textContent="Consultando orden…";holder.textContent="Consultando cobros…";
 try{
 const [r,q,c,p]=await Promise.all([db.from("tf_requests").select("id,folio,client_name,client_phone,motorcycle,service,status").eq("id",id).single(),db.from("tf_quotes").select("id,request_id,total_cents,status,revision").eq("request_id",id).eq("status","autorizada").order("revision",{ascending:false}).limit(1),db.from("tf_charges").select("*").eq("request_id",id).maybeSingle(),fetchFinanceRows("tf_payments","*",q=>q.eq("request_id",id))]);
 if(user!==currentUser||v!==commercialVersion||!commercialVisible())return;
 if(r.error||q.error||c.error)throw r.error||q.error||c.error;
 commercialOrder=r.data;commercialState={id,quotes:q.data,charge:c.data,payments:p.sort((a,b)=>b.created_at.localeCompare(a.created_at))};
 const heading=$("financeOrderHeading");heading.replaceChildren(crmNode("h3","",r.data.folio+" · "+r.data.client_name),crmNode("p","crm-empty",r.data.motorcycle+" · "+r.data.service));renderOrderFinance();
 }catch(e){if(user===currentUser&&v===commercialVersion&&commercialVisible()){holder.replaceChildren(crmNode("p","fin-feedback is-error",e?.message||"No se pudo cargar la orden."),finButton("Reintentar",()=>void loadCommercialOrder(id)));}}
}
async function runOrderFin(action,data){
 if(!["pay","reverse"].includes(action)||finBusy||!commercialOrder||!commercialState||!commercialVisible())return;
 const id=commercialOrder.id,v=commercialVersion,user=currentUser,holder=$("commercialFinance");finBusy=true;
 const controls=[...holder.querySelectorAll("button,input,select")];controls.forEach(x=>x.disabled=true);
 try{const result=await finCall(action,id,data);if(user!==currentUser||v!==commercialVersion||!commercialVisible())return;await loadCommercialOrder(id);if(user===currentUser&&commercialVisible()&&commercialState?.id===id){finFeedback(holder,"Guardado y verificado.");if(action==="pay"){const box=crmNode("div","cash-action-form");box.append(crmNode("strong","","Pago registrado · "+moneyCents(result.amount_cents)),finButton("Descargar comprobante",()=>void downloadPaymentReceipt(result,commercialOrder)),finButton("Volver a Caja",()=>switchFinanceView("cash")));holder.prepend(box);}}}
 catch(e){if(user===currentUser&&v===commercialVersion&&commercialVisible())finFeedback(holder,e?.message||"No se pudo confirmar. Revisa el movimiento antes de repetir.",true);}
 finally{finBusy=false;controls.forEach(x=>x.disabled=false);}
}
async function downloadPaymentReceipt(p,order){
 try{await ensurePdfLibrary();const rows=[["Folio de orden",order.folio],["Referencia de pago",p.id],["Cliente",order.client_name],["Motocicleta",order.motorcycle],["Fecha",new Date(p.created_at).toLocaleString("es-MX")],["Método",p.method],["Importe pagado",moneyCents(p.amount_cents)]];
 if(p.received_cents!=null)rows.push(["Efectivo recibido",moneyCents(p.received_cents)],["Cambio",moneyCents(p.change_cents)]);
 if(p.note)rows.push(["Referencia",p.note]);if(p.reversed_at)rows.push(["Estado","Pago revertido"]);
 window.pdfMake.createPdf({pageSize:"A5",pageMargins:28,content:[{text:"TORRE FUERTE",fontSize:22,bold:true},{text:"COMPROBANTE DE PAGO",fontSize:14,bold:true,margin:[0,8,0,18]},...rows.map(([k,v])=>({text:k+": "+v,margin:[0,0,0,7]})),{text:"Comprobante informativo. No es factura fiscal.",fontSize:9,margin:[0,18,0,0]}]}).download(order.folio+"-pago-"+p.id.slice(0,8)+".pdf");
 }catch(e){message(e?.message||"No se pudo generar el comprobante.",true);}
}
function renderOrderFinance(){
 const holder=$("commercialFinance"),f=commercialState,selected=commercialOrder;if(!f||!selected)return;holder.replaceChildren();
 const approved=f.quotes.find(q=>q.status==="autorizada"),charge=f.charge;
 const paid=f.payments.filter(p=>!p.reversed_at).reduce((t,p)=>t+Number(p.amount_cents),0),due=charge?.total_cents??approved?.total_cents,balance=due==null?0:Number(due)-paid;
 const hero=crmNode("div","cash-balance");hero.append(crmNode("span","","Saldo pendiente"),crmNode("strong","",due==null?"Sin importe":moneyCents(balance)));holder.append(hero);
 finMetrics(holder,[["Total "+(charge?"final":"autorizado"),due==null?"—":moneyCents(due)],["Cobrado",moneyCents(paid)]]);
 if(selected.status!=="cancelada"&&balance>0){
 const form=crmNode("section","cash-action-form");holder.append(form);const amount=finField(form,"Importe a cobrar (MXN)","number",String(balance/100)),method=finMethod(form);
 const tender=crmNode("div","cash-tender");form.append(tender);const received=finField(tender,"Efectivo recibido (MXN)","number",String(balance/100)),quick=crmNode("div","crm-actions");
 for(const label of ["Exacto","$200","$500","$1,000"]){quick.append(finButton(label,()=>{received.value=label==="Exacto"?amount.value:label.replace(/[$,]/g,"");update();}));}tender.append(quick);
 const change=crmNode("div","cash-balance");tender.append(change);const note=finField(form,"Referencia (opcional)","text"),key=newUuid();
 const submit=finButton("Confirmar cobro",()=>{try{const value=finAmount(amount);if(value<=0||value>balance)throw Error("El importe debe estar entre cero y el saldo pendiente.");const cash=method.value==="efectivo",r=cash?finAmount(received):null;if(cash&&r<value)throw Error("El efectivo recibido no cubre el pago.");if(confirm("¿Confirmas el cobro de "+moneyCents(value)+(cash?" y el cambio de "+moneyCents(r-value):"")+"?"))void runOrderFin("pay",{key,amount_cents:value,method:method.value,note:note.value,received_cents:r});}catch(e){finFeedback(holder,e.message,true);}},true);form.append(submit);
 function update(){tender.hidden=method.value!=="efectivo";try{const a=finAmount(amount),r=tender.hidden?a:finAmount(received);change.replaceChildren(crmNode("span","",r>=a?"Cambio a entregar":"Efectivo faltante"),crmNode("strong",r>=a?"cash-positive":"cash-negative",moneyCents(Math.abs(r-a))));submit.disabled=a<=0||a>balance||r<a;submit.textContent="Confirmar cobro · "+moneyCents(a);}catch{change.textContent="Introduce un importe válido.";submit.disabled=true;}}
 amount.addEventListener("input",update);received.addEventListener("input",update);method.addEventListener("change",update);update();
 }
 const details=crmNode("details","cash-history-row");details.append(crmNode("summary","","Pagos registrados · "+f.payments.length));holder.append(details);if(!f.payments.length)details.append(crmNode("p","crm-empty","Sin pagos registrados."));
 for(const p of f.payments){const card=crmNode("div","crm-bike");card.append(crmNode("strong","",moneyCents(p.amount_cents)+" · "+p.method+(p.reversed_at?" · Revertido":"")),crmNode("p","crm-empty",new Date(p.created_at).toLocaleString("es-MX")+(p.note?" · "+p.note:"")));if(p.received_cents!=null)card.append(crmNode("p","crm-empty","Recibido "+moneyCents(p.received_cents)+" · Cambio "+moneyCents(p.change_cents)));card.append(finButton("Descargar comprobante",()=>void downloadPaymentReceipt(p,selected)));if(!p.reversed_at)card.append(finButton("Registrar devolución",()=>{const note=prompt("Motivo de la devolución:");if(note&&note.trim().length>=3&&confirm("¿Confirmas que se devolvió este pago?"))void runOrderFin("reverse",{payment_id:p.id,note});}));details.append(card);}
}
async function runCash(action,data){
 if(cashBusy||!cashVisible())return;cashBusy=true;const holder=$("cashContent"),user=currentUser,controls=[...holder.querySelectorAll("button,input,select")];controls.forEach(x=>x.disabled=true);
 try{await finCall(action,null,data);if(user===currentUser&&cashVisible()){await loadCash();finFeedback(holder,({cash_rename:"Título actualizado.",cash_archive:"Caja archivada. Se conservan sus movimientos.",cash_restore:"Caja restaurada."})[action]||"Movimiento guardado.");}}
 catch(e){if(user===currentUser&&cashVisible())finFeedback(holder,e?.message||"No se pudo confirmar.",true);}
 finally{cashBusy=false;controls.forEach(x=>x.disabled=false);}
}
function cashForm(panel,title,build){
 if(cashBusy)return;panel.replaceChildren();panel.hidden=false;
 const head=crmNode("div","cash-form-head");head.append(crmNode("h3","",title),finButton("Cancelar",()=>{if(!cashBusy){panel.hidden=true;panel.replaceChildren();}}));panel.append(head);
 build(panel);
 panel.scrollIntoView({block:"nearest"});
}
async function cashActivity(session,staff){
 const moves=await fetchFinanceRows("tf_cash_movements","*,payment:tf_payments(request_id,order:tf_requests(folio))",q=>q.eq("session_id",session.id));
 moves.sort((a,b)=>a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id));
 let balance=Number(session.opening_cents);
 const actor=id=>staff.get(id)||("Usuario "+String(id||"").slice(0,8));
 const events=[{id:session.id+"-open",kind:"apertura",method:"efectivo",amount_cents:balance,note:session.opening_note||"Fondo inicial",created_at:session.opened_at,actor:actor(session.opened_by),after:balance}];
 for(const m of moves){if(m.method==="efectivo")balance+=(["cobro","ingreso"].includes(m.kind)?1:-1)*Number(m.amount_cents);events.push({...m,actor:actor(m.created_by),folio:m.payment?.order?.folio,after:balance});}
 if(session.closed_at)events.push({id:session.id+"-close",kind:"cierre",method:"efectivo",amount_cents:session.counted_cents,note:session.closing_note||"Arqueo confirmado",created_at:session.closed_at,actor:actor(session.closed_by),after:session.retained_cents});
 return {moves,events:events.reverse()};
}
function cashMovementRow(m){
 const row=crmNode("details","cash-history-row cash-event"),summary=crmNode("summary","cash-movement"),copy=crmNode("span","cash-movement-copy");
 const labels={cobro:"Cobro",reversion:"Devolución",egreso:"Salida",ingreso:"Entrada",apertura:"Apertura",cierre:"Cierre"};
 const methods={efectivo:"Efectivo",transferencia:"Transferencia",tarjeta:"Tarjeta"};
 const label=labels[m.kind]||m.kind;copy.append(crmNode("strong","",label+(m.folio?" · "+m.folio:"")),crmNode("small","",(m.note?m.note+" · ":"")+(methods[m.method]||m.method)+" · "+new Date(m.created_at).toLocaleString("es-MX",{timeZone:"America/Mexico_City",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})));
 const positive=["cobro","ingreso"].includes(m.kind),neutral=["apertura","cierre"].includes(m.kind);
 summary.append(copy,crmNode("strong",neutral?"":positive?"cash-positive":"cash-negative",(neutral?"":positive?"+":"−")+moneyCents(m.amount_cents)));row.append(summary);
 finMetrics(row,[["Responsable",m.actor||"—"],["Referencia",m.folio||m.payment_id?.slice(0,8)||m.id.slice(0,8)],["Efectivo después",m.after==null?"No registrado":moneyCents(m.after)]]);return row;
}
function cashTitle(session){return session.title||"Caja "+new Date(session.opened_at).toLocaleDateString("es-MX",{timeZone:"America/Mexico_City"});}
function renameCash(session){if(cashBusy)return;const value=prompt("Título de la caja",cashTitle(session));if(value===null)return;const title=value.trim();if(!title||title.length>80){finFeedback($("cashContent"),"Escribe un título de 1 a 80 caracteres.",true);return;}if(title!==cashTitle(session))void runCash("cash_rename",{session_id:session.id,title});}
function archiveCash(session){if(cashBusy)return;if(confirm("¿Seguro que deseas borrar esta caja? Se conservará su historial de movimientos."))void runCash("cash_archive",{session_id:session.id});}
async function loadCash(){
 const holder=$("cashContent"),v=++cashVersion,user=currentUser,keepHistory=!!holder.querySelector(".cash-session-history:not([hidden])"),keepArchive=!!holder.querySelector(".cash-archived-history[open]");holder.textContent="Consultando caja…";
 const active=()=>v===cashVersion&&user===currentUser&&cashVisible();
 try{
 const [open,history]=await Promise.all([db.from("tf_cash_sessions").select("*").is("closed_at",null).maybeSingle(),fetchFinanceRows("tf_cash_sessions","*",q=>q.not("closed_at","is",null))]);
 if(open.error)throw open.error;if(!active())return;
 const sessions=history.sort((a,b)=>b.closed_at.localeCompare(a.closed_at)||b.id.localeCompare(a.id)),previous=sessions[0],session=open.data;
 const staffResult=await db.from("tf_staff").select("user_id,username");if(!active())return;const staff=new Map((staffResult.data||[]).map(x=>[x.user_id,x.username||"Usuario "+x.user_id.slice(0,8)]));
 let moves=[],events=[],truncated=false;
 if(session){const data=await cashActivity(session,staff);if(!active())return;moves=data.moves;events=data.events;}
 const sum=(filter)=>moves.filter(filter).reduce((a,m)=>a+Number(m.amount_cents),0);
 const cash=m=>m.method==="efectivo";
 const entries=sum(m=>cash(m)&&m.kind==="ingreso"),exits=sum(m=>cash(m)&&m.kind==="egreso"),payments=sum(m=>cash(m)&&m.kind==="cobro")-sum(m=>cash(m)&&m.kind==="reversion");
 const expected=Number(session?.opening_cents||0)+entries-exits+payments;
 holder.replaceChildren();
 const status=crmNode("div","cash-status");status.append(crmNode("span",session?"cash-dot is-open":"cash-dot"),crmNode("strong","",session?"Caja abierta":"Caja cerrada"));if(session)status.append(crmNode("small","",new Date(session.opened_at).toLocaleString("es-MX",{timeZone:"America/Mexico_City",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})));holder.append(status);
 if(session){const heading=crmNode("div","cash-title-row");heading.append(crmNode("h3","",cashTitle(session)),finButton("Editar título",()=>renameCash(session)));holder.append(heading);}
 const balance=crmNode("div","cash-balance");balance.append(crmNode("span","",session?"Efectivo esperado en caja":"Efectivo en caja"),crmNode("strong","",session?(truncated?"No disponible":moneyCents(expected)):(previous?.retained_cents==null?"—":moneyCents(previous.retained_cents))));
 if(session&&!truncated){const details=crmNode("details","cash-breakdown");details.append(crmNode("summary","","Ver desglose"));finMetrics(details,[["Fondo inicial",moneyCents(session.opening_cents)],["Cobros en efectivo",moneyCents(payments)],["Entradas",moneyCents(entries)],["Salidas",moneyCents(exits)]]);balance.append(details);}
 if(truncated)balance.append(crmNode("p","crm-empty","Hay más movimientos que los mostrados. El arqueo se calcula en el servidor."));holder.append(balance);
 const actions=crmNode("div","cash-action-grid"),form=crmNode("section","cash-action-form");form.hidden=true;
 if(session){
 actions.append(finButton("Cobrar servicio",()=>switchFinanceView("sales"),true));
 for(const [action,title] of [["cash_income","Entrada"],["cash_expense","Salida"]]){
 actions.append(finButton(title,()=>cashForm(form,title+" de dinero",box=>{
 const amount=finField(box,"Importe en efectivo (MXN)"),note=finField(box,"Motivo","text");const key=newUuid();
 box.append(finButton("Confirmar "+title.toLowerCase(),()=>{try{const cents=finAmount(amount);if(cents<=0||note.value.trim().length<2)throw Error("Completa importe y motivo.");if(confirm("¿Registrar "+title.toLowerCase()+" de "+moneyCents(cents)+"?"))void runCash(action,{session_id:session.id,key,amount_cents:cents,method:"efectivo",note:note.value.trim()});}catch(e){finFeedback(form,e.message,true);}},true));
 })));
 }
 actions.append(finButton("Cerrar caja",()=>cashForm(form,"Arqueo y cierre",box=>{
 if(!truncated)finMetrics(box,[["Efectivo esperado",moneyCents(expected)]]);
 const count=finField(box,"Efectivo contado (MXN)"),diff=crmNode("p","cash-difference","");box.append(diff);
 const retained=finField(box,"Dejar en caja para próxima apertura (MXN)"),withdrawal=crmNode("p","cash-difference","");box.append(withdrawal);const note=finField(box,"Motivo de diferencia / observaciones","text");
 function update(){try{const a=finAmount(count);diff.textContent=truncated?"La diferencia se verificará en el servidor.":"Diferencia: "+moneyCents(a-expected);if(!retained.dataset.edited)retained.value=count.value;const k=finAmount(retained);withdrawal.textContent=k<=a?"Retirar: "+moneyCents(a-k):"El fondo no puede superar el efectivo contado.";}catch{withdrawal.textContent="Completa el conteo y fondo retenido.";}}
 retained.addEventListener("input",()=>{retained.dataset.edited="1";update();});count.addEventListener("input",update);
 box.append(finButton("Confirmar cierre",()=>{try{const cents=finAmount(count),keep=finAmount(retained);if(keep>cents)throw Error("El fondo retenido no puede superar lo contado.");if((truncated||cents!==expected)&&note.value.trim().length<3)throw Error("Explica la diferencia de arqueo.");if(confirm("¿Cerrar caja? Contado: "+moneyCents(cents)+" · Retenido: "+moneyCents(keep)+" · Retirado: "+moneyCents(cents-keep)))void runCash("cash_close",{session_id:session.id,amount_cents:cents,retained_cents:keep,...(!truncated?{expected_cents:expected}:{}),note:note.value});}catch(e){finFeedback(form,e.message,true);}},true));
 })));
 }else{
 actions.append(finButton("Abrir caja",()=>cashForm(form,"Abrir caja",box=>{const prior=previous?.retained_cents;box.append(crmNode("p","crm-empty",prior==null?"Indica el efectivo que hay físicamente en caja.":"Fondo sugerido del último cierre: "+moneyCents(prior)));const title=finField(box,"Título de la caja","text","Caja "+new Date().toLocaleDateString("es-MX",{timeZone:"America/Mexico_City"}));title.maxLength=80;const amount=finField(box,"Fondo inicial en efectivo (MXN)","number",String(Number(prior??0)/100)),note=finField(box,"Motivo del cambio","text");note.parentElement.hidden=true;amount.addEventListener("input",()=>{try{note.parentElement.hidden=prior==null||finAmount(amount)===Number(prior);}catch{}});box.append(finButton("Confirmar apertura",()=>{try{const cents=finAmount(amount);if(prior!=null&&cents!==Number(prior)&&note.value.trim().length<3)throw Error("Explica por qué cambió el fondo.");void runCash("cash_open",{amount_cents:cents,note:note.value,title:title.value.trim()});}catch(e){finFeedback(form,e.message,true);}},true));}),true));
 }

 holder.append(actions,form);
 const activity=crmNode("section","cash-activity"),activityHead=crmNode("div","cash-section-head");activityHead.append(crmNode("h3","","Actividad"),finButton("Historial",()=>{if(cashBusy)return;const already=!historyPanel.hidden;historyPanel.hidden=already;if(!already)historyPanel.scrollIntoView({block:"nearest"});}));activity.append(activityHead);
 if(!events.length)activity.append(crmNode("p","crm-empty","Abre la caja para registrar movimientos."));
 for(const m of events.slice(0,5))activity.append(cashMovementRow(m));
 if(events.length>5){const more=crmNode("details","cash-more");more.append(crmNode("summary","","Ver más movimientos"));let offset=5;const next=finButton("Cargar más",()=>{next.remove();append();});function append(){for(const m of events.slice(offset,offset+50))more.append(cashMovementRow(m));offset+=50;if(offset<events.length)more.append(next);}append();activity.append(more);}holder.append(activity);
 const historyPanel=crmNode("section","cash-action-form cash-session-history");historyPanel.hidden=!keepHistory;historyPanel.append(crmNode("h3","","Historial de cierres"));
 function sessionRow(old){const item=crmNode("details","cash-history-row cash-session-row"),summary=crmNode("summary","cash-session-summary");summary.append(crmNode("strong","",cashTitle(old)),crmNode("small","",new Date(old.closed_at).toLocaleString("es-MX",{timeZone:"America/Mexico_City"})+" · "+moneyCents(old.counted_cents)));item.append(summary);
 finMetrics(item,[["Esperado",moneyCents(old.expected_cents)],["Contado",moneyCents(old.counted_cents)],["Diferencia",moneyCents(Number(old.counted_cents)-Number(old.expected_cents))],["Retenido",old.retained_cents==null?"No registrado":moneyCents(old.retained_cents)],["Retirado",old.withdrawn_cents==null?"No registrado":moneyCents(old.withdrawn_cents)]]);
 if(old.closing_note)item.append(crmNode("p","crm-empty",old.closing_note));const actions=crmNode("div","crm-actions cash-history-actions");actions.append(finButton("Editar título",()=>renameCash(old)));
 if(old.archived_at)actions.append(finButton("Restaurar caja",()=>{if(!cashBusy)void runCash("cash_restore",{session_id:old.id});}));else{const del=finButton("Borrar caja",()=>archiveCash(old));del.classList.add("cash-delete");actions.append(del);}item.append(actions);
 const btn=finButton("Consultar movimientos",async()=>{btn.disabled=true;try{const {events}=await cashActivity(old,staff);if(!active()||!item.isConnected)return;btn.remove();let offset=0;const more=finButton("Cargar más",()=>{more.remove();append();});function append(){for(const m of events.slice(offset,offset+50))item.append(cashMovementRow(m));offset+=50;if(offset<events.length)item.append(more);}append();}catch{if(active()){btn.disabled=false;finFeedback(item,"No se pudo consultar el historial.",true);}}});item.append(btn);return item;}
 function appendSessions(panel,rows,empty){if(!rows.length){panel.append(crmNode("p","crm-empty",empty));return;}let offset=0;const more=finButton("Ver más cajas",()=>{more.remove();append();});function append(){for(const old of rows.slice(offset,offset+30))panel.append(sessionRow(old));offset+=30;if(offset<rows.length)panel.append(more);}append();}
 appendSessions(historyPanel,sessions.filter(x=>!x.archived_at),"Aún no hay cierres registrados.");
 const archived=sessions.filter(x=>x.archived_at),archivePanel=crmNode("details","cash-archived-history");archivePanel.open=keepArchive;archivePanel.append(crmNode("summary","","Borradas / archivadas ("+archived.length+")"));appendSessions(archivePanel,archived,"No hay cajas archivadas.");historyPanel.append(archivePanel);holder.append(historyPanel);
 }catch(e){if(active()){holder.replaceChildren(crmNode("p","fin-feedback is-error","No se pudo consultar la caja. "+(e?.message||"")),finButton("Reintentar",loadCash));}}
}
$("financeCashTab").addEventListener("click",()=>switchFinanceView("cash"));
$("financeSearch").addEventListener("input",()=>{financeListLimit=30;renderFinanceOrders();});
$("financePaymentFilter").addEventListener("change",()=>{financeListLimit=30;renderFinanceOrders();});
$("financeMore").addEventListener("click",()=>{financeListLimit+=30;renderFinanceOrders();});
$("financeBack").addEventListener("click",()=>{if(finBusy)return;++commercialVersion;commercialOrder=null;commercialState=null;$("financeDetail").hidden=true;$("financePicker").hidden=false;$("commercialFinance").replaceChildren();void loadCashEligible();$("financeSearch").focus();});

async function buildPdfBlob() {
  if (!selected) throw new Error("Selecciona una orden.");
  await ensurePdfLibrary();
  if(!finState||finState.id!==selected.id)throw Error("No se pudo verificar el importe financiero. Reabre la orden.");
  const charge=finState.charge;
  const ok = charge ? true : await saveLines();
  if (!ok)
    throw new Error(
      "No se pudo verificar el desglose. Revisa el mensaje de guardado.",
    );
  const pdfLines=charge?charge.lines:serviceLines;
  if (!pdfLines.length)
    throw Error("La nota necesita al menos un concepto.");
  const body = [
    [
      { text: "Concepto", bold: true },
      { text: "Tipo", bold: true },
      { text: "Cant.", bold: true, alignment: "right" },
      { text: "P. unit.", bold: true, alignment: "right" },
      { text: "Subtotal", bold: true, alignment: "right" },
    ],
    ...pdfLines.map((item) => [
      item.description,
      item.kind === "refaccion" ? "Refacción" : "Mano de obra",
      { text: String(item.quantity), alignment: "right" },
      { text: currency(item.unit_price), alignment: "right" },
      {
        text: currency(lineTotal(item) / 100),
        alignment: "right",
      },
    ]),
  ];
  const total = charge?Number(charge.total_cents)/100:totalCents(pdfLines)/100;
  const doc = {
    pageSize: "A4",
    pageMargins: [36, 46, 36, 45],
    content: [
      { text: "TORRE FUERTE", bold: true, fontSize: 25, color: "#b52329" },
      {
        text: "Taller de motocicletas · Puerto Escondido, Oaxaca",
        fontSize: 10,
        color: "#646c74",
        margin: [0, 0, 0, 20],
      },
      {
        text: "NOTA DE SERVICIO  ·  " + selected.folio,
        bold: true,
        fontSize: 14,
        margin: [0, 0, 0, 16],
      },
      {
        text:
          "Cliente: " +
          selected.client_name +
          "\nTeléfono: " +
          selected.client_phone +
          "\nMotocicleta: " +
          selected.motorcycle +
          (selected.motorcycle_year ? " · " + selected.motorcycle_year : "") +
          "\nServicio solicitado: " +
          selected.service +
          "\nFecha solicitada: " +
          formatDate(selected.requested_date) +
          " · " +
          selected.requested_slot,
        margin: [0, 0, 0, 17],
      },
      {
        text: "DESGLOSE DE TRABAJOS Y REFACCIONES",
        bold: true,
        fontSize: 10,
        margin: [0, 0, 0, 7],
      },
      {
        table: { headerRows: 1, widths: ["*", "auto", 38, 66, 74], body },
        layout: {
          fillColor: (row) => (row === 0 ? "#f0f2f3" : null),
          hLineWidth: () => 0.5,
          vLineWidth: () => 0,
          hLineColor: () => "#d9dfe3",
          paddingTop: () => 10,
          paddingBottom: () => 10,
        },
      },
      {
        text: (charge&&Number(charge.discount_cents)>0?"Descuento: "+currency(Number(charge.discount_cents)/100)+"\n":"")+"TOTAL: " + currency(total),
        alignment: "right",
        bold: true,
        fontSize: 16,
        margin: [0, 18, 0, 18],
      },
      {
        text:
          "Solicitud del cliente: " + (selected.details || "Sin observaciones"),
        fontSize: 10,
      },
      {
        text: "Documento informativo de servicio. No sustituye una factura fiscal.",
        fontSize: 9,
        color: "#626b72",
        margin: [0, 30, 0, 0],
      },
    ],
    defaultStyle: { fontSize: 10 },
  };
  return await new Promise((resolve, reject) => {
    try {
      window.pdfMake.createPdf(doc).getBlob((blob) => resolve(blob));
    } catch (err) {
      reject(err);
    }
  });
}
$("pdfDownload").addEventListener("click", async () => {
  if (documentBusy) return;
  documentBusy = true;
  showOrderFeedback("pdfMessage", "Preparando la nota…");
  try {
    const blob = await buildPdfBlob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = selected.folio + "-nota-servicio.pdf";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    showOrderFeedback(
      "pdfMessage",
      "Nota PDF preparada con precios y total. Se inició la descarga; revisa Descargas en tu navegador.",
    );
    message("Nota PDF generada.");
  } catch (err) {
    showOrderFeedback(
      "pdfMessage",
      "No se pudo crear la nota PDF. " +
        (err?.message || "Revisa los conceptos y vuelve a intentar."),
      true,
    );
    message(err?.message || "No se pudo crear el PDF.", true);
  } finally {
    documentBusy = false;
  }
});
$("pdfShare").addEventListener("click", async () => {
  if (documentBusy) return;
  documentBusy = true;
  showOrderFeedback("pdfMessage", "Preparando la nota…");
  try {
    const blob = await buildPdfBlob();
    const file = new File([blob], selected.folio + "-nota-servicio.pdf", {
      type: "application/pdf",
    });
    if (navigator.canShare?.({ files: [file] }) && navigator.share) {
      await navigator.share({
        files: [file],
        title: "Torre Fuerte · " + selected.folio,
        text: "Nota de servicio " + selected.folio,
      });
      showOrderFeedback(
        "pdfMessage",
        "El menú del teléfono recibió la nota. Confirma el envío en la app que elegiste.",
      );
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      showOrderFeedback(
        "pdfMessage",
        "Se inició la descarga de la nota. Adjúntala al chat del cliente en WhatsApp.",
      );
      message(
        "Descarga de PDF iniciada. Adjúntalo en WhatsApp cuando esté disponible.",
      );
    }
  } catch (err) {
    if (err?.name === "AbortError") {
      showOrderFeedback(
        "pdfMessage",
        "Se canceló compartir. La nota sigue disponible para descargar.",
      );
    } else {
      showOrderFeedback(
        "pdfMessage",
        "No fue posible compartir la nota. Prueba «Descargar nota PDF para el cliente».",
        true,
      );
      message("No fue posible compartir el PDF; prueba Descargar PDF.", true);
    }
  } finally {
    documentBusy = false;
  }
});

// Restaurar sesión sólo después de registrar todos los controles e inicializar el estado.
async function initializePortal(){
  const submit=$("loginForm").querySelector("button");
  $("ordersSection").classList.add("orders-light");
  if(!db){$("setupNotice").hidden=false;$("loginMessage").textContent="Configuración no disponible. Recarga el acceso.";$("loginRetry").hidden=false;return;}
  try{
    const {data,error}=await db.auth.getSession();
    if(error)throw error;
    if(data.session)await enter();
    if(!currentUser)$("loginMessage").textContent="";
  }catch{$("loginMessage").textContent="No se pudo recuperar la sesión. Intenta iniciar sesión.";}finally{
    if(window.tfSetLoginReady)window.tfSetLoginReady();
    submit.disabled=false;submit.textContent="Entrar al portal";
  }
}
void initializePortal();
