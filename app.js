/* Le grand quiz de l'Avent
   Deux modes dans la même page :
   - la télé (par défaut) : affiche le calendrier, les questions et les scores ;
   - la manette (?m=<id>) : un téléphone, qui envoie ses réponses à la télé.
   Les appareils se parlent en direct grâce à PeerJS (WebRTC).
   Chaque téléphone choisit ou crée un profil (un pseudo). Un jour se joue seule
   (les bonbons de Liz) ou à plusieurs (chaque profil marque ses points ;
   les réponses du profil Liz comptent aussi pour ses bonbons).
   Tout est enregistré dans le navigateur de l'appareil qui fait office de télé. */

const YEAR = 2026;
const MAIN = "Liz";                    // le profil dont les réponses comptent pour les bonbons
const DEFAULT_PROFILES = ["Liz", "Fx"];
// réponses de Liz des premiers jours (jour : [index du choix pour chaque question]), à compléter
const SEED_ANSWERS = {"1":[0,2,0,0,1],"2":[0,2,1,2,3,1,3,3,0,0],"3":[0,0,3,0,1],"4":[3,1,0,2,0]};
// (jours 1 à 4 joués sur l'iPhone : 3/5, 10/10, 2/5, 4/5)
const PEER_PREFIX = "quiznoel-fxp-";
const PEER_OPTS = {
  debug: 0,
  config: {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:global.stun.twilio.com:3478" },
      { urls: ["turn:eu-0.turn.peerjs.com:3478", "turn:us-0.turn.peerjs.com:3478"], username: "peerjs", credential: "peerjsp" },
      { urls: "turn:openrelay.metered.ca:80", username: "openrelayproject", credential: "openrelayproject" },
      { urls: "turn:openrelay.metered.ca:443", username: "openrelayproject", credential: "openrelayproject" },
      { urls: "turn:openrelay.metered.ca:443?transport=tcp", username: "openrelayproject", credential: "openrelayproject" }
    ]
  }
};
const params = new URLSearchParams(location.search);
const padTarget = params.get("m");
const preview = location.hash === "#apercu";

function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function isOpen(d) { return preview || new Date() >= new Date(YEAR, 11, d); }
function isToday(d) { const t = new Date(); return t.getFullYear() === YEAR && t.getMonth() === 11 && t.getDate() === d; }
function title(d) { return d === 24 ? "24 décembre · La grande finale de Noël" : d === 2 ? "2 décembre · Spécial anniversaire, ¡Colombia!" : `${d} décembre`; }
const LETTERS = "ABCD";
function lsGet(k, def) { try { const v = localStorage.getItem(k); return v === null ? def : JSON.parse(v); } catch (e) { return def; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
function plural(n, w) { return `${n} ${w}${n > 1 ? "s" : ""}`; }

if (padTarget) startPad(padTarget); else startTv();

/* ======================================================================
   TÉLÉ
   ====================================================================== */
function startTv() {
  // l'aperçu a sa propre mémoire, pour que les tests ne se mélangent pas avec la vraie partie
  const KEY = preview ? "quiz-avent-2026-apercu" : "quiz-avent-2026-v2";
  const MKEY = KEY + "-multi";
  const PKEY = KEY + "-profiles";
  let answers = lsGet(KEY, {});        // les réponses de Liz, jour par jour (ses bonbons)
  // réponses déjà données ailleurs (premiers jours joués sur l'iPhone), reprises si ce jour est encore vide ici
  if (!preview && !lsGet(KEY + "-seed1", false)) {
    for (const d in SEED_ANSWERS) answers[d] = SEED_ANSWERS[d].slice();
    lsSet(KEY, answers); lsSet(KEY + "-seed1", true);
  }
  let multi = lsGet(MKEY, null);       // partie à plusieurs : { d, i, scores:{nom:pts}, ans:{nom:k}, revealed, done, counted }
  let prof = lsGet(PKEY, null);        // { list:[noms], totals:{nom:{pts, games}} }
  if (!prof || !Array.isArray(prof.list)) prof = { list: DEFAULT_PROFILES.slice(), totals: {} };
  DEFAULT_PROFILES.forEach(n => { if (!prof.list.some(x => x.toLowerCase() === n.toLowerCase())) prof.list.push(n); });
  let view = { screen: "grid" };       // grid | locked | choose | q | end | lobby | mq | mend
  let peer = null, peerId = null;
  const conns = new Set();             // connexions ouvertes ; c.who = nom du profil une fois choisi

  function saveAnswers() { lsSet(KEY, answers); }
  // réponses des autres profils, jour par jour (Liz garde sa clé historique)
  const BKEY = KEY + "-by";
  let ansBy = lsGet(BKEY, {});
  function A(who) { return !who || who === MAIN ? answers : (ansBy[who] || (ansBy[who] = {})); }
  function saveA(who) { if (!who || who === MAIN) saveAnswers(); else lsSet(BKEY, ansBy); }
  function saveMulti() { lsSet(MKEY, multi); }
  function saveProf() { lsSet(PKEY, prof); }
  saveProf();
  function findProfile(n) { n = String(n || "").trim().toLowerCase(); return prof.list.find(x => x.toLowerCase() === n) || null; }

  document.getElementById("app").innerHTML = `
  <div class="wrap">
    <header>
      <p class="eyebrow">Décembre 2026</p>
      <h1>Le grand quiz de l'Avent</h1>
      <p class="intro">Près de quinze ans en France : l'heure du grand examen a sonné. Chaque jour apporte son lot de questions, à toi d'y répondre si tu veux ta récompense. De Redon à Marseille, voyageons partout en France (et ailleurs, dans certaines circonstances…), sous l'œil d'un jury impartial. Presque.</p>
      <div class="scorebar" id="scorebar"></div>
      <div class="head-actions"><button type="button" class="conn" id="conn"><span class="led"></span><span id="conn-t">Connecter un téléphone</span></button></div>
    </header>
    <div class="grid" id="grid" aria-label="Les 24 jours du quiz"></div>
  </div>
  <div class="stage" id="stage" role="dialog" aria-modal="true" aria-labelledby="stage-title"><div class="stage-in" id="stage-in"></div></div>
  <div class="qr-panel" id="qrp" role="dialog" aria-modal="true" aria-labelledby="qr-title">
    <div class="qr-card">
      <h2 id="qr-title">Les manettes</h2>
      <div id="qr"></div>
      <p class="url" id="qr-url">Connexion en cours…</p>
      <button type="button" class="btn" id="qr-close">C'est bon</button>
    </div>
  </div>`;

  const stage = document.getElementById("stage");
  const inner = document.getElementById("stage-in");
  const qrp = document.getElementById("qrp");

  function dayScore(d, who) { const a = A(who)[d] || []; return a.reduce((s, c, i) => s + (c === QUIZ[d][i][2] ? 1 : 0), 0); }
  function totals(who) {
    let pts = 0, played = 0, total = 0;
    for (const d in QUIZ) { played += (A(who)[d] || []).length; pts += dayScore(+d, who); total += QUIZ[d].length; }
    return { pts, played, total };
  }
  function dayLabel(d, who) {
    const n = QUIZ[d].length, a = A(who)[d] || [];
    if (!isOpen(d)) return d === 24 ? "finale" : "fermé";
    if (a.length >= n) return `${dayScore(d, who)} / ${n}`;
    if (a.length > 0) return `en cours ${a.length}/${n}`;
    return d === 24 ? "24 questions" : d === 2 ? "anniversaire" : "à jouer";
  }
  function players() { return [...new Set([...conns].filter(c => c.who).map(c => c.who))]; }

  /* ---------- rendu ---------- */
  function renderScore() {
    const rows = prof.list.map(n => [n, totals(n)]).filter(([n, t]) => n === MAIN || t.played > 0).sort((a, b) => b[1].pts - a[1].pts);
    document.getElementById("scorebar").innerHTML =
      `<span>Bonbons : ${rows.map(([n, t]) => `${esc(n)} <strong>${t.pts}</strong>`).join(" · ")}</span>` +
      (preview ? `<span class="flag">Mode aperçu : tout est ouvert</span>` : "");
  }
  function renderGrid() {
    const g = document.getElementById("grid");
    g.innerHTML = "";
    for (let d = 1; d <= 24; d++) {
      const n = QUIZ[d].length, a = answers[d] || [];
      const b = document.createElement("button");
      b.type = "button";
      b.className = "day" + (d === 24 || d === 2 ? " big" : "");
      if (!isOpen(d)) b.classList.add("locked");
      else if (a.length >= n) b.classList.add("done");
      if (isToday(d)) b.classList.add("today");
      const label = dayLabel(d);
      b.innerHTML = `<span class="n">${d}</span><span class="s">${label}</span>`;
      b.setAttribute("aria-label", `${d} décembre, ${label}`);
      b.addEventListener("click", () => openDay(d));
      g.appendChild(b);
    }
    renderScore();
  }
  function connLabel() {
    const n = conns.size;
    return n ? `${n} joueur${n > 1 ? "s" : ""} connecté${n > 1 ? "s" : ""}` : "Aucun joueur connecté";
  }
  function connHtml() {
    const ps = players();
    const on = conns.size > 0;
    return `<span class="mini-conn ${on ? "on" : ""}"><span class="led"></span>${connLabel()}</span>`;
  }
  function topHtml(d) {
    return `<div class="top"><p class="t" id="stage-title">${title(d)}</p><div class="top-r"><span id="mini">${connHtml()}</span><button type="button" class="btn-ghost" id="close">Fermer</button></div></div>`;
  }
  function bindClose() { document.getElementById("close").addEventListener("click", closeStage); }
  function openStage() { stage.classList.add("open"); document.body.style.overflow = "hidden"; }

  function closeStage() {
    stage.classList.remove("open");
    document.body.style.overflow = "";
    view = { screen: "grid" };
    renderGrid();
    broadcast();
  }

  function openDay(d) {
    openStage();
    if (!isOpen(d)) {
      view = { screen: "locked", d };
      inner.innerHTML = `${topHtml(d)}<h2 class="q">Pas si vite !</h2><p class="locked-msg">Celui-là se joue le ${d} décembre. Patience.</p>`;
      bindClose();
      broadcast();
      return;
    }
    showChoose(d);
  }

  /* ---------- choix du mode ---------- */
  function canResume(d) { return !!(multi && multi.d === d && !multi.done); }
  function multiDone(d) { return !!(multi && multi.d === d && multi.done); }
  function finished(n, d) { return (A(n)[d] || []).length >= QUIZ[d].length; }
  // un profil qui a déjà fini ce jour suit la partie sans jouer
  function enroll(n) {
    if (!multi || multi.scores[n] !== undefined || (multi.out && multi.out[n])) return;
    if (finished(n, multi.d)) { (multi.out || (multi.out = {}))[n] = true; return; }
    multi.scores[n] = 0;
  }
  function inGame() { return players().filter(n => multi && multi.scores[n] !== undefined); }
  function soloCandidate() { const ps = players(); return ps.length === 1 ? ps[0] : ps.length ? null : MAIN; }
  function showChoose(d) {
    view = { screen: "choose", d };
    const who = soloCandidate();
    const n = QUIZ[d].length, a = who ? (A(who)[d] || []) : [];
    const soloDone = a.length >= n;
    const resume = canResume(d);
    inner.innerHTML = `${topHtml(d)}
      <div class="choose">
        <button type="button" class="mode" id="m-solo"><span class="mode-t">${soloDone ? "Voir le score" : a.length ? "Reprendre" : "Solo"}</span><span class="mode-s">${who ? esc(who) + " · " : ""}${soloDone ? `${dayScore(d, who)} / ${n}` : plural(n, "question")}</span></button>
        <button type="button" class="mode" id="m-multi"><span class="mode-t">${resume ? "Reprendre la partie" : multiDone(d) ? "Classement" : "À plusieurs"}</span><span class="mode-s">${resume ? `question ${Math.min(multi.i + 1, n)} sur ${n}` : multiDone(d) ? "partie terminée" : "un téléphone par joueur"}</span></button>
      </div>`;
    bindClose();
    document.getElementById("m-solo").addEventListener("click", () => who ? startSolo(d, who) : showPickSolo(d));
    document.getElementById("m-multi").addEventListener("click", () => resume ? resumeMulti() : multiDone(d) ? showMend() : showLobby(d));
    broadcast();
  }

  /* ---------- partie seule (rattachée au profil qui joue) ---------- */
  function showPickSolo(d) {
    view = { screen: "pick", d };
    inner.innerHTML = `${topHtml(d)}
      <h2 class="q">Qui joue ?</h2>
      <div class="players">${players().map(n => `<button type="button" class="player pickp" data-n="${esc(n)}">${esc(n)}</button>`).join("")}</div>`;
    bindClose();
    inner.querySelectorAll(".pickp").forEach(b => b.addEventListener("click", () => startSolo(d, b.dataset.n)));
    broadcast();
  }

  function startSolo(d, who) {
    who = who || MAIN;
    const a = A(who)[d] || [];
    if (a.length >= QUIZ[d].length) showEnd(d, who); else showQ(d, a.length, who);
  }

  function dotsHtml(d, idx, who) {
    const a = A(who)[d] || [];
    return QUIZ[d].map((q, i) => {
      let c = "dot";
      if (i < a.length) c += a[i] === q[2] ? " ok" : " ko";
      else if (i === idx) c += " cur";
      return `<span class="${c}"></span>`;
    }).join("");
  }

  function showQ(d, i, who) {
    view = { screen: "q", d, i, who };
    const [q, o] = QUIZ[d][i];
    inner.innerHTML = `${topHtml(d)}
      <div class="dots" aria-hidden="true">${dotsHtml(d, i, who)}</div>
      <p class="count">${esc(who)} · Question ${i + 1} sur ${QUIZ[d].length}</p>
      <h2 class="q">${esc(q)}</h2>
      <div class="opts">${o.map((t, k) => `<button type="button" class="opt" data-k="${k}"><span class="k">${LETTERS[k]}</span><span>${esc(t)}</span></button>`).join("")}</div>
      <div class="feedback" id="fb" aria-live="polite"></div>
      <div class="actions"><button type="button" class="btn" id="next" hidden>Question suivante</button></div>`;
    bindClose();
    inner.querySelectorAll(".opt").forEach(b => b.addEventListener("click", () => choose(d, i, +b.dataset.k)));
    stage.scrollTop = 0;
    broadcast();
  }

  function choose(d, i, k) {
    const who = view.who;
    const store = A(who);
    const a = store[d] || (store[d] = []);
    if (a.length !== i) return;
    a.push(k);
    saveA(who);
    const [, o, good, x] = QUIZ[d][i];
    inner.querySelectorAll(".opt").forEach(b => {
      const kk = +b.dataset.k;
      b.disabled = true;
      if (kk === good) b.classList.add("right");
      else if (kk === k) b.classList.add("wrong");
      else b.classList.add("dim");
    });
    inner.querySelector(".dots").innerHTML = dotsHtml(d, i + 1, who);
    const fb = document.getElementById("fb");
    const ok = k === good;
    fb.innerHTML = `<p class="v ${ok ? "ok" : "ko"}">${ok ? "Bien joué, un bonbon !" : "Raté ! C'était : " + esc(o[good])}</p><p>${esc(x)}</p>`;
    fb.classList.add("show");
    const nx = document.getElementById("next");
    const last = i + 1 >= QUIZ[d].length;
    nx.textContent = last ? "Voir le score" : "Question suivante";
    nx.hidden = false;
    nx.onclick = () => goNext();
    broadcast();
  }

  function goNext() {
    if (view.screen === "mq") { multiNext(); return; }
    if (view.screen !== "q") return;
    const { d, i, who } = view;
    const a = A(who)[d] || [];
    if (a.length <= i) return;            // pas encore répondu
    if (i + 1 >= QUIZ[d].length) showEnd(d, who); else showQ(d, i + 1, who);
  }

  function endMsg(d, s, n) {
    const r = s / n;
    const bday = d === 2 ? " ¡Feliz cumpleaños!" : "";
    if (d === 2) return (r >= .6 ? "Normal, tu jouais à domicile." : "Même à domicile, la Colombie réserve des surprises.") + bday;
    return r === 1 ? "Sans faute. Plus française que moi."
      : r >= .6 ? "Belle performance. Les bonbons sont mérités."
      : r >= .4 ? "Pas mal du tout. On fera mieux demain."
      : "Journée difficile. Un bonbon de consolation quand même ?";
  }

  function showEnd(d, who) {
    who = who || MAIN;
    view = { screen: "end", d, who };
    const n = QUIZ[d].length, s = dayScore(d, who), a = A(who)[d];
    inner.innerHTML = `${topHtml(d)}
      <div class="end">
        <p class="count">Score du jour · ${esc(who)}</p>
        <p class="big">${s} / ${n}</p>
        <p>${endMsg(d, s, n)}</p>
        <ol class="recap">${QUIZ[d].map((q, i) => {
          const ok = a[i] === q[2];
          return `<li><span class="m ${ok ? "ok" : "ko"}">${ok ? "✓" : "✗"}</span><span>${esc(q[0])}<br><span class="a">${esc(q[1][q[2]])}</span></span></li>`;
        }).join("")}</ol>
        <button type="button" class="btn" id="back">Retour au calendrier</button>
      </div>`;
    bindClose();
    document.getElementById("back").addEventListener("click", closeStage);
    stage.scrollTop = 0;
    broadcast();
  }

  /* ---------- partie à plusieurs ---------- */
  function showLobby(d) {
    view = { screen: "lobby", d };
    if (!multi || multi.d !== d || multi.done) multi = { d, i: 0, scores: {}, out: {}, ans: {}, revealed: false, done: false, counted: false };
    players().forEach(enroll);
    saveMulti();
    renderLobby();
  }

  function renderLobby() {
    const d = view.d;
    const ps = players();
    inner.innerHTML = `${topHtml(d)}
      <div class="lobby">
        <div class="lobby-qr"><div id="qr-lobby"></div></div>
        <div class="lobby-side">
          <h2 class="q">Qui joue ?</h2>
          <ul class="players">${ps.length ? ps.map(n => { const out = multi.out && multi.out[n]; return `<li class="player ${out ? "out" : ""}">${esc(n)}${out ? " · déjà joué" : ""}</li>`; }).join("") : '<li class="none">En attente des joueurs…</li>'}</ul>
          <button type="button" class="btn" id="start" ${inGame().length ? "" : "disabled"}>C'est parti</button>
        </div>
      </div>`;
    bindClose();
    drawQr(document.getElementById("qr-lobby"), 200);
    document.getElementById("start").addEventListener("click", startMulti);
    broadcast();
  }

  function startMulti() {
    if (view.screen !== "lobby" || !inGame().length) return;
    players().forEach(enroll);
    saveMulti();
    showMq();
  }

  function resumeMulti() {
    players().forEach(enroll);
    if (multi.i >= QUIZ[multi.d].length) showMend(); else showMq();
  }

  function chipsHtml() {
    const good = QUIZ[multi.d][multi.i][2];
    const ids = [...new Set([...inGame(), ...Object.keys(multi.ans)])];
    return ids.map(n => {
      const k = multi.ans[n];
      let cls = "chip", mark = "…";
      if (k !== undefined && !multi.revealed) { cls += " in"; mark = "✓"; }
      if (multi.revealed) { if (k === good) { cls += " ok"; mark = LETTERS[k]; } else { cls += " ko"; mark = k === undefined || k < 0 ? "–" : LETTERS[k]; } }
      return `<span class="${cls}">${esc(n)}${n === MAIN ? " 🍬" : ""} <b>${mark}</b></span>`;
    }).join("");
  }

  function boardHtml(limit) {
    const rows = Object.entries(multi.scores).sort((a, b) => b[1] - a[1]);
    return `<ol class="board">${rows.slice(0, limit || rows.length).map(([n, pts], i) =>
      `<li class="${n === MAIN ? "main" : ""}"><span class="r">${i + 1}</span><span class="nm">${esc(n)}</span><span class="p">${pts}</span></li>`).join("")}</ol>`;
  }

  function showMq() {
    view = { screen: "mq", d: multi.d, i: multi.i };
    const d = multi.d, i = multi.i;
    const [q, o, good, x] = QUIZ[d][i];
    const rev = multi.revealed;
    inner.innerHTML = `${topHtml(d)}
      <p class="count">Question ${i + 1} sur ${QUIZ[d].length}</p>
      <h2 class="q">${esc(q)}</h2>
      <div class="opts">${o.map((t, k) => `<div class="opt ${rev ? (k === good ? "right" : "dim") : ""}"><span class="k">${LETTERS[k]}</span><span>${esc(t)}</span></div>`).join("")}</div>
      <div class="chips" id="chips">${chipsHtml()}</div>
      ${rev ? `<div class="feedback show"><p>${esc(x)}</p></div>${boardHtml(6)}` : ""}
      <div class="actions">${rev
        ? `<button type="button" class="btn" id="next">${i + 1 >= QUIZ[d].length ? "Classement final" : "Question suivante"}</button>`
        : `<button type="button" class="btn-ghost" id="reveal">Révéler la réponse</button>`}</div>`;
    bindClose();
    const nx = document.getElementById("next");
    if (nx) nx.addEventListener("click", multiNext);
    const rv = document.getElementById("reveal");
    if (rv) rv.addEventListener("click", reveal);
    stage.scrollTop = 0;
    broadcast();
  }

  function multiAnswer(who, i, k) {
    if (view.screen !== "mq" || multi.revealed || i !== multi.i) return;
    if (multi.ans[who] !== undefined || multi.scores[who] === undefined) return;
    multi.ans[who] = k;
    saveMulti();
    const ps = inGame();
    if (ps.length && ps.every(n => multi.ans[n] !== undefined)) { reveal(); return; }
    const ch = document.getElementById("chips");
    if (ch) ch.innerHTML = chipsHtml();
    broadcast();
  }

  function reveal() {
    if (view.screen !== "mq" || multi.revealed) return;
    const d = multi.d, i = multi.i;
    const good = QUIZ[d][i][2];
    multi.revealed = true;
    Object.entries(multi.ans).forEach(([n, k]) => { if (k === good) multi.scores[n] = (multi.scores[n] || 0) + 1; });
    // chaque réponse compte aussi pour les bonbons du profil (s'il n'a pas déjà joué ce jour)
    Object.keys(multi.scores).forEach(n => {
      const store = A(n);
      const a = store[d] || (store[d] = []);
      if (a.length === i) { const k = multi.ans[n]; a.push(k === undefined ? -1 : k); saveA(n); }
    });
    saveMulti();
    showMq();
  }

  function multiNext() {
    if (view.screen !== "mq" || !multi.revealed) return;
    multi.i += 1; multi.ans = {}; multi.revealed = false;
    saveMulti();
    if (multi.i >= QUIZ[multi.d].length) showMend(); else showMq();
  }

  function showMend() {
    multi.done = true;
    if (!multi.counted) {
      Object.entries(multi.scores).forEach(([n, pts]) => {
        const t = prof.totals[n] || (prof.totals[n] = { pts: 0, games: 0 });
        t.pts += pts; t.games += 1;
      });
      multi.counted = true;
      saveProf();
    }
    saveMulti();
    view = { screen: "mend", d: multi.d };
    const d = multi.d;
    const rows = Object.entries(multi.scores).sort((a, b) => b[1] - a[1]);
    const win = rows[0];
    inner.innerHTML = `${topHtml(d)}
      <div class="end">
        <p class="count">Classement final</p>
        ${win ? `<p class="big">${esc(win[0])}</p><p>${plural(win[1], "bonne réponse")} sur ${QUIZ[d].length}.${d === 24 ? " Joyeux Noël !" : d === 2 ? " ¡Feliz cumpleaños!" : ""}</p>` : ""}
        ${boardHtml()}
        <button type="button" class="btn" id="back">Retour au calendrier</button>
      </div>`;
    bindClose();
    document.getElementById("back").addEventListener("click", closeStage);
    stage.scrollTop = 0;
    broadcast();
  }

  /* ---------- clavier (secours) ---------- */
  document.addEventListener("keydown", e => {
    if (qrp.classList.contains("open")) { if (e.key === "Escape") qrp.classList.remove("open"); return; }
    if (!stage.classList.contains("open")) return;
    if (e.key === "Escape") closeStage();
    if (view.screen === "q" && /^[1-4]$/.test(e.key)) choose(view.d, view.i, +e.key - 1);
    if ((view.screen === "q" || view.screen === "mq") && e.key === "Enter" && document.activeElement.tagName !== "BUTTON") { e.preventDefault(); goNext(); }
  });

  /* ---------- état envoyé aux téléphones ---------- */
  // profils déjà pris par un autre téléphone connecté
  function takenBy(c) { return [...conns].filter(o => o !== c && o.who).map(o => o.who); }
  function stateFor(c) {
    const t = totals(c.who);
    const base = { type: "state", pts: t.pts, you: c.who || "" };
    if (!c.who) return { ...base, screen: "profile", profiles: prof.list, taken: takenBy(c) };
    const v = view.screen;
    if (v === "grid") {
      const days = [];
      for (let d = 1; d <= 24; d++) days.push({ d, open: isOpen(d), today: isToday(d), label: dayLabel(d, c.who), done: isOpen(d) && (A(c.who)[d] || []).length >= QUIZ[d].length });
      return { ...base, screen: "grid", days };
    }
    if (v === "locked") return { ...base, screen: "locked", d: view.d, title: title(view.d) };
    if (v === "choose" || v === "pick") { const a = A(c.who)[view.d] || []; return { ...base, screen: "choose", d: view.d, title: title(view.d), resume: canResume(view.d), mdone: multiDone(view.d), solo: a.length >= QUIZ[view.d].length ? "Voir mon score" : a.length ? "Reprendre" : "Solo" }; }
    if (v === "end") return { ...base, screen: "end", d: view.d, title: title(view.d), s: dayScore(view.d, view.who), n: QUIZ[view.d].length, player: view.who };
    if (v === "lobby") return { ...base, screen: "lobby", d: view.d, title: title(view.d), players: inGame(), out: !!(multi.out && multi.out[c.who]) };
    if (v === "mq") {
      const [qt, o, good] = QUIZ[multi.d][multi.i];
      const mine = multi.ans[c.who];
      return { ...base, screen: "mq", q: qt, out: multi.scores[c.who] === undefined, d: multi.d, i: multi.i, n: QUIZ[multi.d].length, title: title(multi.d), opts: o, answered: mine === undefined ? null : mine, revealed: multi.revealed, good: multi.revealed ? good : null, last: multi.i + 1 >= QUIZ[multi.d].length, myPts: multi.scores[c.who] || 0 };
    }
    if (v === "mend") {
      const rows = Object.entries(multi.scores).sort((a, b) => b[1] - a[1]);
      const rank = rows.findIndex(([n]) => n === c.who);
      return { ...base, screen: "mend", d: multi.d, title: title(multi.d), rank: rank < 0 ? null : rank + 1, myPts: rank < 0 ? 0 : rows[rank][1], n: QUIZ[multi.d].length };
    }
    const { d, i } = view;
    const [qt, o, good] = QUIZ[d][i];
    const a = A(view.who)[d] || [];
    const answered = a.length > i ? a[i] : null;
    return { ...base, screen: "q", q: qt, player: view.who, mine: c.who === view.who, d, i, n: QUIZ[d].length, title: title(d), opts: o, answered, good: answered === null ? null : good, last: i + 1 >= QUIZ[d].length };
  }
  function send(c, m) { try { if (c.open) c.send(m); } catch (e) {} }
  function broadcast() { conns.forEach(c => send(c, stateFor(c))); const mini = document.getElementById("mini"); if (mini) mini.innerHTML = connHtml(); }

  function playersChanged() {
    renderConn();
    if (view.screen === "lobby") { players().forEach(enroll); saveMulti(); renderLobby(); return; }
    if (view.screen === "mq") {
      if (!multi.revealed) {
        const ps = inGame();
        if (ps.length && ps.every(n => multi.ans[n] !== undefined)) { reveal(); return; }
      }
      const ch = document.getElementById("chips"); if (ch) ch.innerHTML = chipsHtml();
    }
    broadcast();
  }

  function onPadMsg(c, m) {
    if (!m || typeof m !== "object") return;
    c.seen = Date.now();
    if (m.type === "ping") return;
    if (m.type === "hello" && typeof m.cid === "string") {
      // un même téléphone qui se reconnecte : on ferme ses anciennes connexions
      c.cid = m.cid;
      [...conns].forEach(o => { if (o !== c && o.cid === c.cid) { conns.delete(o); try { o.close(); } catch (e) {} } });
    }
    if (m.type === "hello" || m.type === "profile") {
      let n = findProfile(m.name);
      if (!n && m.type === "profile" && typeof m.name === "string") {
        const v = m.name.trim().slice(0, 20);
        if (v) { prof.list.push(v); saveProf(); n = v; }
      }
      c.who = n && !takenBy(c).includes(n) ? n : null;
      playersChanged();
      return;
    }
    if (m.type === "switch") { c.who = null; playersChanged(); return; }
    if (!c.who) return;
    if (m.type === "answer") {
      if (view.screen === "q" && c.who === view.who && m.d === view.d && m.i === view.i && Number.isInteger(m.k) && m.k >= 0 && m.k < QUIZ[view.d][view.i][1].length) { choose(view.d, view.i, m.k); return; }
      if (view.screen === "mq" && m.d === multi.d && Number.isInteger(m.k) && m.k >= 0 && m.k < QUIZ[multi.d][multi.i][1].length) { multiAnswer(c.who, m.i, m.k); return; }
      return;
    }
    if (m.type === "next") { goNext(); return; }
    if (m.type === "open" && view.screen === "grid" && Number.isInteger(m.d) && m.d >= 1 && m.d <= 24) { openDay(m.d); return; }
    if (m.type === "mode" && (view.screen === "choose" || view.screen === "pick")) { if (m.mode === "solo") startSolo(view.d, c.who); else if (canResume(view.d)) resumeMulti(); else if (multiDone(view.d)) showMend(); else showLobby(view.d); return; }
    if (m.type === "start" && view.screen === "lobby") { startMulti(); return; }
    if (m.type === "back" && view.screen !== "grid") { closeStage(); return; }
  }

  function renderConn() {
    const ps = players();
    const b = document.getElementById("conn");
    b.classList.toggle("on", conns.size > 0);
    document.getElementById("conn-t").textContent = conns.size ? connLabel() : (peerId ? "Connecter un téléphone" : "Connexion en cours…");
    const mini = document.getElementById("mini");
    if (mini) mini.innerHTML = connHtml();
  }

  /* ---------- PeerJS ---------- */
  function padUrl() { return location.origin + location.pathname + "?m=" + encodeURIComponent(peerId); }
  function drawQr(box, size) {
    if (!box) return;
    box.innerHTML = "";
    if (!peerId) { box.textContent = "Connexion en cours…"; return; }
    try { new QRCode(box, { text: padUrl(), width: size, height: size, correctLevel: QRCode.CorrectLevel.M }); } catch (e) {}
  }
  function renderQr() {
    drawQr(document.getElementById("qr"), Math.max(140, Math.min(220, window.innerHeight - 200)));
    if (peerId) document.getElementById("qr-url").textContent = padUrl();
    if (view.screen === "lobby") drawQr(document.getElementById("qr-lobby"), 200);
  }
  function newId() { return PEER_PREFIX + Math.random().toString(36).slice(2, 8); }
  function getId() {
    let v = null;
    try { v = localStorage.getItem("quiz-avent-peer"); } catch (e) {}
    if (!v) { v = newId(); try { localStorage.setItem("quiz-avent-peer", v); } catch (e) {} }
    return v;
  }
  let retried = false;
  function startPeer(id) {
    if (typeof Peer === "undefined") { document.getElementById("conn-t").textContent = "Manette indisponible"; return; }
    peer = new Peer(id, PEER_OPTS);
    peer.on("open", pid => { peerId = pid; renderQr(); renderConn(); });
    peer.on("connection", c => {
      c.on("open", () => { c.seen = Date.now(); conns.add(c); renderConn(); send(c, stateFor(c)); });
      c.on("data", m => onPadMsg(c, m));
      const gone = () => { if (conns.delete(c)) playersChanged(); };
      c.on("close", gone);
      c.on("error", gone);
    });
    peer.on("disconnected", () => { try { peer.reconnect(); } catch (e) {} });
    peer.on("error", err => {
      if (err && err.type === "unavailable-id") {
        try { peer.destroy(); } catch (e) {}
        if (!retried) { retried = true; setTimeout(() => startPeer(id), 4000); }
        else { const v = newId(); try { localStorage.setItem("quiz-avent-peer", v); } catch (e) {} retried = false; startPeer(v); }
      }
    });
  }

  document.getElementById("conn").addEventListener("click", () => { qrp.classList.add("open"); renderQr(); document.getElementById("qr-close").focus(); });
  document.getElementById("qr-close").addEventListener("click", () => qrp.classList.remove("open"));
  window.addEventListener("hashchange", () => location.reload());
  setInterval(broadcast, 4000);   // renvoie l'état au cas où un message se serait perdu
  // un téléphone silencieux depuis 15 s est considéré comme parti
  setInterval(() => {
    const now = Date.now();
    let changed = false;
    [...conns].forEach(c => { if (now - (c.seen || 0) > 15000) { conns.delete(c); try { c.close(); } catch (e) {} changed = true; } });
    if (changed) playersChanged();
  }, 5000);

  /* ---------- garder l'écran allumé pendant la partie ---------- */
  let wake = null;
  async function keepAwake() {
    if (!("wakeLock" in navigator) || document.visibilityState !== "visible" || wake) return;
    try { wake = await navigator.wakeLock.request("screen"); wake.addEventListener("release", () => { wake = null; }); } catch (e) {}
  }
  document.addEventListener("pointerdown", keepAwake);
  document.addEventListener("visibilitychange", keepAwake);

  renderGrid();
  startPeer(getId());
}

/* ======================================================================
   MANETTE (téléphone)
   ====================================================================== */
function startPad(target) {
  document.body.classList.add("pad");
  const app = document.getElementById("app");
  let conn = null, peer = null, last = null, pending = null, retryT = null;
  let name = lsGet("quiz-pad-name", "");
  let cid = lsGet("quiz-pad-cid", null);
  if (!cid) { cid = "c" + Math.random().toString(36).slice(2, 10); lsSet("quiz-pad-cid", cid); }
  let lastData = 0;
  function retry(ms) { if (retryT) return; retryT = setTimeout(() => { retryT = null; connect(); }, ms); }

  function status(on, text) {
    return `<p class="status-pad ${on ? "on" : ""}"><span class="led"></span>${text}</p>`;
  }
  function frame(inner, t, who) {
    // dans un jour ouvert (titre présent), un bouton pour revenir au calendrier
    app.innerHTML = `<div class="pad-wrap">
      <div class="pad-head"><p class="t">${t || "Le grand quiz de l'Avent"}</p><div class="pad-head-r">${t ? `<button type="button" class="btn-ghost who" id="pclose">Fermer</button>` : ""}${who && !t ? `<button type="button" class="btn-ghost who" id="who">${esc(who)}</button>` : ""}</div></div>
      ${inner}
    </div>`;
    const w = document.getElementById("who");
    if (w) w.addEventListener("click", () => sendMsg({ type: "switch" }));
    const x = document.getElementById("pclose");
    if (x) x.addEventListener("click", () => sendMsg({ type: "back" }));
  }
  let diag = "";
  function renderWaiting(msg) { frame(`<h2>${msg}</h2>${status(false, "En attente de la télé")}${diag ? `<p class="sub diag">${esc(diag)}</p>` : ""}`); }
  function sendMsg(m) { try { if (conn && conn.open) conn.send(m); } catch (e) {} }
  function pick(n) { name = n; lsSet("quiz-pad-name", name); sendMsg({ type: "profile", name }); }

  function keysHtml(opts, answered, good, locked) {
    return `<div class="keys">${opts.map((t, k) => {
      let c = "key";
      if (good !== null && good !== undefined) c += k === good ? " right" : k === answered ? " wrong" : " dim";
      else if (answered === k) c += " picked";
      return `<button type="button" class="${c}" data-k="${k}" ${locked ? "disabled" : ""}><span class="k">${LETTERS[k]}</span><span>${esc(t)}</span></button>`;
    }).join("")}</div>`;
  }

  function render(s) {
    last = s;
    const who = s.you;
    if (s.screen === "profile") {
      frame(`<h2>Qui es-tu ?</h2>
        <div class="profiles">${s.profiles.map(p => `<button type="button" class="btn prof" data-n="${esc(p)}"${(s.taken || []).includes(p) ? " disabled" : ""}>${esc(p)}</button>`).join("")}</div>
        <form class="name-form" id="nf"><label class="sub" for="nm">Nouveau pseudo</label>
          <input id="nm" name="nm" autocomplete="nickname" maxlength="20" required>
          <button type="submit" class="btn-ghost">Créer</button></form>
        ${name && s.profiles.includes(name) && !(s.taken || []).includes(name) ? `<button type="button" class="btn-ghost" id="pback">Retour</button>` : ""}`);
      const pb = document.getElementById("pback");
      if (pb) pb.addEventListener("click", () => pick(name));
      app.querySelectorAll(".prof:not(:disabled)").forEach(b => b.addEventListener("click", () => pick(b.dataset.n)));
      document.getElementById("nf").addEventListener("submit", e => { e.preventDefault(); const v = document.getElementById("nm").value.trim(); if (v) pick(v); });
      return;
    }
    if (s.screen === "grid") {
      frame(`<h2>Choisis le jour</h2>${status(true, `Connecté à la télé · ${s.pts} 🍬`)}
        <div class="pad-days">${s.days.map(x => `<button type="button" class="day ${x.d === 24 || x.d === 2 ? "big" : ""} ${x.open ? "" : "locked"} ${x.done ? "done" : ""} ${x.today ? "today" : ""}" data-d="${x.d}" ${x.open ? "" : "disabled"}><span class="n">${x.d}</span><span class="s">${esc(x.label)}</span></button>`).join("")}</div>`, "", who);
      app.querySelectorAll(".pad-days .day").forEach(b => b.addEventListener("click", () => sendMsg({ type: "open", d: +b.dataset.d })));
      return;
    }
    if (s.screen === "locked") {
      frame(`<h2>Pas si vite !</h2><button type="button" class="btn" id="back">Retour au calendrier</button>`, esc(s.title), who);
      document.getElementById("back").addEventListener("click", () => sendMsg({ type: "back" }));
      return;
    }
    if (s.screen === "choose") {
      frame(`<div class="keys">
        <button type="button" class="btn" id="solo">${esc(s.solo || "Solo")}</button>
        <button type="button" class="btn" id="multi">${s.resume ? "Reprendre la partie" : s.mdone ? "Classement" : "À plusieurs"}</button></div>`, esc(s.title), who);
      document.getElementById("solo").addEventListener("click", () => sendMsg({ type: "mode", mode: "solo" }));
      document.getElementById("multi").addEventListener("click", () => sendMsg({ type: "mode", mode: "multi" }));
      return;
    }
    if (s.screen === "end") {
      frame(`<p class="sub">Score du jour · ${esc(s.player || "")}</p><p class="big">${s.s} / ${s.n}</p><button type="button" class="btn" id="back">Retour au calendrier</button>`, esc(s.title), who);
      document.getElementById("back").addEventListener("click", () => sendMsg({ type: "back" }));
      return;
    }
    if (s.screen === "lobby") {
      frame(`${s.out ? `<p class="sub">Déjà joué ce jour</p>` : ""}<h2>${plural(s.players.length, "joueur")}</h2>
        <ul class="pad-players">${s.players.map(p => `<li>${esc(p)}</li>`).join("")}</ul>
        <button type="button" class="btn" id="start">C'est parti</button>`, esc(s.title), who);
      document.getElementById("start").addEventListener("click", () => sendMsg({ type: "start" }));
      return;
    }
    if (s.screen === "mq") {
      const locked = s.out || s.answered !== null || s.revealed || (pending && pending.d === s.d && pending.i === s.i);
      let foot = "";
      if (s.revealed) {
        const ok = s.answered === s.good;
        foot = `<p class="verdict-pad ${ok ? "ok" : "ko"}">${ok ? "Bien joué !" : s.answered === null ? "Trop tard !" : "Raté !"} · ${plural(s.myPts, "point")}</p>
          <button type="button" class="btn" id="next">${s.last ? "Classement final" : "Question suivante"}</button>`;
      } else if (s.answered !== null) {
        foot = `<p class="sub">Réponse envoyée</p>`;
      }
      if (s.out) foot = `<p class="sub">Déjà joué ce jour</p>`;
      frame(`<p class="sub">Question ${s.i + 1} sur ${s.n}</p><h2 class="pad-q">${esc(s.q || "")}</h2>${keysHtml(s.opts, s.answered, s.good, locked)}${foot}`, esc(s.title), who);
      bindKeys(s, "mq");
      const nx = document.getElementById("next");
      if (nx) nx.addEventListener("click", () => sendMsg({ type: "next" }));
      return;
    }
    if (s.screen === "mend") {
      frame(`<p class="sub">Classement final</p><p class="big">${s.rank ? s.rank + (s.rank === 1 ? "er" : "e") : "–"}</p>
        <p class="sub center">${plural(s.myPts, "bonne réponse")} sur ${s.n}</p>
        <button type="button" class="btn" id="back">Retour au calendrier</button>`, esc(s.title), who);
      document.getElementById("back").addEventListener("click", () => sendMsg({ type: "back" }));
      return;
    }
    // question, partie seule
    const answered = s.answered;
    const locked = !s.mine || answered !== null || (pending && pending.d === s.d && pending.i === s.i);
    let verdict = "";
    if (answered !== null) {
      const ok = answered === s.good;
      verdict = `<p class="verdict-pad ${ok ? "ok" : "ko"}">${ok ? "Bien joué, un bonbon !" : "Raté ! Regarde la télé."}</p>
        <button type="button" class="btn" id="next">${s.last ? "Voir le score" : "Question suivante"}</button>`;
    }
    if (!s.mine) verdict = `<p class="sub">Au tour de ${esc(s.player)}</p>`;
    frame(`<p class="sub">${esc(s.player)} · Question ${s.i + 1} sur ${s.n}</p><h2 class="pad-q">${esc(s.q || "")}</h2>${keysHtml(s.opts, answered, s.good, locked)}${verdict}`, esc(s.title), who);
    bindKeys(s, "q");
    const nx = document.getElementById("next");
    if (nx) nx.addEventListener("click", () => sendMsg({ type: "next" }));
  }

  function bindKeys(s, screen) {
    app.querySelectorAll(".key").forEach(b => b.addEventListener("click", () => {
      pending = { d: s.d, i: s.i };
      app.querySelectorAll(".key").forEach(x => x.disabled = true);
      b.classList.add("picked");
      sendMsg({ type: "answer", d: s.d, i: s.i, k: +b.dataset.k });
      setTimeout(() => { if (last && last.screen === screen && last.answered === null && !last.revealed) { pending = null; render(last); } }, 3000);
    }));
  }

  function connect() {
    if (!peer || peer.destroyed) return;
    if (conn) { try { conn.close(); } catch (e) {} }
    diag = "étape 2 · liaison avec la télé";
    conn = peer.connect(target, { reliable: true, serialization: "json" });
    const c = conn;
    const guard = setTimeout(() => { if (conn === c && !c.open) { diag = "étape 2 · la liaison directe n'aboutit pas"; renderWaiting("Nouvelle tentative…"); retry(500); } }, 12000);
    conn.on("open", () => { clearTimeout(guard); diag = ""; lastData = Date.now(); sendMsg({ type: "hello", name, cid }); });
    conn.on("data", m => { lastData = Date.now(); if (m && m.type === "state") { if (pending && (!(m.screen === "q" || m.screen === "mq") || m.answered !== null || m.revealed || m.d !== pending.d || m.i !== pending.i)) pending = null; render(m); } });
    conn.on("close", () => { if (conn === c) { diag = "liaison fermée"; renderWaiting("Reconnexion…"); retry(2000); } });
    conn.on("error", () => { if (conn === c) retry(2000); });
  }

  renderWaiting("Connexion à la télé…");
  if (typeof Peer === "undefined") { renderWaiting("Impossible de charger la manette"); return; }
  // le service de mise en relation peut ne jamais répondre : on recrée le pair au bout de 10 s
  let peerGuard = null;
  function startPeer(note) {
    if (peer) { try { peer.destroy(); } catch (e) {} }
    diag = note || "étape 1 · service de mise en relation";
    renderWaiting("Connexion à la télé…");
    const p = peer = new Peer(PEER_OPTS);
    clearTimeout(peerGuard);
    peerGuard = setTimeout(() => { if (peer === p && !p.open) { startPeer("étape 1 · service injoignable, nouvel essai"); } }, 10000);
    p.on("open", () => { clearTimeout(peerGuard); if (!conn || !conn.open) connect(); });
    p.on("disconnected", () => { if (peer === p) { try { p.reconnect(); } catch (e) {} } });
    p.on("error", err => {
      if (peer !== p) return;
      const t = (err && err.type) || "inconnue";
      if (t === "peer-unavailable") { diag = ""; renderWaiting("La télé n'est pas joignable"); retry(4000); return; }
      // une coupure du service de mise en relation ne doit pas casser une liaison qui marche
      if (conn && conn.open) { if (p.disconnected && !p.destroyed) { try { p.reconnect(); } catch (e) {} } return; }
      diag = "erreur " + t;
      renderWaiting("Nouvelle tentative…");
      if (!p.open || t === "network" || t === "server-error" || t === "socket-error" || t === "socket-closed") setTimeout(() => { if (peer === p) startPeer("erreur " + t + ", nouvel essai"); }, 3000);
    });
  }
  startPeer();
  // battement de cœur : la télé sait qu'on est là, et on se reconnecte si elle ne répond plus
  setInterval(() => {
    if (conn && conn.open) {
      sendMsg({ type: "ping" });
      if (Date.now() - lastData > 12000) { diag = "la télé ne répond plus"; renderWaiting("Reconnexion…"); retry(200); }
    }
  }, 3000);
}
