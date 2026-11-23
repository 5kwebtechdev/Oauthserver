import { TestBed, ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { ModalController } from '@ionic/angular';
import { of, Subject } from 'rxjs';
import { AcademyCourseComponent } from './academy-course.component';
import { AcademyService, CourseDetailResponse, CourseMetadata } from '../../../services/academy.service';
import { CoinService } from '../../../services/coin.service';
import { NavigationService } from '../../../services/navigation.service';
import { AuthService } from '../../../services/auth.service';

describe('Course learning metadata', () => {
  let fixture: ComponentFixture<AcademyCourseComponent>;
  let response: Subject<CourseDetailResponse>;
  let navigationState: Record<string, unknown>;
  const image = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const item = (order: number): CourseMetadata => ({ id: order, order, text: `Learning ${order}`, imageUrl: image });

  beforeEach(async () => {
    response = new Subject<CourseDetailResponse>();
    navigationState = {};
    await TestBed.configureTestingModule({
      imports: [AcademyCourseComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => '19' } } } },
        { provide: Router, useValue: { getCurrentNavigation: () => ({ extras: { state: navigationState } }) } },
        { provide: ModalController, useValue: {} },
        { provide: AcademyService, useValue: { getCourseById: () => response } },
        { provide: AuthService, useValue: { isParentUser: () => false } },
        { provide: NavigationService, useValue: {} },
        { provide: CoinService, useValue: { getTotalCoins: () => 0, loadCoinHistory: () => of({ totalCoins: 0 }) } }
      ]
    }).overrideProvider(ModalController, { useValue: {} }).compileComponents();
    fixture = TestBed.createComponent(AcademyCourseComponent);
    fixture.componentInstance.course = { id: 'preview', title: 'Course', lessons: 0, duration: '0 min', level: 'Beginner', description: '', image: image };
  });

  it('renders the card image while the course request is pending and retains it when details load', () => {
    fixture.componentInstance.course = null;
    navigationState['coursePreview'] = { id: 19, title: 'Spend Wisely', image };
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    const hero = root.querySelector<HTMLImageElement>('.hero-art img');
    expect(hero?.getAttribute('src')).toBe(image);
    expect(hero?.getAttribute('fetchpriority')).toBe('high');
    expect(root.querySelector('h1')?.textContent).toBe('Spend Wisely');
    expect(root.querySelector('.course-lessons')).toBeNull();
    expect(root.querySelector('.hero-cta')).toBeNull();

    response.next({
      id: 19, courseName: 'Spend Wisely', thumbnailUrl: image, noOfLessons: 1, duration: 5,
      lessons: [{ id: 1, title: 'Smart Spending', duration: 5, order: 1, thumbnailUrl: image }]
    } as CourseDetailResponse);
    response.complete();
    fixture.detectChanges();

    expect(root.querySelector('.hero-art img')).toBe(hero);
    expect(root.querySelector('.hero-loading')).toBeNull();
    expect(root.querySelector('.lesson-card__image')?.getAttribute('loading')).toBe('lazy');
    expect(root.querySelector('.hero-cta')).not.toBeNull();
  });

  it('ignores a thumbnail for a different course', () => {
    fixture.componentInstance.course = null;
    navigationState['coursePreview'] = { id: 20, title: 'Another course', image };
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.hero-art img')).toBeNull();
    expect(root.querySelector('.loading-container')).not.toBeNull();
  });

  function render(metadata: CourseMetadata[] | null | undefined) {
    fixture.componentInstance.courseDetail = { courseMetadata: metadata } as CourseDetailResponse;
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  for (const count of [1, 3, 5]) {
    it(`renders exactly ${count} API cards`, () => {
      const root = render(Array.from({ length: count }, (_, i) => item(i + 1)));
      expect(root.querySelectorAll('.learning-summary__item').length).toBe(count);
      expect(root.querySelector('.learning-summary')?.textContent).not.toContain('Think');
    });
  }

  for (const metadata of [null, undefined, []]) {
    it(`hides the section for ${JSON.stringify(metadata)} metadata`, () => {
      expect(render(metadata).querySelector('.learning-summary')).toBeNull();
    });
  }

  it('sorts without changing the API array', () => {
    const metadata = [item(30), item(2), item(10)];
    const root = render(metadata);
    expect(Array.from(root.querySelectorAll('.learning-summary__item strong')).map(el => el.textContent?.trim()))
      .toEqual(['Learning 2', 'Learning 10', 'Learning 30']);
    expect(metadata.map(entry => entry.order)).toEqual([30, 2, 10]);
  });

  it('keeps text without an image and skips missing or blank text', () => {
    const root = render([{ text: 'Text only', order: 1 }, { imageUrl: image }, { text: '   ' }]);
    expect(root.querySelectorAll('.learning-summary__item').length).toBe(1);
    expect(root.querySelector('.learning-summary__item img')).toBeNull();
    expect(root.querySelector('.learning-summary__item')?.textContent).toContain('Text only');
  });

  it('hides a failed image while preserving its learning text', () => {
    const root = render([item(1)]);
    const img = root.querySelector('.learning-summary__item img') as HTMLImageElement;
    img.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(img.hidden).toBeTrue();
    expect(root.querySelector('.learning-summary__item')?.textContent).toContain('Learning 1');
  });
});
