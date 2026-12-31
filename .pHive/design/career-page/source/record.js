if (ask.has("text")) document.documentElement.style.fontSize = `${ask.get("text")}%`;
const slot = document.querySelector("[data-slot]"), now = Page.open(pick === "held" ? "held:" : `cert:${pick}`, { level: 2, id: "opened" }); // "Lathe safety" has no page here
(slot ?? document.querySelector(".two").appendChild(Object.assign(document.createElement("aside"), { className: "panel" }))).append(now.el); now.refit();
const find = (q) => now.model.lines.find((l) => l.name === q), src = ask.get("src"), line = ask.get("line") && find(ask.get("line"));
for (const k of (ask.get("follow") ?? "").split("|").filter(Boolean)) now.go(k, [...now.el.querySelectorAll("a[data-to]")].find((a) => a.dataset.to === k));
if (line && src) now.number(line.id, src).click(); now.el.querySelectorAll(".mo-appear").forEach((e) => e.classList.remove("mo-appear")); document.activeElement?.blur?.();
now.el.addEventListener("click", (e) => { if (!e.target.closest("[data-close]")) return; now.el.parentElement.remove(); document.querySelector('td [aria-expanded="true"]')?.setAttribute("aria-expanded", "false"); });
let was1 = innerWidth; addEventListener("resize", () => { if (innerWidth !== was1) { was1 = innerWidth; now.refit(); } });
document.fonts.ready.then(() => { now.refit(); document.body.dataset.ready = "1"; });
