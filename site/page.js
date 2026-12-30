// Ask my twin: the visitor's page. No cookies and no tracking: the visitor
// id is random, made here, and kept only for this tab (sessionStorage).
// Everything works by keyboard; answers are read out by the log region.
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const make = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v);
    }
    for (const kid of kids) el.append(kid);
    return el;
  };
  const randomId = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(""));
  let visitor = sessionStorage.getItem("sosia-visitor");
  if (!visitor) {
    visitor = randomId();
    sessionStorage.setItem("sosia-visitor", visitor);
  }
  let chat = sessionStorage.getItem("sosia-chat") || undefined;
  let owner = "";
  let lastFocus = null;

  const send = async (url, body) => {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data.error && data.error.message) || "Something went wrong. Write to me instead.");
    return data;
  };

  const openPanel = (id) => {
    lastFocus = document.activeElement;
    for (const other of ["source", "message"]) $(other).hidden = other !== id;
    const panel = $(id);
    panel.hidden = false;
    panel.focus();
  };
  const closePanel = (id) => {
    $(id).hidden = true;
    (lastFocus && document.body.contains(lastFocus) ? lastFocus : $("question")).focus();
  };

  const openMessage = () => {
    $("message-status").textContent = "";
    openPanel("message");
  };

  const showSource = async (source) => {
    const res = await fetch(`/api/source?link=${encodeURIComponent(source.link)}`);
    const data = await res.json().catch(() => ({}));
    $("source-title").textContent = `Source ${source.n}: ${source.title}`;
    $("source-meta").textContent = [source.from, source.date].filter(Boolean).join(", ");
    $("source-words").textContent = res.ok && data.source ? data.source.text : "That source cannot be opened just now.";
    openPanel("source");
  };

  const OFFER = { message: "Write to the real me", time: "Suggest a time" };

  const addVisitor = (text) => {
    $("log").append(make("li", { class: "v" }, make("span", { class: "visually-hidden" }, "You: "), text));
  };

  const addTwin = (answer) => {
    const words = make("p");
    answer.said.forEach((s, i) => {
      if (i) words.append(" ");
      words.append(s.text);
      for (const n of s.sources) words.append(make("sup", {}, make("span", { class: "visually-hidden" }, " source "), String(n)));
    });
    const item = make("li", { class: "a" }, make("span", { class: "who" }, `${owner ? `${owner}'s` : "My"} digital twin`), words);
    if (answer.sources.length) {
      const list = make("ul", { class: "sources", "aria-label": "Sources" });
      for (const source of answer.sources)
        list.append(make("li", {}, make("button", { type: "button", class: "lk", onclick: () => showSource(source) }, `${source.n} ${source.title}`)));
      item.append(list);
    }
    if (answer.offer) {
      const offer = answer.offer;
      item.append(
        make(
          "button",
          {
            type: "button",
            class: "btn",
            onclick: () => {
              openMessage();
              if (offer === "time" && !$("m-text").value) $("m-text").value = "I would like to find a time to talk. I am free ";
            },
          },
          OFFER[offer],
        ),
      );
    }
    $("log").append(item);
  };

  $("ask").addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = $("question");
    const text = input.value.trim();
    if (!text) {
      $("status").textContent = "Write a question first.";
      return;
    }
    addVisitor(text);
    input.value = "";
    input.disabled = true;
    $("status").textContent = "My twin is looking in what I have made public…";
    try {
      const data = await send("/api/ask", { visitor, chat, text });
      chat = data.chat;
      sessionStorage.setItem("sosia-chat", chat);
      addTwin(data.answer);
      $("status").textContent = "";
    } catch (error) {
      $("status").textContent = error.message;
    } finally {
      input.disabled = false;
      input.focus();
    }
  });

  $("message-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const reach = $("m-reach").value.trim();
    const text = $("m-text").value.trim();
    if (!reach || !text) {
      $("message-status").textContent = !reach ? "Say how I can reach you." : "Write a message.";
      (!reach ? $("m-reach") : $("m-text")).focus();
      return;
    }
    try {
      await send("/api/message", { visitor, chat, name: $("m-name").value.trim(), reach, text });
      $("message-form").reset();
      $("message-status").textContent = "Sent. I will answer you myself.";
    } catch (error) {
      $("message-status").textContent = error.message;
    }
  });

  $("write").addEventListener("click", openMessage);
  $("message-close").addEventListener("click", () => closePanel("message"));
  $("source-close").addEventListener("click", () => closePanel("source"));
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    for (const id of ["source", "message"]) if (!$(id).hidden) closePanel(id);
  });

  fetch("/api/about")
    .then((res) => res.json())
    .then((about) => {
      owner = about.name || "";
      $("owner").textContent = owner || "Ask my twin";
      document.title = owner ? `Ask ${owner}'s twin` : "Ask my twin";
      for (const [key, words] of Object.entries(about.says || {})) if ($(`says-${key}`)) $(`says-${key}`).textContent = words;
      if (about.maxChars) $("question").maxLength = about.maxChars;
    })
    .catch(() => {});
})();
