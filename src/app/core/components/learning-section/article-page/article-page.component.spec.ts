import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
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

  it('renders only the backend recommendations in response order', () => {
    const current = article(1, { relatedArticles: [article(3), article(2)] });
    fetchPublicArticleBySlug.and.returnValue(of(current));
    fetchArticleById.and.returnValue(of(current));
    const fixture = TestBed.createComponent(ArticlePageComponent);
    fixture.detectChanges();

    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelector('app-android-ad[placement="article"]')).not.toBeNull();
    expect(page.querySelector('.learning-details-related h2')?.textContent).toBe('Related articles');
    expect(fixture.componentInstance.relatedArticles.map(item => item.id)).toEqual([3, 2]);
    expect(fetchArticles).not.toHaveBeenCalled();
    page.querySelector<HTMLButtonElement>('.learning-details-related__card')?.click();
    expect(navigate).toHaveBeenCalledWith(['/article', 'article-3'], jasmine.any(Object));
  });

  it('hides recommendations when the backend returns an empty list', () => {
    const current = article(1, { keywords: ['Focus'], relatedArticles: [] });
    fetchPublicArticleBySlug.and.returnValue(of(current));
    fetchArticleById.and.returnValue(of(current));
    const fixture = TestBed.createComponent(ArticlePageComponent);
    fixture.detectChanges();

    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelector('.learning-details-related')).toBeNull();
    expect(fetchArticles).not.toHaveBeenCalled();
  });
});
