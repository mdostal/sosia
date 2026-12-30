// Ask my twin on another website: put
//   <script src="https://YOUR-SITE/ask.js" async></script>
// where the chat should be. It adds the page in a frame, nothing more: no
// cookies, no tracking. The site's frameAncestors must name that website.
(() => {
  "use strict";
  const me = document.currentScript;
  if (!me || !me.src) return;
  const origin = new URL(me.src).origin;
  const frame = document.createElement("iframe");
  frame.src = `${origin}/`;
  frame.title = "Ask my digital twin";
  frame.loading = "lazy";
  frame.referrerPolicy = "no-referrer";
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
  frame.style.cssText = "width:100%;min-height:640px;border:0;";
  me.after(frame);
})();
