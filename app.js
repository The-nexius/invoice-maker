/* Clearline Studio — Invoice Maker (v1.0). Local-first: all data in
 * localStorage on this device. No account, no server, no tracking calls.
 * Money math lives in totals.js (integer cents, unit-tested). */
"use strict";
var T = window.InvoiceTotals;

/* ---- Stripe link placeholders: the live links are a seat decision at the
 * paywall step (Register #427). Until they are set, the buttons count the
 * click, then explain that checkout opens shortly — free mode is unaffected. */
var STRIPE_LINK_MONTHLY = "https://buy.stripe.com/9B6fZigACatvew19OIgUM02";   // live Dec 22, 2026 (Register: seat ruling option b)
var STRIPE_LINK_ONCE = "https://buy.stripe.com/aFa7sM702atvdrXaSMgUM03";      // live Dec 22, 2026 (seat ruling option b)
var FREE_INVOICE_LIMIT = 3;

/* Unlock codes: format CSIM-XXXXXX-XXXXXX where the second block is a
 * checksum of the first under a salt. The salt is the v1 issuance secret;
 * codes are issued by Clearline Studio after purchase until an automated
 * post-Stripe flow is approved. (Local validation is a convenience gate for
 * an offline app, documented as such — not a security boundary.) */
var UNLOCK_SALT = "clearline-invoice-maker-v1";
function unlockChecksum(block) {
  var h = 5381, s = UNLOCK_SALT + ":" + block.toUpperCase();
  for (var i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  var chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  var out = "";
  for (var j = 0; j < 6; j++) { out += chars[h % 31]; h = (h * 33 + j) >>> 0; }
  return out;
}
function validUnlockCode(code) {
  var m = /^CSIM-([A-Z0-9]{6})-([A-Z0-9]{6})$/i.exec((code || "").trim());
  return !!m && unlockChecksum(m[1]) === m[2].toUpperCase();
}

/* ---------------- state ---------------- */
var KEY = "cs_invoice_maker_v1";
function defaultState() {
  return {
    business: { name: "", email: "", phone: "", address: "", logo: "" },
    clients: [],            // {name, email, address}
    items: [],              // {description, rateCents}
    docs: [],               // saved documents
    settings: { invPrefix: "INV-", invNext: 1, estPrefix: "EST-", estNext: 1,
                taxBp: 0, template: "classic" },
    license: { pro: false, invoicesCreated: 0 },
    events: { visits: 0, invoicesCreated: 0, estimatesCreated: 0,
              unlockViews: 0, unlockClicks: 0, pdfDownloads: 0 }
  };
}
var S;
function load() {
  try { S = JSON.parse(localStorage.getItem(KEY)) || defaultState(); }
  catch (e) { S = defaultState(); }
  var d = defaultState();
  for (var k in d) if (S[k] === undefined) S[k] = d[k];
}
function save() { localStorage.setItem(KEY, JSON.stringify(S)); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function $(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
  return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

/* ---------------- navigation ---------------- */
var currentDoc = null;   // the doc being edited/previewed (object reference in S.docs or new)
function show(view) {
  ["docs", "editor", "preview", "library", "settings"].forEach(function (v) {
    $("view-" + v).classList.toggle("hidden", v !== view);
  });
  document.querySelectorAll(".navbtn").forEach(function (b) {
    b.classList.toggle("active", b.dataset.nav === view);
  });
  if (view === "docs") renderDocs();
  if (view === "library") renderLibrary();
  if (view === "settings") renderSettings();
  updateProBadge();
}
document.querySelectorAll(".navbtn").forEach(function (b) {
  b.addEventListener("click", function () { show(b.dataset.nav); });
});
function updateProBadge() {
  var left = Math.max(0, FREE_INVOICE_LIMIT - S.license.invoicesCreated);
  $("proBadge").textContent = S.license.pro
    ? "Pro · unlimited" : "Free · unlimited";
}
$("proBadge").addEventListener("click", function () { show("settings"); });

/* ---------------- documents list ---------------- */
function docTotal(d) { return T.compute(d).totalCents; }
function renderDocs() {
  var fs = $("filterStatus").value, ft = $("filterType").value;
  var list = S.docs.filter(function (d) {
    return (!fs || d.status === fs) && (!ft || d.type === ft);
  }).slice().sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
  $("docEmpty").style.display = list.length ? "none" : "";
  $("docList").innerHTML = list.map(function (d) {
    var r = T.compute(d);
    return '<div class="doc"><div><strong>' + esc(d.number) + '</strong> · ' + esc(d.client || "(no client)") +
      '<div class="meta">' + esc(d.type) + ' · issued ' + esc(d.issueDate || "") +
      ' · due ' + esc(d.dueDate || "") + '</div></div>' +
      '<div><span class="pill ' + esc(d.status) + '">' + esc(d.status) + '</span> <strong>' +
      T.fmt(r.totalCents) + '</strong></div>' +
      '<div><button data-act="preview" data-id="' + d.id + '">Preview</button> ' +
      '<button data-act="edit" data-id="' + d.id + '">Edit</button> ' +
      '<button data-act="paid" data-id="' + d.id + '">' + (d.status === "paid" ? "Mark unpaid" : "Mark paid") + '</button> ' +
      (d.type === "estimate" ? '<button data-act="convert" data-id="' + d.id + '">Convert to invoice</button> ' : '') +
      '<button data-act="dup" data-id="' + d.id + '">Duplicate</button> ' +
      '<button data-act="del" data-id="' + d.id + '">Delete</button></div></div>';
  }).join("");
}
$("docList").addEventListener("click", function (e) {
  var b = e.target.closest("button[data-act]"); if (!b) return;
  var d = S.docs.find(function (x) { return x.id === b.dataset.id; }); if (!d) return;
  if (b.dataset.act === "edit") openEditor(d);
  if (b.dataset.act === "preview") { currentDoc = d; renderPreview(d); show("preview"); }
  if (b.dataset.act === "paid") { d.status = d.status === "paid" ? "unpaid" : "paid"; d.updatedAt = Date.now(); save(); renderDocs(); }
  if (b.dataset.act === "del") { if (confirm("Delete " + d.number + "?")) { S.docs = S.docs.filter(function (x) { return x.id !== d.id; }); save(); renderDocs(); } }
  if (b.dataset.act === "convert") {
    if (!canCreateInvoice()) { openUnlock(); return; }
    var cv = JSON.parse(JSON.stringify(d)); cv.id = uid(); cv.type = "invoice";
    cv.number = nextNumber("invoice"); cv.status = "unpaid"; cv.updatedAt = Date.now();
    S.docs.push(cv); S.license.invoicesCreated++; S.events.invoicesCreated++;
    save(); renderDocs();
  }
  if (b.dataset.act === "dup") {
    var c = JSON.parse(JSON.stringify(d)); c.id = uid(); c.status = "draft";
    c.number = nextNumber(c.type); c.updatedAt = Date.now(); S.docs.push(c); save(); renderDocs();
  }
});
$("filterStatus").addEventListener("change", renderDocs);
$("filterType").addEventListener("change", renderDocs);

function nextNumber(type) {
  if (type === "estimate") return S.settings.estPrefix + String(S.settings.estNext++).padStart(4, "0");
  return S.settings.invPrefix + String(S.settings.invNext++).padStart(4, "0");
}
function canCreateInvoice() { return true; } /* cap lifted Dec 31, 2026, on Charbel's ruling: free tier is unlimited; Pro is the branding-removal tier */
$("newInvoice").addEventListener("click", function () {
  if (!canCreateInvoice()) { openUnlock(); return; }
  openEditor(null, "invoice");
});
$("newEstimate").addEventListener("click", function () { openEditor(null, "estimate"); });

/* ---------------- editor ---------------- */
function blankDoc(type) {
  var today = new Date(), due = new Date(Date.now() + 14 * 864e5);
  function iso(d) { return d.toISOString().slice(0, 10); }
  return { id: null, type: type, number: nextNumber(type), client: "", clientEmail: "",
    clientAddress: "", issueDate: iso(today), dueDate: iso(due), status: "unpaid",
    items: [{ description: "", qty: 1, rateCents: 0 }],
    discountType: "pct", discountValue: 0, taxType: "pct", taxValue: S.settings.taxBp,
    depositCents: 0, notes: "", template: S.settings.template, updatedAt: 0 };
}
function openEditor(doc, type) {
  currentDoc = doc ? JSON.parse(JSON.stringify(doc)) : blankDoc(type);
  if (!doc) save(); // reserve the number immediately so it is never reused
  $("editorTitle").textContent = (currentDoc.id ? "Edit " : "New ") + currentDoc.type + " · " + currentDoc.number;
  $("fClient").value = currentDoc.client || "";
  $("fClientEmail").value = currentDoc.clientEmail || "";
  $("fClientAddr").value = currentDoc.clientAddress || "";
  $("fNumber").value = currentDoc.number;
  $("fIssue").value = currentDoc.issueDate || "";
  $("fDue").value = currentDoc.dueDate || "";
  $("fStatus").value = currentDoc.status || "unpaid";
  $("fDiscVal").value = currentDoc.discountType === "pct" ? (currentDoc.discountValue / 100) : (currentDoc.discountValue / 100);
  $("fDiscType").value = currentDoc.discountType;
  $("fTaxVal").value = currentDoc.taxType === "pct" ? (currentDoc.taxValue / 100) : (currentDoc.taxValue / 100);
  $("fTaxType").value = currentDoc.taxType;
  $("fDeposit").value = currentDoc.depositCents ? (currentDoc.depositCents / 100).toFixed(2) : "";
  $("fNotes").value = currentDoc.notes || "";
  $("clientList").innerHTML = S.clients.map(function (c) { return '<option value="' + esc(c.name) + '">'; }).join("");
  $("itemList").innerHTML = S.items.map(function (i) { return '<option value="' + esc(i.description) + '">'; }).join("");
  renderItemRows(); recalc();
  show("editor");
}
function renderItemRows() {
  $("itemRows").innerHTML = currentDoc.items.map(function (it, i) {
    return '<div class="itemrow">' +
      '<input data-i="' + i + '" data-k="description" list="itemList" placeholder="Description" value="' + esc(it.description) + '">' +
      '<input data-i="' + i + '" data-k="qty" inputmode="decimal" value="' + esc(it.qty) + '">' +
      '<input data-i="' + i + '" data-k="rate" inputmode="decimal" value="' + (it.rateCents ? (it.rateCents / 100) : "") + '" placeholder="Rate">' +
      '<div class="amt" id="amt' + i + '"></div>' +
      '<button data-del="' + i + '" title="Remove item">×</button></div>';
  }).join("");
}
$("itemRows").addEventListener("input", function (e) {
  var el = e.target; if (el.dataset.i === undefined) return;
  var it = currentDoc.items[+el.dataset.i];
  if (el.dataset.k === "description") {
    it.description = el.value;
    var known = S.items.find(function (x) { return x.description === el.value; });
    if (known && !it.rateCents) { it.rateCents = known.rateCents; renderItemRows(); }
  }
  if (el.dataset.k === "qty") it.qty = parseFloat(el.value) || 0;
  if (el.dataset.k === "rate") it.rateCents = T.toCents(el.value) || 0;
  recalc();
});
$("itemRows").addEventListener("click", function (e) {
  var b = e.target.closest("button[data-del]"); if (!b) return;
  currentDoc.items.splice(+b.dataset.del, 1);
  if (!currentDoc.items.length) currentDoc.items.push({ description: "", qty: 1, rateCents: 0 });
  renderItemRows(); recalc();
});
$("addItem").addEventListener("click", function () {
  currentDoc.items.push({ description: "", qty: 1, rateCents: 0 }); renderItemRows();
});
function readAdjustments() {
  var dv = $("fDiscVal").value, tv = $("fTaxVal").value;
  currentDoc.discountType = $("fDiscType").value;
  currentDoc.discountValue = currentDoc.discountType === "pct" ? T.toBp(dv) : (T.toCents(dv) || 0);
  currentDoc.taxType = $("fTaxType").value;
  currentDoc.taxValue = currentDoc.taxType === "pct" ? T.toBp(tv) : (T.toCents(tv) || 0);
  currentDoc.depositCents = T.toCents($("fDeposit").value) || 0;
}
["fDiscVal", "fTaxVal", "fDeposit"].forEach(function (id) { $(id).addEventListener("input", recalc); });
["fDiscType", "fTaxType"].forEach(function (id) { $(id).addEventListener("change", recalc); });
function recalc() {
  if (!currentDoc) return;
  readAdjustments();
  var r = T.compute(currentDoc);
  r.lines.forEach(function (l, i) { var el = $("amt" + i); if (el) el.textContent = T.fmt(l.amountCents); });
  $("totalsBox").innerHTML =
    trow("Subtotal", r.subtotalCents) +
    (r.discountCents ? trow("Discount", -r.discountCents) : "") +
    (r.taxCents ? trow("Tax", r.taxCents) : "") +
    '<div class="trow grand"><span>Total</span><span>' + T.fmt(r.totalCents) + '</span></div>' +
    (r.depositCents ? trow("Deposit paid", -r.depositCents) +
      '<div class="trow grand"><span>Balance due</span><span>' + T.fmt(r.balanceCents) + "</span></div>" : "");
  function trow(label, cents) { return '<div class="trow"><span>' + label + '</span><span>' + T.fmt(cents) + "</span></div>"; }
}
$("fClient").addEventListener("input", function () {
  var c = S.clients.find(function (x) { return x.name === $("fClient").value; });
  if (c) { $("fClientEmail").value = c.email || ""; $("fClientAddr").value = c.address || ""; }
});
$("editorBack").addEventListener("click", function () { show("docs"); });
$("saveDoc").addEventListener("click", function () {
  readAdjustments();
  var isNew = !currentDoc.id;
  if (isNew && currentDoc.type === "invoice" && !canCreateInvoice()) { openUnlock(); return; }
  currentDoc.client = $("fClient").value.trim();
  currentDoc.clientEmail = $("fClientEmail").value.trim();
  currentDoc.clientAddress = $("fClientAddr").value.trim();
  currentDoc.number = $("fNumber").value.trim() || currentDoc.number;
  currentDoc.issueDate = $("fIssue").value; currentDoc.dueDate = $("fDue").value;
  currentDoc.status = $("fStatus").value; currentDoc.notes = $("fNotes").value;
  currentDoc.updatedAt = Date.now();
  if (isNew) {
    currentDoc.id = uid(); S.docs.push(currentDoc);
    if (currentDoc.type === "invoice") { S.license.invoicesCreated++; S.events.invoicesCreated++; }
    else S.events.estimatesCreated++;
  } else {
    var ix = S.docs.findIndex(function (x) { return x.id === currentDoc.id; });
    if (ix >= 0) S.docs[ix] = currentDoc;
  }
  learnClientItems(currentDoc);
  save(); show("docs");
});
function learnClientItems(d) {
  if (d.client) {
    var c = S.clients.find(function (x) { return x.name === d.client; });
    if (c) { c.email = d.clientEmail; c.address = d.clientAddress; }
    else S.clients.push({ name: d.client, email: d.clientEmail, address: d.clientAddress });
  }
  d.items.forEach(function (it) {
    if (!it.description) return;
    var k = S.items.find(function (x) { return x.description === it.description; });
    if (k) k.rateCents = it.rateCents; else S.items.push({ description: it.description, rateCents: it.rateCents });
  });
}

/* ---------------- preview + print + PDF ---------------- */
function docHTML(d) {
  var r = T.compute(d), b = S.business;
  var rows = r.lines.map(function (l) {
    return "<tr><td>" + esc(l.description) + '</td><td class="num">' + esc(l.qty) +
      '</td><td class="num">' + T.fmt(l.rateCents) + '</td><td class="num">' + T.fmt(l.amountCents) + "</td></tr>";
  }).join("");
  var sums = '<table class="sumtable">' + srow("Subtotal", r.subtotalCents) +
    (r.discountCents ? srow("Discount", -r.discountCents) : "") +
    (r.taxCents ? srow("Tax", r.taxCents) : "") +
    '<tr class="grand"><td>Total</td><td class="num">' + T.fmt(r.totalCents) + "</td></tr>" +
    (r.depositCents ? srow("Deposit paid", -r.depositCents) +
      '<tr class="grand"><td>Balance due</td><td class="num">' + T.fmt(r.balanceCents) + "</td></tr>" : "") + "</table>";
  function srow(l, c) { return "<tr><td>" + l + '</td><td class="num">' + T.fmt(c) + "</td></tr>"; }
  return '<div class="doc-head"><div>' +
    (b.logo ? '<img class="bizlogo" src="' + b.logo + '" alt="">' : "") +
    "<strong>" + esc(b.name || "Your business") + "</strong><br>" +
    esc(b.address || "").replace(/\n/g, "<br>") + "<br>" + esc(b.email || "") +
    (b.phone ? "<br>" + esc(b.phone) : "") + '</div><div style="text-align:right">' +
    '<h1 class="doctype">' + (d.type === "estimate" ? "Estimate" : "Invoice") + "</h1>" +
    esc(d.number) + "<br>Issued " + esc(d.issueDate || "") + "<br>Due " + esc(d.dueDate || "") +
    "</div></div>" +
    '<div style="margin-top:1.4rem"><strong>Bill to</strong><br>' + esc(d.client || "") + "<br>" +
    esc(d.clientAddress || "").replace(/\n/g, "<br>") + "<br>" + esc(d.clientEmail || "") + "</div>" +
    "<table><thead><tr><th>Description</th><th class=\"num\">Qty</th><th class=\"num\">Rate</th><th class=\"num\">Amount</th></tr></thead><tbody>" +
    rows + "</tbody></table>" + sums +
    (d.notes ? '<div style="margin-top:1.4rem"><strong>Notes</strong><br>' + esc(d.notes).replace(/\n/g, "<br>") + "</div>" : "") +
    (S.license.pro ? '' : '<div style="margin-top:2rem;color:#777;font-size:.8rem">Made with Invoice Maker by Clearline Studio \u2014 free at <a href="https://contextone.space/invoice-maker/?utm_source=pdf_footer&utm_medium=invoice_pdf">contextone.space/invoice-maker/</a></div>');
}
function renderPreview(d) {
  $("tplPick").value = d.template || S.settings.template;
  var p = $("paper");
  p.className = "tpl-" + $("tplPick").value;
  p.innerHTML = docHTML(d);
}
$("tplPick").addEventListener("change", function () { if (currentDoc) { currentDoc.template = $("tplPick").value; renderPreview(currentDoc); } });
$("previewBack").addEventListener("click", function () { show("docs"); });
$("printDoc").addEventListener("click", function () { window.print(); showCapture(); });
var captureShown = false;
function showCapture() {
  if (captureShown) return; captureShown = true;
  var c = $("captureCard"); if (c) c.classList.remove("hidden");
}
$("captureClose").addEventListener("click", function () { $("captureCard").classList.add("hidden"); });
$("emailDoc").addEventListener("click", function () {
  if (!currentDoc) return;
  var d = currentDoc, r = T.compute(d), b = S.business;
  function mc(c) { return "$" + (c / 100).toFixed(2); }
  var lines = [];
  lines.push((d.type === "estimate" ? "ESTIMATE " : "INVOICE ") + d.number);
  lines.push("From: " + (b.name || "Your business"));
  if (d.client) lines.push("For: " + d.client);
  lines.push("");
  r.lines.forEach(function (l) { lines.push(l.description + ": " + l.qty + " x " + mc(l.rateCents) + " = " + mc(l.amountCents)); });
  lines.push("");
  lines.push("Subtotal: " + mc(r.subtotalCents));
  if (r.discountCents) lines.push("Discount: -" + mc(r.discountCents));
  if (r.taxCents) lines.push("Tax: " + mc(r.taxCents));
  lines.push("Total: " + mc(r.totalCents));
  if (r.depositCents) lines.push("Deposit: " + mc(r.depositCents));
  if (d.notes) lines.push("", "Notes: " + d.notes);
  lines.push("", "Made with the free Estimate & Invoice Maker: https://contextone.space/invoice-maker/");
  var to = d.clientEmail ? encodeURIComponent(d.clientEmail) : "";
  window.location.href = "mailto:" + to + "?subject=" + encodeURIComponent((d.type === "estimate" ? "Estimate " : "Invoice ") + d.number + (b.name ? " from " + b.name : "")) + "&body=" + encodeURIComponent(lines.join("\n"));
});
$("pdfDoc").addEventListener("click", function () {
  if (!currentDoc) return;
  if (!window.jspdf || !window.jspdf.jsPDF) {
    loadJsPdfFallback(function () {
      if (window.jspdf && window.jspdf.jsPDF) { S.events.pdfDownloads++; save(); downloadPDF(currentDoc); }
    });
    return;
  }
  S.events.pdfDownloads++; save();
  downloadPDF(currentDoc); showCapture();
});
var JSPDF_FALLBACK = "https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js";
var jspdfLoading = false;
function loadJsPdfFallback(done) {
  if (jspdfLoading) return; jspdfLoading = true;
  var s = document.createElement("script");
  s.src = JSPDF_FALLBACK;
  s.onload = function () { jspdfLoading = false; done(); };
  s.onerror = function () { jspdfLoading = false; alert("The PDF library could not be loaded. Check your connection and try again — your invoice is saved."); };
  document.head.appendChild(s);
}
function downloadPDF(d) {
  var r = T.compute(d), b = S.business;
  var jsPDF = window.jspdf.jsPDF;
  var pdf = new jsPDF({ unit: "pt", format: "letter" });
  var tpl = d.template || "classic";
  var accent = tpl === "modern" ? [15, 81, 50] : [28, 36, 32];
  var W = 612, M = 48, y = 56;
  if (b.logo) { try { pdf.addImage(b.logo, "PNG", M, y - 18, 110, 42, undefined, "FAST"); } catch (e) {} }
  pdf.setFont(tpl === "classic" ? "times" : "helvetica", "bold");
  pdf.setFontSize(13); pdf.setTextColor(28, 36, 32);
  pdf.text(b.name || "Your business", b.logo ? M + 122 : M, y); y += 16;
  pdf.setFontSize(9); pdf.setFont(tpl === "classic" ? "times" : "helvetica", "normal");
  (b.address || "").split("\n").forEach(function (ln) { pdf.text(ln, b.logo ? M + 122 : M, y); y += 11; });
  if (b.email) { pdf.text(b.email, b.logo ? M + 122 : M, y); y += 11; }
  pdf.setFontSize(22); pdf.setTextColor(accent[0], accent[1], accent[2]);
  pdf.setFont(tpl === "classic" ? "times" : "helvetica", "bold");
  pdf.text(d.type === "estimate" ? "ESTIMATE" : "INVOICE", W - M, 56, { align: "right" });
  pdf.setFontSize(10); pdf.setTextColor(28, 36, 32); pdf.setFont(tpl === "classic" ? "times" : "helvetica", "normal");
  pdf.text(d.number, W - M, 74, { align: "right" });
  pdf.text("Issued " + (d.issueDate || ""), W - M, 88, { align: "right" });
  pdf.text("Due " + (d.dueDate || ""), W - M, 102, { align: "right" });
  y = Math.max(y + 14, 126);
  pdf.setFontSize(10); pdf.setFont(tpl === "classic" ? "times" : "helvetica", "bold");
  pdf.text("Bill to", M, y); y += 13;
  pdf.setFont(tpl === "classic" ? "times" : "helvetica", "normal");
  pdf.text(d.client || "", M, y); y += 12;
  (d.clientAddress || "").split("\n").forEach(function (ln) { if (ln) { pdf.text(ln, M, y); y += 12; } });
  if (d.clientEmail) { pdf.text(d.clientEmail, M, y); y += 12; }
  y += 10;
  pdf.setFillColor(accent[0], accent[1], accent[2]);
  if (tpl !== "minimal") { pdf.rect(M, y - 11, W - 2 * M, 16, "F"); pdf.setTextColor(255, 255, 255); }
  pdf.setFont(tpl === "classic" ? "times" : "helvetica", "bold"); pdf.setFontSize(10);
  pdf.text("Description", M + 4, y); pdf.text("Qty", 380, y, { align: "right" });
  pdf.text("Rate", 460, y, { align: "right" }); pdf.text("Amount", W - M - 4, y, { align: "right" });
  pdf.setTextColor(28, 36, 32); y += 14;
  pdf.setFont(tpl === "classic" ? "times" : "helvetica", "normal");
  r.lines.forEach(function (l) {
    var desc = pdf.splitTextToSize(l.description || "", 300);
    pdf.text(desc, M + 4, y);
    pdf.text(String(l.qty), 380, y, { align: "right" });
    pdf.text(T.fmt(l.rateCents), 460, y, { align: "right" });
    pdf.text(T.fmt(l.amountCents), W - M - 4, y, { align: "right" });
    y += 13 * desc.length + 4;
    if (y > 700) { pdf.addPage(); y = 56; }
  });
  y += 8;
  function sumRow(label, cents, bold) {
    pdf.setFont(tpl === "classic" ? "times" : "helvetica", bold ? "bold" : "normal");
    pdf.text(label, 380, y); pdf.text(T.fmt(cents), W - M - 4, y, { align: "right" }); y += 14;
  }
  sumRow("Subtotal", r.subtotalCents, false);
  if (r.discountCents) sumRow("Discount", -r.discountCents, false);
  if (r.taxCents) sumRow("Tax", r.taxCents, false);
  sumRow("Total", r.totalCents, true);
  if (r.depositCents) { sumRow("Deposit paid", -r.depositCents, false); sumRow("Balance due", r.balanceCents, true); }
  if (d.notes) {
    y += 10; pdf.setFont(tpl === "classic" ? "times" : "helvetica", "bold"); pdf.text("Notes", M, y); y += 13;
    pdf.setFont(tpl === "classic" ? "times" : "helvetica", "normal");
    pdf.splitTextToSize(d.notes, W - 2 * M).forEach(function (ln) { pdf.text(ln, M, y); y += 12; });
  }
  if (!S.license.pro) {
    pdf.setFontSize(8); pdf.setTextColor(119, 119, 119);
    var footTxt = "Made with Invoice Maker by Clearline Studio \u2014 free at contextone.space/invoice-maker/";
    pdf.text(footTxt, M, 756);
    pdf.link(M, 748, pdf.getTextWidth(footTxt), 10, { url: "https://contextone.space/invoice-maker/?utm_source=pdf_footer&utm_medium=invoice_pdf" });
  }
  pdf.save(d.number + ".pdf");
}

/* ---------------- library ---------------- */
function renderLibrary() {
  $("clientLib").innerHTML = S.clients.length ? S.clients.map(function (c, i) {
    return '<div class="lib-row"><span><strong>' + esc(c.name) + "</strong><br>" + esc(c.email || "") +
      '</span><button data-lib="client" data-i="' + i + '">Delete</button></div>';
  }).join("") : '<p class="muted">No clients yet.</p>';
  $("itemLib").innerHTML = S.items.length ? S.items.map(function (it, i) {
    return '<div class="lib-row"><span>' + esc(it.description) + " · " + T.fmt(it.rateCents) +
      '</span><button data-lib="item" data-i="' + i + '">Delete</button></div>';
  }).join("") : '<p class="muted">No items yet.</p>';
}
$("view-library").addEventListener("click", function (e) {
  var b = e.target.closest("button[data-lib]"); if (!b) return;
  if (b.dataset.lib === "client") S.clients.splice(+b.dataset.i, 1); else S.items.splice(+b.dataset.i, 1);
  save(); renderLibrary();
});

/* ---------------- settings ---------------- */
function renderSettings() {
  $("sBizName").value = S.business.name; $("sBizEmail").value = S.business.email;
  $("sBizPhone").value = S.business.phone; $("sBizAddr").value = S.business.address;
  $("logoPrev").innerHTML = S.business.logo ? '<img src="' + S.business.logo + '" alt="logo">' : "";
  $("sInvPrefix").value = S.settings.invPrefix; $("sInvNext").value = S.settings.invNext;
  $("sEstPrefix").value = S.settings.estPrefix; $("sEstNext").value = S.settings.estNext;
  $("sTax").value = S.settings.taxBp ? S.settings.taxBp / 100 : "";
  $("sTpl").value = S.settings.template;
  $("proState").textContent = S.license.pro
    ? "Pro is active on this device. Unlimited invoices."
    : "Free plan: unlimited invoices. Estimates are always free.";
  $("eventStats").textContent = "This device: " + S.events.visits + " visits · " +
    S.events.invoicesCreated + " invoices · " + S.events.estimatesCreated + " estimates · " +
    S.events.pdfDownloads + " PDF downloads · " + S.events.unlockClicks + " Pro clicks.";
}
$("sLogo").addEventListener("change", function () {
  var f = $("sLogo").files[0]; if (!f) return;
  var rd = new FileReader();
  rd.onload = function () { S.business.logo = rd.result; save(); renderSettings(); };
  rd.readAsDataURL(f);
});
$("saveBiz").addEventListener("click", function () {
  S.business.name = $("sBizName").value.trim(); S.business.email = $("sBizEmail").value.trim();
  S.business.phone = $("sBizPhone").value.trim(); S.business.address = $("sBizAddr").value.trim();
  save(); $("dataMsg").textContent = "Business details saved on this device.";
});
$("saveNum").addEventListener("click", function () {
  S.settings.invPrefix = $("sInvPrefix").value || "INV-";
  S.settings.invNext = Math.max(1, parseInt($("sInvNext").value, 10) || 1);
  S.settings.estPrefix = $("sEstPrefix").value || "EST-";
  S.settings.estNext = Math.max(1, parseInt($("sEstNext").value, 10) || 1);
  S.settings.taxBp = T.toBp($("sTax").value) || 0;
  S.settings.template = $("sTpl").value;
  save(); $("dataMsg").textContent = "Numbering saved.";
});
$("exportBtn").addEventListener("click", function () {
  var blob = new Blob([JSON.stringify(S, null, 2)], { type: "application/json" });
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "invoice-maker-backup.json"; a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
});
$("importFile").addEventListener("change", function () {
  var f = $("importFile").files[0]; if (!f) return;
  var rd = new FileReader();
  rd.onload = function () {
    try {
      var data = JSON.parse(rd.result);
      if (!data || !Array.isArray(data.docs)) throw new Error("not a backup");
      S = data; save(); renderSettings(); renderDocs();
      $("dataMsg").textContent = "Backup imported. Everything now matches the backup file.";
    } catch (e) { $("dataMsg").textContent = "That file is not a valid Invoice Maker backup."; }
  };
  rd.readAsText(f);
});

/* ---------------- unlock / Pro ---------------- */
function openUnlock() {
  S.events.unlockViews++; save();
  $("unlockModal").classList.remove("hidden");
}
$("mClose").addEventListener("click", function () { $("unlockModal").classList.add("hidden"); });
function buy(which) {
  S.events.unlockClicks++; save();
  var url = which === "monthly" ? STRIPE_LINK_MONTHLY : STRIPE_LINK_ONCE;
  if (url) { window.open(url, "_blank"); return; }
  var msg = "Checkout opens shortly — the payment link is being finalized. Your free documents and data are untouched; enter an unlock code below if you already have one.";
  if (!$("unlockModal").classList.contains("hidden")) $("mUnlockMsg").textContent = msg;
  else $("unlockMsg").textContent = msg;
}
$("buyMonthly").addEventListener("click", function () { buy("monthly"); });
$("buyOnce").addEventListener("click", function () { buy("once"); });
$("mBuyMonthly").addEventListener("click", function () { buy("monthly"); });
$("mBuyOnce").addEventListener("click", function () { buy("once"); });
function applyCode(inputId, msgId) {
  var code = $(inputId).value;
  if (validUnlockCode(code)) {
    S.license.pro = true; save();
    $(msgId).textContent = "Pro unlocked on this device. Unlimited invoices — thank you.";
    $("unlockModal").classList.add("hidden");
    updateProBadge(); renderSettings();
  } else {
    $(msgId).textContent = "That code doesn't check out. Codes look like CSIM-XXXXXX-XXXXXX.";
  }
}
$("applyCode").addEventListener("click", function () { applyCode("unlockCode", "unlockMsg"); });
$("mApplyCode").addEventListener("click", function () { applyCode("mUnlockCode", "mUnlockMsg"); });

/* ---------------- init ---------------- */
load();
S.events.visits++; save();
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(function () {});
}
show("docs");
