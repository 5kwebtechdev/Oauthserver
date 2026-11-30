// Splash runtime: an auto-playing carousel. Each slide is a short film made with GSAP (the timeline engine the
// marketing reels use), in the pop-UPI grammar: the phone tilts up from the floor into a coloured light, the app plays
// inside it (screens push, scroll, notifications drop), rewards splash out of its top with light streaks, then it tilts
// away and the next film starts on its own. Navigation: Back (previous screen) everywhere but the first screen; a forward
// arrow only on screens before the furthest one already reached (nobody skips a screen they haven't seen).
// The last screen shows Back + Continue (finishes).
// Framework-free (initSplash(host, opts) → dispose) so the static review copy runs this same file.
import { gsap } from 'gsap';
import { smScope } from '../../shared/sm-scope';

export interface SplashOptions {
  /** data-key of the slide to show first (entry point: 'eduhub' | 'shop' | …); the rest keep their order */
  first?: string | null;
  /** Continue on the last slide (starts the app's onboarding) */
  onDone(): void;
}

type TL = gsap.core.Timeline;
type Q = (sel: string) => HTMLElement[];
type Film = (q: Q) => TL;

/** the website's brush stroke (home hero "Four Foundations") */
const BRUSH = '<svg class="sp-brush" viewBox="0 0 183.48 14.57" preserveAspectRatio="none" aria-hidden="true"><path d="M3.49108 6.59175C2.43695 6.71204 1.47987 7.24663 0.831487 8.08652C0.183042 8.92591 -0.103586 10.0018 0.0335524 11.069C0.170691 12.1361 0.720043 13.1046 1.55965 13.7528C2.39933 14.4014 3.46048 14.6767 4.51077 14.5265C7.36719 14.1174 10.3423 13.7129 13.298 13.3264C66.1881 7.03119 120.038 1.43044 172.976 7.21771C175.935 7.62732 178.856 8.10897 181.683 8.67967C182.067 8.75743 182.47 8.67802 182.8 8.46204C183.131 8.24588 183.363 7.91085 183.446 7.52751C183.53 7.14418 183.457 6.74304 183.246 6.40921C183.034 6.07557 182.701 5.83656 182.319 5.74792C179.437 5.07999 176.469 4.5054 173.466 4.00492C119.881 -3.35964 65.8839 0.789739 12.4006 5.62854C9.40873 5.93533 6.39376 6.2607 3.49108 6.59175Z" /></svg>';
const PHONE_H = 616, PHONE_W = 298, SCREEN_W = 280;

/** headline: every word becomes a span that can rise on its own; a highlighted phrase rises as one */
function splitWords(title: Element): void {
  Array.from(title.childNodes).forEach((n) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const frag = document.createDocumentFragment();
      (n.textContent ?? '').split(/(\s+)/).forEach((part) => {
        if (!part) return;
        if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
        const s = document.createElement('span');
        s.className = 'sp-w';
        s.textContent = part;
        frag.appendChild(s);
      });
      n.replaceWith(frag);
    } else if (n instanceof HTMLElement) n.classList.add('sp-w');
  });
}

/** centre of `el` inside the phone screen, in the screen's own (unscaled) pixels */
function at(el: Element, screen: Element): { x: number; y: number } {
  const a = el.getBoundingClientRect(), b = screen.getBoundingClientRect(), k = b.width / SCREEN_W || 1;
  return { x: (a.left - b.left + a.width / 2) / k, y: (a.top - b.top + a.height / 2) / k };
}

/** the hint finger glides in and taps */
function tap(tl: TL, finger: Element, target: Element, screen: Element, t: number): void {
  const p = at(target, screen);
  tl.fromTo(finger, { autoAlpha: 0, x: p.x + 26, y: p.y + 36, scale: 1 }, { autoAlpha: 1, x: p.x, y: p.y, duration: 0.4, ease: 'power3.out' }, t)
    .to(finger, { scale: 0.72, duration: 0.11, yoyo: true, repeat: 1, ease: 'power1.inOut' }, t + 0.4)
    .to(finger, { autoAlpha: 0, duration: 0.2 }, t + 0.68);
}

/** "+N": a small chip from the action into the wallet (rewards stay secondary) */
function chip(tl: TL, screen: HTMLElement, from: Element, n: number, t: number, to: Element): void {
  const pop = document.createElement('span');
  pop.className = 'ap-pop';
  pop.innerHTML = `<img src="assets/mobile-splash/splash/coin.png" alt="" />+${n}`;
  screen.appendChild(pop);
  const a = at(from, screen), b = at(to, screen);
  tl.fromTo(pop, { autoAlpha: 0, x: a.x - 24, y: a.y - 12, scale: 0.5 }, { autoAlpha: 1, y: a.y - 44, scale: 1, duration: 0.4, ease: 'back.out(3)' }, t)
    .to(pop, { x: b.x - 24, y: b.y - 12, scale: 0.4, autoAlpha: 0, duration: 0.55, ease: 'power2.in' }, t + 0.7);
}

// ---------------- the pop-UPI moves ----------------
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** the phone rises from lying flat into the light */
function tiltIn(tl: TL, q: Q, t = 0): void {
  tl.fromTo(q('.sp-tilt'), { rotationX: 62, y: 80, scale: 0.8, autoAlpha: 0 }, { rotationX: 0, y: 0, scale: 1, autoAlpha: 1, duration: 1.15, ease: 'expo.out' }, t)
    .fromTo(q('.sp-light'), { scale: 0.4, opacity: 0 }, { scale: 1, opacity: 0.65, duration: 1.3, ease: 'power2.out' }, t);
}
/** …and lies back down to hand over to the next film */
function tiltOut(tl: TL, q: Q, t: number): void {
  tl.to(q('.sp-tilt'), { rotationX: 55, y: 60, scale: 0.84, autoAlpha: 0, duration: 0.6, ease: 'power2.in' }, t)
    .to(q('.sp-light'), { scale: 1.25, opacity: 0.2, duration: 0.6, ease: 'power2.in' }, t);
}
/** the key moment: the phone lifts a little */
const lift = (tl: TL, q: Q, t: number) => tl.to(q('.sp-tilt'), { scale: 1.045, y: -6, duration: 0.35, ease: 'power2.out', yoyo: true, repeat: 1 }, t);

/** a reward: coins splash out of the phone's top while light streaks rush up behind it */
function splash(tl: TL, q: Q, t: number, count = 9): void {
  const stage = q('.sp-stage')[0], phone = q('.sp-phone')[0], streaks = q('.sp-streaks')[0];
  const sb = stage.getBoundingClientRect(), pb = phone.getBoundingClientRect();
  const top = pb.top - sb.top + 10;
  for (let i = 0; i < count; i++) {
    const c = document.createElement('img');
    c.className = 'sp-coin';
    c.src = 'assets/mobile-splash/splash/coin.png';
    c.alt = '';
    stage.appendChild(c);
    // stay inside the stage (it ends a gap below the progress bars), however little room is above the phone
    const x = rnd(-140, 140), y = Math.max(top - rnd(50, 170), rnd(-8, 40)), d = rnd(0, 0.12);
    tl.fromTo(c, { x: rnd(-20, 20), y: top + 16, scale: 0.3, rotation: 0, opacity: 0 },
      { x, y, scale: rnd(0.7, 1.1), rotation: rnd(-160, 160), opacity: 1, duration: 0.55, ease: 'power3.out' }, t + d)
      .to(c, { y: y + rnd(40, 90), opacity: 0, rotation: '+=' + rnd(-90, 90), duration: 0.6, ease: 'power1.in' }, t + d + 0.55);
  }
  for (let i = 0; i < 12; i++) {
    const s = document.createElement('i');
    s.style.left = rnd(4, 96) + '%';
    s.style.height = rnd(40, 150) + 'px';
    streaks.appendChild(s);
    const d = rnd(0, 0.2), dur = rnd(0.45, 0.8);
    // rise, then fade out once the rise is done (a fade that overlaps the rise gets overwritten and leaves lines on screen)
    tl.fromTo(s, { y: 60 }, { y: -rnd(180, 320), duration: dur, ease: 'power2.out' }, t + d)
      .fromTo(s, { opacity: 0 }, { opacity: 0.9, duration: 0.15 }, t + d)
      .to(s, { opacity: 0, duration: 0.25 }, t + d + dur - 0.2);
  }
}

/** every film: the headline rises word by word, the line follows */
function opening(q: Q, phone: boolean): TL {
  const tl = gsap.timeline({ paused: true });
  // phone films add tiltIn() last: taps and coins are measured on the upright phone first
  if (!phone) tl.fromTo(q('.sp-stage'), { autoAlpha: 0, y: 26, scale: 0.96 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.8, ease: 'power3.out' }, 0);
  return tl.fromTo(q('.sp-title .sp-w'), { autoAlpha: 0, y: 18 }, { autoAlpha: 1, y: 0, duration: 0.5, ease: 'back.out(2)', stagger: 0.07 }, 0.15)
    .fromTo(q('.sp-sub'), { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.45, ease: 'power2.out' }, 0.55);
}
const brush = (tl: TL, hl: Element | undefined, t: number) =>
  hl && tl.fromTo(hl.querySelector('.sp-brush'), { clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)', duration: 0.7, ease: 'power2.inOut' }, t);
/** slide 2: the foundation colour sweeps into the purple phrase when its moment plays, and stays */
const sweep = (tl: TL, hl: Element, t: number, on: boolean) =>
  tl.to(hl, { backgroundPosition: on ? '50% 0' : '0% 0', duration: 0.7, ease: 'power2.inOut' }, t);
const count = (tl: TL, el: Element, from: number, to: number, t: number) => {
  const o = { v: from };
  tl.to(o, { v: to, duration: 0.5, ease: 'power1.out', onUpdate: () => { el.textContent = String(Math.round(o.v)); } }, t);
};

// =====================================================================
//  The films
// =====================================================================
const FILMS: Record<string, Film> = {
  // 1 · the website hero plays on its own (home-hero.runtime.ts); here only the headline and its brush
  intro: (q) => { const tl = opening(q, false); brush(tl, q('.sp-hl')[0], 0.9); return tl; },

  // 2 · tick the habit (Show up), tick the task (Follow through), then the time table and an event drop in as notifications (Own your time)
  day: (q) => {
    const tl = opening(q, true), s = q('.sp-screen')[0], hl = q('.sp-hl'), cards = q('[data-card]'), notes = q('.ap-note');
    const finger = q('.ap-finger')[0], wallet = q('.ap-wallet')[0], n = q('[data-coins]')[0], bar = q('[data-bar]')[0];
    tl.call(() => { n.textContent = '120'; }, [], 0).set(bar, { width: '0%' }, 0).set(q('.ap-ok'), { autoAlpha: 0 }, 0).set(cards, { opacity: 1 }, 0).set(notes, { autoAlpha: 0 }, 0)
      .set(hl, { backgroundPosition: '100% 0' }, 0);
    cards.forEach((c, i) => {
      const t0 = 1.2 + i * 2.6, done = c.querySelector('.ap-done')!;
      sweep(tl, hl[i], t0 - 0.2, true);
      tap(tl, finger, done, s, t0 + 0.2);
      tl.fromTo(c.querySelector('.ap-ok'), { autoAlpha: 0, scale: 0.6 }, { autoAlpha: 1, scale: 1, duration: 0.3, ease: 'back.out(3)' }, t0 + 0.68)
        .to(c, { opacity: 0.62, duration: 0.4 }, t0 + 1.0)
        .to(bar, { width: `${(i + 1) * 33}%`, duration: 0.5, ease: 'power2.out' }, t0 + 0.75);
      chip(tl, s, done, 5, t0 + 0.72, wallet);
      splash(tl, q, t0 + 0.72, 7);
      count(tl, n, 120 + i * 5, 125 + i * 5, t0 + 1.4);
    });
    // Own your time: the time table, then an event, drop in from the top as app notifications
    sweep(tl, hl[2], 6.2, true);
    notes.forEach((note, i) => tl.fromTo(note, { autoAlpha: 0, y: -110, scale: 0.96 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.6, ease: 'back.out(1.5)' }, 6.4 + i * 1.1));
    lift(tl, q, 7.5);
    tl.to(notes, { autoAlpha: 0, y: -110, duration: 0.4, ease: 'power2.in', stagger: 0.08 }, 9.4);
    tiltOut(tl, q, 9.95);
    tiltIn(tl, q);
    return tl;
  },

  // 3 · the app's own Learning screens: one quiz answered, an article read (scrolled), one MasterClass lesson done, reels started.
  //     The captured frames already show each tap (the source pages' own touch circle), so no finger is drawn on top.
  learn: (q) => {
    const tl = opening(q, true), f = q('[data-frame]');
    brush(tl, q('.sp-hl')[0], 0.9);
    tl.set(f, { autoAlpha: 0, x: 0, y: 0, scale: 1, clipPath: 'none' }, 0).set(f[0], { autoAlpha: 1 }, 0);
    let cur = 0;
    /** move to frame i: 'push' (open, from the right), 'scroll' (the page moves up by dy under a still app bar),
     *  'swipe' (next reel, from below), 'fade' (switch tab / state), 'zoom' (open a reel) */
    const go = (i: number, t: number, how: 'push' | 'scroll' | 'swipe' | 'fade' | 'zoom', dy = 0, T = 76, B = 0) => {
      const a = f[cur], b = f[i];
      cur = i;
      const D = 0.55, E = 'power3.inOut';
      if (how === 'push') tl.fromTo(b, { autoAlpha: 1, x: '100%' }, { x: '0%', duration: D, ease: E }, t).to(a, { x: '-30%', duration: D, ease: E }, t).set(a, { autoAlpha: 0, x: 0 }, t + D);
      if (how === 'fade') tl.fromTo(b, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.3, ease: 'power1.inOut' }, t).set(a, { autoAlpha: 0 }, t + 0.3);
      if (how === 'zoom') tl.fromTo(b, { autoAlpha: 0, scale: 0.55, y: -60 }, { autoAlpha: 1, scale: 1, y: 0, duration: 0.6, ease: 'expo.out' }, t).set(a, { autoAlpha: 0 }, t + 0.6);
      if (how === 'scroll') {
        // the frames are the same page at two scroll offsets: moving both by dy lines their content up exactly.
        // Copies of the fixed bands (top app bar: T px; bottom bar, e.g. the lesson's Mark Done: B px) stay still above them.
        const S = 1.1, SE = 'power2.inOut', band = `inset(${T}px 0 ${B}px 0)`;
        const bars = [`inset(0 0 calc(100% - ${T}px) 0)`, B ? `inset(calc(100% - ${B}px) 0 0 0)` : ''].filter(Boolean).map((clip) => {
          const bar = b.cloneNode() as HTMLElement;
          bar.removeAttribute('data-frame');
          bar.removeAttribute('style'); // drop the previous run's inline tween state
          bar.classList.add('ap-frame-bar');
          bar.style.clipPath = clip;
          b.parentElement!.appendChild(bar);
          return bar;
        });
        tl.set(bars, { autoAlpha: 0 }, 0).set(bars, { autoAlpha: 1 }, t)
          .fromTo(b, { autoAlpha: 1, y: dy, clipPath: band }, { y: 0, duration: S, ease: SE }, t)
          .set(a, { clipPath: band }, t).to(a, { y: -dy, duration: S, ease: SE }, t)
          .set(b, { clipPath: 'none' }, t + S).set(a, { autoAlpha: 0, y: 0, clipPath: 'none' }, t + S).set(bars, { autoAlpha: 0 }, t + S);
      }
      if (how === 'swipe') {
        tl.fromTo(b, { autoAlpha: 1, y: '100%' }, { y: '0%', duration: 0.9, ease: 'power2.inOut' }, t).to(a, { y: '-100%', duration: 0.9, ease: 'power2.inOut' }, t).set(a, { autoAlpha: 0, y: 0 }, t + 0.9);
      }
    };
    // ~1.2–1.8 s on every screen so each step can be read; MasterClass and reels get the longest holds
    go(1, 1.6, 'push');          // quiz: open a quiz
    go(2, 3.2, 'fade');          //       answered: Correct! +5
    splash(tl, q, 3.35, 7);
    go(3, 4.6, 'fade');          // articles tab
    go(4, 5.8, 'push');          //       open an article
    go(5, 7.2, 'scroll', 138);   //       read: scroll, pause, scroll
    go(6, 8.9, 'scroll', 113);
    go(7, 10.4, 'fade');         //       Read This: +10
    splash(tl, q, 10.55, 7);
    go(8, 11.6, 'fade');         //       rated helpful
    go(9, 12.8, 'fade');         // MasterClass tab
    go(10, 14.4, 'push');        //       open the course
    go(11, 16.0, 'push');        //       a lesson, read like an article:
    go(12, 17.6, 'scroll', 70, 30, 62);  // scroll (status bar and the Mark Done bar stay put)
    go(13, 19.2, 'scroll', 57, 30, 62);  // scroll to the end: focus time complete
    go(14, 20.5, 'fade');        //       Mark Done & Continue is tapped
    go(15, 21.45, 'fade');       //       Done! +10
    splash(tl, q, 21.5, 7);
    go(16, 23.2, 'fade');        // reels home
    go(17, 24.6, 'zoom');        //       play a reel
    go(18, 26.4, 'swipe');       //       swipe up to the next reel
    lift(tl, q, 27.4);
    tiltOut(tl, q, 28.8);
    tiltIn(tl, q);
    return tl;
  },

  // 4 · EduHub: type a need, the verified listing drops in; listers see "your business, here"
  eduhub: (q) => {
    const tl = opening(q, true), cards = q('.eh-card'), chips = q('[data-chip]'), typed = q('[data-typed]')[0], you = q('.ap-you')[0];
    brush(tl, q('.sp-hl')[0], 0.9);
    tl.set(cards, { autoAlpha: 0, y: 0 }, 0).set(you, { autoAlpha: 0 }, 0)
      .call(() => { typed.textContent = ''; chips.forEach((c) => c.classList.remove('on')); }, [], 0);
    cards.forEach((c, i) => {
      const t0 = 0.9 + i * 2.3, text = c.dataset['query'] ?? '', o = { n: 0 };
      tl.set(o, { n: 0 }, t0).to(o, { n: text.length, duration: text.length * 0.045, ease: 'none', onUpdate: () => { typed.textContent = text.slice(0, Math.round(o.n)); } }, t0)
        .call(() => chips.forEach((ch, j) => ch.classList.toggle('on', j === i)), [], t0 + 0.2);
      const shown = t0 + text.length * 0.045 + 0.15;
      // the new listing lands on top; the earlier ones slide down the list
      cards.slice(0, i).forEach((old) => tl.to(old, { y: '+=' + (c.offsetHeight + 10), duration: 0.5, ease: 'power3.inOut' }, shown));
      tl.fromTo(c, { autoAlpha: 0, y: -26, scale: 0.94 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.6, ease: 'back.out(1.4)' }, shown + 0.08);
      if (!i) { tl.fromTo(you, { autoAlpha: 0, y: 30 }, { autoAlpha: 1, y: 0, duration: 0.55, ease: 'back.out(1.4)' }, shown + 0.5); lift(tl, q, shown + 0.1); }
    });
    tiltOut(tl, q, 8.4);
    tiltIn(tl, q);
    return tl;
  },

  // 5 · Shop: pick, add to cart, coins come off the bill, the order is placed
  shop: (q) => {
    const tl = opening(q, true), s = q('.sp-screen')[0], finger = q('.ap-finger')[0], prods = q('[data-prod]');
    const n = q('[data-count]')[0], cart = q('.ap-cart')[0], sheet = q('.ap-sheet')[0], toast = q('.ap-ok-toast')[0];
    brush(tl, q('.sp-hl')[0], 0.9);
    tl.call(() => { n.textContent = '1'; q('.ap-coins')[0].classList.remove('is-hl'); prods.forEach((p) => { p.classList.remove('is-added'); p.querySelector('i')!.textContent = '+'; }); }, [], 0)
      .set(sheet, { yPercent: 105, autoAlpha: 1 }, 0).set(toast, { autoAlpha: 0 }, 0)
      .fromTo(q('[data-cat]'), { autoAlpha: 0, y: 20, scale: 0.7 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.5, ease: 'back.out(2.2)', stagger: 0.07 }, 0.5)
      .fromTo(prods, { autoAlpha: 0, y: 50 }, { autoAlpha: 1, y: 0, duration: 0.6, ease: 'back.out(1.4)', stagger: 0.1 }, 0.8);
    prods.forEach((p, i) => {
      const t0 = 1.5 + i * 0.9;
      tap(tl, finger, p.querySelector('i')!, s, t0);
      tl.call(() => { p.classList.add('is-added'); p.querySelector('i')!.textContent = '✓'; }, [], t0 + 0.42)
        .fromTo(p.querySelector('i'), { scale: 0.6 }, { scale: 1, duration: 0.35, ease: 'back.out(3)' }, t0 + 0.42)
        .call(() => { n.textContent = String(i + 2); }, [], t0 + 0.55) // the cart already holds a notebook
        .fromTo(cart, { scale: 1 }, { scale: 1.3, duration: 0.15, yoyo: true, repeat: 1 }, t0 + 0.55);
    });
    tap(tl, finger, cart, s, 3.3);
    tl.to(sheet, { yPercent: 0, duration: 0.55, ease: 'power3.out' }, 3.75)
      .call(() => q('.ap-coins')[0].classList.add('is-hl'), [], 4.45)
      .fromTo(q('.ap-coins img'), { rotationY: 0 }, { rotationY: 720, duration: 0.8, ease: 'power2.out' }, 4.45);
    splash(tl, q, 4.45, 8);
    tap(tl, finger, sheet.querySelector('.ap-cta')!, s, 5.2);
    tl.to(sheet, { yPercent: 105, duration: 0.4, ease: 'power2.in' }, 5.75)
      .fromTo(toast, { autoAlpha: 0, scale: 0.8, y: 16 }, { autoAlpha: 1, scale: 1, y: 0, duration: 0.5, ease: 'back.out(2)' }, 6.05)
      .fromTo(toast.querySelector('span'), { scale: 0 }, { scale: 1, duration: 0.5, ease: 'elastic.out(1.1, 0.45)' }, 6.2);
    lift(tl, q, 6.1);
    tiltOut(tl, q, 7.6);
    tiltIn(tl, q);
    return tl;
  },

  // 6 · parents (the landing page Parent flow): pick Parent → the family tree builds → the child's last 7 days at a glance
  parent: (q) => {
    const tl = opening(q, true), s = q('.sp-screen')[0], finger = q('.ap-finger')[0];
    const [role, tree, ins] = ['role', 'tree', 'ins'].map((k) => q(`[data-scene="${k}"]`)[0]);
    const pick = q('[data-pick]')[0], nav = q('.ap-nav')[0], mem = q('.ap-mem'), C = 157;
    brush(tl, q('.sp-hl')[0], 0.9);
    tl.set([tree, ins], { autoAlpha: 0 }, 0).set(role, { autoAlpha: 1, x: 0 }, 0).set(nav, { autoAlpha: 0 }, 0)
      .set(q('.ap-rc'), { opacity: 1 }, 0).set(q('.ap-pick'), { autoAlpha: 0, scale: 0.4 }, 0)
      .set(mem, { autoAlpha: 0 }, 0).set(q('.ap-links path'), { strokeDasharray: 400, strokeDashoffset: 400 }, 0)
      .set(q('.ap-mood i'), { width: 0 }, 0).set(q('.ap-ring .fg'), { strokeDashoffset: C }, 0).set(q('.ap-ai'), { autoAlpha: 0, y: 8 }, 0)
      .fromTo(q('.ap-rc'), { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: 0.5, ease: 'back.out(1.6)', stagger: 0.12 }, 0.5);
    // 1 · pick Parent
    tap(tl, finger, pick, s, 1.6);
    tl.to(q('.ap-rc:not([data-pick])'), { opacity: 0.35, duration: 0.4 }, 2.05)
      .to(q('.ap-pick'), { autoAlpha: 1, scale: 1, duration: 0.45, ease: 'back.out(3)' }, 2.05);
    // 2 · the family tree: the parents, the bond, the branch down to the children
    tl.to(role, { autoAlpha: 0, x: -40, duration: 0.45, ease: 'power2.in' }, 3.1)
      .fromTo(tree, { autoAlpha: 0, x: 40 }, { autoAlpha: 1, x: 0, duration: 0.55, ease: 'power3.out' }, 3.4)
      .to(nav, { autoAlpha: 1, duration: 0.4 }, 3.4)
      .fromTo(mem.slice(0, 2), { autoAlpha: 0, scale: 0.8 }, { autoAlpha: 1, scale: 1, duration: 0.5, ease: 'back.out(2)', stagger: 0.15 }, 3.8)
      .to(q('.ap-l1'), { strokeDashoffset: 0, duration: 0.4, ease: 'power2.out' }, 4.4)
      .to(q('.ap-l2'), { strokeDashoffset: 0, duration: 0.8, ease: 'power2.inOut' }, 4.7)
      .fromTo(mem.slice(2), { autoAlpha: 0, scale: 0.8 }, { autoAlpha: 1, scale: 1, duration: 0.5, ease: 'back.out(2)', stagger: 0.15 }, 5.3);
    lift(tl, q, 5.8);
    // 3 · insights: mood balance, the four rings, the AI insight
    tl.to(tree, { autoAlpha: 0, x: -40, duration: 0.45, ease: 'power2.in' }, 7.4)
      .fromTo(ins, { autoAlpha: 0, x: 40 }, { autoAlpha: 1, x: 0, duration: 0.55, ease: 'power3.out' }, 7.7);
    q('.ap-mood i').forEach((m, i) => tl.to(m, { width: `${m.dataset['w']}%`, duration: 0.6, ease: 'power2.out' }, 8.2 + i * 0.12));
    q('.ap-ring').forEach((r, i) => tl.to(r.querySelector('.fg'), { strokeDashoffset: C * (1 - Number(r.dataset['v'])), duration: 0.9, ease: 'power2.out' }, 8.8 + i * 0.15));
    tl.to(q('.ap-ai'), { autoAlpha: 1, y: 0, duration: 0.6, ease: 'expo.out' }, 10.0);
    splash(tl, q, 10.1, 8);
    lift(tl, q, 10.2);
    tiltIn(tl, q); // the last screen stays: no tilt out
    return tl;
  },
};

/** playback speed per film: EduHub and Shop play a little slower so each step can be followed (the others are timed for it) */
const SPEED: Record<string, number> = { eduhub: 0.8, shop: 0.8 };

export function initSplash(host: HTMLElement, opts: SplashOptions): () => void {
  const scope = smScope(host);
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const page = host.querySelector<HTMLElement>('.sp-page')!, box = host.querySelector<HTMLElement>('.sp-slides')!;
  const btn = host.querySelector<HTMLButtonElement>('[data-next]')!;
  const back = host.querySelector<HTMLButtonElement>('[data-back]')!, fwd = host.querySelector<HTMLButtonElement>('[data-fwd]')!;
  const live = host.querySelector<HTMLElement>('[data-live]')!, map = host.querySelector<HTMLElement>('.sp-map')!;
  const bars = Array.from(host.querySelectorAll<HTMLElement>('.sp-bars i'));

  // entry point: the slide the visitor came for goes first
  const firstSlide = opts.first ? box.querySelector(`.sp-slide[data-key="${CSS.escape(opts.first)}"]`) : null;
  if (firstSlide) box.prepend(firstSlide);
  const slides = Array.from(box.querySelectorAll<HTMLElement>('.sp-slide'));

  host.querySelectorAll('.sp-title').forEach(splitWords);
  host.querySelectorAll('.sp-hl').forEach((el) => el.insertAdjacentHTML('beforeend', BRUSH));

  // fit each phone to its stage
  const fit = () => host.querySelectorAll<HTMLElement>('.sp-stage').forEach((st) => {
    // leave the lift's overshoot above and below the phone so its bounce never reaches the progress bars
    // capped at 1.5 so the phone fills tablets and desktops without turning into a poster
    const k = Math.min((st.clientHeight - 12) / (PHONE_H * 1.09), (st.clientWidth + 24) / PHONE_W, 1.5);
    if (k > 0) st.style.setProperty('--k', k.toFixed(4));
  });
  fit();
  new scope.ResizeObserver(fit).observe(page);

  let active = -1, furthest = 0, film: TL | null = null, bar: gsap.core.Tween | null = null, heroWatch: MutationObserver | null = null;
  const stop = () => { film?.kill(); bar?.kill(); heroWatch?.disconnect(); film = bar = null; heroWatch = null; };

  function show(i: number): void {
    if (!slides[i] || i === active) return;
    const prev = slides[active], slide = slides[i], key = slide.dataset['key'] ?? '', last = i === slides.length - 1;
    stop();
    if (prev) prev.querySelectorAll('.sp-coin, .sp-streaks i, .ap-pop, .ap-frame-bar').forEach((e) => e.remove());
    active = i;
    // overwrite: quick Back taps must not leave an older fade running on the same slide
    if (prev) gsap.to(prev, { autoAlpha: 0, duration: 0.3, ease: 'power2.in', overwrite: true });
    gsap.fromTo(slide, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.35, ease: 'power2.out', delay: prev ? 0.15 : 0, overwrite: true });
    gsap.to(map, { autoAlpha: key === 'eduhub' ? 1 : 0, duration: 0.5 });
    slides.forEach((s, j) => { s.setAttribute('aria-hidden', String(j !== i)); s.inert = j !== i; });
    bars.forEach((b, j) => gsap.set(b, { scaleX: j < i ? 1 : 0 }));
    furthest = Math.max(furthest, i);
    page.classList.toggle('is-last', last);
    page.classList.toggle('can-fwd', i < furthest); // forward only back to screens already seen
    back.classList.toggle('is-off', i === 0);
    back.tabIndex = i === 0 ? -1 : 0;
    live.textContent = `${i + 1} of ${slides.length}: ${slide.getAttribute('aria-label')}`;

    const q = gsap.utils.selector(slide) as Q;
    fit(); // the slide is laid out now, so the film can measure where to tap and where the phone's top is
    film = FILMS[key]?.(q) ?? opening(q, false);
    const next = () => { if (!last) show(i + 1); };
    if (reduce) { film.progress(1); if (slide.querySelector('.sp-tilt')) gsap.set(slide.querySelector('.sp-tilt'), { autoAlpha: 1, rotationX: 0, y: 0, scale: 1 }); bar = gsap.to(bars[i], { scaleX: 1, duration: 6, ease: 'none', onComplete: next }); return; }
    film.timeScale(SPEED[key] ?? 1).play(0);

    if (key === 'intro') {
      // the hero film lasts ~14 s: fill most of the bar while it plays, finish when the logo has formed
      bar = gsap.to(bars[i], { scaleX: 0.85, duration: 13, ease: 'none' });
      const art = slide.querySelector('.v1-logo-art');
      heroWatch = new MutationObserver(() => {
        if (!art?.classList.contains('is-shine') || active !== i) return;
        heroWatch?.disconnect();
        bar?.kill();
        bar = gsap.to(bars[i], { scaleX: 1, duration: 2.6, ease: 'none', onComplete: next });
      });
      if (art) heroWatch.observe(art, { attributes: true, attributeFilter: ['class'] });
      return;
    }
    bar = gsap.fromTo(bars[i], { scaleX: 0 }, { scaleX: 1, duration: film.duration() / film.timeScale(), ease: 'none', onComplete: next });
  }

  // Continue only exists on the last slide; Back replays the previous film; forward only up to the furthest screen seen
  scope.on(btn, 'click', () => { if (active >= slides.length - 1) opts.onDone(); });
  scope.on(back, 'click', () => show(active - 1));
  scope.on(fwd, 'click', () => { if (active < furthest) show(active + 1); });
  gsap.set(slides, { autoAlpha: 0 });
  show(0);
  return () => { stop(); gsap.killTweensOf(slides); scope.dispose(); };
}
