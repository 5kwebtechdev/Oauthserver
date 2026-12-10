import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of, throwError } from 'rxjs';
import { Article } from '../../../models/learning.models';
import { AuthService } from '../../../services/auth.service';
import { BadgePopupService } from '../../../services/badge-popup.service';
import { CoinService } from '../../../services/coin.service';
import { LearningService } from '../../../services/learning.service';
import { MicroRewardService } from '../../../services/micro-reward/micro-reward.service';
import { PetAgeService } from '../../../services/pet-age.service';
import { UserService } from '../../../services/user.service';
import { ArticlePageComponent } from './article-page.component';

describe('Signed-in related articles', () => {
  const article = (id: number, fields: Partial<Article> = {}): Article => ({
    id, title: `Article ${id}`, slug: `article-${id}`, status: 'PUBLISHED', tags: [], ...fields
  } as Article);
  const fetchArticles = jasmine.createSpy('fetchArticles');
  const fetchPublicArticleBySlug = jasmine.createSpy('fetchPublicArticleBySlug');
  const fetchArticleById = jasmine.createSpy('fetchArticleById');
  const navigate = jasmine.createSpy('navigate').and.resolveTo(true);

  beforeEach(() => {
    fetchArticles.calls.reset();
    navigate.calls.reset();
    TestBed.configureTestingModule({
      imports: [ArticlePageComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: {
          paramMap: convertToParamMap({ slug: 'article-1' }), queryParamMap: convertToParamMap({})
        } } },
        { provide: Router, useValue: { navigate, url: '/article/article-1', getCurrentNavigation: () => null } },
        { provide: Location, useValue: {} },
        { provide: AuthService, useValue: { isLoggedIn: () => true, getUserId: () => 1 } },
        ...[BadgePopupService, CoinService, MicroRewardService, PetAgeService, UserService]
          .map(provide => ({ provide, useValue: {} }))
      ]
    }).overrideComponent(ArticlePageComponent, {
      set: { providers: [{ provide: LearningService, useValue: {
        fetchArticles, fetchArticleById, fetchPublicArticleBySlug,
        hasLocallyCompletedArticle: () => false,
        transformArticleToCard: (item: Article) => ({ id: item.id, slug: item.slug, title: item.title })
      } }] }
    });
  });

  it('renders a tag match without an ad slot when there is only one related article', () => {
    fetchPublicArticleBySlug.and.returnValue(of(article(1, { tags: ['Study Skills'] })));
    fetchArticleById.and.returnValue(of(article(1, { keywords: [] })));
    fetchArticles.and.returnValue(of([
      article(1, { tags: ['Study skills'] }),
      article(2, { tags: [' study  skills '] }),
      article(3, { tags: ['Study skills'], status: 'DRAFT' }),
      article(4, { tags: ['Music'] })
    ]));
    const fixture = TestBed.createComponent(ArticlePageComponent);
    fixture.detectChanges();

    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelector('app-android-ad[placement="article"]')).toBeNull();
    expect(page.querySelector('.learning-details-related h2')?.textContent).toBe('Related articles');
    expect(fixture.componentInstance.relatedArticles.map(item => item.id)).toEqual([2]);
    page.querySelector<HTMLButtonElement>('.learning-details-related__card')?.click();
    expect(navigate).toHaveBeenCalledWith(['/article', 'article-2'], jasmine.any(Object));
  });

  it('shows more articles without an ad slot when only one recommendation is available', () => {
    const current = article(1);
    fetchArticleById.and.returnValue(of(current));
    fetchPublicArticleBySlug.and.returnValue(of(current));
    fetchArticles.and.returnValue(of([current, article(2), article(3, { status: 'DRAFT' })]));

    const fixture = TestBed.createComponent(ArticlePageComponent);
    fixture.detectChanges();

    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelector('app-android-ad[placement="article"]')).toBeNull();
    expect(page.querySelector('.learning-details-related h2')?.textContent).toBe('More articles');
    expect(fixture.componentInstance.relatedArticles.map(item => item.id)).toEqual([2]);
  });

  it('prefers a keyword match and keeps the article usable if recommendations fail', () => {
    const current = article(1, { keywords: 'Focus', tags: ['Study Skills'] });
    fetchArticleById.and.returnValue(of(current));
    fetchPublicArticleBySlug.and.returnValue(of(current));
    fetchArticles.and.returnValue(of([
      article(2, { tags: ['Study Skills'] }),
      article(3, { keywords: ['Focus'] })
    ]));
    const fixture = TestBed.createComponent(ArticlePageComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.relatedArticles.map(item => item.id)).toEqual([3, 2]);
    const related = fixture.nativeElement.querySelector('.learning-details-related');
    const firstCard = related.querySelector('.learning-details-related__card');
    expect(firstCard.nextElementSibling?.matches('app-android-ad[placement="article"]')).toBeTrue();

    fetchArticles.and.returnValue(throwError(() => new Error('Service unavailable')));
    const failed = TestBed.createComponent(ArticlePageComponent);
    failed.detectChanges();
    const page: HTMLElement = failed.nativeElement;
    expect(page.querySelector('app-android-ad')).toBeNull();
    expect(page.querySelector('.learning-details-related')).toBeNull();
    expect(page.querySelector('h1')?.textContent).toBe('Article 1');
  });
});
