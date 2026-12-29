/* Clearline Studio — Invoice Maker: money math (pure, shared by app + tests).
 * All money is integer cents. Percentages are basis points (1% = 100bp) so
 * no float ever touches a total. Rounding: half-up at each computed step. */
(function (global) {
  "use strict";

  function toCents(dollars) {
    // Parse a user-entered dollar value ("12.34", 12.34, "1,234.5") to cents.
    if (dollars === null || dollars === undefined || dollars === "") return 0;
    var s = String(dollars).replace(/[$,\s]/g, "");
    if (!/^-?\d*(\.\d{0,2})?$/.test(s)) return NaN;
    var neg = s.charAt(0) === "-";
    if (neg) s = s.slice(1);
    var parts = s.split(".");
    var whole = parts[0] === "" ? 0 : parseInt(parts[0], 10);
    var frac = ((parts[1] || "") + "00").slice(0, 2);
    var cents = whole * 100 + parseInt(frac, 10);
    return neg ? -cents : cents;
  }

  function toBp(percent) {
    // "8.25" -> 825 bp. Returns NaN on garbage.
    if (percent === null || percent === undefined || percent === "") return 0;
    var s = String(percent).replace(/[%\s]/g, "");
    if (!/^\d*(\.\d{0,2})?$/.test(s)) return NaN;
    var parts = s.split(".");
    var whole = parts[0] === "" ? 0 : parseInt(parts[0], 10);
    var frac = ((parts[1] || "") + "00").slice(0, 2);
    return whole * 100 + parseInt(frac, 10);
  }

  function pctOf(cents, bp) {
    // round half-up: floor((cents*bp + 5000) / 10000) for non-negative values
    if (cents >= 0) return Math.floor((cents * bp + 5000) / 10000);
    return -Math.floor((-cents * bp + 5000) / 10000);
  }

  /* doc: { items:[{qty (number, up to 3dp), rateCents}], discountType: 'pct'|'flat',
   * discountValue: bp or cents, taxType: 'pct'|'flat', taxValue: bp or cents,
   * depositCents }
   * Order of operations (stated on the invoice): subtotal -> discount ->
   * tax on the discounted amount -> total -> minus deposit = balance due. */
  function compute(doc) {
    var lines = (doc.items || []).map(function (it) {
      var qtyMilli = Math.round((parseFloat(it.qty) || 0) * 1000);
      var rate = it.rateCents || 0;
      var amount = Math.floor((qtyMilli * rate + 500) / 1000);
      return { description: it.description || "", qty: it.qty, rateCents: rate, amountCents: amount };
    });
    var subtotal = lines.reduce(function (a, l) { return a + l.amountCents; }, 0);
    var discount = doc.discountType === "pct" ? pctOf(subtotal, doc.discountValue || 0)
                                               : (doc.discountValue || 0);
    if (discount > subtotal) discount = subtotal;
    if (discount < 0) discount = 0;
    var taxable = subtotal - discount;
    var tax = doc.taxType === "pct" ? pctOf(taxable, doc.taxValue || 0) : (doc.taxValue || 0);
    if (tax < 0) tax = 0;
    var total = taxable + tax;
    var deposit = doc.depositCents || 0;
    if (deposit > total) deposit = total;
    if (deposit < 0) deposit = 0;
    return { lines: lines, subtotalCents: subtotal, discountCents: discount,
             taxableCents: taxable, taxCents: tax, totalCents: total,
             depositCents: deposit, balanceCents: total - deposit };
  }

  function fmt(cents, symbol) {
    symbol = symbol === undefined ? "$" : symbol;
    var neg = cents < 0; cents = Math.abs(cents);
    var whole = Math.floor(cents / 100), frac = cents % 100;
    var grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return (neg ? "-" : "") + symbol + grouped + "." + (frac < 10 ? "0" : "") + frac;
  }

  var api = { toCents: toCents, toBp: toBp, pctOf: pctOf, compute: compute, fmt: fmt };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.InvoiceTotals = api;
})(typeof window !== "undefined" ? window : globalThis);
