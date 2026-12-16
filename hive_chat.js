/*
 * ZynoX Hive · Chat — dra-bart chat-/kommandovindu for Sfære-siden.
 * Snakk med Claude, alle Hive-agentene, eller én agent.
 *
 * Legg inn på hvilken som helst side (f.eks. Sfære) med én linje:
 *   <script src="http://localhost:7474/hive_chat.js"></script>
 *
 * Ingen API-nøkler her: alt går via ZynoX-serveren (zynox_server.py),
 * som har ANTHROPIC_API_KEY i miljøet sitt. Nettleseren lagrer bare
 * innloggings-token, chatlogg og vindusposisjon (localStorage).
 */
(function () {
  if (window.__hiveChatLoaded) return;
  window.__hiveChatLoaded = true;

  var scriptEl = document.currentScript;
  var defaultServer = (scriptEl && scriptEl.src) ? new URL(scriptEl.src).origin : "http://localhost:7474";
  if (!/^https?:/.test(defaultServer)) defaultServer = "http://localhost:7474";

  var LS = "hiveChat.";
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(LS + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch (e) {} }
  };

  var TARGETS = [
    { id: "claude", label: "✦ Claude" },
    { id: "all", label: "⬢ Alle · Hive" },
    { id: "scout", label: "🔍 Scout" },
    { id: "strategist", label: "♟ Strategist" },
    { id: "writer", label: "✍ Writer" },
    { id: "edge", label: "⚡ Edge" },
    { id: "nintendo", label: "🎮 Nintendo" },
    { id: "judge", label: "⚖ Judge" }
  ];
  var COLORS = { claude: "#f4c95d", scout: "#4fc3f7", strategist: "#b39ddb", writer: "#00e676", edge: "#ffab40", nintendo: "#e040fb", judge: "#ff6e6e", system: "#8f86b8", user: "#7fd3ff" };

  var state = {
    server: store.get("server", defaultServer),
    token: store.get("token", ""),
    target: store.get("target", "claude"),
    log: store.get("log", []),
    pos: store.get("pos", null),
    min: store.get("min", false),
    busy: false
  };

  // ── Styles ──────────────────────────────────────────────
  var css = "" +
    "#hive-chat{position:fixed;z-index:2147483000;width:420px;max-width:calc(100vw - 16px);height:540px;max-height:calc(100vh - 16px);display:flex;flex-direction:column;" +
    "background:linear-gradient(160deg,rgba(43,24,84,.93),rgba(22,12,48,.95));border:1px solid rgba(232,184,74,.55);border-radius:18px;" +
    "box-shadow:0 0 0 1px rgba(255,255,255,.04) inset,0 18px 50px rgba(0,0,0,.55),0 0 28px rgba(232,184,74,.18);color:#eee8ff;" +
    "font:14px/1.45 'Mulish','Nunito','Segoe UI',system-ui,sans-serif;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);resize:both;overflow:hidden}" +
    "#hive-chat.min{height:auto!important;resize:none}#hive-chat.min .hc-body{display:none}" +
    "#hive-chat *{box-sizing:border-box}" +
    ".hc-head{display:flex;align-items:center;gap:10px;padding:12px 14px;cursor:move;user-select:none;border-bottom:1px solid rgba(232,184,74,.28)}" +
    ".hc-title{flex:1;font:600 15px/1 'Cinzel','Trajan Pro',Georgia,serif;letter-spacing:.18em;color:#f3e3b5;white-space:nowrap}" +
    ".hc-title b{color:#5ee2d0;margin-right:6px}" +
    ".hc-dot{width:9px;height:9px;border-radius:50%;background:#777;box-shadow:0 0 8px currentColor;flex:none}" +
    ".hc-dot.on{background:#38f2a0;color:#38f2a0}.hc-dot.off{background:#ff5d6c;color:#ff5d6c}" +
    ".hc-sel{background:#120a2a;color:#f3e3b5;border:1px solid rgba(232,184,74,.45);border-radius:9px;padding:5px 8px;font:600 12px 'Share Tech Mono',monospace;cursor:pointer;max-width:150px}" +
    ".hc-btn{background:none;border:0;color:#cbbff0;font-size:16px;cursor:pointer;padding:2px 4px;border-radius:6px}.hc-btn:hover{color:#fff;background:rgba(255,255,255,.08)}" +
    ".hc-body{flex:1;display:flex;flex-direction:column;min-height:0}" +
    ".hc-log{flex:1;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:10px;scrollbar-width:thin;scrollbar-color:rgba(232,184,74,.4) transparent}" +
    ".hc-msg{max-width:92%;padding:9px 12px;border-radius:12px;background:rgba(10,6,26,.65);border:1px solid rgba(255,255,255,.07);white-space:pre-wrap;word-wrap:break-word}" +
    ".hc-msg.user{align-self:flex-end;background:rgba(60,110,190,.28);border-color:rgba(127,211,255,.35)}" +
    ".hc-msg.system{align-self:center;font-size:12px;color:#b9b0dc;background:none;border:1px dashed rgba(232,184,74,.3);text-align:center}" +
    ".hc-who{font:700 11px 'Share Tech Mono',monospace;letter-spacing:.08em;margin-bottom:3px;opacity:.95}" +
    ".hc-eng{font-weight:400;opacity:.55;margin-left:6px}" +
    ".hc-foot{padding:10px 12px 12px;border-top:1px solid rgba(232,184,74,.22);display:flex;gap:8px;align-items:flex-end}" +
    ".hc-in{flex:1;resize:none;min-height:40px;max-height:140px;background:rgba(8,4,22,.75);color:#fff;border:1px solid rgba(232,184,74,.35);border-radius:12px;padding:9px 11px;font:inherit;outline:none}" +
    ".hc-in:focus{border-color:#f4c95d;box-shadow:0 0 0 3px rgba(244,201,93,.15)}" +
    ".hc-send{height:40px;padding:0 14px;border-radius:12px;border:1px solid rgba(232,184,74,.6);background:linear-gradient(180deg,#3a2470,#24124f);color:#f3e3b5;font:700 12px 'Cinzel',Georgia,serif;letter-spacing:.12em;cursor:pointer}" +
    ".hc-send:disabled{opacity:.5;cursor:wait}" +
    ".hc-login{display:flex;gap:8px;padding:10px 12px;border-bottom:1px solid rgba(232,184,74,.2)}.hc-login input{flex:1;min-width:0;background:rgba(8,4,22,.75);color:#fff;border:1px solid rgba(232,184,74,.35);border-radius:10px;padding:7px 10px;font:inherit}" +
    ".hc-typing{font-size:12px;color:#b9b0dc;padding:0 14px 6px;min-height:18px}" +
    "#hive-chat-fab{position:fixed;right:20px;bottom:20px;z-index:2147483000;display:none;padding:10px 16px;border-radius:999px;border:1px solid rgba(232,184,74,.6);background:rgba(36,18,79,.92);color:#f3e3b5;font:700 13px 'Cinzel',Georgia,serif;letter-spacing:.14em;cursor:pointer;box-shadow:0 0 20px rgba(232,184,74,.25)}";
  var st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);

  // ── DOM ─────────────────────────────────────────────────
  var root = document.createElement("div");
  root.id = "hive-chat";
  root.innerHTML =
    '<div class="hc-head">' +
      '<span class="hc-dot" title="Serverstatus"></span>' +
      '<span class="hc-title"><b>◆</b>HIVE · CHAT</span>' +
      '<select class="hc-sel" title="Hvem snakker du med?"></select>' +
      '<button class="hc-btn hc-min" title="Minimer">–</button>' +
      '<button class="hc-btn hc-close" title="Skjul">×</button>' +
    '</div>' +
    '<div class="hc-body">' +
      '<div class="hc-login" style="display:none">' +
        '<input type="password" class="hc-pw" placeholder="ZynoX-passord" autocomplete="current-password">' +
        '<button class="hc-send hc-loginbtn">LOGG INN</button>' +
      '</div>' +
      '<div class="hc-log"></div>' +
      '<div class="hc-typing"></div>' +
      '<div class="hc-foot">' +
        '<textarea class="hc-in" rows="1" placeholder="Skriv til Claude… (/hjelp for kommandoer)"></textarea>' +
        '<button class="hc-send hc-go">SEND</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(root);

  var fab = document.createElement("button");
  fab.id = "hive-chat-fab";
  fab.textContent = "◆ HIVE CHAT";
  document.body.appendChild(fab);

  var $ = function (s) { return root.querySelector(s); };
  var sel = $(".hc-sel"), logEl = $(".hc-log"), input = $(".hc-in"), sendBtn = $(".hc-go"),
      dot = $(".hc-dot"), typing = $(".hc-typing"), loginRow = $(".hc-login"), pw = $(".hc-pw");

  TARGETS.forEach(function (t) {
    var o = document.createElement("option");
    o.value = t.id; o.textContent = t.label; sel.appendChild(o);
  });
  sel.value = state.target;

  // Position
  function placeDefault() { root.style.right = "24px"; root.style.bottom = "24px"; }
  if (state.pos) { root.style.left = state.pos.x + "px"; root.style.top = state.pos.y + "px"; } else placeDefault();
  if (state.min) root.classList.add("min");
  if (store.get("hidden", false)) { root.style.display = "none"; fab.style.display = "block"; }

  // ── Drag ────────────────────────────────────────────────
  (function () {
    var head = $(".hc-head"), sx, sy, ox, oy, drag = false;
    head.addEventListener("pointerdown", function (e) {
      if (e.target.closest("select,button")) return;
      var r = root.getBoundingClientRect();
      drag = true; sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
      root.style.right = "auto"; root.style.bottom = "auto";
      root.style.left = ox + "px"; root.style.top = oy + "px";
      head.setPointerCapture(e.pointerId);
    });
    head.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var x = Math.min(Math.max(0, ox + e.clientX - sx), window.innerWidth - 80);
      var y = Math.min(Math.max(0, oy + e.clientY - sy), window.innerHeight - 40);
      root.style.left = x + "px"; root.style.top = y + "px";
    });
    head.addEventListener("pointerup", function () {
      if (!drag) return; drag = false;
      store.set("pos", { x: parseInt(root.style.left, 10), y: parseInt(root.style.top, 10) });
    });
  })();

  $(".hc-min").onclick = function () { root.classList.toggle("min"); store.set("min", root.classList.contains("min")); };
  $(".hc-close").onclick = function () { root.style.display = "none"; fab.style.display = "block"; store.set("hidden", true); };
  fab.onclick = function () { root.style.display = "flex"; fab.style.display = "none"; store.set("hidden", false); input.focus(); };
  sel.onchange = function () {
    state.target = sel.value; store.set("target", state.target);
    input.placeholder = state.target === "all" ? "Skriv til hele Hiven…" :
      "Skriv til " + sel.options[sel.selectedIndex].text.replace(/^\S+\s/, "") + "… (/hjelp)";
  };
  sel.onchange();

  // ── Log rendering ───────────────────────────────────────
  function render(m) {
    var d = document.createElement("div");
    d.className = "hc-msg " + (m.kind || "agent");
    if (m.kind !== "user" && m.kind !== "system") {
      var who = document.createElement("div");
      who.className = "hc-who";
      who.style.color = COLORS[m.id] || "#f3e3b5";
      who.textContent = (m.emoji ? m.emoji + " " : "") + (m.name || m.id || "");
      if (m.engine && m.engine !== "claude") {
        var eng = document.createElement("span"); eng.className = "hc-eng"; eng.textContent = "· " + m.engine; who.appendChild(eng);
      }
      d.appendChild(who);
      d.style.borderColor = (COLORS[m.id] || "#f3e3b5") + "55";
    }
    var body = document.createElement("div");
    body.textContent = m.text;
    d.appendChild(body);
    logEl.appendChild(d);
    logEl.scrollTop = logEl.scrollHeight;
  }
  function add(m, save) {
    render(m);
    if (save !== false) { state.log.push(m); state.log = state.log.slice(-200); store.set("log", state.log); }
  }
  function sys(t) { add({ kind: "system", text: t }, false); }
  state.log.forEach(render);
  if (!state.log.length) sys("Velkommen til Hive Chat ✦ Velg Claude, Alle eller én agent oppe til høyre. /hjelp viser kommandoer.");

  // History sent to the server: your messages + replies, as one conversation.
  function historyFor() {
    return state.log.slice(-30).filter(function (m) { return m.kind === "user" || m.kind === "agent"; }).map(function (m) {
      return m.kind === "user" ? { role: "user", content: m.text } : { role: "assistant", content: (m.name ? m.name + ": " : "") + m.text };
    });
  }

  // ── Server ──────────────────────────────────────────────
  function api(path, body) {
    return fetch(state.server + path, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", "x-session-token": state.token || "" },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401) { state.token = ""; store.set("token", ""); showLogin(true); throw new Error("Logg inn først."); }
        if (!r.ok) throw new Error(j.error || ("HTTP " + r.status));
        return j;
      });
    });
  }
  function checkStatus() {
    return api("/api/status").then(function (s) {
      dot.className = "hc-dot on";
      dot.title = "ZynoX online · " + (s.engine || "") + (s.model ? " · " + s.model : "");
      return s;
    }).catch(function () {
      dot.className = "hc-dot off";
      dot.title = "ZynoX svarer ikke på " + state.server;
      return null;
    });
  }
  function showLogin(on) { loginRow.style.display = on ? "flex" : "none"; if (on) pw.focus(); }
  function login() {
    var p = pw.value; if (!p) return;
    api("/api/login", { password: p }).then(function (j) {
      state.token = j.token; store.set("token", j.token); pw.value = ""; showLogin(false); sys("Innlogget ✓"); input.focus();
    }).catch(function (e) { sys("Innlogging feilet: " + e.message); });
  }
  $(".hc-loginbtn").onclick = login;
  pw.addEventListener("keydown", function (e) { if (e.key === "Enter") login(); });

  checkStatus().then(function (s) {
    if (!s) sys("Får ikke kontakt med ZynoX på " + state.server + ". Start serveren (python zynox_server.py), eller sett adresse med /server.");
    else if (!state.token) showLogin(true);
  });

  // ── Commands ────────────────────────────────────────────
  var HELP =
    "Kommandoer:\n" +
    "/hive <mål>      kjør hele Hive-løypa (Scout → Judge)\n" +
    "@agent <tekst>   send til én agent, f.eks. @edge gjør den skarpere\n" +
    "@alle <tekst>    send til alle agentene\n" +
    "/status          sjekk server og motor\n" +
    "/server <url>    bytt server (nå: " + state.server + ")\n" +
    "/tøm             tøm chatloggen\n" +
    "/logg ut         glem innloggingen";

  function setBusy(on, who) {
    state.busy = on; sendBtn.disabled = on;
    typing.textContent = on ? (who + " tenker…") : "";
  }

  function send() {
    var text = input.value.trim();
    if (!text || state.busy) return;
    input.value = ""; autosize();

    var low = text.toLowerCase();
    if (low === "/hjelp" || low === "/help" || low === "/?") return sys(HELP);
    if (low === "/tøm" || low === "/clear") { state.log = []; store.set("log", []); logEl.innerHTML = ""; return sys("Chatloggen er tømt."); }
    if (low === "/logg ut" || low === "/logout") { state.token = ""; store.set("token", ""); showLogin(true); return sys("Logget ut."); }
    if (low.indexOf("/server") === 0) {
      var url = text.slice(7).trim().replace(/\/+$/, "");
      if (url) { state.server = url; store.set("server", url); }
      return checkStatus().then(function (s) { sys(s ? "Koblet til " + state.server + " ✓" : "Ingen svar fra " + state.server); });
    }
    if (low === "/status") {
      return checkStatus().then(function (s) {
        sys(s ? "ZynoX online · motor: " + s.engine + " · modell: " + (s.model || "?") + " · Telegram: " + (s.telegram ? "på" : "av") : "ZynoX svarer ikke på " + state.server);
      });
    }
    if (low.indexOf("/hive ") === 0) {
      var objective = text.slice(6).trim();
      add({ kind: "user", text: text });
      setBusy(true, "Hiven (6 agenter)");
      return api("/api/run_hive", { objective: objective, mode: "free" }).then(function (j) {
        (j.agents || []).forEach(function (a) {
          add({ kind: "agent", id: a.id, name: a.name, emoji: a.emoji, text: j.results[a.id] || "" });
        });
      }).catch(function (e) { sys("Feil: " + e.message); }).then(function () { setBusy(false); });
    }

    var target = state.target, msg = text;
    var m = text.match(/^@(\S+)\s+([\s\S]+)/);
    if (m) {
      var key = m[1].toLowerCase();
      if (key === "alle" || key === "all" || key === "hive") { target = "all"; msg = m[2]; }
      else if (TARGETS.some(function (t) { return t.id === key; })) { target = key; msg = m[2]; }
    }

    var history = historyFor();
    add({ kind: "user", text: text });
    var label = target === "all" ? "Hiven" : (TARGETS.filter(function (t) { return t.id === target; })[0] || {}).label;
    setBusy(true, label);
    api("/api/chat", { message: msg, target: target, history: history }).then(function (j) {
      (j.replies || []).forEach(function (r) {
        add({ kind: "agent", id: r.id, name: r.name, emoji: r.emoji, engine: r.engine, text: r.text });
      });
    }).catch(function (e) { sys("Feil: " + e.message); }).then(function () { setBusy(false); input.focus(); });
  }

  function autosize() { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 140) + "px"; }
  input.addEventListener("input", autosize);
  input.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
  });
  sendBtn.onclick = send;

  // Global hotkey: Ctrl+Shift+K opens/focuses the chat
  document.addEventListener("keydown", function (e) {
    if (e.ctrlKey && e.shiftKey && (e.key === "K" || e.key === "k")) {
      e.preventDefault(); fab.click(); root.classList.remove("min"); input.focus();
    }
  });

  window.HiveChat = { open: function () { fab.click(); }, send: function (t) { input.value = t; send(); } };
})();
