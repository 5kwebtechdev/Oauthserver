// @ts-nocheck
// Hero: the four foundation headings act out their meaning, then condense into four threads that become the SuperMe cape.
// Framework-free runtime: the reviewed section script, kept as written so the motion is exactly what was
// approved. Type checking is off for this file only; the component class around it is fully typed.
// Scoped to the component host: DOM queries run on `host`, and timers, frames, observers and window /
// document listeners come from smScope, so the dispose function returned here stops everything.
import { smScope } from '../../../../shared/sm-scope';
import { HV_CAPE, HV_CAPE_SIZE } from './home-hero-cape';
export function initHomeHero(host: HTMLElement): () => void {
  const scope = smScope(host);
  const { setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame, cancelAnimationFrame, IntersectionObserver, ResizeObserver } = scope;

  // Hero runtime (framework-free; port to the Angular component TS on hand-off).
  // Returns HV: type modes, lede highlights, the four foundation headings (markup + entrances)
  // and the merge: four headings → four threads → the SuperMe cape (traced stripes in home-hero-cape.ts) → the logo.
  const HV = (function () {
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Responsive type modes (same as the home page): .sm-typed regions switch to tablet / desktop sizes
    [['(min-width: 768px) and (max-width: 1023.98px)', 'sm-type-tablet'], ['(min-width: 1024px)', 'sm-type-desktop']].forEach(function (pair) {
      var mq = window.matchMedia(pair[0]);
      var apply = function () { host.querySelectorAll('.sm-typed').forEach(function (el) { el.classList.toggle(pair[1], mq.matches); }); };
      apply();
      scope.on(mq, 'change', apply);
    });

    var names = [].slice.call(host.querySelectorAll('.hv-f'));
    function light(i, on) { if (names[i]) names[i].classList.toggle('is-lit', on !== false); }
    function lightOnly(i) { names.forEach(function (n, j) { n.classList.toggle('is-lit', j === i); }); }
    function lightNone() { names.forEach(function (n) { n.classList.remove('is-lit'); }); }

    // ---------- the four headings: each typeface + an element that acts out its meaning ----------
    var DAYS = new Array(8).join('<i><b></b></i>');
    var HEADINGS = [
      // Habit formation · a 7-day streak fills under the word, then the streak flame lights
      '<span class="hv-ico hv-ico-streak"><img src="assets/mobile-splash/home-landing/streak-sm.png" alt="" /></span>' +
        '<span class="hv-stack"><span class="hv-txt">Habit formation</span><span class="hv-days">' + DAYS + '</span></span>',
      // Task management · the box gets ticked, then the line slides out
      '<span class="hv-tick"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></span><span class="hv-txt">Task management</span>',
      // Time management · the clock's hands race while the characters tick through digits
      '<span class="hv-ico hv-clock"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" /><path class="hv-hand hv-hand-h" d="M12 12V7.4" /><path class="hv-hand hv-hand-m" d="M12 12h5.4" /></svg></span>' +
        '<span class="hv-txt hv-tt">Time management</span>',
      // Learning · a pencil writes the word, then the bulb lights (the idea lands)
      '<span class="hv-ico hv-bulb"><svg viewBox="0 0 24 24"><path class="hv-rays" d="M12 -0.5v2.2M3.2 3.4l1.6 1.6M20.8 3.4l-1.6 1.6M0.4 10.6h2.2M21.4 10.6h2.2" />' +
        '<path class="hv-glass" d="M12 3.6a6.2 6.2 0 0 0-3.7 11.2c.7.5 1.1 1.3 1.1 2.1v.6h5.2v-.6c0-.8.4-1.6 1.1-2.1A6.2 6.2 0 0 0 12 3.6z" /><path d="M9.6 20.2h4.8M10.6 22.6h2.8" /></svg></span>' +
        '<span class="hv-write"><span class="hv-txt">Learning</span><span class="hv-pencil"><svg viewBox="0 0 24 24"><path d="M3 21l1.2-5.2L16.5 3.5a2.1 2.1 0 0 1 3 0l1 1a2.1 2.1 0 0 1 0 3L8.2 19.8z" /><path d="M14.5 5.5l4 4" fill="none" /></svg></span></span>',
    ];
    // fill every [data-h] heading with its markup 
    host.querySelectorAll('.hv-hero [data-h]').forEach(function (el) { el.innerHTML = HEADINGS[+el.getAttribute('data-h')]; });

    // ---------- timing helpers (cancellable per loop) ----------
    function Run() { this.alive = true; this.anims = []; this.timers = []; }
    Run.prototype.wait = function (ms) {
      var self = this;
      return new Promise(function (res, rej) {
        self.timers.push(setTimeout(function () { self.alive ? res() : rej('stop'); }, ms));
      });
    };
    Run.prototype.anim = function (el, frames, opts) {
      var a = el.animate(frames, Object.assign({ fill: 'forwards' }, opts));
      this.anims.push(a);
      return a.finished.catch(function () {});
    };
    Run.prototype.stop = function () {
      this.alive = false;
      this.timers.forEach(clearTimeout);
      this.anims.forEach(function (a) { try { a.cancel(); } catch (e) {} });
    };

    var EXPO = 'cubic-bezier(0.16, 1, 0.3, 1)';
    var INOUT = 'cubic-bezier(0.65, 0, 0.35, 1)';
    var POP = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
    var WRITE = 'cubic-bezier(0.45, 0.05, 0.35, 1)';
    function token(el, name) { return getComputedStyle(el).getPropertyValue(name).trim(); }

    // Split text into letter spans once (keeps spaces), returns the spans
    function letters(el) {
      if (!el._letters) {
        var t = el.textContent;
        el.textContent = '';
        el.setAttribute('aria-label', t);
        el._letters = t.split('').map(function (ch) {
          var s = document.createElement('span');
          s.className = 'hv-ch';
          s.setAttribute('aria-hidden', 'true');
          s.textContent = ch === ' ' ? ' ' : ch;
          el.appendChild(s);
          return s;
        });
      }
      return el._letters;
    }
    function show(run, el) { run.anim(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 10 }); }

    // 1 · Habit formation: one letter a day; the week's dots fill; on day 7 the streak flame lights
    function enterHabit(run, el) {
      var ls = letters(el.querySelector('.hv-txt')), dots = [].slice.call(el.querySelectorAll('.hv-days b')), flame = el.querySelector('.hv-ico-streak img');
      var span = ls.length * 42 + 300;
      show(run, el);
      var p = ls.map(function (s, i) {
        return run.anim(s, [
          { opacity: 0, transform: 'translateY(0.45em) rotate(6deg)', filter: 'blur(6px)' },
          { opacity: 1, transform: 'none', filter: 'blur(0)' },
        ], { duration: 700, delay: i * 42, easing: EXPO });
      });
      dots.forEach(function (d, i) {
        p.push(run.anim(d, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: 380, delay: 120 + i * (span / dots.length), easing: POP }));
      });
      p.push(run.anim(flame, [
        { filter: 'grayscale(1)', opacity: 0.35, transform: 'scale(0.85)' },
        { filter: 'grayscale(0)', opacity: 1, transform: 'scale(1.3) rotate(-6deg)', offset: 0.55 },
        { filter: 'grayscale(0)', opacity: 1, transform: 'scale(1)' },
      ], { duration: 650, delay: 120 + span, easing: 'ease-out' }));
      return Promise.all(p);
    }
    // 2 · Task management: the box gets ticked, then the line slides out of it (done → next)
    function enterTask(run, el) {
      var tick = el.querySelector('.hv-tick'), path = tick.querySelector('path'), txt = el.querySelector('.hv-txt');
      show(run, el);
      return Promise.all([
        run.anim(tick, [{ transform: 'scale(0.4) rotate(-20deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 520, easing: POP }),
        run.anim(path, [{ strokeDashoffset: 24 }, { strokeDashoffset: 0 }], { duration: 380, delay: 260, easing: INOUT }),
        run.anim(txt, [
          { clipPath: 'inset(0 100% 0 0)', transform: 'translateX(-14px)' },
          { clipPath: 'inset(0 0 0 0)', transform: 'none' },
        ], { duration: 820, delay: 480, easing: EXPO }),
      ]);
    }
    // 3 · Time management: the hands race round the clock while the characters tick through digits, then both settle
    function enterTime(run, el) {
      var txt = el.querySelector('.hv-txt'), spans = letters(txt), final = spans.map(function (s) { return s.textContent; });
      var glyphs = '0123456789:';
      show(run, el);
      run.anim(el.querySelector('.hv-hand-m'), [{ transform: 'rotate(0deg)' }, { transform: 'rotate(1080deg)' }], { duration: 1250, easing: 'cubic-bezier(0.25, 0.6, 0.2, 1)' });
      run.anim(el.querySelector('.hv-hand-h'), [{ transform: 'rotate(0deg)' }, { transform: 'rotate(90deg)' }], { duration: 1250, easing: 'cubic-bezier(0.25, 0.6, 0.2, 1)' });
      spans.forEach(function (s) { s.style.opacity = '0'; });
      return new Promise(function (res) {
        var start = performance.now(), per = 34, settleEach = 950 / spans.length;
        (function frame(now) {
          if (!run.alive) { spans.forEach(function (s, i) { s.textContent = final[i]; s.style.opacity = ''; }); return res(); }
          var t = now - start, done = 0;
          spans.forEach(function (s, i) {
            if (t <= i * per) return;
            s.style.opacity = '1';
            if (t >= 260 + i * settleEach || final[i] === ' ') { s.textContent = final[i]; done++; }
            else s.textContent = glyphs[Math.floor((t / 55 + i * 3) % glyphs.length)];
          });
          if (done === spans.length) { spans.forEach(function (s) { s.style.opacity = ''; }); return res(); }
          requestAnimationFrame(frame);
        })(performance.now());
      });
    }
    // 4 · Learning: a pencil writes the word by hand, then the bulb lights up (understanding)
    function enterLearn(run, el) {
      var txt = el.querySelector('.hv-txt'), pencil = el.querySelector('.hv-pencil'), w = txt.offsetWidth;
      var bulb = el.querySelector('.hv-bulb'), glass = bulb.querySelector('.hv-glass'), rays = bulb.querySelector('.hv-rays');
      var DUR = 1250;
      show(run, el);
      run.anim(txt, [{ clipPath: 'inset(-20% 100% -20% 0)' }, { clipPath: 'inset(-20% -0.15em -20% -0.15em)' }], { duration: DUR, easing: WRITE });
      run.anim(pencil, [
        { opacity: 0, transform: 'translate(0, 0) rotate(0deg)' },
        { opacity: 1, transform: 'translate(' + w * 0.08 + 'px, -0.08em) rotate(-6deg)', offset: 0.08 },
        { opacity: 1, transform: 'translate(' + w * 0.5 + 'px, 0.04em) rotate(4deg)', offset: 0.5 },
        { opacity: 1, transform: 'translate(' + w + 'px, -0.06em) rotate(-4deg)', offset: 0.92 },
        { opacity: 0, transform: 'translate(' + (w + 10) + 'px, -0.3em) rotate(-12deg)' },
      ], { duration: DUR, easing: WRITE });
      return run.wait(DUR - 120).then(function () {
        return Promise.all([
          run.anim(glass, [{ fill: 'transparent' }, { fill: token(bulb, '--sm-v1-warning300') }], { duration: 380, easing: 'ease-out' }),
          run.anim(rays, [{ opacity: 0, transform: 'scale(0.5)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 520, easing: POP }),
          run.anim(bulb, [{ transform: 'scale(1)' }, { transform: 'scale(1.18)', offset: 0.45 }, { transform: 'scale(1)' }], { duration: 520, easing: 'ease-out' }),
        ]);
      });
    }
    var ENTER = [enterHabit, enterTask, enterTime, enterLearn];

    // ---------- merge: four headings → four threads → the SuperMe cape → the logo ----------
    // The cape is drawn from HV_CAPE (the four stripes traced from logo-app.png, viewBox = HV_CAPE_SIZE), laid exactly
    // over the logo image. Each thread lands on its stripe's root and streams out along the stripe; only then
    // do the logo's outline and letters fade in around it, so the cape is never swapped, it is formed.
    function rel(el, stage) {
      var a = el.getBoundingClientRect(), b = stage.getBoundingClientRect();
      return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height };
    }
    function T(x, y, r, sx, sy) { return 'translate(' + x + 'px,' + y + 'px) rotate(' + r + 'deg) scale(' + sx + ',' + sy + ')'; }
    var CAPE_COLORS = ['--hv-c1', '--hv-c2', '--hv-c3', '--hv-c4'];
    function capeLayer(stage) {
      var layer = stage.querySelector(':scope > .hv-cape');
      if (layer) return layer;
      layer = document.createElement('div');
      layer.className = 'hv-cape';
      layer.setAttribute('aria-hidden', 'true');
      layer.innerHTML = HV_CAPE.map(function (c, i) {
        return '<svg viewBox="0 0 ' + HV_CAPE_SIZE.join(' ') + '"><path style="fill:var(' + CAPE_COLORS[i] + ')" d="' + c.d + '" /></svg>';
      }).join('');
      stage.appendChild(layer);
      return layer;
    }

    function merge(run, o) {
      // o: { stage, words:[el×4], bars:[el×4], art: logo <img> (box = the whole logo-app.png artwork), stackY?, beforeCape?(), fadeOut?:[el] }
      var stage = o.stage, W = o.bars[0].offsetWidth, H = o.bars[0].offsetHeight;
      var sb = stage.getBoundingClientRect();
      var from = o.words.map(function (w) { return rel(w.querySelector('.hv-txt') || w, stage); });
      var lg = rel(o.art, stage), s = lg.w / HV_CAPE_SIZE[0];
      var cx = sb.width / 2, cy = o.stackY != null ? o.stackY : sb.height / 2;
      var layer = capeLayer(stage), stripes = [].slice.call(layer.children);
      layer.style.cssText = 'left:' + lg.x + 'px;top:' + lg.y + 'px;width:' + lg.w + 'px;height:' + lg.h + 'px;';

      // A: on each heading · B: stacked in the middle, already leaning like the cape · R: lying along each stripe (its chord)
      var A = from.map(function (f) { return T(f.x + f.w / 2 - W / 2, f.y + f.h / 2 - H / 2, 0, f.w / W, (f.h * 0.62) / H); });
      var B = o.bars.map(function (_, i) { return T(cx - W / 2 + (1.5 - i) * W * 0.06, cy + (i - 1.5) * H * 1.08 - H / 2, -6, 1 - i * 0.06, 1); });
      var R = HV_CAPE.map(function (c) {
        var x1 = c.box[0], y1 = c.root.cy, x2 = c.box[2], y2 = c.tip.cy;
        var len = Math.hypot(x2 - x1, y2 - y1) * s, th = ((c.root.h + c.tip.h) / 2) * 1.15 * s;
        var ang = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
        var x = lg.x + ((x1 + x2) / 2) * s, y = lg.y + ((y1 + y2) / 2) * s;
        return T(x - W / 2, y - H / 2, ang, len / W, th / H);
      });

      // A · each heading condenses into its colour thread
      o.bars.forEach(function (b, i) {
        run.anim(b, [{ transform: A[i], opacity: 0, borderRadius: '6px' }, { transform: A[i], opacity: 1, borderRadius: '6px' }], { duration: 380, delay: i * 70, easing: 'ease-out' });
      });
      o.words.forEach(function (w, i) {
        run.anim(w, [{ opacity: 1, filter: 'blur(0)', transform: 'none' }, { opacity: 0, filter: 'blur(10px)', transform: 'scale(0.97)' }], { duration: 460, delay: i * 70, easing: 'ease-in' });
      });
      if (o.fadeOut) o.fadeOut.forEach(function (el) { run.anim(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 400, easing: 'ease-in' }); });

      return run.wait(560).then(function () {
        // B · the threads gather into one stack, leaning into the cape's angle
        return Promise.all(o.bars.map(function (b, i) {
          return run.anim(b, [{ transform: A[i], opacity: 1, borderRadius: '6px' }, { transform: B[i], opacity: 1, borderRadius: '999px' }], { duration: 950, delay: (3 - i) * 50, easing: 'cubic-bezier(0.7, 0, 0.2, 1)' });
        }));
      }).then(function () { return run.wait(260); }).then(function () {
        if (o.beforeCape) o.beforeCape();
        // C · each thread glides onto its stripe, lying straight along it...
        o.bars.forEach(function (b, i) {
          run.anim(b, [{ transform: B[i], opacity: 1, borderRadius: '999px' }, { transform: R[i], opacity: 1, borderRadius: '999px' }], { duration: 900, delay: i * 60, easing: 'cubic-bezier(0.6, 0, 0.2, 1)' });
        });
        return run.wait(900);
      }).then(function () {
        // D · ...then bends into the stripe's real curve (the stripe flows in from the root over the straight thread),
        //     top stripe first, until the four together are the cape
        stripes.forEach(function (svg, i) {
          var c = HV_CAPE[i], start = (100 - (c.box[0] / HV_CAPE_SIZE[0]) * 100).toFixed(2);
          run.anim(svg, [
            { opacity: 1, clipPath: 'inset(-2% ' + start + '% -2% 0)' },
            { opacity: 1, clipPath: 'inset(-2% 0% -2% 0)' },
          ], { duration: 900, delay: i * 80, easing: 'cubic-bezier(0.5, 0, 0.2, 1)' });
          run.anim(o.bars[i], [{ opacity: 1 }, { opacity: 0 }], { duration: 700, delay: 150 + i * 80, easing: 'ease-in-out' });
        });
        return run.wait(900 + 3 * 80 - 150);
      }).then(function () {
        // E · the outline and the letters arrive around the finished cape
        return run.anim(o.art, [{ opacity: 0 }, { opacity: 1 }], { duration: 750, easing: 'ease-out' });
      }).then(function () {
        // the logo image now carries the same cape: retire the traced layer invisibly
        stripes.forEach(function (svg) { run.anim(svg, [{ opacity: 0 }, { opacity: 0 }], { duration: 1 }); });
      });
    }

    // ---------- loop driver: plays only while on screen, restarts fresh each time ----------
    function loop(stage, play, still) {
      if (reduce) { still(); return; }
      var visible = false, run = null, pending = false;
      function start() {
        if (run) run.stop();
        run = new Run();
        var r = run;
        play(r).then(function () {
          if (!r.alive) return;
          if (visible && !document.hidden) start(); else pending = true;
        }, function () {});
      }
      new IntersectionObserver(function (es) {
        visible = es.some(function (e) { return e.isIntersecting; });
        if (visible && (pending || !run)) { pending = false; start(); }
      }, { threshold: 0.2 }).observe(stage);
      scope.on(document, 'visibilitychange', function () {
        if (!document.hidden && visible && pending) { pending = false; start(); }
      });
    }

    return { reduce: reduce, light: light, lightOnly: lightOnly, lightNone: lightNone, ENTER: ENTER, merge: merge, loop: loop, EXPO: EXPO, INOUT: INOUT };
  })();

  // wait for the heading fonts so the merge measures the real word widths
  const fontsReady = document.fonts
    ? Promise.allSettled([document.fonts.ready, document.fonts.load('700 1em Caveat', 'Learning')])
    : Promise.resolve();
  fontsReady.then(function () {
    if (!scope.alive) return;
    (function () {
      var stage = host.querySelector('.v1-stage');
      var words = [].slice.call(stage.querySelectorAll('.v1-w'));
      var bars = [].slice.call(stage.querySelectorAll('.v1-bars i'));
      // wording (title case, and the foundation is Task Completion)
      ['Habit Formation', 'Task Completion', 'Time Management', 'Learning'].forEach(function (t, i) { words[i].querySelector('.hv-txt').textContent = t; });
      var artBox = stage.querySelector('.v1-logo-art'), art = artBox.querySelector('img'), sum = stage.querySelector('.v1-sum');
      HV.loop(stage, function (run) {
        artBox.classList.remove('is-shine');
        HV.lightNone();
        // 1 · the four headings arrive one after another, each acting out its foundation
        var seq = run.wait(350);
        words.forEach(function (w, i) {
          seq = seq.then(function () {
            HV.light(i);
            HV.ENTER[i](run, w);
            return run.wait(i === 0 ? 1700 : 1450);
          });
        });
        return seq
          .then(function () { return run.wait(1100); })
          // 2 · they become threads that flow into the cape; the logo forms around it
          .then(function () { return HV.merge(run, { stage: stage, words: words, bars: bars, art: art }); })
          .then(function () {
            artBox.classList.add('is-shine');
            return run.anim(sum, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 700, easing: HV.EXPO });
          })
          .then(function () { return run.wait(3200); })
          // 3 · clear the stage, then start fresh
          .then(function () {
            HV.lightNone();
            run.anim(sum, [{ opacity: 1 }, { opacity: 0 }], { duration: 600, easing: 'ease-in' });
            return run.anim(artBox, [{ opacity: 1, filter: 'blur(0)' }, { opacity: 0, filter: 'blur(8px)' }], { duration: 700, easing: 'ease-in' });
          })
          .then(function () { return run.wait(500); });
      }, function () {
        stage.classList.add('is-still');
        words.forEach(function (w) { w.style.display = 'none'; });
        [0, 1, 2, 3].forEach(function (i) { HV.light(i); });
      });
    })();
  });

  return scope.dispose;
}
