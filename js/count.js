// Page-view counter (GoatCounter, https://www.goatcounter.com). Issue #24.
//
// Counts only on the live site, so local copies, branch previews (raw.githack)
// and tests are never counted. The counter script is vendored
// (vendor/goatcounter-count.js, ISC), so the only outside request is the count
// itself. It sends the page path (no #), the page title (static on every page),
// the referrer and screen width. Patient values live after the #, which the
// counter never reads and browsers never send. No cookies.
//
// To stop counting your own visits, open
//   https://aoroot.parameterz.com/#toggle-goatcounter
// once in each browser you use (open it again to turn counting back on).

const LIVE_HOST = "aoroot.parameterz.com";

if (location.hostname === LIVE_HOST) {
  const s = document.createElement("script");
  s.async = true;
  s.dataset.goatcounter = "https://aoroot.goatcounter.com/count";
  s.src = new URL("../vendor/goatcounter-count.js", import.meta.url).href;
  document.head.appendChild(s);
}
