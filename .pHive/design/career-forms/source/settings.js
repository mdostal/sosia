// Settings — five groups, Voice in Who thinks (with Base model), Search block in This app,
// old-address landing, Copy of GigRadar, and Paired device (Brief H, rt-38, rt-87, rt-93, rt-97, rt-99).
(() => {
  const root = document.getElementById("page");
  if (ask.get("text") === "200") document.documentElement.style.fontSize = "200%";

  // Mapping of every old section id -> group (required by rt-38 & rt-87)
  const OLD_TO_GROUP = {
    who: "who",
    voice: "who",
    "your-sides": "you",
    "cards-shown": "you",
    "who-may-see": "see",
    "public-copy": "see",
    neighbours: "see",
    "other-devices": "see",
    automatic: "records",
    "own-records": "records",
    "automatic-backups": "records",
    "back-up": "records",
    "way-back": "records",
    search: "app",
    "light-and-dark": "app",
    updates: "app",
    desktop: "app",
    "opening-again": "app",
  };

  const GROUPS = {
    who: ["Who thinks", "Claude on this computer, your voice"],
    you: ["You", "Your sides, how cards are shown"],
    see: ["Who may see it", "Visibility, public copy, neighbours, devices"],
    records: ["Your records", "Automatic acceptance, backups, ownership"],
    app: ["This app", "Search, light and dark, updates, this computer"],
  };

  const hashId = (location.hash || "").replace(/^#/, "");
  const oldParam = ask.get("old") || (OLD_TO_GROUP[hashId] ? hashId : "");

  const state = {
    group: ask.get("group") || (oldParam && OLD_TO_GROUP[oldParam]) || "",
    oldTarget: oldParam,
    voice: ask.get("voice") || "in-use", // none | checking | refused | refused-old | in-use | in-use-unknown | forgotten
    base: ask.get("base") || (ask.get("voice") === "none" ? "absent" : "ready"), // absent | fetching | stopped | wrong | ready
    search: ask.get("search") || "on", // on | building | off | off-user | off-space
    mode: ask.get("mode") || (ask.get("copy") === "1" ? "copy" : ask.get("paired") === "1" ? "paired" : "own"), // own | copy | paired
    themePick: "system",
    cardsPick: "hand",
    modelPick: "claude",
    statusMsg: "",
    focusBack: null,
  };

  // Explicit overrides when user passes ?base=... directly
  if (ask.has("base")) state.base = ask.get("base");
  if (!state.group && !PHONE.matches && ask.get("view") !== "menu") state.group = "who";

  const live = document.createElement("div");
  live.className = "vh";
  live.setAttribute("role", "status");
  live.setAttribute("aria-live", "polite");
  document.body.append(live);
  const announce = (msg) => {
    live.textContent = "";
    requestAnimationFrame(() => (live.textContent = msg));
  };

  const isCopy = () => state.mode === "copy";
  const isPaired = () => state.mode === "paired";
  const canWriteLocal = () => state.mode === "own";

  function topBanner() {
    if (isCopy()) {
      return `<div class="cf-banner" role="note">
        <p>It is a copy of what GigRadar holds. You can look at everything here; changes that write to your twin wait until your twin holds its own records. <a class="lk" href="#own-records" data-jump-old="own-records">Make it my own</a></p>
      </div>`;
    }
    if (isPaired()) {
      return `<div class="cf-banner is-paired" role="note">
        <p><strong>Opened from a paired device.</strong> You can read every setting here. Changes that touch files on the computer Sosia runs on (your voice file, base model, search helper, backups, or ownership) work at that computer only.</p>
      </div>`;
    }
    return "";
  }

  function localOnlyNote(what) {
    if (isPaired()) {
      return `<p class="cf-local-only">Opened from a paired device: ${esc(what)} works at the computer Sosia runs on.</p>`;
    }
    return "";
  }

  function renderBaseModel() {
    const b = state.base;
    let body = "";
    if (b === "absent") {
      body = `
        <div class="sub-head">
          <h3>Base model</h3>
          <span class="cf-mark-warn">Not on this computer</span>
        </div>
        <p>One more part is needed, <strong>4.3 GB</strong> (Qwen3-4B, 8-bit GGUF, Apache-2.0). Nothing is fetched until you press Get it.</p>
        <p class="soft sm" style="margin-top:4px">Stored outside your twin’s folder, so backups stay small.</p>
        ${canWriteLocal() ? `<div class="cf-acts">
          <button type="button" class="btn tw" data-base="fetching">Get it (4.3 GB)</button>
          <button type="button" class="btn" data-base="ready">I have it already</button>
        </div>` : localOnlyNote("getting or choosing the base model")}`;
    } else if (b === "fetching") {
      body = `
        <div class="sub-head">
          <h3>Base model</h3>
          <span class="cf-mark-twin">Getting it</span>
        </div>
        <div role="status">
          <p><strong>Getting Qwen3-4B — 1.9 GB of 4.3 GB.</strong></p>
          <progress class="vh" value="44" max="100" aria-label="Downloading Qwen3-4B base model">44%</progress>
          <div class="cf-bar-wrap" aria-hidden="true"><div class="cf-bar-fill" style="--mo-done:44%"></div></div>
          <p class="soft sm">Resumable if stopped. Verified by checksum before use.</p>
        </div>
        ${canWriteLocal() ? `<div class="cf-acts">
          <button type="button" class="btn" data-base="stopped">Stop</button>
        </div>` : localOnlyNote("stopping a download")}`;
    } else if (b === "stopped") {
      body = `
        <div class="sub-head">
          <h3>Base model</h3>
          <span class="mark past">Stopped</span>
        </div>
        <p><strong>Stopped at 1.9 GB of 4.3 GB.</strong> What was fetched is kept on this computer, so you can continue where it stopped.</p>
        <div class="cf-bar-wrap" aria-hidden="true"><div class="cf-bar-fill" style="--mo-done:44%"></div></div>
        ${canWriteLocal() ? `<div class="cf-acts">
          <button type="button" class="btn tw" data-base="fetching">Go on</button>
          <button type="button" class="btn" data-base="ready">I have it already</button>
        </div>` : localOnlyNote("resuming the download")}`;
    } else if (b === "wrong") {
      body = `
        <div class="sub-head">
          <h3>Base model</h3>
          <span class="cf-mark-stop">${icon("cross")}Wrong file</span>
        </div>
        <div class="cf-alert mo-appear" role="alert">
          <div class="cf-alert-head">${icon("cross")}<span>This file did not match the expected checksum.</span></div>
          <p>The broken file was deleted. Nothing in your twin was changed.</p>
          ${canWriteLocal() ? `<div class="cf-acts">
            <button type="button" class="btn" data-base="fetching">Try again</button>
            <button type="button" class="btn" data-base="ready">I have it already</button>
          </div>` : ""}
        </div>
        ${localOnlyNote("replacing the base model")}`;
    } else {
      body = `
        <div class="sub-head">
          <h3>Base model</h3>
          <span class="mark ok">${icon("tick")}Ready</span>
        </div>
        <p>Qwen3-4B (4.3 GB, Apache-2.0) is verified on this computer.</p>`;
    }
    return `<div class="sub-block" aria-label="Base model">${body}</div>`;
  }

  function renderVoiceSection() {
    const v = state.voice;
    let body = "";
    if (v === "none") {
      body = `
        <p><strong>Your replies are in Sosia’s plain words.</strong></p>
        <p class="soft sm" style="margin-top:4px">A trained voice add-on only shapes how replies are worded. It never adds facts, and every source link stays as it is.</p>
        ${canWriteLocal() ? `<div class="cf-acts">
          <button type="button" class="btn" data-voice="checking">Choose a file</button>
        </div>` : localOnlyNote("choosing a voice file")}`;
    } else if (v === "checking") {
      body = `
        <div role="status">
          <p><strong>Checking voice-bicycles-2027.gguf</strong></p>
          <p class="soft sm">Sosia checks the file itself before any other program opens it.</p>
          <ul class="cf-steps" aria-label="Voice file checks">
            <li class="mo-appear">${icon("tick")}<span>Plain file, 78 MB (under 500 MB)</span></li>
            <li class="mo-appear">${icon("tick")}<span>GGUF version 3 LoRA add-on</span></li>
            <li class="mo-appear">${icon("tick")}<span>Fits base model Qwen3-4B</span></li>
            <li class="is-now">${icon("open")}<span>Now: checking tensor pairs, alignment and rank…</span></li>
          </ul>
        </div>
        ${canWriteLocal() ? `<div class="cf-acts">
          <button type="button" class="btn" data-voice="none">Cancel</button>
        </div>` : ""}`;
    } else if (v === "refused" || v === "refused-old") {
      const reason = v === "refused-old"
        ? "This file was made before you forgot something. Train it again."
        : "This file was trained for another model.";
      body = `
        <div class="cf-alert mo-appear" role="alert">
          <div class="cf-alert-head">${icon("cross")}<span>Voice file refused</span></div>
          <p><strong>${esc(reason)}</strong></p>
          <p>Nothing was changed and the file was not kept. Your replies stay in Sosia’s plain words.</p>
          ${canWriteLocal() ? `<div class="cf-acts">
            <button type="button" class="btn" data-voice="checking">Choose another file</button>
          </div>` : ""}
        </div>
        ${localOnlyNote("choosing a voice file")}`;
    } else if (v === "forgotten") {
      body = `
        <div class="cf-status is-note mo-appear" role="status">
          <div class="cf-status-head"><span aria-hidden="true">?</span><span>Turned off on 3 January</span></div>
          <p><strong>Turned off on 3 January, because you forgot something it had learned from.</strong> Train it again and choose the new file.</p>
          <p>The old voice file was deleted from your twin. Replies are in Sosia’s plain words until you add a newly trained file. Any file made on or before 3 January will be refused.</p>
        </div>
        ${canWriteLocal() ? `<div class="cf-acts">
          <button type="button" class="btn tw" data-voice="checking">Choose a newly trained file</button>
        </div>` : localOnlyNote("adding a newly trained voice file")}`;
    } else {
      const trainedLine = v === "in-use-unknown"
        ? "What it was trained on is not known (no summary file stood beside it)."
        : "Learned from 1,200 pieces, made 3 January.";
      body = `
        <div class="sub-head">
          <span><strong>voice-bicycles-2027.gguf</strong> <span class="soft sm">· 78 MB</span></span>
          <span class="mark ok">${icon("tick")}In use</span>
        </div>
        <p>${esc(trainedLine)}</p>
        <p class="soft sm" style="margin-top:4px">Your voice words replies locally. Facts and source links always come from your twin.</p>
        ${canWriteLocal() ? `<div class="cf-acts">
          <button type="button" class="btn" data-voice="checking">Choose another file</button>
          <button type="button" class="btn" data-voice="none">Take it out</button>
        </div>` : localOnlyNote("changing or removing the voice file")}`;
    }

    return `<section class="cf-card${state.oldTarget === "voice" ? " is-target" : ""}" aria-labelledby="voice">
      <h2 id="voice" tabindex="-1">Your own voice</h2>
      <p class="cf-lead">A small add-on trained on your own writing. It shapes wording, never facts.</p>
      ${body}
      ${renderBaseModel()}
    </section>`;
  }

  function renderSearchSection() {
    const s = state.search;
    let body = "";
    if (s === "on") {
      body = `
        <div class="sub-head">
          <span><strong>Search by meaning is on.</strong></span>
          <span class="mark ok">${icon("tick")}On</span>
        </div>
        <p>8,400 pieces indexed on this computer. Held papers stay out. Search by words always runs first.</p>
        ${canWriteLocal() ? `<div class="cf-acts">
          <button type="button" class="btn" data-search="off-user">Turn search by meaning off</button>
        </div>` : localOnlyNote("turning search by meaning on or off")}`;
    } else if (s === "building") {
      body = `
        <div class="sub-head">
          <span><strong>Being built, 1,200 of 8,400.</strong></span>
          <span class="cf-mark-twin">Building</span>
        </div>
        <div role="status">
          <p>Search by words works meanwhile. Held papers and unread files stay out.</p>
          <progress class="vh" value="1200" max="8400" aria-label="Building search by meaning index">14%</progress>
          <div class="cf-bar-wrap" aria-hidden="true"><div class="cf-bar-fill" style="--mo-done:14%"></div></div>
          <p class="soft sm">Runs quietly on this computer and pauses when you ask something.</p>
        </div>
        ${canWriteLocal() ? `<div class="cf-acts">
          <button type="button" class="btn" data-search="off-user">Turn search by meaning off</button>
        </div>` : localOnlyNote("stopping search by meaning")}`;
    } else {
      const why = s === "off-user"
        ? "Off, because you turned it off."
        : s === "off-space"
          ? "Off, because there is less than 500 MB free on this disk."
          : "Off, because the search helper stopped four times.";
      const isErr = s !== "off-user";
      body = `
        <div class="sub-head">
          <span><strong>Search by meaning is off.</strong></span>
          <span class="${isErr ? "cf-mark-stop" : "mark past"}">${isErr ? icon("cross") : ""}Off</span>
        </div>
        <div class="${isErr ? "cf-alert" : "cf-status is-note"} mo-appear" role="${isErr ? "alert" : "status"}">
          <div class="${isErr ? "cf-alert-head" : "cf-status-head"}">${isErr ? icon("cross") : ""}<span>${esc(why)}</span></div>
          <p>Search by words still works as usual. Nothing in your twin was changed.</p>
          ${canWriteLocal() ? `<div class="cf-acts">
            <button type="button" class="btn tw" data-search="building">${isErr ? "Try again" : "Turn search by meaning on"}</button>
          </div>` : ""}
        </div>
        ${localOnlyNote("restarting search by meaning")}`;
    }

    return `<section class="cf-card${state.oldTarget === "search" ? " is-target" : ""}" aria-labelledby="search">
      <h2 id="search" tabindex="-1">Search</h2>
      <p class="cf-lead">Finds things by what they mean on this computer, alongside search by words.</p>
      ${body}
    </section>`;
  }

  const optBtn = (group, id, title, about, on) =>
    `<button type="button" class="opt" data-opt="${group}:${id}" aria-pressed="${!!on}" ${!canWriteLocal() && group === "model" ? "" : ""}>
      <span class="opt-top"><b>${esc(title)}</b>${on ? `<span class="mark ok">${icon("tick")}In use</span>` : ""}</span>
      <small>${esc(about)}</small>
    </button>`;

  function renderGroup(g) {
    if (g === "who") {
      const whoSec = `<section class="cf-card${state.oldTarget === "who" ? " is-target" : ""}" aria-labelledby="who">
        <h2 id="who" tabindex="-1">Who thinks with your twin</h2>
        <p class="cf-lead">What the twin finds for a question is sent to the one you pick. Held pieces never are.</p>
        ${optBtn("model", "claude", "Claude on this computer", "Ready: you are signed in. Uses your own plan, no key needed.", state.modelPick === "claude")}
        ${optBtn("model", "ollama", "Ollama", "Found, 3 models. Nothing leaves this computer.", state.modelPick === "ollama")}
        ${optBtn("model", "own", "Your own key", "Anthropic, OpenAI, Google or another address.", state.modelPick === "own")}
        <p class="soft sm" style="margin-top:6px">Trying asks it one short question that holds nothing from your twin.</p>
        ${!isCopy() ? `<div class="cf-acts"><button type="button" class="btn" data-try-model>Try it</button></div>` : ""}
        <div class="sub-block">
          <h3>Where your twin’s data goes</h3>
          <ul class="flow">
            <li><b>Stays on this computer</b>Your records, documents, recordings, chats, your own writing and the model key.</li>
            <li><b>To the one who thinks, when you ask</b>What the twin finds for that question, a draft you check, or a paper you let it read.</li>
            <li><b>To other programs</b>Only what you said they may see. New pieces are private.</li>
          </ul>
        </div>
      </section>`;
      return `<div class="cols">${whoSec}${renderVoiceSection()}</div>`;
    }

    if (g === "you") {
      const sides = `<section class="cf-card${state.oldTarget === "your-sides" ? " is-target" : ""}" aria-labelledby="your-sides">
        <h2 id="your-sides" tabindex="-1">Your sides</h2>
        <p class="cf-lead">Skills cross between them. Pieces only with your yes.</p>
        <div class="kv"><div class="kv-meta"><b>Work</b><small>Direct, plain, no smileys</small></div></div>
        <div class="kv"><div class="kv-meta"><b>Frame building</b><small>Warm, workshop notes</small></div></div>
        <p class="soft sm" style="margin-top:8px">2 pieces wait for a side.</p>
        ${!isCopy() ? `<div class="cf-acts"><a class="lk" href="#/sides">Change your sides</a></div>` : ""}
      </section>`;

      const cards = `<section class="cf-card${state.oldTarget === "cards-shown" ? " is-target" : ""}" aria-labelledby="cards-shown">
        <h2 id="cards-shown" tabindex="-1">How cards are shown</h2>
        <p class="cf-lead">For the cards about how you sound. A hand in progress keeps its way.</p>
        ${optBtn("cards", "hand", "Hand of cards", "Two cards in your hand. Keep the one that is you.", state.cardsPick === "hand")}
        ${optBtn("cards", "both", "Both on one card", "Both versions on one card. Pick the one closer to you.", state.cardsPick === "both")}
        ${optBtn("cards", "one", "One card yes or no", "One version at a time. Say whether it sounds like you.", state.cardsPick === "one")}
        ${optBtn("cards", "mix", "Mix it up", "A different way each hand.", state.cardsPick === "mix")}
      </section>`;

      return `<div class="cols">${sides}${cards}</div>`;
    }

    if (g === "see") {
      const col1 = `<div class="col-stack">
        <section class="cf-card${state.oldTarget === "who-may-see" ? " is-target" : ""}" aria-labelledby="who-may-see">
          <h2 id="who-may-see" tabindex="-1">Who may see it</h2>
          <p class="cf-lead">What a neighbour, an agent or anybody but you may see. New pieces are private.</p>
          <p><a class="lk" href="#/seen">Choose who may see what</a></p>
        </section>
        <section class="cf-card${state.oldTarget === "public-copy" ? " is-target" : ""}" aria-labelledby="public-copy">
          <h2 id="public-copy" tabindex="-1">Public copy</h2>
          <p class="cf-lead">A file with only what you made public, for a website. Your twin stays here.</p>
          <p><a class="lk" href="#/public">Make a public copy</a></p>
        </section>
        <section class="cf-card${state.oldTarget === "neighbours" ? " is-target" : ""}" aria-labelledby="neighbours">
          <h2 id="neighbours" tabindex="-1">Neighbours</h2>
          <p class="cf-lead">Other programs that may ask your twin, such as a job finder or a receptionist. None is needed.</p>
          <div class="kv"><div class="kv-meta"><b>GigRadar</b><small>Collects into feed · Skills off</small></div></div>
          <div class="kv"><div class="kv-meta"><b>Cardea</b><small>Not connected</small></div></div>
          <p style="margin-top:8px"><a class="lk" href="#/neighbours">Connect other programs</a></p>
        </section>
      </div>`;

      const devices = `<section class="cf-card${state.oldTarget === "other-devices" ? " is-target" : ""}" aria-labelledby="other-devices">
        <h2 id="other-devices" tabindex="-1">On my other devices</h2>
        <p class="cf-lead">Open your twin from your phone or another computer on your Tailscale network. Sosia never opens itself to the public internet.</p>
        ${isPaired()
          ? `<p>This device is paired with your twin on the computer Sosia runs on.</p>
             ${localOnlyNote("pairing or removing devices")}`
          : `<div class="kv">
              <div class="kv-meta"><b>Sosia’s private address</b><small>https://sosia.example.invalid</small></div>
              <button type="button" class="btn" data-copy-addr>Copy address</button>
            </div>
            <h3>Paired devices</h3>
            <div class="kv">
              <div class="kv-meta"><b>Workshop phone</b><small>Last here 30 Dec 2026</small></div>
              <div class="cf-acts" style="margin-top:0"><button type="button" class="btn">Rename</button><button type="button" class="btn">Remove</button></div>
            </div>
            <div class="cf-acts">
              <button type="button" class="btn tw">Pair a device</button>
              <button type="button" class="btn">Turn off</button>
            </div>`}
      </section>`;

      return `<div class="cols">${col1}${devices}</div>`;
    }

    if (g === "records") {
      const ownSection = isCopy()
        ? `<section class="cf-card${state.oldTarget === "own-records" ? " is-target" : ""}" aria-labelledby="own-records">
            <h2 id="own-records" tabindex="-1">Make your twin hold its own records</h2>
            <p class="cf-lead">Today it is a copy of what GigRadar holds, so nothing you change here would last.</p>
            <ul class="cf-steps" aria-label="What changes">
              <li>${icon("tick")}<span>You can add papers, give dates and put things right here.</span></li>
              <li>${icon("tick")}<span>GigRadar keeps collecting for you; it no longer decides what is true about you.</span></li>
              <li>${icon("tick")}<span>You can go back for 14 days.</span></li>
            </ul>
            <div class="cf-field">
              <label for="gr-db">GigRadar’s database file</label>
              <input id="gr-db" class="cf-input" type="text" value="~/gigradar/gigradar.db" autocomplete="off">
            </div>
            <label class="cf-check"><input type="checkbox"><span>This GigRadar has never asked Sosia</span></label>
            <div class="cf-acts"><button type="button" class="btn yes">Make it my own</button></div>
          </section>`
        : `<section class="cf-card${state.oldTarget === "own-records" ? " is-target" : ""}" aria-labelledby="own-records">
            <h2 id="own-records" tabindex="-1">Your twin holds its own records</h2>
            <p class="cf-lead">Since 30 December 2026.</p>
            <div class="cf-status is-done-text"><div class="cf-status-head">${icon("tick")}<span>Every link was checked, and none is broken.</span></div></div>
            <p class="soft sm" style="margin-top:10px">You can go back until 13 January 2027. Sosia lists what changed since before asking.</p>
            ${canWriteLocal() ? `<div class="cf-acts"><button type="button" class="btn">Go back to the copy</button></div>` : localOnlyNote("changing ownership")}
          </section>`;

      const autoSec = `<section class="cf-card${state.oldTarget === "automatic" ? " is-target" : ""}" aria-labelledby="automatic">
        <h2 id="automatic" tabindex="-1">Take in automatically</h2>
        <p class="cf-lead">On at careful. When your sources agree, Sosia takes a line in without asking. None of it counts as your yes.</p>
        <div class="kv">
          <div class="kv-meta"><b>Automatic acceptance is on</b><small>Careful · 214 lines taken in across 3 passes</small></div>
          <span class="mark ok">${icon("tick")}Careful</span>
        </div>
        <p style="margin-top:8px"><a class="lk" href="#/waiting-auto">Open Taken in automatically</a></p>
      </section>`;

      const col2 = `<div class="col-stack">
        <section class="cf-card${state.oldTarget === "automatic-backups" ? " is-target" : ""}" aria-labelledby="automatic-backups">
          <h2 id="automatic-backups" tabindex="-1">Automatic backups</h2>
          <p class="cf-lead">Once a day when you pause, verified by a test restore. Keeps the last 7 days and first copy of each month.</p>
          <p>Last checked backup: <strong>31 December 2026, 09:12</strong></p>
          ${canWriteLocal() ? `<div class="cf-field">
            <label for="bk-dir">Backup folder</label>
            <input id="bk-dir" class="cf-input" type="text" value="~/Backups" autocomplete="off">
            <span class="cf-hint">Sosia creates its own private “Sosia backups” folder inside it.</span>
          </div>
          <div class="cf-acts"><button type="button" class="btn">Use backup folder</button></div>` : localOnlyNote("changing the backup folder")}
        </section>
        <section class="cf-card${state.oldTarget === "back-up" ? " is-target" : ""}" aria-labelledby="back-up">
          <h2 id="back-up" tabindex="-1">Back up and move</h2>
          <p class="cf-lead">Everything your twin holds in one file. The model key and your chat token stay out.</p>
          ${canWriteLocal() ? `<div class="cf-acts">
            <button type="button" class="btn">Back up</button>
            <button type="button" class="btn">Restore from a backup file</button>
          </div>` : localOnlyNote("creating or restoring backups")}
        </section>
        <section class="cf-card${state.oldTarget === "way-back" ? " is-target" : ""}" aria-labelledby="way-back">
          <h2 id="way-back" tabindex="-1">Before the last update</h2>
          <p class="cf-lead">A copy from before the career format update is kept aside on this computer.</p>
          ${canWriteLocal() ? `<div class="cf-acts"><button type="button" class="btn">Go back to how it was before the update</button></div>` : localOnlyNote("going back after an update")}
        </section>
      </div>`;

      return `<div class="cols"><div class="col-stack">${autoSec}${ownSection}</div>${col2}</div>`;
    }

    // group === "app" ("This app")
    const col1 = `<div class="col-stack">
      ${renderSearchSection()}
      <section class="cf-card${state.oldTarget === "light-and-dark" ? " is-target" : ""}" aria-labelledby="light-and-dark">
        <h2 id="light-and-dark" tabindex="-1">Light and dark</h2>
        <p class="cf-lead">Kept with your twin, so it stays the same at every start.</p>
        ${optBtn("theme", "system", "System", "Light or dark as this computer is.", state.themePick === "system")}
        ${optBtn("theme", "light", "Light", "Always light.", state.themePick === "light")}
        ${optBtn("theme", "dark", "Dark", "Always dark.", state.themePick === "dark")}
      </section>
    </div>`;

    const col2 = `<div class="col-stack">
      <section class="cf-card${state.oldTarget === "updates" ? " is-target" : ""}" aria-labelledby="updates">
        <h2 id="updates" tabindex="-1">Updates</h2>
        <p class="cf-lead">Sosia 0.14.2 is up to date.</p>
        ${canWriteLocal() ? `<div class="cf-acts">
          <button type="button" class="btn">Look now</button>
          <button type="button" class="btn">Turn updates off</button>
        </div>` : localOnlyNote("installing updates")}
      </section>
      <section class="cf-card${state.oldTarget === "desktop" ? " is-target" : ""}" aria-labelledby="desktop">
        <h2 id="desktop" tabindex="-1">On this computer</h2>
        <p class="cf-lead">Twin folder · ~/.local/share/sosia</p>
        ${canWriteLocal() ? `<div class="sw-row">
          <div class="sw-label"><b>Start at login</b><small>Opens Sosia quietly when you sign in.</small></div>
          <button type="button" class="btn" role="switch" aria-checked="true" data-sw-toggle>On</button>
        </div>
        <div class="sw-row">
          <div class="sw-label"><b>Keep running when closed</b><small>Use the Sosia tray icon to open or quit.</small></div>
          <button type="button" class="btn" role="switch" aria-checked="true" data-sw-toggle>On</button>
        </div>
        <div class="cf-acts"><button type="button" class="btn">Change folder</button></div>` : localOnlyNote("changing folder or startup settings")}
      </section>
      <section class="cf-card${state.oldTarget === "opening-again" ? " is-target" : ""}" aria-labelledby="opening-again">
        <h2 id="opening-again" tabindex="-1">The opening film</h2>
        <p class="cf-lead">The short film Sosia opened with the first time. It plays only when you ask, and never with less motion.</p>
        <div class="cf-acts"><button type="button" class="btn">Play the opening again</button></div>
      </section>
    </div>`;

    return `<div class="cols">${col1}${col2}</div>`;
  }

  function render(focusSel = null) {
    const phone = PHONE.matches;
    const activeGroup = state.group || (phone ? "" : "who");
    const navHtml = `<nav class="groups" aria-label="Settings groups">${Object.entries(GROUPS)
      .map(
        ([k, [name, about]]) =>
          `<a href="#group-${k}" data-group="${k}"${k === activeGroup ? ' aria-current="page"' : ""}><b>${esc(name)}</b><small>${esc(about)}</small></a>`
      )
      .join("")}</nav>`;

    const oldNote = state.oldTarget
      ? `<p class="old-target-note">Landed from old address <code>#${esc(state.oldTarget)}</code> → opened <strong>${esc(GROUPS[activeGroup]?.[0] || "")}</strong>.</p>`
      : "";

    const statusBar = state.statusMsg
      ? `<div class="cf-status is-info mo-appear" role="status" style="margin-bottom:16px"><div class="cf-status-head">${icon("tick")}<span>${esc(state.statusMsg)}</span></div></div>`
      : "";

    if (phone) {
      if (!activeGroup) {
        root.innerHTML = `<h1>Settings</h1>${topBanner()}<div class="set">${navHtml}</div>`;
      } else {
        root.innerHTML = `<a class="back-lk" href="#settings" data-back-groups>${icon("left")}<span>Settings</span></a>
          <h1>${esc(GROUPS[activeGroup][0])}</h1>
          ${topBanner()}${oldNote}${statusBar}
          <div style="margin-top:14px">${renderGroup(activeGroup)}</div>`;
      }
    } else {
      root.innerHTML = `<h1>Settings</h1>${topBanner()}${oldNote}${statusBar}<div class="set">${navHtml}<div>${renderGroup(activeGroup)}</div></div>`;
    }

    if (focusSel) {
      root.querySelector(focusSel)?.focus({ preventScroll: true });
    } else if (state.oldTarget) {
      const targetHeading = document.getElementById(state.oldTarget);
      if (targetHeading) targetHeading.focus({ preventScroll: true });
    }
  }

  root.addEventListener("click", (e) => {
    const gLink = e.target.closest("[data-group]");
    if (gLink) {
      e.preventDefault();
      state.group = gLink.dataset.group;
      state.oldTarget = "";
      state.statusMsg = "";
      announce(`Opened ${GROUPS[state.group][0]}`);
      render(PHONE.matches ? "h1" : `[data-group="${state.group}"]`);
      return;
    }
    if (e.target.closest("[data-back-groups]")) {
      e.preventDefault();
      const prev = state.group || "who";
      state.group = "";
      state.oldTarget = "";
      announce("Back to Settings groups");
      render(`[data-group="${prev}"]`);
      return;
    }
    const jumpOld = e.target.closest("[data-jump-old]");
    if (jumpOld) {
      e.preventDefault();
      const id = jumpOld.dataset.jumpOld;
      state.oldTarget = id;
      state.group = OLD_TO_GROUP[id] || "records";
      render(`#${id}`);
      return;
    }
    const vBtn = e.target.closest("[data-voice]");
    if (vBtn) {
      state.voice = vBtn.dataset.voice;
      state.statusMsg = state.voice === "none" ? "Voice removed. Replies are in Sosia’s plain words." : "";
      announce(state.statusMsg || `Voice state: ${state.voice}`);
      render("#voice");
      return;
    }
    const bBtn = e.target.closest("[data-base]");
    if (bBtn) {
      state.base = bBtn.dataset.base;
      announce(`Base model state: ${state.base}`);
      render("#voice");
      return;
    }
    const sBtn = e.target.closest("[data-search]");
    if (sBtn) {
      state.search = sBtn.dataset.search;
      announce(`Search state: ${state.search}`);
      render("#search");
      return;
    }
    const opt = e.target.closest("[data-opt]");
    if (opt) {
      const [grp, val] = opt.dataset.opt.split(":");
      if (grp === "theme") {
        state.themePick = val;
        if (val === "light" || val === "dark") document.documentElement.dataset.theme = val;
        else delete document.documentElement.dataset.theme;
      } else if (grp === "cards") {
        state.cardsPick = val;
        state.statusMsg = "Saved. Counts from the next hand.";
      } else if (grp === "model") {
        state.modelPick = val;
        state.statusMsg = "Model choice updated.";
      }
      announce(state.statusMsg || "Setting saved");
      render(`[data-opt="${opt.dataset.opt}"]`);
      return;
    }
    const sw = e.target.closest("[data-sw-toggle]");
    if (sw) {
      const next = sw.getAttribute("aria-checked") !== "true";
      sw.setAttribute("aria-checked", String(next));
      sw.textContent = next ? "On" : "Off";
      announce(next ? "Turned on" : "Turned off");
      return;
    }
    if (e.target.closest("[data-try-model]")) {
      state.statusMsg = "It answered. The model works.";
      announce(state.statusMsg);
      render("[data-try-model]");
      return;
    }
    if (e.target.closest("[data-copy-addr]")) {
      state.statusMsg = "Address copied.";
      announce(state.statusMsg);
      render("[data-copy-addr]");
      return;
    }
    if (e.target.closest('a[href^="#/"]')) {
      e.preventDefault();
    }
  });

  // Escape on mobile inside a group returns to the groups menu
  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && PHONE.matches && state.group) {
      e.preventDefault();
      const prev = state.group;
      state.group = "";
      state.oldTarget = "";
      render(`[data-group="${prev}"]`);
    }
  });

  let wasPhone = PHONE.matches;
  addEventListener("resize", () => {
    if (PHONE.matches !== wasPhone) {
      wasPhone = PHONE.matches;
      if (!wasPhone && !state.group) state.group = "who";
      render();
    }
  });

  render();
  document.fonts.ready.then(() => (document.body.dataset.ready = "1"));
})();
