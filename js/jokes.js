/* Dad Jokes mobile page (jokes.html).
   Uses the same list as the home-page footer button: window.DAD_JOKES from js/dad-jokes.js.
   Everything is stored on the visitor's phone (localStorage); no backend.
   Joke links are 1-based: jokes.html#42 opens DAD_JOKES[41] with the punchline hidden. */
(function () {
  "use strict";

  const JOKES = window.DAD_JOKES || [];
  const N = JOKES.length;
  if (N === 0) return;

  const $ = (id) => document.getElementById(id);
  const card = $("card"), setupEl = $("setup"), punchEl = $("punchline"), badge = $("badge");
  const mainBtn = $("main-btn"), favBtn = $("fav-btn"), shareBtn = $("share-btn"), speakBtn = $("speak-btn");
  const soundBtn = $("sound-btn"), jotdBtn = $("jotd-btn"), swipeHint = $("swipe-hint");
  const progFill = $("progress-fill"), progText = $("progress-text");
  const sheet = $("sheet"), backdrop = $("sheet-backdrop"), favList = $("fav-list"), favEmpty = $("fav-empty"), favCount = $("fav-count");
  const toastEl = $("toast");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- storage (wrapped: Safari private mode can throw) ----------
  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem("dj." + key); return v === null ? fallback : JSON.parse(v); }
      catch (e) { return fallback; }
    },
    set(key, value) { try { localStorage.setItem("dj." + key, JSON.stringify(value)); } catch (e) { /* ignore */ } }
  };
  const validIdx = (i) => Number.isInteger(i) && i >= 0 && i < N;

  let seen = new Set(store.get("seen", []).filter(validIdx));
  let favs = store.get("favs", []).filter(validIdx);
  let soundOn = store.get("sound", false) === true;

  // ---------- joke helpers ----------
  // "Why X? Because Y." -> setup "Why X?" + punchline "Because Y." ; jokes without a "? " stay whole.
  function split(i) {
    const s = JOKES[i];
    const m = s.match(/^(.*?\?)\s+(\S[\s\S]*)$/);
    return m ? { setup: m[1], punch: m[2] } : { setup: s, punch: "" };
  }

  function shuffled(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // Shuffle-bag that survives visits: jokes you haven't heard come first, no repeats until the end.
  function drawFromBag() {
    let bag = store.get("bag", []).filter((i) => validIdx(i) && !seen.has(i));
    if (bag.length === 0) {
      const unseen = [];
      for (let i = 0; i < N; i++) if (!seen.has(i)) unseen.push(i);
      bag = shuffled(unseen.length ? unseen : [...Array(N).keys()]);
    }
    let i = bag.pop();
    if (i === current && bag.length) i = bag.pop(); // don't repeat the one on screen
    store.set("bag", bag);
    return i;
  }

  function jokeOfTheDay() {
    const d = new Date();
    const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    let h = 2166136261; // FNV-1a, so everyone gets the same joke on the same date
    for (let k = 0; k < key.length; k++) { h ^= key.charCodeAt(k); h = Math.imul(h, 16777619); }
    return (h >>> 0) % N;
  }

  // ---------- state + render ----------
  let current = -1, revealed = false, isJotd = false;
  const hist = []; let pos = -1;

  function show(i, opts = {}) {
    current = i;
    isJotd = !!opts.jotd;
    const { setup, punch } = split(i);
    setupEl.textContent = setup;
    punchEl.textContent = punch;
    card.classList.toggle("single", !punch);
    revealed = !punch || !!opts.revealed;
    card.classList.toggle("revealed", revealed);
    badge.hidden = !isJotd;
    jotdBtn.classList.toggle("active", isJotd);
    if (revealed) markSeen(i);
    updateButtons();
    try { history.replaceState(null, "", "#" + (i + 1)); } catch (e) { /* file:// */ }
    if (!reduceMotion) {
      card.classList.remove("enter", "enter-back");
      void card.offsetWidth;
      card.classList.add(opts.back ? "enter-back" : "enter");
    }
  }

  function goTo(i, opts) {
    hist.splice(pos + 1);
    hist.push(i);
    pos = hist.length - 1;
    show(i, opts);
  }

  function next() {
    stopSpeaking();
    if (pos < hist.length - 1) { pos++; show(hist[pos]); }
    else goTo(drawFromBag());
  }

  function prev() {
    stopSpeaking();
    if (pos > 0) { pos--; show(hist[pos], { back: true, revealed: true }); }
    else toast("That's the first one");
  }

  function reveal() {
    if (revealed) return;
    revealed = true;
    card.classList.add("revealed");
    markSeen(current);
    updateButtons();
    if (soundOn) rimshot();
    if (navigator.vibrate) navigator.vibrate([18, 40, 18]);
  }

  function mainAction() { revealed ? next() : reveal(); }

  function updateButtons() {
    mainBtn.textContent = revealed ? "Next joke \u2192" : "Reveal punchline";
    mainBtn.classList.toggle("next", revealed);
    const fav = favs.includes(current);
    favBtn.setAttribute("aria-pressed", String(fav));
    favBtn.textContent = fav ? "\u2605" : "\u2606";
    favBtn.setAttribute("aria-label", fav ? "Remove from favorites" : "Save to favorites");
  }

  function markSeen(i) {
    if (seen.has(i)) return;
    seen.add(i);
    store.set("seen", [...seen]);
    renderProgress();
    if (seen.size === N) {
      toast(`You heard all ${N}! Starting the list over.`);
      confetti();
      seen = new Set();
      store.set("seen", []);
      store.set("bag", []);
      setTimeout(renderProgress, 1500);
    }
  }

  function renderProgress() {
    progFill.style.width = (seen.size / N * 100).toFixed(1) + "%";
    progText.textContent = `${seen.size} of ${N} heard`;
  }

  // ---------- favorites ----------
  function toggleFav() {
    const k = favs.indexOf(current);
    if (k >= 0) { favs.splice(k, 1); toast("Removed from favorites"); }
    else { favs.unshift(current); toast("Saved \u2605"); }
    store.set("favs", favs);
    updateButtons();
    renderFavCount();
  }

  function renderFavCount() {
    favCount.hidden = favs.length === 0;
    favCount.textContent = favs.length;
  }

  function renderFavList() {
    favList.innerHTML = "";
    favEmpty.hidden = favs.length > 0;
    favs.forEach((i) => {
      const li = document.createElement("li");
      const open = document.createElement("button");
      open.type = "button"; open.className = "fav-open"; open.textContent = JOKES[i];
      open.addEventListener("click", () => { closeSheet(); goTo(i, { revealed: true }); });
      const rm = document.createElement("button");
      rm.type = "button"; rm.className = "fav-remove"; rm.textContent = "\u2715";
      rm.setAttribute("aria-label", "Remove from favorites");
      rm.addEventListener("click", () => {
        favs = favs.filter((f) => f !== i);
        store.set("favs", favs);
        renderFavList(); renderFavCount(); updateButtons();
      });
      li.append(open, rm);
      favList.append(li);
    });
  }

  let lastFocus = null;
  function openSheet() {
    lastFocus = document.activeElement;
    renderFavList();
    backdrop.hidden = false; sheet.hidden = false;
    $("sheet-close").focus();
  }
  function closeSheet() {
    backdrop.hidden = true; sheet.hidden = true;
    if (lastFocus) lastFocus.focus();
  }

  // ---------- share ----------
  async function share() {
    const url = location.origin + location.pathname + "#" + (current + 1);
    const { setup, punch } = split(current);
    const text = punch ? `${setup} (tap the link for the punchline)` : setup;
    if (navigator.share) {
      try { await navigator.share({ title: "Dad joke", text, url }); return; }
      catch (e) { if (e && e.name === "AbortError") return; }
    }
    const ok = await copyText(`${text}\n${url}`);
    toast(ok ? "Link copied" : "Couldn't copy the link");
  }

  async function copyText(s) {
    try { await navigator.clipboard.writeText(s); return true; }
    catch (e) {
      const ta = document.createElement("textarea");
      ta.value = s; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand("copy"); } catch (e2) { ok = false; }
      ta.remove(); return ok;
    }
  }

  // ---------- read aloud: setup, a dramatic pause, then the punchline ----------
  let speakTimer = null;
  function stopSpeaking() {
    clearTimeout(speakTimer);
    if ("speechSynthesis" in window) speechSynthesis.cancel();
  }
  function speak() {
    if (!("speechSynthesis" in window)) { toast("Read-aloud isn't supported on this browser"); return; }
    stopSpeaking();
    const { setup, punch } = split(current);
    const say = (t, onend) => {
      const u = new SpeechSynthesisUtterance(t);
      u.rate = 0.95;
      if (onend) u.onend = onend;
      speechSynthesis.speak(u);
    };
    if (!punch) { say(setup); return; }
    const jokeAtStart = current;
    say(setup, () => {
      speakTimer = setTimeout(() => {
        if (current !== jokeAtStart) return;
        reveal();
        say(punch);
      }, 1300);
    });
  }

  // ---------- rimshot, synthesized (no audio file) ----------
  let ctx = null;
  function audio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }
  function drum(ac, t, freq) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.5, t + 0.12);
    g.gain.setValueAtTime(0.6, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    o.connect(g).connect(ac.destination);
    o.start(t); o.stop(t + 0.16);
  }
  function cymbal(ac, t) {
    const len = Math.floor(ac.sampleRate * 1.2);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource(); src.buffer = buf;
    const hp = ac.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 6000;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.35, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
    src.connect(hp).connect(g).connect(ac.destination);
    src.start(t); src.stop(t + 1.2);
  }
  function rimshot() {
    const ac = audio(); if (!ac) return;
    const t = ac.currentTime + 0.02;
    drum(ac, t, 220);           // ba
    drum(ac, t + 0.14, 160);    // dum
    cymbal(ac, t + 0.3);        // tss
  }
  function renderSound() {
    soundBtn.textContent = soundOn ? "\uD83D\uDD0A" : "\uD83D\uDD07";
    soundBtn.setAttribute("aria-pressed", String(soundOn));
    soundBtn.setAttribute("aria-label", soundOn ? "Sound on" : "Sound off");
  }

  // ---------- toast + confetti ----------
  let toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    toastEl.style.animation = "none"; void toastEl.offsetWidth; toastEl.style.animation = "";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 1800);
  }
  function confetti() {
    if (reduceMotion) return;
    const colors = ["#0176d3", "#04844b", "#ffb400", "#e2574c", "#1b96ff"];
    for (let k = 0; k < 60; k++) {
      const p = document.createElement("div");
      p.className = "confetti";
      p.style.left = Math.random() * 100 + "vw";
      p.style.background = colors[k % colors.length];
      p.style.animationDelay = Math.random() * 0.6 + "s";
      p.style.animationDuration = 1.6 + Math.random() * 1.2 + "s";
      document.body.appendChild(p);
      setTimeout(() => p.remove(), 3600);
    }
  }

  // ---------- swipe + tap on the card ----------
  let sx = 0, sy = 0, dx = 0, dragging = false, moved = false;
  card.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    sx = e.clientX; sy = e.clientY; dx = 0; dragging = true; moved = false;
    card.style.transition = "none";
  });
  card.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    dx = e.clientX - sx;
    const dy = e.clientY - sy;
    if (!moved && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
      moved = true;
      try { card.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    }
    if (moved) card.style.transform = `translateX(${dx}px) rotate(${dx / 25}deg)`;
  });
  function endDrag() {
    if (!dragging) return;
    dragging = false;
    card.style.transition = "transform 0.2s ease";
    card.style.transform = "";
    setTimeout(() => { card.style.transition = ""; }, 220);
    if (!moved) return;
    if (dx < -70) { next(); hideSwipeHint(); }
    else if (dx > 70) { prev(); hideSwipeHint(); }
  }
  card.addEventListener("pointerup", endDrag);
  card.addEventListener("pointercancel", () => { moved = false; endDrag(); });
  card.addEventListener("click", () => { if (!moved) mainAction(); });

  function hideSwipeHint() {
    swipeHint.classList.add("gone");
    store.set("swiped", true);
  }
  if (store.get("swiped", false)) swipeHint.classList.add("gone");

  // ---------- buttons + keys ----------
  mainBtn.addEventListener("click", mainAction);
  favBtn.addEventListener("click", toggleFav);
  shareBtn.addEventListener("click", share);
  speakBtn.addEventListener("click", speak);
  $("favs-open").addEventListener("click", openSheet);
  $("sheet-close").addEventListener("click", closeSheet);
  backdrop.addEventListener("click", closeSheet);
  jotdBtn.addEventListener("click", () => {
    stopSpeaking();
    if (isJotd) { next(); return; }
    goTo(jokeOfTheDay(), { jotd: true });
  });
  soundBtn.addEventListener("click", () => {
    soundOn = !soundOn;
    store.set("sound", soundOn);
    renderSound();
    if (soundOn) rimshot(); // preview, and unlocks audio on iOS (needs a tap)
  });

  document.addEventListener("keydown", (e) => {
    if (!sheet.hidden) { if (e.key === "Escape") closeSheet(); return; }
    if (e.target.closest("button, a") && (e.key === " " || e.key === "Enter")) return; // let buttons click
    if (e.key === "ArrowRight" || e.key === " " || e.key === "Enter") { e.preventDefault(); mainAction(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
    else if (e.key === "f") toggleFav();
  });

  window.addEventListener("hashchange", () => {
    const n = parseInt(location.hash.slice(1), 10) - 1;
    if (validIdx(n) && n !== current) goTo(n);
  });

  // ---------- start ----------
  renderSound();
  renderFavCount();
  renderProgress();
  const fromLink = parseInt(location.hash.slice(1), 10) - 1;
  goTo(validIdx(fromLink) ? fromLink : drawFromBag());
})();
