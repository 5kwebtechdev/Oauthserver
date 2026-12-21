import { MicroRewardService } from "src/app/core/services/micro-reward/micro-reward.service";
import { secureTemporaryStorage as sessionStorage } from '../../core/storage/session-storage';
import { sessionStorageAdapter as localStorage } from '../../core/storage/session-storage';
import { Component, OnInit, OnDestroy, ViewChild, inject } from '@angular/core';
import { NotificationNavigationService } from '../../core/services/notification-navigation.service';
import { NotificationUnreadService } from '../../core/services/notification-unread.service';
import { HomeMoodHeaderComponent, HomeMood, normalizeHomeMood } from '../../core/components/home-mood-header/home-mood-header.component';
import { isBirthdayToday } from './birthday-date';
import { BirthdayPopupStatusService } from '../../core/services/birthday-popup-status.service';
import { CoinApi } from '../../core/api/coin.api';
import { CoinLeaderboardService } from '../../core/services/coin-leaderboard.service';
import { displayName } from '../../core/models/display-name';
import { greetingUsername, homeGreetingName, messageWithUsername } from '../../core/models/greeting-username';
import { CommonModule } from "@angular/common";
import { HttpClient } from '@angular/common/http';
import { ModalController, Platform, RefresherCustomEvent } from '@ionic/angular';
import { Router, RouterModule } from '@angular/router';
import { StreakRestoreApi, StreakStatus, StreakStatusDay } from '../../core/api/streak-restore.api';
import { StreakRestoreModalComponent } from '../../core/components/streak-restore/streak-restore-modal.component';
import { StreakMilestoneComponent } from '../../core/components/streak-milestone/streak-milestone.component';
import { ActivityCardComponent } from "../../core/components/activity-section/activity-card/activity-card.component";
import { isHomePersonalEvent, isHomePlannerSchedule } from '../../core/components/activity-section/home-calendar-kind';
import { LearningSectionComponent } from "../../core/components/learning-section/learning-section.component";
import { AdBannerComponent } from '../../core/components/ad-banner/ad-banner.component';
import { TutorCardComponent } from "../../core/components/tutor-section/tutor-card/tutor-card.component";

import { AcademySectionComponent } from "../../core/components/academy-section/academy-section.component";
import { IonicModule } from "@ionic/angular";
import { SupermeInputsModule } from "../../core/components/superme-inputs/superme-inputs.module";
import { MoodSelectorComponent } from "../../core/components/mood-selector/mood-selector.component";
import { DayStreak } from "../../core/components/week-streak-section/week-streak-section.component";
import { ReelPreviewSectionComponent } from "../../core/components/reel-section/reel-preview/reel-preview.component";
import { QuickAccessSectionComponent } from "../../core/components/quick-access-section/quick-access-section.component";
import { SupermePetComponent } from '../../core/components/superme-pet/superme-pet.component';

import { FooterComponent } from '../../core/components/footer/footer.component';
import { DashboardWebFooterComponent } from '../../core/components/dashboard-web-footer/dashboard-web-footer.component';
import { SkeletonImageComponent } from '../../core/components/skeleton-image/skeleton-image.component';
import { PetMessagesService, PetMessage, PetMood } from '../../core/services/pet-messages.service';
import { PetMessageApiService, ApiOverlayType } from '../../core/services/pet-message-api.service';
import { UserService } from '../../core/services/user.service';
import { HabitService } from '../../core/components/activity-section/habit.service';
import { Habit } from '../../core/components/activity-section/habit.types';
import { TaskApi } from '../../core/api/task.api';
import { HabitApi } from '../../core/api/habit.api';
import { CalendarService } from '../../core/services/calendar.service';
import { HabitButtonLogicService } from '../../core/components/activity-section/habit-button-logic.service';
import { AuthService } from '../../core/services/auth.service';
import { ChildSelfImageService } from '../../core/services/child-self-image.service';
import { CustomToastService, Toast } from '../../core/services/custom-toast.service';
import { RefreshService } from '../../core/services/refresh.service';
import { Observable, Subject, catchError, forkJoin, of } from 'rxjs';
import { debounceTime, takeUntil } from 'rxjs/operators';
import { MoodService } from '../../core/services/mood.service';
import { MoodTransition } from '../../core/models/mood.model';
import { PetAgeService } from '../../core/services/pet-age.service';
import { environment } from '../../../environments/environment';

type MoodBalanceKey = 'good' | 'okay' | 'tough' | 'hard';

interface MoodBalanceSegment {
  key: MoodBalanceKey;
  label: string;
  value: number;
  color: string;
}

interface SelfMetric {
  label: string;
  value: number;
  displayValue: string;
  color: string;
  status: string;
}

type HomeTimePeriod = 'morning' | 'evening' | 'night';

@Component({
  selector: 'app-user-dashboard',
  templateUrl: './user-dashboard.component.html',
  styleUrls: ['./user-dashboard.component.scss'],
  standalone: true,
  imports: [
    CommonModule,
    StreakMilestoneComponent,
    RouterModule,
    ActivityCardComponent,
    AdBannerComponent,
    LearningSectionComponent,
    TutorCardComponent,
    AcademySectionComponent,
    IonicModule,
    MoodSelectorComponent,
    HomeMoodHeaderComponent,
    // WeekStreakSectionComponent is intentionally disabled with its template section.
    ReelPreviewSectionComponent,
    QuickAccessSectionComponent,
    SupermeInputsModule,
    SupermePetComponent,
    FooterComponent,
    DashboardWebFooterComponent,
    SkeletonImageComponent,
  ]
})
export class UserDashboardComponent implements OnInit, OnDestroy {

  @ViewChild(ActivityCardComponent) activityCard?: ActivityCardComponent;
  @ViewChild(LearningSectionComponent) learningSection?: LearningSectionComponent;
  @ViewChild(ReelPreviewSectionComponent) reelPreview?: ReelPreviewSectionComponent;
  @ViewChild(AcademySectionComponent) academySection?: AcademySectionComponent;

  // Minimal properties used by the template
  public userName = '';
  public headerName = 'there';
  public userAvatarUrl: string | null = null;
  public avatarImageName: string | null = null;
  public userCoins: number = 0;
  readonly homeBalanceDuringReward = inject(MicroRewardService).homeBalanceDuringReward;
  public unreadNotificationCount = 0;
  public userStreaks: number = 0;
  public loginStreakDays: number | null = null;
  public userDays: number = 0;
  public userBadges: number = 0;
  public homeLeaderboardRank: number | null = null;
  private homeLeaderboardUserId = '';
  private homeLeaderboardRequestId = 0;
  public homeTimePeriod: HomeTimePeriod = 'morning';

  public get greetingPeriod(): string {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good Morning';
    if (hour < 17) return 'Good Afternoon';
    return 'Good Evening';
  }

  // currently selected mood
  public selectedMood: string | null = null;
  public homeHeaderMood: HomeMood | null = null;
  public birthdayToday = false;
  public showBirthdayDialog = false;
  public birthdayGiftClaiming = false;
  public birthdayGiftAwarded = false;
  public birthdayGiftAlreadyClaimed = false;
  public birthdayGiftUnavailable = false;
  public birthdayGiftClaimError = false;
  private birthdayDob: unknown = null;
  private birthdayUserId = '';
  private birthdayDateTimer: ReturnType<typeof setTimeout> | null = null;
  @ViewChild('homeMoodSelector') private homeMoodSelector?: MoodSelectorComponent;
  protected headerMoodUserId = '';
  private headerMoodDate = '';
  // Pet message and mood
  public currentPetMessage: PetMessage | undefined = undefined;
  public petMood: PetMood | 'anger' = 'happy';

  // ── Home-screen overlays (PRD: bonus coins, daily login, mood prompt, streak milestone) ──
  activeOverlay: 'bonus-coins' | 'mood-prompt' | 'daily-login' | 'streak-milestone' | null = null;
  overlayMessage = '';
  overlayPetMood: PetMood = 'happy';
  private overlayQueue: Array<'bonus-coins' | 'mood-prompt' | 'daily-login' | 'streak-milestone'> = [];
  private overlayQueueBuilt = false;

  // Figma daily streak popup. It is shown only after fresh/cached API stats
  // confirm an active streak and after the existing home overlay flow finishes.
  public showDailyStreakPopup = false;
  public currentStreakDayIndex = new Date().getDay();
  public readonly streakWeekdayNames = [
    'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'
  ];
  private dailyStreakEligible = false;
  public streakStatusResolved = false;
  private streakContinuityConfirmed = false;
  private homeOverlayFlowComplete = false;
  private dailyStreakShownDateThisSession: string | null = null;

  // Recent habits and tasks
  public recentHabits: Habit[] = [];
  public glanceDailyData: { habits: any[]; tasks: any[]; planners: any[] } | null = null;
  public glanceLoading = true;
  public glanceLoadError = false;
  private glanceRequestId = 0;
  public recentTasks: any[] = [];
  public recentTimetables: any[] = [];

  // Completion data
  public totalTasks: number = 0;
  public totalTasksCompleted: number = 0;
  public taskCompletionRate: number = 0;
  public totalHabits: number = 0;
  public totalHabitsCompleted: number = 0;
  public habitCompletionRate: number = 0;
  public totalTimetables: number = 0;
  public awaitingTasks: number = 0;
  public awaitingHabits: number = 0;
  public weekStreakDays: DayStreak[] = [];
  private streakStatusDays: StreakStatusDay[] | null = null;
  public nextMilestoneDay: number | null = null;
  public nextMilestoneCoins: number | null = null;
  public daysToNextMilestone: number | null = null;

  // Insights — "This Week's Performance" + Mood Balance, same widget the
  // Parent Home Screen shows about a selected child, scoped here to the
  // logged-in user's own data (no forUserId passed to the API calls).
  public completionRate: number = 0;
  public consistencyRate: number = 0;
  public improvementRate: number = 0;
  public appScore: number = 0;
  public performanceLoading = false;
  public moodBalanceLoading = false;
  public moodBalance: MoodBalanceSegment[] = this.createEmptyMoodBalance();
  public statsUpdatedAt = new Date();
  private moodBalanceRequestId = 0;

  // Family connected acknowledgment popup
  showFamilyAck = false;
  familyAckRole = '';

  // Streak restore banner
  canRestoreStreak = false;
  restoreToStreak: number | null = null;
  restoreCost = 5;
  isStreakRestoring = false;

  // Observable for shared toast service
  toast$: Observable<Toast | null>;

  // Subject for cleanup
  private destroy$ = new Subject<void>();
  private notificationNavigation = inject(NotificationNavigationService);
  private notificationUnread = inject(NotificationUnreadService);
  private platform = inject(Platform);
  private refreshScheduled$ = new Subject<void>();
  private hasEnteredDashboard = false;
  private homeTimeChangeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly homePeriodBackgrounds = [
    'assets/Images-Thumbnails/HeaderV2.webp',
    'assets/Images-Thumbnails/HeaderV2-evening.webp',
    'assets/Images-Thumbnails/HeaderV2-night.webp'
  ];
  private readonly handleHomeVisibilityChange = (): void => {
    if (document.visibilityState === 'visible') {
      this.activityCard?.switchTab('all');
      this.syncHomeTimePeriod();
      this.syncBirthdayState();
      this.refreshWeekStreakDays();
      this.maybeShowDailyStreakPopup();
    }
  };
  private readonly handleHomeWindowFocus = (): void => {
    this.activityCard?.switchTab('all');
    this.syncHomeTimePeriod();
    this.syncBirthdayState();
    this.refreshWeekStreakDays();
    this.maybeShowDailyStreakPopup();
  };

  constructor(
    private modalCtrl: ModalController,
    private http: HttpClient,
    private router: Router,
    private petMessagesService: PetMessagesService,
    private userService: UserService,
    private habitService: HabitService,
    private taskApi: TaskApi,
    private habitApi: HabitApi,
    private calendarService: CalendarService,
    private buttonLogic: HabitButtonLogicService,
    private authService: AuthService,
    private childSelfImageService: ChildSelfImageService,
    private toastService: CustomToastService,
    private refreshService: RefreshService,
    private streakRestoreApi: StreakRestoreApi,
    private petMessageApi: PetMessageApiService,
    private moodService: MoodService,
    private petAgeService: PetAgeService,
    private birthdayPopupStatus: BirthdayPopupStatusService,
    private coinApi: CoinApi,
    private coinLeaderboard: CoinLeaderboardService
  ) {
    this.toast$ = this.toastService.toast$;
  }

  /** Panda alone uses the larger, bottom-attached Figma placement on Home. */
  get isHomePanda(): boolean {
    return this.petAgeService.getCurrentPetType() === 'panda';
  }

  get performanceMetrics(): SelfMetric[] {
    return [
      this.buildMetric('Completion Rate', this.completionRate, `${this.clampPercentage(this.completionRate)}%`),
      this.buildMetric('Consistency Rate', this.consistencyRate, `${this.clampPercentage(this.consistencyRate)}%`),
      this.buildMetric(
        'Improvement Rate',
        Math.abs(this.improvementRate),
        `${this.improvementRate > 0 ? '+' : ''}${Math.round(this.improvementRate)}%`
      ),
      this.buildMetric('App’s Score', this.appScore, `${Math.round(this.appScore)}`)
    ];
  }

  get aiInsight(): string {
    if (this.appScore >= 80) {
      return 'You’re showing strong and consistent progress this week.';
    }
    if (this.appScore >= 60) {
      return 'You’re doing reasonably well, though there’s room to tighten one or two areas.';
    }
    return 'You may benefit from a little extra support and a simpler daily plan this week.';
  }

  get statsUpdatedLabel(): string {
    return this.statsUpdatedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  private clampPercentage(value: number): number {
    if (!Number.isFinite(Number(value))) return 0;
    return Math.min(100, Math.max(0, Math.round(Number(value))));
  }

  /** PRD color logic: Red 0-59, Yellow 60-79, Green 80-100 */
  private getMetricColor(value: number): string {
    if (value >= 80) return '#4CAF50';
    if (value >= 60) return '#F0AD4E';
    return '#E74C3C';
  }

  private buildMetric(label: string, value: number, displayValue: string): SelfMetric {
    const normalizedValue = this.clampPercentage(value);
    const isNegativeImprovement = label === 'Improvement Rate' && this.improvementRate < 0;
    return {
      label,
      value: normalizedValue,
      displayValue,
      color: this.getMetricColor(isNegativeImprovement ? -1 : normalizedValue),
      status: isNegativeImprovement
        ? 'Needs Improvement'
        : normalizedValue >= 80
        ? 'Great progress !'
        : normalizedValue >= 60
          ? 'Attention Needed'
          : 'Needs Improvement'
    };
  }

  private createEmptyMoodBalance(): MoodBalanceSegment[] {
    return [
      { key: 'good', label: 'Good', value: 0, color: '#4CAF50' },
      { key: 'okay', label: 'Okay', value: 0, color: '#F0AD4E' },
      { key: 'tough', label: 'Tough', value: 0, color: '#EE6621' },
      { key: 'hard', label: 'Hard', value: 0, color: '#BB2124' }
    ];
  }

  private calculateMoodBalance(transitions: MoodTransition[]): MoodBalanceSegment[] {
    const counts: Record<MoodBalanceKey, number> = { good: 0, okay: 0, tough: 0, hard: 0 };

    transitions.forEach(item => {
      counts[this.mapMoodBalanceKey(item.toMood || item.fromMood)] += 1;
    });

    const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
    const base = this.createEmptyMoodBalance();
    if (total === 0) return base;

    let assigned = 0;
    return base.map((segment, index) => {
      const isLast = index === base.length - 1;
      const value = isLast
        ? Math.max(0, 100 - assigned)
        : Math.round((counts[segment.key] / total) * 100);
      assigned += value;
      return { ...segment, value };
    });
  }

  private mapMoodBalanceKey(mood: string): MoodBalanceKey {
    const normalized = String(mood || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
    if (/(angry|upset|frustrated|very sad|terrible|hard)/.test(normalized)) return 'hard';
    if (/(sad|nervous|anxious|worried|tough)/.test(normalized)) return 'tough';
    if (/(neutral|okay|calm|fine)/.test(normalized)) return 'okay';
    return 'good';
  }

  /** Load this user's own performance stats (no forUserId — self-scoped by the auth token). */
  private loadInsightStats(): void {
    this.performanceLoading = true;
    this.moodService.getVibesDisplay()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (data) => {
          const d = Array.isArray(data) && data.length ? data[0] : null;
          if (d) {
            this.completionRate = Math.round(d.completionRate || 0);
            this.consistencyRate = Math.round(d.consistencyRate || 0);
            this.improvementRate = Math.round(d.improvementRate || 0);
            this.appScore = Math.round(d.appScore || 0);
            this.statsUpdatedAt = new Date();
          }
          this.performanceLoading = false;
        },
        error: () => {
          this.performanceLoading = false;
        }
      });
  }

  /** Load this user's own mood balance for the last 7 days (self-scoped). */
  private loadInsightMoodBalance(): void {
    const requestId = ++this.moodBalanceRequestId;
    this.moodBalanceLoading = true;
    const now = new Date();
    const previousMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    forkJoin([
      this.moodService.getMoodTransitionsMonthly(now.getFullYear(), now.getMonth() + 1)
        .pipe(catchError(() => of([] as MoodTransition[]))),
      this.moodService.getMoodTransitionsMonthly(previousMonth.getFullYear(), previousMonth.getMonth() + 1)
        .pipe(catchError(() => of([] as MoodTransition[])))
    ])
      .pipe(takeUntil(this.destroy$))
      .subscribe(([current, previous]) => {
        if (requestId !== this.moodBalanceRequestId) return;
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setHours(0, 0, 0, 0);
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);

        const transitions = [...previous, ...current].filter(item => {
          const date = new Date(`${item.date}T00:00:00`);
          return Number.isFinite(date.getTime()) && date >= sevenDaysAgo && date <= now;
        });

        this.moodBalance = this.calculateMoodBalance(transitions);
        this.moodBalanceLoading = false;
      });
  }

  openInsights(): void {
    this.router.navigate(['/authed/analytics']);
  }

  dismissFamilyAck(): void {
    this.showFamilyAck = false;
    this.maybeShowDailyStreakPopup();
  }

  dismissBirthdayDialog(): void {
    this.showBirthdayDialog = false;
  }

  retryBirthdayGiftClaim(): void {
    const userId = Number(this.birthdayUserId);
    if (Number.isSafeInteger(userId) && userId > 0) this.claimBirthdayGift(userId);
  }

  private claimBirthdayGift(userId: number): void {
    if (this.birthdayGiftClaiming || this.birthdayGiftAwarded || this.birthdayGiftAlreadyClaimed) return;
    this.birthdayGiftClaiming = true;
    this.birthdayGiftClaimError = false;
    this.coinApi.claimBirthdayGift().pipe(takeUntil(this.destroy$)).subscribe({
      next: result => {
        if (this.birthdayUserId !== String(userId)) return;
        this.birthdayGiftClaiming = false;
        if (result.userId !== userId) {
          this.birthdayGiftClaimError = true;
          return;
        }
        if (result.awarded && result.reason === 'AWARDED') {
          this.birthdayGiftAwarded = true;
        } else if (!result.awarded && result.reason === 'ALREADY_CLAIMED_THIS_YEAR') {
          this.birthdayGiftAlreadyClaimed = true;
        } else if (!result.awarded && result.reason === 'NOT_BIRTHDAY') {
          this.birthdayGiftUnavailable = true;
          return;
        } else {
          this.birthdayGiftClaimError = true;
          return;
        }
        // The response balance is authoritative, including for idempotent retries.
        if (Number.isFinite(result.balance) && result.balance >= 0) {
          this.userService.updateCoinBalance(result.balance);
          this.authService.updateUserData({ coins: result.balance });
          this.userCoins = result.balance;
        }
      },
      error: () => {
        if (this.birthdayUserId !== String(userId)) return;
        this.birthdayGiftClaiming = false;
        this.birthdayGiftClaimError = true;
      }
    });
  }

  private syncBirthdayState(): void {
    const now = new Date();
    this.birthdayToday = isBirthdayToday(this.birthdayDob, now);
    if (this.birthdayDateTimer) clearTimeout(this.birthdayDateTimer);
    const midnight = new Date(now);
    midnight.setDate(now.getDate() + 1);
    midnight.setHours(0, 0, 0, 0);
    this.birthdayDateTimer = setTimeout(() => this.syncBirthdayState(), Math.max(1000, midnight.getTime() - now.getTime() + 1000));
  }

  async openNotes() {
    // Navigate to the notes home page instead of opening the Notes modal
    this.router.navigate(['/authed/notes']);
  }

  readonly visibleHomeSections = new Set<string>();
  private homeSectionObserver?: IntersectionObserver;
  private homeEntryFrame = 0;
  private homeEntryReady = false;

  ngAfterViewChecked(): void {
    if (this.homeEntryReady || this.homeEntryFrame) return;
    const dashboard = document.querySelector('app-user-dashboard:not(.ion-page-hidden)');
    if (!dashboard) return;

    // Wait for Home to paint so daily entry can start while activities load.
    this.homeEntryFrame = requestAnimationFrame(() => {
      this.homeEntryFrame = requestAnimationFrame(() => {
        this.homeEntryFrame = 0;
        if (dashboard.classList.contains('ion-page-hidden')) return;
        this.homeEntryReady = true;
        dashboard.setAttribute('data-home-ready', 'true');
        window.dispatchEvent(new Event('superme:home-ready'));

        const sections = dashboard.querySelectorAll<HTMLElement>('[data-home-section]');
        if (typeof IntersectionObserver !== 'function') {
          sections.forEach(section => this.visibleHomeSections.add(section.dataset['homeSection']!));
          return;
        }
        this.homeSectionObserver = new IntersectionObserver(entries => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            this.visibleHomeSections.add((entry.target as HTMLElement).dataset['homeSection']!);
            this.homeSectionObserver?.unobserve(entry.target);
          }
        }, { rootMargin: '160px 0px' });
        sections.forEach(section => this.homeSectionObserver?.observe(section));
      });
    });
  }

  ngOnInit() {
    this.notificationUnread.count$.pipe(takeUntil(this.destroy$)).subscribe(count => this.unreadNotificationCount = count);
    this.notificationNavigation.changed$.pipe(takeUntil(this.destroy$)).subscribe(() => this.refreshUnreadNotificationCount());
    this.platform.resume.pipe(takeUntil(this.destroy$)).subscribe(() => this.refreshUnreadNotificationCount());
    // Check if the current user is a parent and redirect if needed
    if (this.authService.isParentUser()) {
      this.router.navigate(['/authed/parent-account'], { replaceUrl: true });
      return;
    }

    this.refreshUnreadNotificationCount();

    // global.scss caps every ion-page/ion-router-outlet to a readable content
    // width (see body.onboarding-active for the same pattern) — this page's
    // web layout builds its own wider container internally (bp.web-container),
    // so it opts out of that generic cap for as long as it's active.
    document.body.classList.add('dashboard-web-view');

    this.startHomeTimeSync();

    // Check for family connected acknowledgment
    try {
      const rawAck = sessionStorage.getItem('family_connected_ack');
      if (rawAck) {
        sessionStorage.removeItem('family_connected_ack');
        const ack = JSON.parse(rawAck) as { source?: string; role?: string };
        if (ack.source === 'self-role-switch' && (ack.role === 'Parent' || ack.role === 'Child')) {
          this.familyAckRole = ack.role;
          this.showFamilyAck = true;
        }
      }
    } catch {}

    // Subscribe to user data changes from AuthService (primary source of truth)
    // This will update the UI whenever user data is modified (e.g., from edit-profile)
    this.authService.userData$
      .pipe(takeUntil(this.destroy$))
      .subscribe(userData => {
        this.birthdayDob = userData?.dateOfBirth ?? userData?.dob ?? userData?.birthDate ?? null;
        const popupUserId = Number(userData?.userId ?? userData?.id ?? userData?.memberId ?? this.authService.getUserId());
        const previousPopupUserId = this.birthdayUserId;
        this.birthdayUserId = Number.isSafeInteger(popupUserId) && popupUserId > 0 ? String(popupUserId) : '';
        this.syncBirthdayState();
        if (this.birthdayUserId && this.birthdayUserId !== previousPopupUserId) {
          this.showBirthdayDialog = false;
          this.birthdayGiftClaiming = false;
          this.birthdayGiftAwarded = false;
          this.birthdayGiftAlreadyClaimed = false;
          this.birthdayGiftUnavailable = false;
          this.birthdayGiftClaimError = false;
          this.birthdayPopupStatus.checkOnce(popupUserId)
            .pipe(takeUntil(this.destroy$))
            .subscribe(shouldShow => {
              if (shouldShow && this.birthdayUserId === String(popupUserId)
                && this.birthdayPopupStatus.consume(popupUserId)) {
                this.showBirthdayDialog = true;
                this.claimBirthdayGift(popupUserId);
              }
            });
        }
        const moodUserId = String(userData?.userId ?? userData?.id ?? userData?.memberId ?? '');
        const rankUserId = userData ? String(userData?.userId ?? userData?.id ?? userData?.memberId ?? this.authService.getUserId() ?? '') : '';
        if (rankUserId !== this.homeLeaderboardUserId) {
          this.homeLeaderboardUserId = rankUserId;
          this.homeLeaderboardRank = null;
          if (rankUserId) this.loadHomeLeaderboardRank();
        }
        if (moodUserId !== this.headerMoodUserId) {
          this.headerMoodUserId = moodUserId;
          this.homeHeaderMood = null;
          this.headerMoodDate = this.getLocalDateKey(new Date());
          try {
            if (moodUserId) this.homeHeaderMood = normalizeHomeMood(localStorage.getItem(`home_last_mood_${moodUserId}_${this.headerMoodDate}`));
          } catch { /* The API still supplies mood when storage is unavailable. */ }
        }
        if (userData) {
          console.log('[UserDashboard] User data updated from AuthService:', userData.name);
          this.userName = this.resolveGreetingUsername(userData);
          this.headerName = homeGreetingName(userData);

          // The avatar is resolved only from the logged-in user's API/stored profile.
          const resolved = this.childSelfImageService.resolveAvatarFromUser(userData);
          this.userAvatarUrl = resolved.url || null;
          this.avatarImageName = resolved.alt || null;

          // A profile refresh can supply createdDateTime after the dashboard
          // initially renders. Rebuild the week so dates before account
          // creation are immediately shown as neutral instead of missed.
          this.refreshWeekStreakDays();
        }
      });

    // Keep the Home coin header in sync with purchases/unlocks completed on
    // other screens. UserService publishes the shared stats cache immediately.
    this.userService.stats$
      .pipe(takeUntil(this.destroy$))
      .subscribe(stats => {
        if (!stats) return;
        const coinsChanged = this.userCoins !== stats.coins;
        this.userCoins = stats.coins;
        this.userStreaks = stats.streaks;
        this.userDays = stats.days;
        this.userBadges = stats.badges;
        if (coinsChanged && this.hasEnteredDashboard) this.loadHomeLeaderboardRank();
      });

    // A secondary cache must never replace the active account's identity.
    this.userService.getUserProfile$()
      .pipe(takeUntil(this.destroy$))
      .subscribe(profile => {
        const activeUser = this.authService.getUserData();
        const activeId = activeUser?.userId ?? activeUser?.id ?? activeUser?.memberId;
        if (profile && activeId != null && String(profile.userId) === String(activeId)) {
          const profileUsername = this.resolveGreetingUsername(profile);
          const profileHeaderName = homeGreetingName(profile);
          if (!String(activeUser?.username ?? activeUser?.userName ?? '').trim()
            && profileHeaderName !== 'there') {
            this.headerName = profileHeaderName;
          }
          if (!String(activeUser?.username ?? activeUser?.userName ?? '').trim() && profileUsername !== 'there') {
            this.userName = String(profileUsername).trim();
          } else if (!this.userName) {
            this.userName = this.resolveGreetingUsername(profile);
          }
          if (!this.userAvatarUrl && profile.avatarUrl) {
            this.userAvatarUrl = profile.avatarUrl;
          }
        }
      });

    this.refreshWeekStreakDays();

    // Fetch user stats (coins, streaks, badges, etc.) from backend
    this.loadUserStats();

    // Insights — "This Week's Performance" + Mood Balance, self-scoped

    // Fallback: show overlays even if stats API is slow (buildOverlayQueue guards against double-run)
    setTimeout(() => this.buildOverlayQueue(), 2000);

    // Check if streak restore is available
    this.checkStreakRestore();

    // Load recent habits and tasks
    this.loadRecentHabitsAndTasks();

    // Subscribe to habit/task changes and reload data with debounce to prevent multiple rapid calls
    this.refreshScheduled$
      .pipe(
        debounceTime(300), // Wait 300ms after last change before refreshing
        takeUntil(this.destroy$)
      )
      .subscribe(() => {
        console.log('[UserDashboard] Data changed, reloading (debounced)...');
        // Clear calendar cache to ensure fresh data
        const today = new Date();
        const formatted = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
        this.calendarService.clearCache(formatted, 'day');
        this.loadRecentHabitsAndTasks(true); // Force reload from API
        this.loadUserStats();
      });

    // Trigger the debounced refresh when data changes
    this.habitService.dataChanged$
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.refreshScheduled$.next();
      });

    // Register with global pull-to-refresh service
    this.refreshService.registerRefreshHandler('UserDashboard', () => this.onGlobalRefresh());

    // Initialize pet message (will update with real counts after API loads)
    this.currentPetMessage = this.petMessagesService.getMessage('home', {
      userName: this.userName,
      tasksCount: this.awaitingTasks,
      habitsCount: this.awaitingHabits,
      streakDays: this.userStreaks
    });
    this.petMood = this.currentPetMessage.mood;
  }

  ionViewWillEnter(): void {
    // Ionic caches the dashboard, so a tab selected before navigating away or
    // backgrounding the app can otherwise remain active on the next app open.
    this.activityCard?.switchTab('all');
    this.syncHomeTimePeriod();
    this.refreshWeekStreakDays();
    this.maybeShowDailyStreakPopup();

    // Ionic keeps the dashboard component alive while the planner form is
    // pushed on top of it. Reload the day when this cached view becomes active
    // again so a newly-created planner and its count are visible immediately.
    // The initial entry is already loaded by ngOnInit, so avoid a duplicate
    // request on first render.
    if (this.hasEnteredDashboard) {
      this.loadHomeLeaderboardRank();
      this.refreshUnreadNotificationCount();
      this.loadRecentHabitsAndTasks(true);
      this.learningSection?.refreshFromApi();
      this.academySection?.refreshFromApi();
      this.reelPreview?.refreshFromApi();
    }
    this.hasEnteredDashboard = true;
  }

  private loadHomeLeaderboardRank(): void {
    const requestId = ++this.homeLeaderboardRequestId;
    const userId = this.homeLeaderboardUserId;
    if (!userId || this.authService.isParentUser()) return;
    this.coinLeaderboard.getLeaderboard('GLOBAL', 0, 1)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: result => {
          if (requestId !== this.homeLeaderboardRequestId || userId !== this.homeLeaderboardUserId) return;
          const rank = result?.currentUser?.rank;
          this.homeLeaderboardRank = typeof rank === 'number' && Number.isInteger(rank) && rank > 0 ? rank : null;
        },
        error: () => {
          if (requestId === this.homeLeaderboardRequestId && userId === this.homeLeaderboardUserId) {
            this.homeLeaderboardRank = null;
          }
        }
      });
  }

  private refreshUnreadNotificationCount(): void {
    this.notificationUnread.refresh(this.authService.getToken());
  }

  private startHomeTimeSync(): void {
    this.preloadHomePeriodBackgrounds();
    this.syncHomeTimePeriod();
    document.addEventListener('visibilitychange', this.handleHomeVisibilityChange);
    window.addEventListener('focus', this.handleHomeWindowFocus);
  }

  private preloadHomePeriodBackgrounds(): void {
    this.homePeriodBackgrounds.forEach(src => {
      const image = new Image();
      image.src = src;
    });
  }

  private syncHomeTimePeriod(): void {
    const now = new Date();
    this.homeTimePeriod = this.resolveHomeTimePeriod(now);
    this.scheduleNextHomeTimeChange(now);
  }

  private resolveHomeTimePeriod(date: Date): HomeTimePeriod {
    const hour = date.getHours();

    if (hour >= 4 && hour < 16) {
      return 'morning';
    }

    if (hour >= 16 && hour < 20) {
      return 'evening';
    }

    return 'night';
  }

  private scheduleNextHomeTimeChange(now: Date): void {
    if (this.homeTimeChangeTimer) {
      clearTimeout(this.homeTimeChangeTimer);
    }

    const nextChange = new Date(now);
    const hour = now.getHours();

    if (hour < 4) {
      nextChange.setHours(4, 0, 0, 0);
    } else if (hour < 16) {
      nextChange.setHours(16, 0, 0, 0);
    } else if (hour < 20) {
      nextChange.setHours(20, 0, 0, 0);
    } else {
      nextChange.setDate(nextChange.getDate() + 1);
      nextChange.setHours(4, 0, 0, 0);
    }

    const delay = Math.max(1000, nextChange.getTime() - now.getTime() + 1000);
    this.homeTimeChangeTimer = setTimeout(() => this.syncHomeTimePeriod(), delay);
  }

  /**
   * Load recent habits and tasks
   */
  private loadRecentHabitsAndTasks(forceReload: boolean = false): void {
    const requestId = ++this.glanceRequestId;
    this.glanceLoading = true;
    this.glanceLoadError = false;
    // Use a single calendar API to fetch both habits and tasks for today
    const today = new Date();
    const formatted = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    this.calendarService.getUserCalendar(formatted, 'day', forceReload).subscribe({
      next: (resp: any) => {
        if (requestId !== this.glanceRequestId) return;
        if (!resp || resp.loadError) {
          this.glanceLoading = false;
          this.glanceLoadError = true;
          return;
        }

        // Preserve full daily data for blank/completed/passed presentation.
        this.glanceDailyData = {
          habits: Array.isArray(resp.habits) ? resp.habits : [],
          tasks: Array.isArray(resp.tasks) ? resp.tasks : [],
          planners: Array.isArray(resp.events) ? resp.events.filter(isHomePlannerSchedule) : []
        };

        // Process habits
        if (Array.isArray(resp.habits)) {
          const today = new Date();
          const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
          let habitsData = resp.habits
            .map((item: any) => {
            // For recurring items, use today's date to calculate correct timestamps
            const isRecurring = item.daysOfWeek?.length || item.everyday || item.everyWeekend;
            const itemForTimestamp = isRecurring ? { ...item, startDate: todayStr, endDate: todayStr } : item;
            const start = this.buttonLogic.calculateTimestamps(itemForTimestamp);
            return {
              id: item.id || '',
              title: item.title || '',
              notes: item.description || '',
              // Preserve the backend calendar classification so personal
              // events can render in Upcoming Events instead of as Planner.
              originalCalendarType: item.type || item.eventType || '',
              eventType: item.eventType || '',
              eventDate: item.eventDate || item.startDate || '',
              recurrence: item.recurrence || '',
              allDay: item.allDay === true,
              startDate: isRecurring ? todayStr : (item.startDate ? new Date(item.startDate) : new Date()),
              endDate: isRecurring ? todayStr : (item.endDate ? new Date(item.endDate) : new Date()),
              startTime: item.startTime || '07:00:00',
              endTime: item.endTime || '08:00:00',
              startTimeStamp: start.startTimeStamp,
              endTimeStamp: start.endTimeStamp,
              type: 'habits',
              status: item.status,
              tags: (() => {
                const raw = item.tag ? [item.tag] : (Array.isArray(item.tags) ? item.tags : []);
                return raw.map((t: any) => {
                  if (!t) return '';
                  if (typeof t === 'string') return t;
                  if (typeof t === 'object') return (t.value || t.name || t.text || t.title || '').toString().trim();
                  return '';
                }).filter(Boolean);
              })(),
              coinReward: Number(item.coinReward ?? item.rewardCoins ?? item.reward_coins ?? item.rewardsCoins ?? (item.rewards?.coins ?? item.rewards?.rewardCoins) ?? item.coins ?? 0),
              // The Home card reads currentHabitStreak, which the calendar API
              // returns alongside each habit (also exposed by habit-by-id).
              currentHabitStreak: Number(item.currentHabitStreak ?? item.streak ?? item.streakCount ?? 0),
              // keep routine info so activity-card can render routine icon
              routine: item.routine ?? item.selectedRoutine ?? item.selected_routine ?? null,
              createdAt: item.createdAt ? new Date(item.createdAt) : new Date()
            };
          });

          // Keep every unfinished habit for today's view.
          const now = Date.now();
          habitsData = habitsData.filter((h: any) => {
            const status = (h.status || '').toLowerCase();
            return status !== 'completed' && status !== 'skipped' && this.buttonLogic.homeTiming(h, now).valid;
          })
          .sort((a: any, b: any) => this.sortByUpcoming(a, b));

          this.recentHabits = habitsData;
        }

        // Process tasks
        if (Array.isArray(resp.tasks)) {
          const today = new Date();
          const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
          let tasksData = resp.tasks
            .map((item: any) => {
            // For recurring items, use today's date to calculate correct timestamps
            const isRecurring = item.daysOfWeek?.length || item.everyday || item.everyWeekend;
            const itemForTimestamp = isRecurring ? { ...item, startDate: todayStr, endDate: todayStr } : item;
            const timestamps = this.buttonLogic.calculateTimestamps(itemForTimestamp);
            return {
              id: item.id || '',
              title: item.title || '',
              notes: item.description || '',
              startDate: isRecurring ? todayStr : (item.startDate ? new Date(item.startDate) : new Date()),
              endDate: isRecurring ? todayStr : (item.endDate ? new Date(item.endDate) : new Date()),
              startTime: item.startTime || '07:00:00',
              endTime: item.endTime || '08:00:00',
              startTimeStamp: timestamps.startTimeStamp,
              endTimeStamp: timestamps.endTimeStamp,
              type: 'tasks',
              status: item.status,
              tags: (() => {
                const raw = item.tag ? [item.tag] : (Array.isArray(item.tags) ? item.tags : []);
                return raw.map((t: any) => {
                  if (!t) return '';
                  if (typeof t === 'string') return t;
                  if (typeof t === 'object') return (t.value || t.name || t.text || t.title || '').toString().trim();
                  return '';
                }).filter(Boolean);
              })(),
              coinReward: Number(item.coinReward ?? item.rewardCoins ?? item.reward_coins ?? item.rewardsCoins ?? (item.rewards?.coins ?? item.rewards?.rewardCoins) ?? item.coins ?? 0),
              // preserve routine info when present
              routine: item.routine ?? item.selectedRoutine ?? item.selected_routine ?? null,
              createdAt: item.createdAt ? new Date(item.createdAt) : new Date()
            };
          });

          // Keep every unfinished task for today's view.
          const nowMs = Date.now();
          tasksData = tasksData.filter((t: any) => {
            const status = (t.status || '').toLowerCase();
            return status !== 'completed' && status !== 'skipped' && this.buttonLogic.homeTiming(t, nowMs).valid;
          })
          .sort((a: any, b: any) => this.sortByUpcoming(a, b));

          this.recentTasks = tasksData;
        }

        // The API count represents all planner schedules for the selected day.
        // It can differ from `events.length` because the events array may
        // contain expanded timetable entries or only the currently visible
        // records. Use the authoritative count for the Home subtitle.
        const plannerTotalForToday = Number(resp?.totalPlannerForTheday);
        this.totalTimetables = Number.isFinite(plannerTotalForToday) && !resp?.events?.some(isHomePersonalEvent)
          ? Math.max(0, plannerTotalForToday)
          : (Array.isArray(resp?.events) ? resp.events.filter(isHomePlannerSchedule).length : 0);

        // Process timetable entries (calendar events — no completion tracking/rewards, just scheduled blocks)
        if (Array.isArray(resp.events)) {
          const today = new Date();
          const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
          let timetableData = resp.events.filter(isHomePlannerSchedule).map((item: any) => {
            const isRecurring = item.daysOfWeek?.length || item.everyday || item.everyWeekend;
            const itemForTimestamp = isRecurring ? { ...item, startDate: todayStr, endDate: todayStr } : item;
            const timestamps = this.buttonLogic.calculateTimestamps(itemForTimestamp);
            return {
              id: item.id || '',
              title: item.title || '',
              notes: item.description || '',
              startDate: item.startDate ? new Date(item.startDate) : new Date(),
              endDate: item.endDate ? new Date(item.endDate) : new Date(),
              startTime: item.startTime || '07:00:00',
              endTime: item.endTime || '08:00:00',
              startTimeStamp: timestamps.startTimeStamp,
              endTimeStamp: timestamps.endTimeStamp,
              type: 'timetable',
              originalCalendarType: item.originalCalendarType || item.type || '',
              status: item.completed ? 'completed' : 'pending',
              tags: (() => {
                const raw = Array.isArray(item.tags) ? item.tags : [];
                return raw.map((t: any) => {
                  if (!t) return '';
                  if (typeof t === 'string') return t;
                  if (typeof t === 'object') return (t.value || t.name || t.text || t.title || '').toString().trim();
                  return '';
                }).filter(Boolean);
              })(),
              coinReward: 0,
              routine: null,
              createdAt: item.createdAt ? new Date(item.createdAt) : new Date()
            };
          });

          // Keep a timetable visible for the whole scheduled date. A timetable is
          // a day-level planner item, so it must not disappear when its current
          // time slot ends; the date query/API controls when it leaves the view.
          timetableData = timetableData.filter((e: any) => {
            return e.status !== 'completed';
          })
          .sort((a: any, b: any) => this.sortByUpcoming(a, b));

          this.recentTimetables = timetableData;
        }

        // Set completion data
        this.totalTasks = resp.totalTasks || 0;
        this.totalTasksCompleted = resp.totalTasksCompleted || 0;
        this.taskCompletionRate = resp.taskCompletionRate || 0;
        this.totalHabits = resp.totalHabits || 0;
        this.totalHabitsCompleted = resp.totalHabitsCompleted || 0;
        this.habitCompletionRate = resp.habitCompletionRate || 0;
        this.awaitingTasks = Math.max(0, Number(resp.awaitingTasks ?? (this.totalTasks - this.totalTasksCompleted)) || 0);
        this.awaitingHabits = Math.max(0, Number(resp.awaitingHabits ?? (this.totalHabits - this.totalHabitsCompleted)) || 0);

        this.updatePetMessageWithCounts();
        this.glanceLoading = false;
      },
      error: (err) => {
        console.error('Failed to load calendar data:', err);
        if (requestId !== this.glanceRequestId) return;
        this.glanceLoading = false;
        this.glanceLoadError = true;
      }
    });
  }

  private updatePetMessageWithCounts(): void {
    // Prefer API response; fall back to local computed message
    this.petMessageApi.getHomeHeader().subscribe({
      next: (resp) => {
        if (resp.message) {
          this.currentPetMessage = {
            message: messageWithUsername(resp.message, this.authService.getUserData()),
            mood: resp.petMood ? this.petMessageApi.normaliseMood(resp.petMood) : 'happy',
            displayType: 'header',
          };
        } else {
          this.currentPetMessage = this.petMessagesService.getMessage('home', {
            userName: this.userName,
            tasksCount: this.awaitingTasks,
            habitsCount: this.awaitingHabits,
            streakDays: this.userStreaks
          });
        }
        this.petMood = this.currentPetMessage?.mood ?? 'happy';
      },
      error: () => {
        this.currentPetMessage = this.petMessagesService.getMessage('home', {
          userName: this.userName,
          tasksCount: this.awaitingTasks,
          habitsCount: this.awaitingHabits,
          streakDays: this.userStreaks
        });
        this.petMood = this.currentPetMessage.mood;
      }
    });
  }

  // Sort comparator to order items by upcoming time relative to now.
  // Items with startTimeStamp >= now come first (ascending), then past items (closest past first).
  private sortByUpcoming(a: any, b: any): number {
    const now = Date.now();
    const aTs = Number(a?.startTimeStamp || 0);
    const bTs = Number(b?.startTimeStamp || 0);

    const aFuture = aTs >= now;
    const bFuture = bTs >= now;

    if (aFuture && bFuture) return aTs - bTs; // both future - nearest first
    if (aFuture && !bFuture) return -1; // future comes before past
    if (!aFuture && bFuture) return 1;
    // both past - show closest past first
    return bTs - aTs;
  }

  /**
   * Load user statistics from the vibes/display endpoint
   */
  private loadUserStats(): void {
    // Try to load from localStorage first
    const cachedStats = this.userService.getUserStats();

    if (cachedStats) {
      // Use cached stats
      this.userCoins = cachedStats.coins;
      this.userStreaks = cachedStats.streaks;
      this.userDays = cachedStats.days;
      this.userBadges = cachedStats.badges;
      this.refreshWeekStreakDays();

      console.log('[UserDashboard] Loaded stats from localStorage:', cachedStats);
    }

    // Always fetch fresh data from API in background and update cache.
    // Routed through UserService.refreshStats() (shared/deduped) instead of
    // calling moodService directly, so the persistent website shell nav can
    // subscribe to the same stats$ stream without duplicating this request.
    this.userService.refreshStats().subscribe({
      next: (stats) => {
        if (stats) {
          this.userCoins = stats.coins;
          this.userStreaks = stats.streaks;
          this.userDays = stats.days;
          this.userBadges = stats.badges;
          this.refreshWeekStreakDays();
          this.dailyStreakEligible = this.dailyStreakEligible || this.userStreaks > 0;

          console.log('[UserDashboard] Updated stats from API:', stats);

          // Build overlay queue now that we have real streak/coins data
          this.buildOverlayQueue();
          this.maybeShowDailyStreakPopup();
        } else {
          // Preserve the cached streak when the endpoint temporarily returns
          // no rows, while still respecting the once-per-day guard.
          this.dailyStreakEligible = this.dailyStreakEligible || this.userStreaks > 0;
          this.buildOverlayQueue();
          this.maybeShowDailyStreakPopup();
        }
      },
      error: (error) => {
        console.error('Failed to load user stats:', error);
        // Keep cached or default values (0) on error
        this.dailyStreakEligible = this.dailyStreakEligible || this.userStreaks > 0;
        this.maybeShowDailyStreakPopup();
      }
    });
  }

  get userInitial(): string {
    return (this.headerName || '').trim().charAt(0).toUpperCase();
  }

  /** Build the rolling seven-day Figma streak, ending with Today. */
  private refreshWeekStreakDays(
    streakLength: number = this.userStreaks,
    apiDays: StreakStatusDay[] | null = this.streakStatusDays
  ): void {
    const weekdayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thurs', 'Fri', 'Sat'];

    if (Array.isArray(apiDays) && apiDays.length) {
      this.streakStatusDays = apiDays;
      const latestSevenDays = apiDays.slice(-7);
      this.currentStreakDayIndex = Math.max(0, latestSevenDays.length - 1);
      this.weekStreakDays = latestSevenDays.map((day, index) => {
        const parsedDate = day.date ? new Date(`${day.date}T00:00:00`) : null;
        const isToday = day.label === 'today' || index === latestSevenDays.length - 1;
        return {
          label: isToday
            ? 'Today'
            : parsedDate && !Number.isNaN(parsedDate.getTime())
              ? weekdayLabels[parsedDate.getDay()]
              : day.label,
          status: day.active ? 'completed' : 'missed'
        };
      });
      return;
    }

    const today = new Date();
    this.currentStreakDayIndex = 6;
    const safeStreak = Math.max(0, Number(streakLength) || 0);
    const completedFrom = Math.max(0, 7 - safeStreak);
    const accountCreatedAt = this.getAccountCreatedAt();

    this.weekStreakDays = Array.from({ length: 7 }, (_, index) => {
      let status: DayStreak['status'];
      const dayDate = new Date(today);
      dayDate.setHours(0, 0, 0, 0);
      dayDate.setDate(today.getDate() - (6 - index));

      if (accountCreatedAt && dayDate < accountCreatedAt) {
        status = 'neutral';
      } else if (safeStreak > 0 && index >= completedFrom) {
        status = 'completed';
      } else if (index === 6) {
        status = 'pending';
      } else {
        status = 'missed';
      }
      return {
        label: index === 6 ? 'Today' : weekdayLabels[dayDate.getDay()],
        status
      };
    });
  }

  private getAccountCreatedAt(): Date | null {
    const user = this.authService.getUserData();
    const profile = user?.user ?? user?.data ?? user;
    const rawDate = profile?.createdDateTime
      ?? profile?.createdAt
      ?? profile?.createdDate
      ?? profile?.createdOn
      ?? profile?.registrationDate
      ?? null;
    if (!rawDate) return null;

    const date = new Date(rawDate);
    if (Number.isNaN(date.getTime())) return null;
    date.setHours(0, 0, 0, 0);
    return date;
  }

  getStreakDayAriaLabel(day: DayStreak, index: number): string {
    const dayName = this.streakWeekdayNames[index] || day.label;
    if (index === this.currentStreakDayIndex) {
      return `${dayName}, current streak day`;
    }
    return `${dayName}, ${day.status}`;
  }

  dismissDailyStreakPopup(): void {
    this.showDailyStreakPopup = false;
    this.markDailyStreakShown(this.getLocalDateKey(new Date()));
    if (this.activeOverlay === 'daily-login' || this.activeOverlay === 'streak-milestone') {
      this.dismissCurrentOverlay();
    }
  }

  private maybeShowDailyStreakPopup(): void {
    // DailyEntryComponent owns the flow globally, including notification destinations.
    this.showDailyStreakPopup = false;
  }

  private hasShownDailyStreakToday(today: string): boolean {
    if (this.dailyStreakShownDateThisSession === today) return true;

    const storageKey = this.getDailyStreakStorageKey();
    try {
      return Boolean(storageKey && localStorage.getItem(storageKey) === today);
    } catch {
      // Storage can be unavailable in strict privacy modes; the in-memory
      // date still prevents repeats for the current app session.
      return false;
    }
  }

  private markDailyStreakShown(today: string): void {
    this.dailyStreakShownDateThisSession = today;
    try {
      const storageKey = this.getDailyStreakStorageKey();
      if (storageKey) localStorage.setItem(storageKey, today);
    } catch {
      // Continue with the in-memory guard when storage is unavailable.
    }
  }

  private getDailyStreakStorageKey(): string | null {
    const session = this.authService.getUserData();
    const user = session?.user && typeof session.user === 'object' ? session.user : session;
    let identity = user?.id ?? user?.userId ?? user?.email ?? null;

    if (identity == null) {
      try {
        identity = localStorage.getItem('user_id');
      } catch {}
    }

    return identity == null || String(identity).trim() === ''
      ? null
      : `superme_daily_streak_seen_${String(identity)}`;
  }

  private getLocalDateKey(date: Date): string {
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')
    ].join('-');
  }

  onMoodChange(mood: string) {
    this.selectedMood = mood;
    console.log('mood changed to', mood);
  }

  protected get todaysHeaderMood(): HomeMood | null {
    return this.headerMoodDate === this.getLocalDateKey(new Date()) ? this.homeHeaderMood : null;
  }

  onConfirmedHomeMood(mood: string | null): void {
    const normalized = normalizeHomeMood(mood);
    this.homeHeaderMood = normalized;
    this.headerMoodDate = this.getLocalDateKey(new Date());
    try {
      if (this.headerMoodUserId && normalized) {
        localStorage.setItem(`home_last_mood_${this.headerMoodUserId}_${this.headerMoodDate}`, normalized);
      }
    } catch { /* Keep the current mood in memory when storage is unavailable. */ }
  }

  editHeaderMood(): void {
    if (this.homeMoodSelector?.dailyLimitReached) return;
    this.homeMoodSelector?.editMood();
  }

  openNotifications() {
    this.router.navigate(['/authed/notifications']);
  }

  openCoinPage() {
    this.router.navigateByUrl('/authed/coin', { state: { coins: this.userCoins } } as any);
  }

  protected readonly console = console;
  /**
   * Resolve avatar URL from an avatarImageName like "Avatar 3" and optional gender
   */
  // helper moved to ChildSelfImageService

  /**
   * Pull-to-refresh handler wired to ion-refresher in the template.
   */
  async handleRefresh(event: RefresherCustomEvent): Promise<void> {
    try {
      await this.authService.refreshUserData().toPromise();
      await this.refreshService.triggerRefresh();
      await new Promise(resolve => setTimeout(resolve, 600));
    } catch (error) {
      console.error('[UserDashboard] Refresh error:', error);
    } finally {
      event.target.complete();
    }
  }

  /**
   * Called by the global RefreshService when the user pulls to refresh.
   * Session validation is already handled by the authenticated shell.
   */
  private async onGlobalRefresh(): Promise<void> {
    console.log('[UserDashboard] Global refresh triggered');
    this.academySection?.refreshFromApi();

    // Update local user data from refreshed storage
    const userData = this.authService.getUserData();
    if (userData) {
      this.userName = this.resolveGreetingUsername(userData) || this.userName;
      this.headerName = homeGreetingName(userData);

      const resolved = this.childSelfImageService.resolveAvatarFromUser(userData);
      this.userAvatarUrl = resolved.url || null;
      this.avatarImageName = resolved.alt || null;

      this.userService.updateUserProfile({
        userId: userData.userId ?? userData.id ?? userData.memberId,
        name: displayName(userData),
        email: userData.email,
        phone: userData.phone,
        gender: userData.gender,
        relationship: userData.relationship,
        dob: userData.dateOfBirth || userData.dob,
        username: userData.username ?? userData.userName ?? undefined,
        avatarName: userData.avatarName || userData.avatar?.avatarName,
        avatarImageName: userData.avatarImageName || userData.avatar?.avatarImageName
      });
    }

    // Reload user stats from vibes API
    this.loadUserStats();

    // Reload habits and tasks
    this.loadRecentHabitsAndTasks(true);

    // Update pet message
    this.currentPetMessage = this.petMessagesService.getMessage('home', {
      userName: this.userName,
      tasksCount: this.recentTasks.length,
      habitsCount: this.recentHabits.length,
      streakDays: this.userStreaks
    });
    this.petMood = this.currentPetMessage.mood;
  }

  /** Use the public username for self/child greetings. */
  private resolveGreetingUsername(user: any): string {
    return greetingUsername(user);
  }

  private checkStreakRestore(): void {
    const user = this.authService.getUserData();
    const userId = Number(user?.id ?? user?.userId ?? this.authService.getUserId());
    if (!Number.isFinite(userId) || userId <= 0) {
      this.canRestoreStreak = false;
      this.streakStatusResolved = true;
      return;
    }

    this.streakRestoreApi.getStreakStatus(userId).subscribe({
      next: (status: StreakStatus) => {
        this.userStreaks = Number(status.currentStreak ?? this.userStreaks);
        this.loginStreakDays = Number(status.currentStreak ?? 0);
        this.refreshWeekStreakDays(status.currentStreak, status.last7Days ?? null);
        this.canRestoreStreak = status.canRestore;
        this.dailyStreakEligible = true;
        this.streakStatusResolved = true;
        // A broken streak is still eligible for the first-open celebration;
        // the popup itself now contains the restore action.
        this.streakContinuityConfirmed = true;
        this.restoreToStreak = status.restoreToStreak;
        this.nextMilestoneDay = status.nextMilestoneDay ?? null;
        this.nextMilestoneCoins = status.nextMilestoneCoins ?? null;
        this.daysToNextMilestone = status.daysToNextMilestone ?? null;
        this.restoreCost = status.restoreCost ?? 5;
        this.userCoins = Number(status.coins ?? this.userCoins);
        this.maybeShowDailyStreakPopup();
      },
      error: () => {
        this.canRestoreStreak = false;
        this.streakStatusResolved = true;
        // The general stats endpoint remains a safe fallback when the
        // dedicated streak-status endpoint is temporarily unavailable.
        this.streakContinuityConfirmed = true;
        this.maybeShowDailyStreakPopup();
      }
    });
  }

  async openStreakRestoreModal(): Promise<void> {
    const user = this.authService.getUserData();
    const userId = Number(user?.id ?? user?.userId ?? this.authService.getUserId());
    if (!Number.isFinite(userId) || userId <= 0) return;

    const modal = await this.modalCtrl.create({
      component: StreakRestoreModalComponent,
      componentProps: {
        restoreToStreak: this.restoreToStreak ?? 0,
        restoreCost: this.restoreCost,
        userCoins: this.userCoins,
        userId
      },
      cssClass: 'streak-restore-modal'
    });
    await modal.present();

    const { data } = await modal.onDidDismiss();
    if (data?.success) {
      this.userCoins = data.userCoins ?? this.userCoins;
      this.userService.updateStreakAfterRestore(data.currentStreak ?? this.restoreToStreak, this.userCoins);
      this.canRestoreStreak = false;
      this.toastService.success('Streak restored! 🔥');
      // Refresh streak count
      this.checkStreakRestore();
    } else if (data?.notEligible) {
      // The modal's latest status check disagreed with the dashboard's
      // earlier status response — trust it and stop offering a restore that
      // would just reopen to the same "not eligible" dead end.
      this.canRestoreStreak = false;
    }
  }

  restoreStreakFromPopup(): void {
    if (this.isStreakRestoring || !this.canRestoreStreak) return;
    const user = this.authService.getUserData();
    const userId = Number(user?.id ?? user?.userId ?? this.authService.getUserId());
    if (!Number.isFinite(userId) || userId <= 0) return;
    this.isStreakRestoring = true;
    this.streakRestoreApi.postRestoreStreak(userId).subscribe({
      next: result => {
        this.isStreakRestoring = false;
        this.canRestoreStreak = false;
        this.userCoins = Number(result?.coins ?? result?.userCoins ?? Math.max(0, this.userCoins - this.restoreCost));
        this.userService.updateStreakAfterRestore(result?.currentStreak ?? this.restoreToStreak, this.userCoins);
        this.toastService.success('Streak restored! 🔥');
        this.dismissDailyStreakPopup();
        this.checkStreakRestore();
      },
      error: error => {
        this.isStreakRestoring = false;
        const message = String(error?.error?.message || '').trim();
        this.toastService.error(message || 'Unable to restore your streak right now. Please try again.');
      }
    });
  }

  // ── Overlay logic ────────────────────────────────────────────────────────────

  /** API-driven overlay flow — replaces the old localStorage-queue approach */
  buildOverlayQueue(): void {
    if (this.overlayQueueBuilt) return;
    this.overlayQueueBuilt = true;
    this.homeOverlayFlowComplete = true;
    this.loadHomeHeader();
  }

  /** Call GET /overlay, apply result. Re-called after every dismiss/mood-save. */
  private pollHomeOverlay(): void {
    this.homeOverlayFlowComplete = false;
    this.petMessageApi.getHomeOverlay().subscribe({
      next: (resp) => {
        if (resp.hasOverlay && resp.overlayType && resp.overlayType !== 'NONE') {
          // Map API overlay type → internal activeOverlay key
          const typeMap: Record<ApiOverlayType, typeof this.activeOverlay> = {
            BONUS_COINS:      'bonus-coins',
            // Referral events are owned by the shared daily-entry queue.
            REFERRAL_RECEIVED: null,
            REFERRAL_JOINED:   null,
            MOOD_PROMPT:      'mood-prompt',
            DAILY_LOGIN:      'daily-login',
            STREAK_MILESTONE: 'streak-milestone',
            NONE:             null,
          };
          const nextOverlay = typeMap[resp.overlayType] ?? null;

          this.activeOverlay = nextOverlay;

          // The streak celebration is a once-per-local-day experience. The
          // API overlay can still be returned after a refresh, so consume it
          // locally when today's popup has already been shown.
          const isDailyStreakOverlay = nextOverlay === 'daily-login' || nextOverlay === 'streak-milestone';
          if (isDailyStreakOverlay) {
            if (!this.authService.isFirstLoggedForTheDay()) {
              this.activeOverlay = null;
              this.showDailyStreakPopup = false;
              const apiType: ApiOverlayType = nextOverlay === 'daily-login'
                ? 'DAILY_LOGIN'
                : 'STREAK_MILESTONE';
              this.petMessageApi.dismissHomeOverlay(apiType).subscribe({
                next: () => this.pollHomeOverlay(),
                error: () => {
                  this.homeOverlayFlowComplete = true;
                  this.loadHomeHeader();
                },
              });
              return;
            }

            const today = this.getLocalDateKey(new Date());
            if (this.hasShownDailyStreakToday(today)) {
              this.showDailyStreakPopup = false;
              const apiType: ApiOverlayType = nextOverlay === 'daily-login'
                ? 'DAILY_LOGIN'
                : 'STREAK_MILESTONE';
              this.petMessageApi.dismissHomeOverlay(apiType).subscribe({
                next: () => this.pollHomeOverlay(),
                error: () => this.pollHomeOverlay(),
              });
              return;
            }

            this.markDailyStreakShown(today);
            this.showDailyStreakPopup = true;
          }

          if (resp.message) {
            this.overlayMessage = messageWithUsername(resp.message, this.authService.getUserData());
          } else {
            // Fallback to local message if API returns empty text
            const locMap: Record<string, any> = {
              'bonus-coins':     'bonus-coins-first-time',
              'mood-prompt':     'set-mood-prompt',
              'daily-login':     'daily-login-coins',
              'streak-milestone':'streak-coins',
            };
            const fallback = this.petMessagesService.getMessage(locMap[this.activeOverlay!] || 'home', { userName: this.userName });
            this.overlayMessage = fallback.message;
          }

          this.overlayPetMood = resp.petMood
            ? this.petMessageApi.normaliseMood(resp.petMood)
            : 'happy';
        } else {
          // No more overlays — show normal home screen
          this.activeOverlay = null;
          this.homeOverlayFlowComplete = true;
          this.loadHomeHeader();
          this.maybeShowDailyStreakPopup();
        }
      },
      error: () => {
        // If API fails entirely, skip overlays and show home
        this.activeOverlay = null;
        this.homeOverlayFlowComplete = true;
        this.loadHomeHeader();
        this.maybeShowDailyStreakPopup();
      }
    });
  }

  /** Fetch pet message for home header from API */
  private loadHomeHeader(): void {
    this.petMessageApi.getHomeHeader().subscribe({
      next: (resp) => {
        if (resp.message) {
          this.currentPetMessage = {
            message: messageWithUsername(resp.message, this.authService.getUserData()),
            mood: resp.petMood ? this.petMessageApi.normaliseMood(resp.petMood) : 'happy',
            displayType: 'header',
          };
          this.petMood = this.currentPetMessage.mood;
        }
      },
      error: () => { /* keep existing local pet message on failure */ }
    });
  }

  /** User tapped overlay — MOOD_PROMPT is blocking, all others dismiss */
  onOverlayTap(): void {
    if (this.activeOverlay === 'mood-prompt') return;
    this.dismissCurrentOverlay();
  }

  dismissCurrentOverlay(): void {
    if (!this.activeOverlay) return;

    const apiTypeMap: Record<string, ApiOverlayType> = {
      'bonus-coins':     'BONUS_COINS',
      'daily-login':     'DAILY_LOGIN',
      'streak-milestone':'STREAK_MILESTONE',
    };
    const apiType = apiTypeMap[this.activeOverlay];

    if (apiType) {
      this.petMessageApi.dismissHomeOverlay(apiType).subscribe({
        next:  () => this.pollHomeOverlay(),
        error: () => this.pollHomeOverlay(),
      });
    } else {
      this.pollHomeOverlay();
    }
  }


  onOverlayMoodSelected(mood: string): void {
    this.selectedMood = mood;
    this.pollHomeOverlay();
  }

  // ─────────────────────────────────────────────────────────────────────────────

  ngOnDestroy(): void {
    cancelAnimationFrame(this.homeEntryFrame);
    this.homeSectionObserver?.disconnect();
    document.body.classList.remove('dashboard-web-view');
    // Unregister from global refresh
    this.refreshService.unregisterRefreshHandler('UserDashboard');
    if (this.homeTimeChangeTimer) {
      clearTimeout(this.homeTimeChangeTimer);
      this.homeTimeChangeTimer = null;
    }
    if (this.birthdayDateTimer) clearTimeout(this.birthdayDateTimer);
    document.removeEventListener('visibilitychange', this.handleHomeVisibilityChange);
    window.removeEventListener('focus', this.handleHomeWindowFocus);
    // Cleanup all subscriptions
    this.destroy$.next();
    this.destroy$.complete();
    this.refreshScheduled$.complete();
  }

}
