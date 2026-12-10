import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { AcademySectionComponent } from './academy-section.component';
import { AcademyFeedResponse, AcademyService } from '../../services/academy.service';
import { AuthService } from '../../services/auth.service';
import { LearningService } from '../../services/learning.service';

describe('Home MasterClass progress', () => {
  let academy: jasmine.SpyObj<AcademyService>;
  let learning: jasmine.SpyObj<LearningService>;

  const page = (totalPending: number) => ({ page: 0, totalPages: 0, totalPending, totalCompleted: 1, items: [] });

  beforeEach(async () => {
    academy = jasmine.createSpyObj<AcademyService>('AcademyService', ['getAcademyFeed', 'getCourseById']);
    learning = jasmine.createSpyObj<LearningService>('LearningService', ['fetchArticleCategories', 'fetchLearningPage']);
    learning.fetchArticleCategories.and.returnValue(of([]));
    learning.fetchLearningPage.and.returnValue(of(page(1)));
    await TestBed.configureTestingModule({
      imports: [AcademySectionComponent],
      providers: [
        { provide: AcademyService, useValue: academy },
        { provide: AuthService, useValue: { getCurrentUserAge: () => 15 } },
        { provide: LearningService, useValue: learning },
        { provide: Router, useValue: { navigate: jasmine.createSpy('navigate') } },
      ],
    }).compileComponents();
  });

  it('uses the same account-scoped total as Learning even when the preview feed says completed', () => {
    academy.getAcademyFeed.and.returnValue(of({ state: 3, headerTitle: 'Your Skills Quest' }));
    learning.fetchLearningPage.and.returnValue(of(page(7)));
    learning.fetchArticleCategories.and.returnValue(of([
      { id: 1, categoryName: 'Education', pendingCount: 4, count: 43 },
      { id: 2, categoryName: 'Nature', pendingCount: 0, count: 20 },
    ]));
    const fixture = TestBed.createComponent(AcademySectionComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.articleCount).toBe(4);
    expect(fixture.componentInstance.masterClassCount).toBe(7);
    expect(learning.fetchArticleCategories).toHaveBeenCalledWith(false, null, 15);
    expect(learning.fetchLearningPage).toHaveBeenCalledWith('MASTERCLASS', 0, 'PENDING', '', 15, 1);
    expect(fixture.nativeElement.textContent).not.toContain('completed all courses');
  });

  it('does not claim zero pending or completed when the totals requests fail', () => {
    academy.getAcademyFeed.and.returnValue(of({ state: 3, headerTitle: 'Your Skills Quest' }));
    learning.fetchLearningPage.and.returnValue(throwError(() => new Error('offline')));
    learning.fetchArticleCategories.and.returnValue(throwError(() => new Error('offline')));
    const fixture = TestBed.createComponent(AcademySectionComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.articleCount).toBeNull();
    expect(fixture.componentInstance.masterClassCount).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('completed all courses');
  });

  it('refreshes pending totals on Home return and ignores older responses', () => {
    const stale = new Subject<any[]>();
    academy.getAcademyFeed.and.returnValue(of({ state: 3, headerTitle: 'Your Skills Quest' }));
    const stalePage = new Subject<ReturnType<typeof page>>();
    learning.fetchLearningPage.and.returnValues(stalePage.asObservable(), of(page(2)));
    learning.fetchArticleCategories.and.returnValues(stale.asObservable(), of([{ id: 1, categoryName: 'Education', pendingCount: 1 }]));
    const fixture = TestBed.createComponent(AcademySectionComponent);
    fixture.detectChanges();
    fixture.componentInstance.refreshFromApi();
    stale.next([{ id: 1, categoryName: 'Old', pending: 99, pendingCount: 99 }]);
    stalePage.next(page(99));
    expect(fixture.componentInstance.articleCount).toBe(1);
    expect(fixture.componentInstance.masterClassCount).toBe(2);
  });

  it('shows the original MasterClass empty state when the unified feed reports zero pending', () => {
    academy.getAcademyFeed.and.returnValue(of({ state: 1, courses: [{ id: 7, courseName: 'Stale preview' }] } as any));
    learning.fetchLearningPage.and.returnValue(of(page(0)));
    const fixture = TestBed.createComponent(AcademySectionComponent);
    fixture.detectChanges();

    expect(fixture.componentInstance.masterClassCount).toBe(0);
    expect(fixture.nativeElement.textContent).toContain('All Skills Mastered!');
    expect(fixture.nativeElement.textContent).not.toContain('Stale preview');
    expect(fixture.nativeElement.querySelector('app-learning-empty-state img').getAttribute('src'))
      .toBe('assets/figma/learnings-empty/all-skills-mastered.png');
  });

  const lessonFeed = (courseIds: number[]): AcademyFeedResponse => ({
    state: 2,
    headerTitle: 'Continue Your Skills Quest',
    lessons: courseIds.map((courseId, index) => ({
      lessonId: index + 1,
      lessonTitle: `Lesson ${index + 1}`,
      courseId,
      courseName: `Course ${courseId}`,
      isCompleted: false,
      ctaLabel: 'Continue',
    })),
  });

  it('uses each course detail percentage for the label and bar, including 0 and 100', () => {
    academy.getAcademyFeed.and.returnValue(of(lessonFeed([1, 2, 3])));
    academy.getCourseById.and.callFake(id => of({ completionPercentage: ({ 1: 0, 2: 25, 3: 100 } as Record<number, number>)[Number(id)] } as any));

    const fixture = TestBed.createComponent(AcademySectionComponent);
    fixture.detectChanges();

    expect(academy.getAcademyFeed).toHaveBeenCalledWith(15);
    expect(academy.getCourseById).toHaveBeenCalledTimes(3);
    const labels = [...fixture.nativeElement.querySelectorAll('.academy__progress-label small')] as HTMLElement[];
    const bars = [...fixture.nativeElement.querySelectorAll('.academy__progress-track span')] as HTMLElement[];
    expect(labels.map(label => label.textContent?.trim())).toEqual(['0%', '25%', '100%']);
    expect(bars.map(bar => bar.style.width)).toEqual(['0%', '25%', '100%']);
  });

  it('refreshes progress after returning Home without mixing course IDs', () => {
    const feed = new Subject<AcademyFeedResponse>();
    academy.getAcademyFeed.and.returnValue(feed.asObservable());
    academy.getCourseById.and.returnValues(
      of({ completionPercentage: 25 } as any),
      of({ completionPercentage: 50 } as any),
    );
    const fixture = TestBed.createComponent(AcademySectionComponent);
    fixture.detectChanges();
    feed.next(lessonFeed([7]));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.academy__progress-label small').textContent.trim()).toBe('25%');

    fixture.componentInstance.refreshFromApi();
    feed.next(lessonFeed([7]));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.academy__progress-label small').textContent.trim()).toBe('50%');
  });

  it('does not display a fabricated percentage when detail progress is unavailable', () => {
    academy.getAcademyFeed.and.returnValue(of(lessonFeed([8])));
    academy.getCourseById.and.returnValue(of({ completionPercentage: null } as any));
    const fixture = TestBed.createComponent(AcademySectionComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.academy__progress-label small').textContent.trim()).toBe('—');
  });
});
