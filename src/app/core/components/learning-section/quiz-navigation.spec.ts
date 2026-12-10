import { fakeAsync, tick } from '@angular/core/testing';
import { of } from 'rxjs';
import { LearningDescriptionComponent } from './learning-description/learning-description.component';
import { QuestionsComponent } from './questions/questions.component';
import { ResultPageComponent } from './result-page/result-page.component';

describe('Completed quiz navigation history', () => {
  afterEach(() => sessionStorage.removeItem('superme.challenge-result'));

  it('returns to the learning list without leaving quiz screens behind on Back', () => {
    const stack = ['/authed/dashboard', '/authed/content', '/authed/content/description/7'];
    let navigationState: any;
    const navigate = (url: string, extras: any = {}) => {
      if (extras.replaceUrl) stack[stack.length - 1] = url;
      else stack.push(url);
      navigationState = extras.state;
      return Promise.resolve(true);
    };
    const router = {
      navigate: (commands: any[], extras: any) => navigate(commands.join('/'), extras),
      navigateByUrl: navigate,
      getCurrentNavigation: () => ({ extras: { state: navigationState } })
    } as any;
    const challenge = { challengeId: 7 } as any;
    const introduction = new LearningDescriptionComponent(router, null!, null!);
    introduction.challenge = challenge;
    introduction.startJourney();
    expect(stack[2]).toBe('/authed/content/questions/7');
    const quiz = new QuestionsComponent(router, null!, null!, null!, null!, null!);
    quiz.challenge = challenge;
    (quiz as any).navigateToResult({ totalQuestions: 5, correctCount: 5 });
    expect(stack[2]).toBe('/authed/content/result');
    const result = new ResultPageComponent(router, null!, null!, null!, null!);
    result.onContinue();
    expect(stack[2]).toBe('/authed/content');
    stack.pop(); // Back from the next screen.
    expect(stack[stack.length - 1]).toBe('/authed/content');
    expect(stack.some(url => /description|questions|result/.test(url))).toBeFalse();
    expect(navigationState.completedChallengeId).toBe(7);
  });

  it('plays a Self quiz reward once when only stored result data is available', fakeAsync(() => {
    const router = { navigate: jasmine.createSpy('navigate'), getCurrentNavigation: () => null } as any;
    const quiz = new QuestionsComponent(router, null!, null!, null!, null!, null!);
    (quiz as any).navigateToResult({ coinsEarned: 25, totalCoins: 525 }, true);

    const from = document.createElement('img');
    from.className = 'reward-icon';
    document.body.appendChild(from);
    const celebrate = jasmine.createSpy('celebrate').and.resolveTo();
    const makeResult = () => new ResultPageComponent(
      router,
      { reset() {} } as any,
      { backButton: { subscribeWithPriority: () => ({ unsubscribe() {} }) } } as any,
      { check() {} } as any,
      { getBadgeProgress: () => of({ badges: [] }) } as any,
      { getUserData: () => ({ relationship: 'SELF' }) } as any,
      { celebrate } as any,
      { nativeElement: document.body },
    );
    const originalHistory = history.state;
    history.replaceState(null, '');
    const result = makeResult();
    try {
      result.ngOnInit();
      result.ngAfterViewInit();
      tick(700);
      expect(celebrate).toHaveBeenCalledOnceWith({
        from, coins: 25, balance: 500, pill: 'floating', confetti: false,
      });

      const reopened = makeResult();
      reopened.ngOnInit();
      reopened.ngAfterViewInit();
      tick(700);
      expect(celebrate).toHaveBeenCalledTimes(1);
      reopened.ngOnDestroy();
    } finally {
      result.ngOnDestroy();
      history.replaceState(originalHistory, '');
      from.remove();
    }
  }));

  it('animates a Parent quiz reward against the signed-in wallet with a different child balance', fakeAsync(() => {
    const router = {
      getCurrentNavigation: () => ({ extras: { state: {
        submissionResult: { coinsEarned: 25, totalCoins: 7025 },
        playMicroReward: true,
      } } }),
    } as any;
    const from = document.createElement('img');
    from.className = 'reward-icon';
    const host = document.createElement('div');
    host.append(from);
    document.body.append(host);
    const celebrate = jasmine.createSpy('celebrate').and.resolveTo();
    const refreshStats = jasmine.createSpy('refreshStats').and.returnValue(of({ coins: 7025 }));
    const loadAccountCoinHistory = jasmine.createSpy('loadAccountCoinHistory').and.returnValue(of({ totalCoins: 525 }));
    const result = new ResultPageComponent(
      router,
      { reset() {} } as any,
      { backButton: { subscribeWithPriority: () => ({ unsubscribe() {} }) } } as any,
      { check() {} } as any,
      { getBadgeProgress: () => of({ badges: [] }) } as any,
      { getUserId: () => '1', isParentUser: () => true } as any,
      { celebrate } as any,
      { nativeElement: host },
      { refreshStats } as any,
      undefined,
      { loadAccountCoinHistory } as any,
    );
    const originalHistory = history.state;
    try {
      result.ngOnInit();
      result.ngAfterViewInit();
      tick(700);
      expect(refreshStats).not.toHaveBeenCalled();
      expect(loadAccountCoinHistory).toHaveBeenCalledTimes(1);
      expect(celebrate).toHaveBeenCalledOnceWith({
        from, coins: 25, balance: 500, pill: 'floating', confetti: false,
      });
    } finally {
      result.ngOnDestroy();
      history.replaceState(originalHistory, '');
      host.remove();
    }
  }));

  it('also replaces the introduction in the no-challenge fallback', () => {
    const router = { navigate: jasmine.createSpy('navigate') } as any;
    new LearningDescriptionComponent(router, null!, null!).startJourney();
    expect(router.navigate).toHaveBeenCalledOnceWith(['/authed/content/questions'], { replaceUrl: true });
  });

  it('returns a parent to their own quizzes instead of the child content feed', () => {
    const navigateByUrl = jasmine.createSpy('navigateByUrl');
    const router = {
      getCurrentNavigation: () => ({ extras: { state: {
        submissionResult: { totalQuestions: 5, correctCount: 4 },
        source: '/authed/content',
        challenge: { challengeId: 7 }
      } } }),
      navigateByUrl
    } as any;
    const parentAuth = { isParentUser: () => true } as any;
    const result = new ResultPageComponent(router, null!, null!, null!, null!, parentAuth);

    result.onContinue();

    expect(navigateByUrl).toHaveBeenCalledOnceWith(
      '/authed/parent-learning?category=quizzes',
      { replaceUrl: true, state: { completedChallengeId: 7 } }
    );
  });

  it('returns a parent to their quiz list when they confirm leaving the quiz', () => {
    const navigateByUrl = jasmine.createSpy('navigateByUrl');
    const parentAuth = { getUserRelationship: () => 'PARENT' } as any;
    const quiz = new QuestionsComponent({ navigateByUrl } as any, null!, null!, null!, null!, null!, parentAuth);
    Object.assign(quiz, { returnUrl: '/content?tab=articles' });

    quiz.quitQuiz();

    expect(navigateByUrl).toHaveBeenCalledOnceWith(
      '/authed/parent-learning?category=quizzes',
      { replaceUrl: true, state: { quizExit: true } }
    );
  });

  it('asks before Android Back leaves an unfinished quiz and only quits after confirmation', () => {
    let onHardwareBack: (() => void) | undefined;
    const unsubscribe = jasmine.createSpy('unsubscribe');
    const platform = {
      backButton: {
        subscribeWithPriority: jasmine.createSpy('subscribeWithPriority').and.callFake((priority: number, handler: () => void) => {
          expect(priority).toBeGreaterThan(10); // AppComponent's navigation handler
          onHardwareBack = handler;
          return { unsubscribe };
        })
      }
    } as any;
    const router = { navigateByUrl: jasmine.createSpy('navigateByUrl') } as any;
    const quiz = new QuestionsComponent(router, null!, null!, null!, platform, null!);

    quiz.ionViewWillEnter();
    onHardwareBack!();
    expect(quiz.showLeaveChallengePopup).toBeTrue();
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    onHardwareBack!();
    expect(quiz.showLeaveChallengePopup).toBeFalse();
    onHardwareBack!();
    quiz.leaveChallengePopupConfig.primaryCTA?.callback?.();
    expect(quiz.showLeaveChallengePopup).toBeFalse();
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    onHardwareBack!();
    quiz.leaveChallengePopupConfig.secondaryCTA?.callback?.();
    expect(router.navigateByUrl).toHaveBeenCalledOnceWith('/authed/content', { replaceUrl: true, state: { quizExit: true } });

    quiz.ionViewWillLeave();
    expect(unsubscribe).toHaveBeenCalled();
  });
});
