import { LearningEmptyStateComponent } from '../learning-empty-state.component';
import { AndroidAdComponent } from '../android-ad.component';
import { InteractionHapticsService } from '../../../services/interaction-haptics.service';
import { secureTemporaryStorage as sessionStorage } from '../../../storage/session-storage';
import { Component, ElementRef, Input, OnInit, OnDestroy, NgZone, ViewChild } from '@angular/core';
import { IonContent, ViewWillEnter, Platform } from '@ionic/angular';
import { NavigationService } from '../../../services/navigation.service';
import { Subscription } from 'rxjs';
import { CommonModule, Location } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { Observable, Subject, of, throwError } from 'rxjs';
import { catchError, map, skip, takeUntil } from 'rxjs/operators';
import { HttpClientModule } from '@angular/common/http';
import { FooterComponent } from 'src/app/core/components/footer/footer.component';
import { SupermePetComponent } from 'src/app/core/components/superme-pet/superme-pet.component';
import { LearningService } from 'src/app/core/services/learning.service';
import { LearningCardData, LearningCategorySummary } from 'src/app/core/models/learning.models';
import { articleRoute } from 'src/app/core/models/article-route';
import { EmptyStateComponent } from 'src/app/core/components/empty-state/empty-state.component';
import { CustomToastService } from 'src/app/core/services/custom-toast.service';
import { AcademyCategory, AcademyService, Course, academyPendingCount } from 'src/app/core/services/academy.service';
import { AuthService } from 'src/app/core/services/auth.service';
import { PetAgeService } from 'src/app/core/services/pet-age.service';
import { ProfileStoreService } from 'src/app/core/services/profile-store.service';
import { ChildInfo } from 'src/app/core/models/child-info.model';
import { selectedChildAge } from 'src/app/core/models/selected-child-age';
import { SkeletonImageComponent } from '../../skeleton-image/skeleton-image.component';
import { LearningChallengeCardComponent } from '../learning-card/learning-challenge-card.component';
import { LearningArticleCardComponent } from '../learning-card/learning-article-card.component';
import { SectionComingSoonComponent } from '../../section-coming-soon/section-coming-soon.component';
import { AdBannerComponent } from '../../ad-banner/ad-banner.component';
import { UserService } from 'src/app/core/services/user.service';

import { LearningsLandingComponent, LearningsLandingTab } from '../learnings-landing/learnings-landing.component';

type LearningCategoryTab = 'puzzles' | 'quizzes' | 'articles' | 'masterclass';
type ParentLearningStatus = 'pending' | 'completed';

@Component({
  selector: 'learning-main',
  templateUrl: './learning-main.component.html',
  styleUrls: ['./learning-main.component.scss'],
  standalone: true,
  imports: [LearningEmptyStateComponent, AndroidAdComponent, CommonModule, IonicModule, RouterModule, FormsModule, HttpClientModule, FooterComponent, SupermePetComponent, EmptyStateComponent, SkeletonImageComponent, LearningChallengeCardComponent, LearningArticleCardComponent, SectionComingSoonComponent, AdBannerComponent, LearningsLandingComponent],
  providers: [LearningService]
})
export class LearningMainComponent implements OnInit, OnDestroy, ViewWillEnter {
  private hardwareBackSubscription?: Subscription;
  @ViewChild(IonContent) ionContent?: IonContent;
  @Input() title: string = '';
  @Input() body: string = '';
  @ViewChild('parentTabs') private parentTabs?: ElementRef<HTMLElement>;
  @ViewChild('childTabs') private childTabs?: ElementRef<HTMLElement>;

  selectedCategory: LearningCategoryTab = 'quizzes';
  learningRefreshVersion = 0;
  private learningLandingEntered = false;
  get landingTab(): LearningsLandingTab { return this.selectedCategory === 'puzzles' ? 'quizzes' : this.selectedCategory; }
  parentView = false;
  childView = false;
  childCoins = 0;
  parentStatus: ParentLearningStatus = 'pending';
  parentSearchOpen = false;
  parentPage = 1;
  readonly parentPageSize = 5;
  selectedChild: ChildInfo | null = null;
  categoryContentError = false;

  categoryTabs: { id: LearningCategoryTab; label: string; icon: string; parentIcon: string; ariaLabel: string }[] = [
    { id: 'quizzes', label: 'Quizzes', icon: 'assets/Icons-Neutral/Icon-Content-Quiz.webp', parentIcon: 'assets/figma/parent-child-learning/tab-quizzes.webp', ariaLabel: 'Open Quizzes' },
    { id: 'articles', label: 'Articles', icon: 'assets/Icons-Neutral/Icon-Content-Articles.webp', parentIcon: 'assets/figma/parent-child-learning/tab-articles.webp', ariaLabel: 'Open Articles' },
    { id: 'masterclass', label: 'Master Class', icon: 'assets/Icons-Neutral/Icon-Content-ForYou.webp', parentIcon: 'assets/figma/parent-child-learning/tab-masterclass.webp', ariaLabel: 'Open Master Class' }
  ];

  categoryItems: Record<LearningCategoryTab, LearningCategorySummary[]> = {
    puzzles: [],
    quizzes: [],
    articles: [],
    masterclass: []
  };
  searchItems: LearningCategorySummary[] = [];
  selectedCategoryItem: LearningCategorySummary | null = null;
  categoryContentItems: LearningCardData[] = [];
  categoryContentLoading = false;

  loadingTabs: Record<LearningCategoryTab, boolean> = {
    puzzles: false,
    quizzes: false,
    articles: false,
    masterclass: false
  };

  tabErrors: Record<LearningCategoryTab, boolean> = {
    puzzles: false,
    quizzes: false,
    articles: false,
    masterclass: false
  };

  private loadedTabs = new Set<LearningCategoryTab>();
  private selectedChildId: string | number | null = null;
  private parentSelectionInitialized = false;
  private childRequestCancel$ = new Subject<void>();
  private readonly assigningCourseIds = new Set<string>();

  searchKeyword = '';
  isSearching   = false;
  isListening   = false;

  private destroy$ = new Subject<void>();
  private recognition: any = null;

  get isLoading(): boolean {
    return Object.values(this.loadingTabs).some(Boolean);
  }

  get activeTabLoading(): boolean {
    return this.loadingTabs[this.selectedCategory];
  }

  get visibleCategoryCards(): LearningCategorySummary[] {
    const categories = this.isSearching ? this.searchItems : this.categoryItems[this.selectedCategory];
    return [...categories].sort((a, b) => {
      const pendingDifference = this.toCategoryCount(b.pendingCount ?? b.count)
        - this.toCategoryCount(a.pendingCount ?? a.count);
      return pendingDifference || this.getCategoryTitle(a).trim().localeCompare(
        this.getCategoryTitle(b).trim(), 'en', { sensitivity: 'base' }
      );
    });
  }

  get visibleCategoryContent(): LearningCardData[] {
    const keyword = this.searchKeyword.trim().toLowerCase();
    if (!keyword) return this.categoryContentItems;

    return this.categoryContentItems.filter(item => [
      item.title,
      item.description,
      item.type,
      item.category,
      item.subType,
      ...(item.tags || [])
    ].filter(Boolean).join(' ').toLowerCase().includes(keyword));
  }

  get parentCategoryTabs(): typeof this.categoryTabs {
    const order: LearningCategoryTab[] = ['quizzes', 'articles', 'masterclass'];
    return order
      .map(id => this.categoryTabs.find(tab => tab.id === id))
      .filter((tab): tab is typeof this.categoryTabs[number] => !!tab);
  }

  get visibleParentContent(): LearningCardData[] {
    return this.visibleCategoryContent.filter(item => this.getParentItemStatus(item) === this.parentStatus);
  }

  get pagedParentContent(): LearningCardData[] {
    const start = (this.parentPage - 1) * this.parentPageSize;
    return this.visibleParentContent.slice(start, start + this.parentPageSize);
  }

  get parentTotalPages(): number {
    return Math.max(1, Math.ceil(this.visibleParentContent.length / this.parentPageSize));
  }

  get parentPageNumbers(): number[] {
    return Array.from({ length: this.parentTotalPages }, (_, index) => index + 1);
  }

  get hasSelectedChild(): boolean {
    return this.selectedChildId !== null && this.selectedChildId !== undefined;
  }

  /** User context used by every request rendered on this Learning screen. */
  get learningProfileUserId(): string | number | null {
    return this.parentView ? this.selectedChildId : this.authService.getUserId();
  }

  get learningProfileAge(): number | null {
    return this.parentView ? this.getSelectedChildAge() : this.authService.getCurrentUserAge();
  }

  get parentStatusOptions(): Array<{ id: ParentLearningStatus; label: string; count: number }> {
    return [
      { id: 'pending', label: 'Pending', count: this.getParentStatusCount('pending') },
      { id: 'completed', label: 'Completed', count: this.getParentStatusCount('completed') }
    ];
  }

  get parentHeaderTitle(): string {
    return this.selectedCategoryItem ? this.getCategoryTitle(this.selectedCategoryItem) : 'Your Child’s Learnings';
  }

  get parentHeaderSubtitle(): string {
    return this.selectedCategoryItem ? this.getCategoryCountText(this.selectedCategoryItem) : '';
  }

  get parentGuidanceText(): string {
    const name = String(this.selectedChild?.name || '').trim();
    return name
      ? `View ${name}'s feed, assign extra coins, and support their learning at each step.`
      : `View your child's feed, assign extra coins, and support their learning at each step.`;
  }

  get parentSearchPlaceholder(): string {
    const singular: Record<LearningCategoryTab, string> = {
      quizzes: 'quiz',
      puzzles: 'puzzle',
      articles: 'article',
      masterclass: 'masterclass'
    };
    return `Looking for a ${singular[this.selectedCategory]}?`;
  }

  constructor(
    private learningService: LearningService,
    private toastService: CustomToastService,
    private academyService: AcademyService,
    private authService: AuthService,
    private petAgeService: PetAgeService,
    private profileStore: ProfileStoreService,
    private router: Router,
    private zone: NgZone,
    private route: ActivatedRoute,
    private location: Location,
    private userService: UserService,
    private platform: Platform,
    private navigation: NavigationService,
    private readonly haptics?: InteractionHapticsService
  ) { }

  /** Panda uses the same Figma artwork shown on Home/Coins instead of the generic 3D render. */
  get isPandaPet(): boolean {
    return this.petAgeService.getCurrentPetType() === 'panda';
  }

  openCoinPage(): void {
    void this.router.navigateByUrl('/authed/coin', {
      state: { coins: this.childCoins }
    } as any);
  }

  ngOnInit(): void {
    this.parentView = this.route.snapshot.queryParamMap.get('view') === 'parent'
      || this.authService.isParentUser();
    // Self users share the same independent Learning experience as children.
    // Parent users continue to use the family/child-management experience.
    const relationship = String(this.authService.getUserRelationship() || '').toUpperCase();
    this.childView = !this.parentView && (relationship === 'CHILD' || relationship === 'SELF');
    const requestedCategory = this.normalizeCategory(
      this.route.snapshot.data['category'] || this.route.snapshot.queryParamMap.get('tab')
    );
    if (requestedCategory) {
      this.selectedCategory = requestedCategory;
    } else if (this.parentView) {
      const savedCategory = this.readParentCategory();
      this.selectedCategory = savedCategory || 'quizzes';
    } else if (this.childView) {
      this.selectedCategory = 'quizzes';
    }

    // The shell reuses this component when only the learning query tab
    // changes, so snapshot-only routing left Article/Master Class clicks on
    // the old tab. React to later query changes as well.
    this.route.queryParamMap.pipe(skip(1), takeUntil(this.destroy$)).subscribe(params => {
      const nextCategory = this.normalizeCategory(params.get('tab'));
      if (nextCategory && nextCategory !== this.selectedCategory) {
        this.selectCategory(nextCategory);
      }
    });

    // Keep old bookmarked ?tab=puzzles links usable, but canonicalize them so
    // the removed Puzzle navigation item cannot remain visible in the URL.
    if (this.route.snapshot.queryParamMap.get('tab')?.toLowerCase() === 'puzzles') {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { tab: 'quizzes' },
        queryParamsHandling: 'merge',
        replaceUrl: true
      });
    }

    if (this.parentView) {
      this.bindSelectedChild();
    } else {
      if (this.childView) this.bindChildStats();
      this.loadTab(this.selectedCategory);
    }
    this.scrollActiveTabIntoView();
  }

  private bindChildStats(): void {
    this.userService.stats$
      .pipe(takeUntil(this.destroy$))
      .subscribe(stats => {
        if (stats) this.childCoins = Number(stats.coins || 0);
      });

    this.userService.refreshStats()
      .pipe(takeUntil(this.destroy$))
      .subscribe({ error: () => undefined });
  }

  private bindSelectedChild(): void {
    this.profileStore.selectionChanged$
      .pipe(takeUntil(this.destroy$))
      .subscribe(child => {
        const nextId = child?.id ?? null;
        const previousAge = this.getSelectedChildAge();
        const nextAge = this.calculateChildAge(child);
        const changed = !this.parentSelectionInitialized
          || String(nextId ?? '') !== String(this.selectedChildId ?? '')
          || nextAge !== previousAge;

        this.selectedChild = child;
        this.selectedChildId = nextId;
        if (!changed) return;

        this.parentSelectionInitialized = true;
        this.childRequestCancel$.next();
        this.resetParentLearningData();
        if (this.hasSelectedChild) {
          this.loadTab(this.selectedCategory, true);
        }
      });
  }

  private resetParentLearningData(): void {
    this.categoryItems = {
      puzzles: [],
      quizzes: [],
      articles: [],
      masterclass: []
    };
    this.searchItems = [];
    this.selectedCategoryItem = null;
    this.categoryContentItems = [];
    this.categoryContentLoading = false;
    this.categoryContentError = false;
    this.searchKeyword = '';
    this.isSearching = false;
    this.parentSearchOpen = false;
    this.parentStatus = 'pending';
    this.parentPage = 1;
    this.loadedTabs.clear();
    (Object.keys(this.loadingTabs) as LearningCategoryTab[]).forEach(tab => {
      this.loadingTabs[tab] = false;
      this.tabErrors[tab] = false;
    });
  }

  private readParentCategory(): LearningCategoryTab | null {
    const queryCategory = this.normalizeCategory(this.route.snapshot.queryParamMap.get('category'));
    if (queryCategory) return queryCategory;

    try {
      return this.normalizeCategory(sessionStorage.getItem('superme_parent_learning_main_tab'));
    } catch {
      return null;
    }
  }

  private persistParentCategory(category: LearningCategoryTab): void {
    try {
      sessionStorage.setItem('superme_parent_learning_main_tab', category);
    } catch {
      // Storage can be unavailable in restricted browser modes.
    }
  }

  private normalizeCategory(value: string | null): LearningCategoryTab | null {
    const normalized = String(value || '').trim().toLowerCase();
    // Puzzles was removed from the Learning navigation. Redirect any old
    // route/session value to Quizzes so a hidden tab can never remain active.
    if (normalized === 'puzzles') return 'quizzes';
    const validTabs: LearningCategoryTab[] = ['quizzes', 'articles', 'masterclass'];
    return validTabs.includes(normalized as LearningCategoryTab) ? (normalized as LearningCategoryTab) : null;
  }

  goBackFromLearningLanding(): void {
    if (this.navigation.getPreviousUrl()) {
      this.navigation.back();
      return;
    }
    this.goBackFromParentLearning();
  }

  goBackFromParentLearning(): void {
    if (this.selectedCategoryItem) {
      this.closeCategoryContent();
      return;
    }
    const home = this.parentView ? '/authed/parent-account' : '/authed/home';
    this.navigation.replaceHistory(home);
    void this.router.navigateByUrl(home, { replaceUrl: true });
  }

  retryParentLoad(): void {
    if (this.selectedCategoryItem) {
      this.onCategoryCardClick(this.selectedCategoryItem);
      return;
    }
    this.loadTab(this.selectedCategory, true);
  }

  setParentStatus(status: ParentLearningStatus): void {
    this.parentStatus = status;
    this.parentPage = 1;
  }

  setParentPage(page: number): void {
    const nextPage = Math.min(this.parentTotalPages, Math.max(1, page));
    if (nextPage === this.parentPage) return;
    this.parentPage = nextPage;
    document.querySelector('.parent-status-tabs, .child-status-tabs')?.scrollIntoView({
      behavior: 'smooth',
      block: 'start'
    });
  }

  toggleParentSearch(): void {
    this.parentSearchOpen = !this.parentSearchOpen;
    if (!this.parentSearchOpen) this.clearSearch();
  }

  /**
   * Only "completed" has real backend signal today (Article.alreadyRead).
   * Challenges carry no per-user completion field yet, and there's no
   * assignment API at all, so both fall back to "pending" until the
   * backend exposes that data — this keeps the tabs honest instead of
   * guessing.
   */
  getParentItemStatus(item: LearningCardData): ParentLearningStatus {
    const raw = item.rawData as any;
    const scopedStatus = String(raw?.userLearningStatus || raw?.progressStatus || '').toUpperCase();
    if (scopedStatus === 'COMPLETED' || scopedStatus === 'READ') return 'completed';
    if (item.type === 'masterclass') {
      return raw?.isCourseCompleted === true || Number(raw?.completionPercentage || 0) >= 100
        ? 'completed'
        : 'pending';
    }
    if (item.type === 'article') {
      const userId = this.parentView ? this.selectedChildId : this.authService.getUserId();
      return raw?.alreadyRead === true || raw?.status === 'READ' || raw?.completed === true
        || this.learningService.hasLocallyCompletedArticle(item.id, userId) ? 'completed' : 'pending';
    }
    return raw?.completed === true || raw?.isCompleted === true ? 'completed' : 'pending';
  }

  getParentStatusCount(status: ParentLearningStatus): number {
    return this.visibleCategoryContent.filter(item => this.getParentItemStatus(item) === status).length;
  }

  getParentActionLabel(item: LearningCardData): string {
    const status = this.getParentItemStatus(item);
    if (status === 'completed') return 'View';
    return 'Assign';
  }

  /** Parents may assign quizzes and puzzles, but must never start them themselves. */
  isParentChallenge(item: LearningCardData): boolean {
    return item.type === 'quiz' || item.type === 'puzzle';
  }

  canShowParentLearningAction(item: LearningCardData): boolean {
    if (this.isParentChallenge(item)) {
      return !this.isParentItemAssigned(item) && this.getParentItemStatus(item) !== 'completed';
    }
    return this.getParentItemStatus(item) === 'completed' || !this.isParentItemAssigned(item);
  }

  /** The "easy" green badge styling should also cover Beginner-level items. */
  isBeginnerDifficulty(difficulty: string): boolean {
    const normalized = (difficulty || '').toLowerCase();
    return normalized === 'easy' || normalized === 'beginner';
  }

  getParentItemDetail(item: LearningCardData): string {
    const raw = item.rawData as any;
    if (item.type === 'masterclass') {
      const lessons = Number(raw?.noOfLessons ?? raw?.lessons?.length ?? 0);
      return `${lessons} ${lessons === 1 ? 'lesson' : 'lessons'}`;
    }
    if (item.type === 'article') {
      // Article duration is already shown next to the coins in the reward row.
      // Avoid repeating it as a separate “min read” label above the metadata.
      return '';
    }
    return '';
  }

  getParentBonusCoins(item: LearningCardData): number {
    const raw = item.rawData as any;
    const value = Number(
      raw?.assignmentCoins
      ?? raw?.bonusCoins
      ?? raw?.extraCoinsByParent
      ?? raw?.extraCoins
      ?? 0
    );
    if (Number.isFinite(value) && value > 0) return Math.round(value);
    return this.isParentItemAssigned(item) ? 20 : 0;
  }

  /** The parent-learning reward is 20 coins until the API provides an item-specific amount. */
  getParentAssignmentCoins(item: LearningCardData): number {
    return this.getParentBonusCoins(item) || 20;
  }

  isParentItemAssigned(item: LearningCardData): boolean {
    const raw = item.rawData as any;
    const status = String(raw?.userLearningStatus || raw?.assignmentStatus || '').toUpperCase();
    const alreadyAssignedToThisUser = raw?.alreadyAssignedToThisUser === true
      || raw?.alreadyAssignedToThisUser === 1
      || String(raw?.alreadyAssignedToThisUser).trim().toLowerCase() === 'true';
    return alreadyAssignedToThisUser
      || raw?.assignedToChild === true
      || raw?.assigned === true
      || !!raw?.assignedAt
      || status === 'ASSIGNED';
  }

  isParentCourseAssigning(item: LearningCardData): boolean {
    return this.assigningCourseIds.has(String(item.id));
  }

  /** "Assign" must remain in the parent flow and never open a child course. */
  onParentLearningAction(item: LearningCardData): void {
    // This is a hard role boundary, not only a visual restriction: a parent
    // can assign a challenge to the selected child but cannot launch it.
    if (this.isParentChallenge(item)) {
      if (!this.isParentItemAssigned(item) && this.getParentItemStatus(item) !== 'completed') {
        this.assignChallengeToSelectedChild(item);
      }
      return;
    }

    if (item.type === 'masterclass') {
      if (!this.isParentItemAssigned(item) && this.getParentItemStatus(item) !== 'completed') {
        this.assignCourseToSelectedChild(item);
      }
      return;
    }

    if (!this.isParentItemAssigned(item) && this.getParentItemStatus(item) !== 'completed') {
      if (item.type === 'article') {
        this.assignArticleToSelectedChild(item);
      }
      return;
    }

    this.openParentLearningItem(item);
  }

  private assignChallengeToSelectedChild(item: LearningCardData): void {
    const challengeId = Number(item.id);
    const childId = Number(this.selectedChildId);
    if (!Number.isFinite(challengeId) || challengeId <= 0 || !Number.isFinite(childId) || childId <= 0) {
      this.toastService.error('Select a child before assigning this challenge.');
      return;
    }
    if (this.isParentCourseAssigning(item) || this.isParentItemAssigned(item)) return;

    const extraCoinsByParent = this.getParentAssignmentCoins(item);
    this.assigningCourseIds.add(String(item.id));
    this.learningService.assignChallenge(challengeId, [childId], extraCoinsByParent)
      .pipe(takeUntil(this.destroy$), takeUntil(this.childRequestCancel$))
      .subscribe({
        next: response => {
          this.categoryContentItems = this.categoryContentItems.map(content =>
            String(content.id) === String(item.id)
              ? {
                  ...content,
                  rawData: {
                    ...(content.rawData as Record<string, unknown>),
                    alreadyAssignedToThisUser: true,
                    assignedToChild: true,
                    assignedAt: response.assignedAt,
                    extraCoinsByParent: response.extraCoinsByParent ?? extraCoinsByParent,
                  },
                }
              : content,
          );
          const childName = String(this.selectedChild?.name || 'your child').trim();
          this.haptics?.play('tap');
          this.toastService.success(`${response.challengeName || item.title} assigned to ${childName}.`);
        },
        error: error => {
          const message = String(error?.error?.message || error?.message || 'Unable to assign this challenge. Please try again.');
          this.toastService.error(message);
        },
      })
      .add(() => this.assigningCourseIds.delete(String(item.id)));
  }

  private assignArticleToSelectedChild(item: LearningCardData): void {
    const articleId = Number(item.id);
    const childId = Number(this.selectedChildId);
    if (!Number.isFinite(articleId) || articleId <= 0 || !Number.isFinite(childId) || childId <= 0) {
      this.toastService.error('Select a child before assigning this article.');
      return;
    }
    if (this.isParentCourseAssigning(item) || this.isParentItemAssigned(item)) return;

    const extraCoinsByParent = this.getParentAssignmentCoins(item);
    this.assigningCourseIds.add(String(item.id));
    this.learningService.assignArticle(articleId, [childId], extraCoinsByParent)
      .pipe(takeUntil(this.destroy$), takeUntil(this.childRequestCancel$))
      .subscribe({
        next: response => {
          this.categoryContentItems = this.categoryContentItems.map(content =>
            String(content.id) === String(item.id)
              ? {
                  ...content,
                  rawData: {
                    ...(content.rawData as Record<string, unknown>),
                    alreadyAssignedToThisUser: true,
                    assignedToChild: true,
                    assignedAt: response.assignedAt,
                    extraCoinsByParent: response.extraCoinsByParent ?? extraCoinsByParent,
                  },
                }
              : content,
          );
          const childName = String(this.selectedChild?.name || 'your child').trim();
          this.haptics?.play('tap');
          this.toastService.success(`${response.articleTitle || item.title} assigned to ${childName}.`);
        },
        error: error => {
          const message = String(error?.error?.message || error?.message || 'Unable to assign this article. Please try again.');
          this.toastService.error(message);
        },
      })
      .add(() => this.assigningCourseIds.delete(String(item.id)));
  }

  private assignCourseToSelectedChild(item: LearningCardData): void {
    const courseId = Number(item.id);
    const childId = Number(this.selectedChildId);
    if (!Number.isFinite(courseId) || courseId <= 0 || !Number.isFinite(childId) || childId <= 0) {
      this.toastService.error('Select a child before assigning a course.');
      return;
    }
    if (this.isParentCourseAssigning(item)) return;

    const extraCoinsByParent = this.getParentAssignmentCoins(item);
    this.assigningCourseIds.add(String(item.id));
    this.academyService.assignCourse(courseId, [childId], extraCoinsByParent)
      .pipe(takeUntil(this.destroy$), takeUntil(this.childRequestCancel$))
      .subscribe({
        next: response => {
          // Reflect the successful assignment immediately, then refresh the
          // category silently so the server's child-specific status is shown.
          this.categoryContentItems = this.categoryContentItems.map(course =>
            String(course.id) === String(item.id)
              ? {
                  ...course,
                  rawData: {
                    ...(course.rawData as Record<string, unknown>),
                    assignedToChild: true,
                    assignedAt: response.assignedAt,
                    extraCoinsByParent: response.extraCoinsByParent ?? extraCoinsByParent,
                  },
                }
              : course,
          );
          const childName = String(this.selectedChild?.name || 'your child').trim();
          this.haptics?.play('tap');
          this.toastService.success(`${response.courseName || item.title} assigned to ${childName}.`);
          this.refreshAssignedCourseListing();
        },
        error: error => {
          const message = String(error?.error?.message || error?.message || 'Unable to assign this course. Please try again.');
          this.toastService.error(message);
        },
      })
      .add(() => this.assigningCourseIds.delete(String(item.id)));
  }

  private refreshAssignedCourseListing(): void {
    const categoryName = this.selectedCategoryItem?.categoryName || this.selectedCategoryItem?.name;
    const requestChildId = this.selectedChildId;
    if (!categoryName || requestChildId === null || requestChildId === undefined) return;

    this.academyService.getCoursesByCategory(categoryName, this.getSelectedChildAge(), requestChildId)
      .pipe(takeUntil(this.destroy$), takeUntil(this.childRequestCancel$))
      .subscribe({
        next: courses => {
          if (String(requestChildId) !== String(this.selectedChildId)) return;
          this.categoryContentItems = (courses || []).map(course => this.mapCourseToLearningCard(course));
        },
        // The local update remains visible if the non-essential refresh fails.
        error: () => undefined,
      });
  }

  openParentLearningItem(item: LearningCardData): void {
    // Guard direct/programmatic calls as well as card clicks. Challenge play
    // belongs to the child's Learning experience, never the parent view.
    if (this.isParentChallenge(item)) return;

    const extras = {
      state: {
        source: '/authed/content?view=parent',
        selectedChildId: this.selectedChildId
      }
    };
    if (item.type === 'masterclass') {
      this.openMasterclass(item, extras.state);
      return;
    }
    if (item.type === 'article') {
      void this.router.navigate(articleRoute(item), extras);
      return;
    }
    void this.router.navigate(['/authed/content/description', item.id], extras);
  }

  openChildLearningItem(item: LearningCardData): void {
    const extras = { state: { source: '/authed/content' } };
    if (item.type === 'masterclass') {
      this.openMasterclass(item, extras.state);
      return;
    }
    if (item.type === 'article') {
      void this.router.navigate(articleRoute(item), extras);
      return;
    }
    void this.router.navigate(['/authed/content/description', item.id], extras);
  }

  private openMasterclass(item: LearningCardData, state: { source: string; selectedChildId?: string | number | null }): void {
    const { id, title, image } = item;
    void this.router.navigate(['/authed/academy/course', id], {
      state: { ...state, coursePreview: { id, title, image } }
    });
  }

  getChildTrophyCount(item: LearningCardData): number {
    const raw = item.rawData as any;
    const value = Number(item.trophy ?? raw?.trophies ?? raw?.trophy ?? 0);
    return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
  }

  getChildTimeText(item: LearningCardData): string {
    const raw = item.rawData as any;
    const source = String(
      item.timeDuration
      ?? raw?.estimatedTimeMinutes
      ?? raw?.durationMinutes
      ?? raw?.duration
      ?? ''
    ).trim();
    if (!source) return '';

    const minutes = source.match(/\d+/)?.[0];
    return minutes ? `${minutes} min` : source;
  }

  onParentImageError(event: Event): void {
    (event.target as HTMLImageElement).style.display = 'none';
  }

  get currentPetCuriousImage(): string {
    return this.petAgeService.getPetImagePath('curious');
  }

  get currentPetCuriousAlt(): string {
    return this.petAgeService.getPetImageAlt('curious');
  }

  ionViewWillEnter(): void {
    this.hardwareBackSubscription?.unsubscribe();
    this.hardwareBackSubscription = this.platform.backButton.subscribeWithPriority(100, () => {
      this.goBackFromParentLearning();
    });
    if ((history as any)?.state?.quizExit) this.closeCategoryContent();
    // Ionic caches Learning: refresh the authoritative balance after quizzes
    // (including hint spending/repeat attempts), not just the category list.
    if (!this.parentView) {
      this.userService.refreshStats()
        .pipe(takeUntil(this.destroy$))
        .subscribe({ error: () => undefined });
    }
    // Refresh the open category listing as well as its summary when returning
    // from a quiz, puzzle, or article. Ionic keeps this component alive in the navigation
    // stack, so without this refresh the completed item remains in Pending
    // until the user leaves the Learning screen and comes back again.
    const completedKey = this.selectedCategory === 'articles' ? 'completedArticleId' : 'completedChallengeId';
    const completedId = Number(history.state?.[completedKey]);
    if (this.selectedCategoryItem) {
      const selectedCategoryItem = this.selectedCategoryItem;
      this.onCategoryCardClick(selectedCategoryItem);
      if (Number.isFinite(completedId) && completedId > 0) {
        this.parentStatus = 'completed';
        const nextHistoryState = { ...((history as any)?.state || {}) };
        delete nextHistoryState[completedKey];
        history.replaceState(nextHistoryState, document.title);
      }
      return;
    }

    if (this.learningLandingEntered) this.learningRefreshVersion++;
    this.learningLandingEntered = true;
    // Refresh the category summaries when returning to the main Learning page.
    if (!this.parentView || this.hasSelectedChild) {
      this.loadTab(this.selectedCategory, true);
    }
  }

  private loadTab(tab: LearningCategoryTab, forceRefresh = false): void {
    // The new learner landing owns its flat feed. Parent/category detail flows keep their existing loader.
    if (this.childView && !this.selectedCategoryItem) return;
    if (!forceRefresh && this.loadedTabs.has(tab)) return;
    if (this.loadingTabs[tab]) return;
    if (this.parentView && !this.hasSelectedChild) return;

    this.loadingTabs[tab] = true;
    this.tabErrors[tab] = false;
    const requestChildId = this.parentView ? this.selectedChildId : null;
    this.getCategoryRequest(tab)
      .pipe(takeUntil(this.destroy$), takeUntil(this.childRequestCancel$))
      .subscribe({
        next: items => {
          if (this.parentView && String(requestChildId) !== String(this.selectedChildId)) return;
          this.categoryItems[tab] = items;
          this.loadingTabs[tab] = false;
          this.loadedTabs.add(tab);
          if (this.searchKeyword.trim()) this.updateSearchResults();
        },
        error: () => {
          if (this.parentView && String(requestChildId) !== String(this.selectedChildId)) return;
          this.loadingTabs[tab] = false;
          this.tabErrors[tab] = true;
        }
      });
  }

  private getCategoryRequest(tab: LearningCategoryTab): Observable<LearningCategorySummary[]> {
    switch (tab) {
      case 'quizzes':
        return this.learningService.fetchChallengeCategorySummary(
          'QUIZ', !this.parentView, this.learningProfileUserId, this.learningProfileAge
        );
      case 'articles':
        return this.learningService.fetchArticleCategories(
          !this.parentView, this.learningProfileUserId, this.learningProfileAge
        );
      case 'masterclass':
        return this.fetchMasterClassCategories();
      case 'puzzles':
      default:
        return this.learningService.fetchChallengeCategorySummary(
          'PUZZLE', !this.parentView, this.learningProfileUserId, this.learningProfileAge
        );
    }
  }

  /**
   * MasterClass reuses the same Life Skills Quest categories shown on the
   * Academy home screen, instead of the generic (and often test-data-polluted)
   * challenge categories endpoint.
   */
  private fetchMasterClassCategories(): Observable<LearningCategorySummary[]> {
    return this.academyService.getCategories(
      this.learningProfileAge,
      this.parentView ? this.selectedChildId : null
    ).pipe(
      map((categories: AcademyCategory[]) => (categories || [])
        .filter(category => (category.status || 'ACTIVE').toUpperCase() === 'ACTIVE')
        .map(category => this.mapAcademyCategoryToSummary(category))),
      catchError(error => {
        console.error('Error fetching Life Skills Quest categories for MasterClass:', error);
        return this.parentView ? throwError(() => error) : of([]);
      })
    );
  }

  private mapAcademyCategoryToSummary(category: AcademyCategory): LearningCategorySummary {
    const pendingCount = this.resolveAcademyPendingCount(category);
    return {
      id: category.id,
      name: this.formatMasterClassTitle(category.categoryName),
      categoryName: category.categoryName,
      description: category.description || '',
      thumbnailUrl: category.thumbnailUrl || '',
      image: category.thumbnailUrl || '',
      status: category.status,
      pendingCount,
      count: pendingCount,
      type: 'masterclass'
    };
  }

  private resolveAcademyPendingCount(category: AcademyCategory): number {
    return academyPendingCount(category);
  }

  private toCategoryCount(value: unknown): number {
    const count = Number(value ?? 0);
    return Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  }

  private formatMasterClassTitle(categoryName: string): string {
    const title = (categoryName || '').trim().replace(/_/g, ' ');
    const isAllCaps = title === title.toUpperCase();
    if (!isAllCaps) return title;
    return title.toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase());
  }

  ionViewWillLeave(): void {
    this.hardwareBackSubscription?.unsubscribe();
    this.hardwareBackSubscription = undefined;
  }

  ngOnDestroy(): void {
    this.hardwareBackSubscription?.unsubscribe();
    this.stopVoiceSearch();
    this.childRequestCancel$.next();
    this.childRequestCancel$.complete();
    this.destroy$.next();
    this.destroy$.complete();
  }

  selectCategory(cat: LearningCategoryTab) {
    this.selectedCategory = cat;
    if (this.parentView) this.persistParentCategory(cat);
    this.closeCategoryContent();
    this.loadTab(cat);
    if (this.searchKeyword.trim()) this.updateSearchResults();
    this.scrollLearningToTop();
    this.scrollActiveTabIntoView();
  }

  private scrollActiveTabIntoView(): void {
    setTimeout(() => {
      const tabs = this.parentView ? this.parentTabs?.nativeElement : this.childTabs?.nativeElement;
      const activeTab = tabs?.querySelector<HTMLElement>('[data-category-tab].parent-learning-tab--active, .child-learning-tab--active');
      activeTab?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }, 0);
  }

  openPuzzles() { this.selectCategory('puzzles'); }
  openQuizzes() { this.selectCategory('quizzes'); }
  openArticles() { this.selectCategory('articles'); }
  openMasterClass() { this.selectCategory('masterclass'); }

  onSearchInput(): void {
    if (this.parentView) this.parentPage = 1;
    this.updateSearchResults();
  }

  performSearch(): void {
    this.updateSearchResults();
  }

  async onVoiceSearch(): Promise<void> {
    if (this.isListening) {
      this.stopVoiceSearch();
      return;
    }

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      this.toastService.error('Voice search is not supported on this device.');
      return;
    }

    // Check permission state without consuming the microphone stream.
    // Using getUserMedia before SpeechRecognition.start() competes for the
    // audio resource and causes service-not-allowed on Android WebView.
    const denied = await this.isMicrophoneDenied();
    if (denied) {
      this.toastService.error('Microphone permission is required. Please enable it in your device settings.');
      return;
    }

    this.stopVoiceSearch();

    const recognition = new SpeechRecognition();
    this.recognition = recognition;
    recognition.lang = 'en-US';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    let finalTranscript = '';

    recognition.onstart = () => {
      this.zone.run(() => {
        this.isListening = true;
        this.toastService.show('Listening...', 'info', 1500);
      });
    };

    recognition.onresult = (event: any) => {
      let interimTranscript = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          finalTranscript += transcript;
        } else {
          interimTranscript += transcript;
        }
      }

      const spokenText = (finalTranscript || interimTranscript).trim();
      if (spokenText) {
        this.zone.run(() => {
          this.searchKeyword = spokenText;
          this.updateSearchResults();
        });
      }
    };

    recognition.onerror = (event: any) => {
      this.zone.run(() => {
        this.isListening = false;
        this.toastService.error(this.getVoiceSearchErrorMessage(event?.error));
      });
    };

    recognition.onend = () => {
      this.zone.run(() => {
        this.isListening = false;
        if (this.recognition === recognition) {
          this.recognition = null;
        }
      });
    };

    try {
      recognition.start();
    } catch (error) {
      this.isListening = false;
      this.recognition = null;
      this.toastService.error('Voice search could not start. Please try again.');
    }
  }

  /**
   * Returns true only when the microphone permission is explicitly denied.
   * Uses the Permissions API (no microphone stream acquired) so we don't
   * compete with SpeechRecognition for the audio resource — which is the
   * root cause of service-not-allowed on Android WebView when getUserMedia
   * was called immediately before recognition.start().
   */
  private async isMicrophoneDenied(): Promise<boolean> {
    try {
      if (navigator.permissions) {
        const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        return status.state === 'denied';
      }
    } catch {
      // Permissions API unsupported — let SpeechRecognition decide
    }
    return false;
  }

  private stopVoiceSearch(): void {
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch (error) { }
      this.recognition = null;
    }
    this.isListening = false;
  }

  private getVoiceSearchErrorMessage(error?: string): string {
    switch (error) {
      case 'not-allowed':
        return 'Microphone permission is required. Please enable it in your device settings.';
      case 'service-not-allowed':
        return 'Voice search service is unavailable on this device. Please use the keyboard to search.';
      case 'no-speech':
        return 'No voice detected. Please try again.';
      case 'audio-capture':
        return 'Microphone is not available on this device.';
      case 'network':
        return 'Voice search needs a stable internet connection.';
      default:
        return 'Voice search could not hear that. Please try again.';
    }
  }

  private updateSearchResults(): void {
    const keyword = this.searchKeyword.trim().toLowerCase();
    if (!keyword) {
      this.isSearching = false;
      this.searchItems = [];
      return;
    }
    this.isSearching = true;
    if (this.selectedCategoryItem) return;
    this.searchItems = this.categoryItems[this.selectedCategory].filter(item => this.matchesSearch(item, keyword));
  }

  private matchesSearch(item: LearningCategorySummary, keyword: string): boolean {
    return [item.name, item.categoryName, item.description, item.type]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(keyword);
  }

  getCategoryTitle(item: LearningCategorySummary): string {
    return item.name || item.categoryName || 'Untitled';
  }

  getCategoryImage(item: LearningCategorySummary): string {
    // Category thumbnails are intended for tiny previews. These cards render
    // at 40-48 CSS pixels and need more source pixels on high-density phones,
    // so prefer the full category artwork whenever the API provides it.
    return item.image || item.thumbnailUrl || this.getCategoryFallbackImage();
  }

  isPhotographicCategoryImage(item: LearningCategorySummary): boolean {
    const imageUrl = this.getCategoryImage(item).split('?')[0].toLowerCase();
    return /\.(jpe?g|webp|avif)$/.test(imageUrl);
  }

  getCategoryImageFit(item: LearningCategorySummary): 'cover' | 'contain' {
    // Category art is an illustration, not a photo thumbnail. Preserve every
    // part of it (especially the lower artwork) instead of cropping it to fill.
    return 'contain';
  }

  getCategoryFallbackImage(): string {
    if (this.parentView || this.childView) {
      return this.parentCategoryTabs.find(tab => tab.id === this.selectedCategory)?.parentIcon
        || 'assets/figma/parent-child-learning/tab-quizzes.webp';
    }
    switch (this.selectedCategory) {
      case 'quizzes':
        return 'assets/Icons-Neutral/Icon-Content-Quiz.webp';
      case 'articles':
        return 'assets/Icons-Neutral/Icon-Content-Articles.webp';
      case 'masterclass':
        return 'assets/Icons-Neutral/Icon-Content-ForYou.webp';
      case 'puzzles':
      default:
        return 'assets/Icons-Neutral/Icon-Content-Puzzle.webp';
    }
  }

  getCategoryCountText(item: LearningCategorySummary): string {
    const count = this.toCategoryCount(item.pendingCount ?? item.count);
    return `${count} pending`;
  }

  clearSearch(): void {
    this.searchKeyword = '';
    this.isSearching = false;
    this.searchItems = [];
    this.parentPage = 1;
  }

  onCategoryCardClick(item: LearningCategorySummary): void {
    const categoryName = item.categoryName || item.name;
    if (!categoryName) return;
    this.scrollLearningToTop();

    this.selectedCategoryItem = item;
    this.categoryContentItems = [];
    this.categoryContentLoading = true;
    this.categoryContentError = false;
    this.parentStatus = 'pending';
    this.parentPage = 1;
    this.parentSearchOpen = false;
    this.clearSearch();
    // Keep MasterClass in the current Learning UI for every role.  Passing the
    // viewer's ID for child/self lets the API return `assignedToChild` for the
    // exact account, rather than showing the old Academy subject page.
    const requestChildId = this.parentView
      ? this.selectedChildId
      : this.selectedCategory === 'masterclass' && this.childView
        ? this.authService.getUserId()
        : null;
    const requestAge = this.parentView
      ? this.getSelectedChildAge()
      : this.authService.getCurrentUserAge();

    let request: Observable<LearningCardData[]>;
    if (this.selectedCategory === 'masterclass') {
      request = this.academyService.getCoursesByCategory(
        categoryName,
        requestAge,
        requestChildId
      ).pipe(map(courses => (courses || []).map(course => this.mapCourseToLearningCard(course))));
    } else if (this.selectedCategory === 'articles') {
      const articleUserId = this.parentView
        ? this.selectedChildId
        : this.authService.getUserId();
      const articleAge = this.parentView
        ? this.getSelectedChildAge()
        : this.authService.getCurrentUserAge();
      request = this.learningService.fetchArticlesForLearningCategory(
        categoryName,
        !this.parentView,
        articleUserId,
        articleAge
      );
    } else {
      request = this.learningService.fetchChallengesForLearningCategory(
        categoryName,
        this.getSelectedChallengeType(),
        !this.parentView,
        requestChildId,
        requestAge
      );
    }

    request.pipe(takeUntil(this.destroy$), takeUntil(this.childRequestCancel$)).subscribe({
      next: items => {
        if (this.parentView && String(requestChildId) !== String(this.selectedChildId)) return;
        if (this.selectedCategoryItem !== item) return;
        this.categoryContentItems = items;
        // The category summary may still report the total (pending + read).
        // Once the user-scoped listing arrives, use the same status calculation
        // as the Pending tab for both the detail heading and the outer card.
        const pendingCount = items.filter(entry => this.getParentItemStatus(entry) === 'pending').length;
        const updatedCategory = { ...item, pendingCount, count: pendingCount };
        this.selectedCategoryItem = updatedCategory;
        this.categoryItems[this.selectedCategory] = this.categoryItems[this.selectedCategory].map(category =>
          category.id === item.id ? updatedCategory : category
        );
        this.categoryContentLoading = false;
      },
      error: () => {
        if (this.parentView && String(requestChildId) !== String(this.selectedChildId)) return;
        if (this.selectedCategoryItem !== item) return;
        this.categoryContentItems = [];
        this.categoryContentLoading = false;
        this.categoryContentError = true;
      }
    });
  }

  private getSelectedChildAge(): number | null {
    return this.calculateChildAge(this.selectedChild);
  }

  private calculateChildAge(child: ChildInfo | null | undefined): number | null {
    return selectedChildAge(child ?? null);
  }

  closeCategoryContent(): void {
    this.selectedCategoryItem = null;
    this.categoryContentItems = [];
    this.categoryContentLoading = false;
    this.categoryContentError = false;
    this.parentSearchOpen = false;
    this.parentStatus = 'pending';
    this.parentPage = 1;
    this.clearSearch();
    if (this.searchKeyword.trim()) this.updateSearchResults();
    this.scrollLearningToTop();
  }

  private scrollLearningToTop(): void {
    setTimeout(() => void this.ionContent?.scrollToTop(0), 0);
  }

  private mapCourseToLearningCard(course: Course): LearningCardData {
    return {
      id: course.id,
      title: course.courseName,
      description: course.description || '',
      image: course.thumbnailUrl || this.getCategoryFallbackImage(),
      coins: Number(course.totalCoins || 0),
      difficulty: course.difficulty || '',
      buttonText: '',
      type: 'masterclass',
      subType: course.category || '',
      timeDuration: course.duration ? String(course.duration) : '',
      rawData: course
    };
  }

  private getSelectedChallengeType(): 'QUIZ' | 'PUZZLE' | undefined {
    if (this.selectedCategory === 'quizzes') return 'QUIZ';
    if (this.selectedCategory === 'puzzles') return 'PUZZLE';
    return undefined;
  }
}
