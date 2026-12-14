import { MicroRewardService } from '../../services/micro-reward/micro-reward.service';
import { sessionStorageAdapter as localStorage } from '../../storage/session-storage';
import { CommonModule } from '@angular/common';
import { Component, HostListener, Input, NgZone, OnChanges, OnDestroy, OnInit, Optional } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { App } from '@capacitor/app';
import { Capacitor, PluginListenerHandle } from '@capacitor/core';
import { firstValueFrom, Subscription, timeout } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { UserService } from '../../services/user.service';
import { CoinService } from '../../services/coin.service';
import { ApiOverlayType, PetMessageApiService, PetMessageApiResponse, isReferralOverlay } from '../../services/pet-message-api.service';
import { ReferralTestPopupComponent } from './referral-test-popup.component';
import { ENABLE_REFERRAL_TEST_POPUP } from './referral-popup-testing.config';
import { StreakRestoreApi } from '../../api/streak-restore.api';
import { StreakMilestoneComponent } from '../streak-milestone/streak-milestone.component';
import { MoodSelectorComponent } from '../mood-selector/mood-selector.component';
import { messageWithUsername } from '../../models/greeting-username';
import { NotificationNavigationService } from '../../services/notification-navigation.service';
import { Platform } from '@ionic/angular';

/** One owner for entry overlays, independent of the destination route. */
@Component({
  selector: 'app-daily-entry', standalone: true,
  host: { '[attr.aria-busy]': 'busy ? "true" : null' },
  imports: [CommonModule, StreakMilestoneComponent, MoodSelectorComponent, ReferralTestPopupComponent],
  template: `
    <div *ngIf="active && !blocked && !destinationOpening" class="entry-backdrop"
      [class.entry-backdrop--referral-received]="active === 'REFERRAL_RECEIVED' && referralTestUiEnabled"
      [class.entry-backdrop--referral-joined]="active === 'REFERRAL_JOINED' && referralTestUiEnabled"
      role="dialog" aria-modal="true" [attr.aria-label]="isReferral ? 'Referral celebration' : 'Daily check-in'">
      <!-- TEMP REFERRAL POPUP UI FOR TESTING - REMOVE/DISABLE AFTER TESTING -->
      <app-referral-test-popup *ngIf="isReferral && referralTestUiEnabled && referralEvent; else existingOverlay"
        [event]="referralEvent" [busy]="busy" [notice]="notice" (dismiss)="dismiss()"></app-referral-test-popup>
      <ng-template #existingOverlay>
      <app-streak-milestone *ngIf="isReward; else prompt" [days]="days" [celebrateProgress]="true"
        [celebrateOnOpen]="active === 'STREAK_MILESTONE'" [dailyCoins]="rewardDailyCoins" [milestoneCoins]="rewardMilestoneCoins"
        [restoreMode]="canRestore" [restoreCost]="restoreCost" [restoreDisabled]="busy" [restoring]="busy"
        [notice]="notice" (restore)="restore()"
        (continue)="dismiss()"></app-streak-milestone>
      <ng-template #prompt><section *ngIf="active === 'MOOD_PROMPT'" class="entry-mood-sheet" aria-labelledby="entry-mood-title">
        <header class="entry-mood-heading">
          <h2 id="entry-mood-title">How are you feeling now?</h2>
          <p>Select a mood to update your vibe.</p>
        </header>
        <mood-selector presentation="entry" (moodSaved)="moodSaved()"></mood-selector>
      </section></ng-template>
      </ng-template>
    </div>`,
  styles: [`
    .entry-backdrop { position:fixed; inset:0; z-index:10000; background:rgba(0,0,0,.35);
      display:flex; align-items:flex-end; justify-content:center; padding-top:12px; }
    .entry-backdrop--referral-received, .entry-backdrop--referral-joined { align-items:center; padding:12px 16px; }
    app-streak-milestone { width:min(100%,480px); max-height:calc(100dvh - 12px); overflow:auto; }
    .entry-mood-sheet { position:relative; box-sizing:border-box; width:min(100%,393px); padding:12px 16px max(12px,env(safe-area-inset-bottom));
      border-radius:44px 44px 0 0; overflow:hidden; display:flex; flex-direction:column; align-items:center; gap:12px;
      background:linear-gradient(180deg,#ebe6f5 0%,#fff 45.545%); color:#432477;
      box-shadow:inset 0 2px 2px .5px rgba(255,255,255,.5); font-family:var(--font-sans,'Nunito',sans-serif); }
    .entry-mood-heading { width:100%; padding:2px 28px 0; text-align:center; }
    .entry-mood-heading h2 { margin:0; color:#432477; font-size:20px; font-weight:700; line-height:27px; white-space:nowrap; }
    .entry-mood-heading p { margin:0; color:#432477; font-size:13px; font-weight:600; line-height:18px; }
    .entry-mood-sheet mood-selector { width:100%; }
    @media(max-width:350px) { .entry-mood-heading { padding-inline:20px; }
      .entry-mood-heading h2 { font-size:clamp(16px,5vw,20px); } }
  `]
})
export class DailyEntryComponent implements OnInit, OnChanges, OnDestroy {
  @Input() blocked = false;
  active: ApiOverlayType | null = null;
  message = '';
  days = 0;
  rewardDailyCoins = 5;
  rewardMilestoneCoins: number | null = null;
  busy = false;
  canRestore = false;
  restoreCost = 5;
  restoreToStreak: number | null = null;
  availableCoins: number | null = null;
  notice = '';
  readonly referralTestUiEnabled = ENABLE_REFERRAL_TEST_POPUP;
  referralEvent: PetMessageApiResponse | null = null;
  private referralBalance: Promise<number | null> | null = null;
  private rewardEventId: string | number | null = null;
  private destroyed = false;
  private rewardPill?: { startingBalance: number | null; set: (balance: number) => void; release: () => void };

  private holdRewardPill(): void {
    this.releaseRewardPill();
    if (!this.rewards) return;
    const count = document.querySelector<HTMLElement>('.coin-pill:has(.coin-pill-icon) > span, .parent-coin-pill > span');
    if (!count) return;
    const display = count.style.display;
    const digits = (count.textContent ?? '').trim().replace(/,/g, '');
    const animated = document.createElement('span');
    animated.textContent = count.textContent;
    count.after(animated);
    count.style.display = 'none';
    this.rewardPill = {
      startingBalance: /^\d+$/.test(digits) ? Number(digits) : null,
      set: balance => { animated.textContent = balance.toLocaleString('en-IN'); },
      release: () => { animated.remove(); count.style.display = display; },
    };
  }

  private releaseRewardPill(): void {
    this.rewardPill?.release();
    this.rewardPill = undefined;
  }
  private entryKey = '';
  private finishedKey = '';
  private lastAttempt = 0;
  private subscriptions = new Subscription();
  private backButtonSubscription?: Subscription;
  private listener?: PluginListenerHandle;
  private timer?: ReturnType<typeof setInterval>;
  private seen = new Set<string>();
  private skippedRewardClaims = new Set<string>();
  private wake = () => this.zone.run(() => { void this.check(); });

  constructor(private auth: AuthService, private api: PetMessageApiService,
    private streak: StreakRestoreApi, private router: Router, private zone: NgZone,
    private userService: UserService,
    @Optional() private notificationNavigation?: NotificationNavigationService,
    @Optional() private platform?: Platform,
    @Optional() private coins?: CoinService, @Optional() private rewards?: MicroRewardService) {}

  get isReward(): boolean { return this.active === 'DAILY_LOGIN' || this.active === 'STREAK_MILESTONE'; }
  get isReferral(): boolean { return isReferralOverlay(this.active); }
  get destinationOpening(): boolean { return this.notificationNavigation?.isOpeningDestination ?? false; }
  get mandatoryMoodOpen(): boolean { return this.active === 'MOOD_PROMPT' && !this.blocked && !this.destinationOpening; }

  @HostListener('document:keydown.escape', ['$event'])
  onEscape(event: KeyboardEvent): void {
    if (this.mandatoryMoodOpen) event.preventDefault();
  }

  ngOnChanges(): void { if (!this.blocked) this.wake(); }

  ngOnInit(): void {
    this.backButtonSubscription = this.platform?.backButton.subscribeWithPriority(1000, processNextHandler => {
      if (!this.mandatoryMoodOpen) processNextHandler();
    });
    this.subscriptions.add(this.router.events.subscribe(event => { if (event instanceof NavigationEnd) this.wake(); }));
    if (this.notificationNavigation) {
      this.subscriptions.add(this.notificationNavigation.destinationSettled$.subscribe(() => this.wake()));
    }
    this.subscriptions.add(this.auth.isAuthenticated$.subscribe(() => this.wake()));
    document.addEventListener('visibilitychange', this.wake);
    window.addEventListener('online', this.wake);
    window.addEventListener('family-monitoring-changed', this.wake);
    if (Capacitor.isNativePlatform()) {
      void App.addListener('appStateChange', state => { if (state.isActive) this.wake(); })
        .then(listener => { if (this.destroyed) void listener.remove(); else this.listener = listener; });
    }
    // Also handle midnight while the app remains in the foreground, and retry transient failures.
    this.timer = setInterval(this.wake, 30_000);
    this.wake();
  }

  private context(): string {
    const user = this.auth.getUserData();
    if (!this.auth.isLoggedIn() || !user || document.visibilityState === 'hidden') return '';
    // Let a tapped notification finish routing before presenting the daily overlay.
    if (this.router.navigated === false) return '';
    if (localStorage.getItem('family_parent_user_data')) return '';
    if (/\/(login|signup|sign-up|join-family|instructions-for|select-role|family-onboard)(\/|\?|$)/.test(this.router.url)) return '';
    const id = user.id ?? user.userId ?? this.auth.getUserId();
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return id ? `${id}:${date}` : '';
  }

  private marker(type: ApiOverlayType, key = this.entryKey, eventId?: string | number | null): string {
    if (isReferralOverlay(type)) return `superme_referral_seen_${key.split(':')[0]}:${type}:${eventId}`;
    const category = type === 'STREAK_MILESTONE' ? 'DAILY_LOGIN' : type;
    return `superme_entry_seen_${key}:${category}`;
  }
  private hasSeen(type: ApiOverlayType, eventId?: string | number | null): boolean {
    const marker = this.marker(type, this.entryKey, eventId);
    try {
      const [userId, date] = this.entryKey.split(':');
      const legacyRewardSeen = (type === 'DAILY_LOGIN' || type === 'STREAK_MILESTONE')
        && localStorage.getItem(`superme_daily_streak_seen_${userId}`) === date;
      return legacyRewardSeen || this.seen.has(marker) || localStorage.getItem(marker) === 'true';
    }
    catch { return this.seen.has(marker); }
  }
  private markSeen(type: ApiOverlayType, eventId?: string | number | null): void {
    const marker = this.marker(type, this.entryKey, eventId);
    this.seen.add(marker);
    try { localStorage.setItem(marker, 'true'); } catch { /* In-memory guard remains active. */ }
  }

  private claimSkipMarker(eventId: string | number): string {
    return `superme_reward_claim_skipped_${this.entryKey.split(':')[0]}:${eventId}`;
  }
  private hasSkippedClaim(eventId: string | number): boolean {
    const marker = this.claimSkipMarker(eventId);
    try { return this.skippedRewardClaims.has(marker) || localStorage.getItem(marker) === 'true'; }
    catch { return this.skippedRewardClaims.has(marker); }
  }
  private skipClaim(eventId: string | number): void {
    const marker = this.claimSkipMarker(eventId);
    this.skippedRewardClaims.add(marker);
    try { localStorage.setItem(marker, 'true'); } catch { /* In-memory guard remains active. */ }
  }

  async check(): Promise<void> {
    if (this.blocked) return;
    const key = this.context();
    if (key !== this.entryKey) { this.releaseRewardPill(); this.active = null; this.referralEvent = null; this.referralBalance = null; this.rewardEventId = null; this.entryKey = key; this.finishedKey = ''; this.lastAttempt = 0; }
    // New referrals can arrive after today's normal entry queue has finished.
    const retryInterval = key === this.finishedKey ? 30_000 : 10_000;
    if (!key || this.destinationOpening || this.busy || this.active || Date.now() - this.lastAttempt < retryInterval) return;
    this.busy = true;
    this.lastAttempt = Date.now();
    try {
      // Bounded drain: a stale server overlay or failed dismissal cannot create a request loop.
      for (let attempt = 0; attempt < 5; attempt++) {
        const response = await firstValueFrom(this.api.getHomeOverlay(true).pipe(timeout(15_000)));
        if (this.destroyed || this.blocked || this.context() !== key) return;
        // A tap can arrive while the read-only eligibility request is in flight.
        // Wait to claim/present any reward until its destination is on screen.
        if (this.destinationOpening) { this.lastAttempt = 0; return; }
        let type = response.hasOverlay ? response.overlayType : null;
        const isParent = String(this.auth.getUserData()?.relationship).toUpperCase() === 'PARENT';
        // Bonus coins are already celebrated by the reward/streak popup. Acknowledge
        // the queued overlay without showing a second Welcome sheet, then fetch the next.
        // Parents also skip other child/self daily prompts.
        if (isParent && type === 'MOOD_PROMPT' && this.hasSeen(type)) {
          this.finishedKey = key;
          return;
        }
        if (type === 'BONUS_COINS' || (isParent && type && type !== 'NONE' && !isReferralOverlay(type))) {
          await firstValueFrom(this.api.dismissHomeOverlay(type, undefined, true).pipe(timeout(15_000)));
          if (this.destroyed || this.blocked || this.context() !== key) { this.releaseRewardPill(); return; }
          this.markSeen(type);
          continue;
        }
        if (isParent && (!type || type === 'NONE')) {
          this.finishedKey = key;
          // The server may have credited today's login bonus during entry.
          if (this.coins) this.subscriptions.add(this.coins.loadAccountCoinHistory().subscribe({ error: () => {} }));
          return;
        }
        if (isReferralOverlay(type)) {
          if (response.eventId == null || !String(response.eventId).trim()) return;
          if (!this.referralTestUiEnabled || this.hasSeen(type, response.eventId)) {
            await firstValueFrom(this.api.dismissHomeOverlay(type, response.eventId).pipe(timeout(15_000)));
            if (this.destroyed || this.context() !== key) return;
            this.markSeen(type, response.eventId);
            continue;
          }
          this.referralEvent = response;
          this.notice = '';
          this.active = type;
          // The credit is already in the wallet. The session and streak balances
          // can be stale, so use the authenticated account's wallet for the animation.
          this.referralBalance = this.coins
            ? firstValueFrom(this.coins.loadAccountCoinHistory().pipe(timeout(5_000))).then(result => {
                const total = result?.totalCoins;
                if (typeof total !== 'number' && (typeof total !== 'string' || !total.trim())) return null;
                const balance = Number(total);
                return Number.isFinite(balance) && balance >= 0 ? balance : null;
              }).catch(() => null)
            : null;
          if (!isParent || !this.coins) {
            this.subscriptions.add(this.userService.refreshStats().subscribe({ error: () => {} }));
          }
          return;
        }
        if (!type || type === 'NONE') {
          // Only the account-level server overlay may authorize a reward popup.
          // A per-device login flag can replay the same reward on other devices.
          this.finishedKey = key;
          return;
        }
        if (this.hasSeen(type)) {
          await firstValueFrom(this.api.dismissHomeOverlay(type, response.eventId).pipe(timeout(15_000)));
          continue;
        }
        if (type === 'DAILY_LOGIN' || type === 'STREAK_MILESTONE') {
          // The GET is read-only: only the winner of the account-wide atomic claim
          // may present this reward. Never retry-and-show on an uncertain claim.
          if (response.eventId == null || !String(response.eventId).trim()) return;
          if (this.hasSkippedClaim(response.eventId)) { this.finishedKey = key; return; }
          this.holdRewardPill();
          let claim;
          try {
            claim = await firstValueFrom(this.api.claimRewardOverlay(response.eventId).pipe(timeout(15_000)));
          } catch { this.releaseRewardPill(); this.skipClaim(response.eventId); this.finishedKey = key; return; }
          if (this.destroyed || this.blocked || this.context() !== key) { this.releaseRewardPill(); return; }
          if (!claim.claimed || (claim.type !== 'DAILY_LOGIN' && claim.type !== 'STREAK_MILESTONE')
            || String(claim.eventId) !== String(response.eventId)) {
            this.releaseRewardPill();
            this.skipClaim(response.eventId);
            this.finishedKey = key;
            return;
          }
          type = claim.type;
          this.rewardEventId = claim.eventId;
          this.rewardDailyCoins = claim.dailyCoins ?? 5;
          this.rewardMilestoneCoins = claim.type === 'STREAK_MILESTONE' ? claim.milestoneCoins : null;
          let status;
          try {
            status = await firstValueFrom(this.streak.getStreakStatus(Number(key.split(':')[0])).pipe(timeout(15_000)));
          } catch {
            // The claim is already consumed; a status outage must not re-offer it.
            status = null;
          }
          if (this.destroyed || this.blocked || this.context() !== key) { this.releaseRewardPill(); return; }
          this.days = Number(claim.milestoneDay ?? status?.currentStreak ?? 0);
          this.canRestore = status?.canRestore ?? false;
          this.restoreCost = status?.restoreCost ?? 5;
          this.restoreToStreak = status?.restoreToStreak ?? null;
          this.availableCoins = status && Number.isFinite(Number(status.coins)) ? Number(status.coins) : null;
        }
        this.message = messageWithUsername(response.message || '', this.auth.getUserData());
        this.notice = '';
        this.active = type;
        if (this.isReward && this.availableCoins != null) {
          this.rewardPill?.set(Math.max(0, this.availableCoins - this.rewardDailyCoins - (this.rewardMilestoneCoins ?? 0)));
        }
        // A mood prompt is not complete until the user saves a mood. Keep it
        // eligible if the app is backgrounded before the selection is made.
        if (type !== 'MOOD_PROMPT') this.markSeen(type);
        return;
      }
    } catch { this.releaseRewardPill(); /* Do not mark the day checked on failure; next foreground/timer retries. */ }
    finally {
      this.busy = false;
      if (!this.destroyed && this.context() !== key) this.wake();
    }
  }

  async dismiss(): Promise<void> {
    await this.dismissActive(false);
  }

  private async dismissActive(moodSaved: boolean): Promise<void> {
    const type = this.active;
    if (!type || this.busy) return;
    // The server's MOOD_PROMPT is the required daily check-in. Only the
    // selector's successful moodSaved event may consume it.
    if (type === 'MOOD_PROMPT' && !moodSaved) return;
    const key = this.entryKey;
    const user = this.auth.getUserData();
    const referral = isReferralOverlay(type);
    const coins = referral ? Number(this.referralEvent?.amount)
      : this.isReward ? Number(this.rewardDailyCoins) + Number(this.rewardMilestoneCoins ?? 0) : 0;
    if (coins > 0) this.rewards?.unlockSound();
    const playReward = async (referralTotal?: number) => {
      if (!(coins > 0) || !this.rewards || this.destroyed || this.context() !== key) return;
      const origin = new DOMRect(window.innerWidth / 2, window.innerHeight / 2, 0, 0);
      const creditedTotal = referralTotal ?? this.availableCoins;
      let balance = creditedTotal != null ? Math.max(0, creditedTotal - coins)
        : this.rewardPill?.startingBalance ?? Math.max(0, (Number(user?.coins) || 0) - coins);
      this.rewardPill?.set(balance);
      await this.rewards.celebrate({
        from: origin, coins, balance,
        onCoinLanded: (_index, amount) => { balance += amount; this.rewardPill?.set(balance); },
        screenCoin: document.querySelector<HTMLElement>('.coin-pill-icon, .parent-coin-pill img'),
        pill: referral ? 'auto' : 'screen', confetti: false,
      }).catch(() => undefined);
    };
    if (isReferralOverlay(type)) {
      const eventId = this.referralEvent?.eventId;
      this.busy = true;
      this.notice = '';
      try {
        await firstValueFrom(this.api.dismissHomeOverlay(type, eventId).pipe(timeout(15_000)));
        if (this.destroyed || this.context() !== key) return;
        const balance = coins > 0 && this.rewards ? await this.referralBalance : null;
        if (this.destroyed || this.context() !== key) return;
        this.markSeen(type, eventId);
        this.active = null;
        this.referralEvent = null;
        this.referralBalance = null;
        // If the wallet total is unavailable, close the popup without a misleading count-up.
        if (balance != null && balance >= coins) await playReward(balance);
      } catch {
        if (this.context() === key) this.notice = 'Couldn’t close this celebration. Please try again.';
      } finally {
        this.busy = false;
        this.lastAttempt = 0;
        if (!this.destroyed && (!this.active || this.context() !== key)) void this.check();
      }
      return;
    }
    if (type === 'MOOD_PROMPT') this.markSeen(type);
    this.active = null;
    this.busy = true;
    try { await firstValueFrom(this.api.dismissHomeOverlay(type, this.rewardEventId).pipe(timeout(15_000))); }
    catch { /* Presentation receipt prevents a repeat; retry consumption on the next check. */ }
    finally {
      await playReward();
      this.releaseRewardPill();
      this.rewardEventId = null;
      this.busy = false;
      this.lastAttempt = 0;
      if (!this.destroyed && this.context() === key) void this.check();
    }
  }

  moodSaved(): void { void this.dismissActive(true); }

  async restore(): Promise<void> {
    if (this.busy || !this.canRestore) return;
    const key = this.entryKey;
    this.busy = true;
    try {
      const result = await firstValueFrom(this.streak.postRestoreStreak(Number(key.split(':')[0])).pipe(timeout(15_000)));
      if (this.destroyed || this.context() !== key) return;
      const restoredStreak = result.currentStreak ?? this.restoreToStreak;
      const remainingCoins = result.coins ?? result.userCoins
        ?? (this.availableCoins == null ? null : Math.max(0, this.availableCoins - this.restoreCost));
      if (restoredStreak != null) {
        this.days = Number(restoredStreak);
        this.userService.updateStreakAfterRestore(this.days, remainingCoins);
      }
      this.canRestore = false;
      this.notice = 'Streak restored!';
    } catch { this.notice = 'Unable to restore your streak. Please try again.'; }
    finally { this.busy = false; }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.releaseRewardPill();
    this.subscriptions.unsubscribe();
    this.backButtonSubscription?.unsubscribe();
    if (this.timer) clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.wake);
    window.removeEventListener('online', this.wake);
    window.removeEventListener('family-monitoring-changed', this.wake);
    void this.listener?.remove();
  }
}
