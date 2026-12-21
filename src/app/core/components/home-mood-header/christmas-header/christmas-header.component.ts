import { RouterLink } from '@angular/router';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

/** Something hanging from the top of the header on a string. */
interface Hanging {
  id: string;
  /** Centre, % of the header width. */
  left: number;
  /** String length and ornament width, px. */
  string: number;
  width: number;
  /** Seconds: when it drops in, when the passing sleigh's draught hits it, when it is pulled up. */
  drop: number;
  gust: number;
  up: number;
}

const ORNAMENTS: Hanging[] = [
  { id: 'gingerbread', left: 8, string: 38, width: 35, drop: 1.2, gust: 2.5, up: 7 },
  { id: 'bauble', left: 27, string: 20, width: 28, drop: 1.35, gust: 2.9, up: 4.5 },
  { id: 'star', left: 73, string: 18, width: 30, drop: 1.5, gust: 3.9, up: 4.55 },
  { id: 'candy-cane', left: 92, string: 36, width: 29, drop: 1.65, gust: 4.3, up: 7.05 },
];

/** Pendulum period T = 2π√(L/g): longer strings swing slower. g is in px/s², set for this scale. */
const period = (o: Hanging) => 2 * Math.PI * Math.sqrt((o.string + o.width / 2) / 1300);

const TREES = [
  { left: -5, bottom: 56, width: 54, delay: 0.5 },
  { left: 11, bottom: 55, width: 36, delay: 0.65 },
  { left: 79, bottom: 53, width: 38, delay: 0.8 },
  { left: 89, bottom: 54, width: 52, delay: 0.95 },
];

// Three swags of wire, 100% wide. Bulb height follows the same parabola as the drawn wire.
const BULBS = Array.from({ length: 18 }, (_, i) => {
  const left = (i + 0.5) / 18;
  const t = (left * 3) % 1;
  return { left: left * 100, top: 2 + 36 * t * (1 - t), colour: i % 4, on: 1.05 + i * 0.035 };
});

// Nearer flakes are larger, sharper and fall faster. Spread evenly with the golden ratio.
const FLAKES = Array.from({ length: 28 }, (_, i) => {
  const near = ((i * 7) % 10) / 9;
  const dur = 12 - near * 5.5;
  return { left: ((i * 61.8) % 104) - 2, size: 2 + near * 3.5, dur, delay: -((i * 0.618) % 1) * dur, opacity: 0.45 + near * 0.5 };
});

const STARS = [
  { left: 33, top: 22, dur: 5.4, delay: -1 },
  { left: 47, top: 12, dur: 7.1, delay: -4 },
  { left: 61, top: 26, dur: 6.2, delay: -2.4 },
  { left: 69, top: 44, dur: 8, delay: -5.5 },
];

const TITLE = ['Merry', 'Christmas'].map((word) => [...word]);

export type Pet = 'panda' | 'owl' | 'dragon' | 'llama';
export type Mood = 'Happy' | 'Calm' | 'Excited' | 'Sad' | 'Anxious' | 'Frustrated';

/** Which of the pet's two pictures each mood uses. */
const PET_VARIANT: Record<Mood, 'positive' | 'negative'> = {
  Happy: 'positive',
  Calm: 'positive',
  Excited: 'positive',
  Sad: 'negative',
  Anxious: 'negative',
  Frustrated: 'negative',
};

/**
 * Christmas Day home-hero header (Figma 27999:57426).
 *
 * WHAT THE APP CONNECTS
 * - `pet`          the user's selected pet. Only that pet is ever shown.
 * - `mood`         null until today's mood is picked (not yesterday's mood), then the picked mood.
 * - `overlayOpen`  true while the daily mood pop-up, or any step after it, covers the screen. Set it to
 *                  false in the pop-up's `didDismiss`, not `willDismiss`: the overlay is still visible until then.
 * - `message`, `highlight`, `emoji`, `moodIcon`   the app's usual content for the mood. No Christmas text.
 *
 * WHEN IT PLAYS
 * `waiting`  no mood yet, or the overlay is open: empty snowy scene, nothing moves.
 * `intro`    mood picked and screen clear: plays once per user per year.
 * `settled`  header elements stay put; only the snow, stars and lights behind them move.
 *
 * WHICH PET PICTURE: assets/christmas-header-v1/pets/<pet>-<positive|negative>.webp
 * The sleigh always shows the positive one. The pet that hops back into the header follows the mood
 * (PET_VARIANT above).
 *
 * Scene timings are at the top of the SCSS; see Storyboard.html. Only transform / opacity animate.
 */
@Component({
  selector: 'app-christmas-header',
  imports: [RouterLink],
  templateUrl: './christmas-header.component.html',
  styleUrl: './christmas-header.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.is-waiting]': "phase() === 'waiting'",
    '[class.is-intro]': "phase() === 'intro'",
    '[class.is-paused]': 'paused()',
    '[style.--christmas-scale]': 'sceneScale()',
  },
})
export class ChristmasHeaderComponent {
  readonly pet = input.required<Pet>();
  readonly mood = input.required<Mood | null>();
  readonly overlayOpen = input.required<boolean>();
  readonly canEditMood = input(true);
  readonly showSceneBeforeMood = input(false);

  readonly message = input.required<string>();
  /** Closing words of the message, in bold purple. */
  readonly highlight = input('');
  readonly emoji = input('');
  /** Image for the mood chip, on the same canvas as mood-happy.webp. */
  readonly moodIcon = input.required<string>();

  readonly streak = input.required<number>();
  /** Leaderboard position as shown, e.g. `#100+`. */
  readonly rank = input.required<string>();
  readonly badges = input.required<number>();

  /** Pass the child's id so siblings sharing a phone each see the intro once. */
  readonly userId = input('');

  readonly moodClick = output<void>();

  /** Folder holding this header's images. Change it if you move the assets. */
  readonly assets = input('assets/christmas-header-v1');

  protected readonly ornaments = ORNAMENTS;
  protected readonly trees = TREES;
  protected readonly bulbs = BULBS;
  protected readonly flakes = FLAKES;
  protected readonly stars = STARS;
  protected readonly title = TITLE;
  protected readonly period = period;

  protected readonly sleighPet = computed(() => `${this.assets()}/pets/${this.pet()}-positive.webp`);
  protected readonly headerPet = computed(() => {
    const mood = this.mood();
    return `${this.assets()}/pets/${this.pet()}-${mood ? PET_VARIANT[mood] : 'positive'}.webp`;
  });

  private readonly seenKey = computed(() => `christmas-header-${new Date().getFullYear()}-${this.userId()}`);
  /** Key of the intro that just ended, so switching child still lets the next one see theirs. */
  private readonly finished = signal('');
  private readonly reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly entryOverlayOpen = signal(false);
  protected readonly screenCovered = computed(() => this.overlayOpen() || this.entryOverlayOpen());

  private introSeen(): boolean {
    try { return localStorage.getItem(this.seenKey()) !== null; }
    catch { return false; }
  }

  readonly phase = computed(() => {
    if (!this.mood()) return this.showSceneBeforeMood() && !this.screenCovered() ? 'settled' : 'waiting';
    const skip = this.finished() === this.seenKey() || this.reducedMotion || this.introSeen();
    if (skip) return 'settled';
    // Opening the overlay mid-intro also lands here, so the intro starts again from the top once it closes.
    return this.screenCovered() ? 'waiting' : 'intro';
  });

  protected readonly sceneScale = signal(1);
  private readonly onScreen = signal(true);
  private readonly tabVisible = signal(true);
  protected readonly paused = computed(() => this.screenCovered() || !this.onScreen() || !this.tabVisible());

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    const destroyRef = inject(DestroyRef);

    // Don't animate what nobody can see: off-screen, in a background tab, or under the overlay.
    afterNextRender(() => {
      const resize = new ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) this.sceneScale.set(Math.min(width / 393, height / 189.25));
      });
      resize.observe(host.nativeElement);
      const observer = new IntersectionObserver(([entry]) => this.onScreen.set(entry.isIntersecting));
      const onVisibility = () => this.tabVisible.set(!document.hidden);
      observer.observe(host.nativeElement);
      const dailyEntry = document.querySelector('app-daily-entry');
      const updateEntryOverlay = () => this.entryOverlayOpen.set(
        !!dailyEntry && (dailyEntry.getAttribute('aria-busy') === 'true' || !!dailyEntry.querySelector('[aria-modal="true"]'))
      );
      const entryObserver = new MutationObserver(updateEntryOverlay);
      if (dailyEntry) entryObserver.observe(dailyEntry, {
        attributes: true, attributeFilter: ['aria-busy'], childList: true, subtree: true
      });
      updateEntryOverlay();
      onVisibility();
      document.addEventListener('visibilitychange', onVisibility);
      destroyRef.onDestroy(() => {
        observer.disconnect();
        resize.disconnect();
        entryObserver.disconnect();
        document.removeEventListener('visibilitychange', onVisibility);
      });
    });
  }

  /** The mood chip is the last thing to arrive, so the end of its animation is the end of the intro. */
  protected finishIntro(): void {
    if (this.phase() !== 'intro') return;
    this.finished.set(this.seenKey());
    try { localStorage.setItem(this.seenKey(), '1'); }
    catch { /* The mounted header still plays only once if storage is unavailable. */ }
  }
}
