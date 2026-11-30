import { InteractionHapticsService } from './interaction-haptics.service';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, throwError, forkJoin, map, tap } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';
import { EduHubCityService } from './eduhub-city.service';

/**
 * The response contract exposed by GET /eduhub/nearby.  Keeping this model
 * deliberately aligned with the live API avoids displaying Figma sample data
 * for fields the backend does not currently provide (for example, a schedule).
 */
export interface EduHubEventItem {
  id: number;
  categoryId: number | null;
  categoryName: string | null;
  entityType: string;
  /** Events are named by `title`; `name` is often intentionally empty. */
  name: string | null;
  title?: string | null;
  phone: string | null;
  email: string | null;
  bio: string | null;
  fee: number | null;
  imageUrls: string[];
  address: string | null;
  city: string | null;
  state: string | null;
  status: string;
  accountStatus?: string | null;
  isActive?: boolean | null;
  verified: boolean;
  latitude: number | null;
  longitude: number | null;
  exactLocation: string | null;
  unlocked: boolean;
  unlockCost: number | null;
  /** true if this viewer had already unlocked this listing before this response's call. */
  alreadySpentCoinsForThisProfile?: boolean;
  /** Coins actually deducted by the unlock-contact call that produced this response: 0 on a repeat unlock, unlockCost on the first. */
  coinsSpent?: number | null;
  /** Viewer's coin balance after the unlock-contact call; null when nothing was spent. */
  remainingBalance?: number | null;
  startDt?: string | null;
  endDt?: string | null;
  venue?: string | null;
  organizer?: string | null;
  contactPerson?: string | null;
  instructor?: string | null;
  isFree?: boolean | null;
  regLink?: string | null;
  description?: string | null;
  /** Total like count for this item. */
  champsLiked?: number | null;
  /** Whether the requesting user has liked this item. */
  likedBySelf?: boolean;
}

export interface EduHubEventPage {
  content: EduHubEventItem[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  searchScope?: 'NEARBY' | 'CITY' | 'STATE' | 'COUNTRY' | 'ALL';
  message?: string;
}

export type EduHubEventEntityType = 'Events' | 'Workshop';

@Injectable({ providedIn: 'root' })
export class EduHubEventsService {
  getCombinedPage(page: number, size = 20, city?: string): Observable<EduHubEventPage> {
    return forkJoin([
      this.getPage('Events', page, size, city),
      this.getPage('Workshop', page, size, city)
    ]).pipe(map(([events, workshops]) => ({
      // Interleave the two feeds so a short Home preview includes both types.
      content: Array.from({ length: Math.max(events.content.length, workshops.content.length) }, (_, index) =>
        [events.content[index], workshops.content[index]].filter(Boolean)
      ).reduce((items, pair) => items.concat(pair), [] as EduHubEventItem[]),
      searchScope: [events, workshops].some(result => result.searchScope === 'STATE' && result.content.length)
        ? 'STATE' : undefined,
      page,
      size: size * 2,
      totalElements: events.totalElements + workshops.totalElements,
      totalPages: Math.max(events.totalPages, workshops.totalPages)
    })));
  }
  constructor(
    private readonly http: HttpClient,
    private readonly authService: AuthService,
    private readonly location: EduHubCityService,
    private readonly haptics?: InteractionHapticsService
  ) {}

  getPage(
    entityType: EduHubEventEntityType,
    page: number,
    size = 20,
    city?: string
  ): Observable<EduHubEventPage> {
    let params = new HttpParams()
      .set('entityType', entityType === 'Events' ? 'event' : 'workshop')
      .set('page', String(page))
      .set('size', String(size));

    const userId = this.authService.getUserId();
    if (userId != null) {
      params = params.set('forUserId', String(userId));
    }
    const selectedCity = String(city ?? '').trim();
    for (const [key, value] of Object.entries(this.location.nearbyFilter)) {
      if (value) params = params.set(key, value);
    }
    if (selectedCity && selectedCity !== this.location.city) {
      params = params.delete('state').set('city', selectedCity);
    }

    return this.http.get<EduHubEventPage>(`${environment.apiUrl}/eduhub/nearby`, {
      headers: this.getHeaders(),
      params
    });
  }

  /**
   * POST /eduhub/like?userId=&id=&like= — toggles the like state for an
   * EduHub item (event/workshop/shop listing). Returns the same DTO shape as
   * the list/detail endpoints, with `champsLiked`/`likedBySelf` refreshed.
   */
  toggleLike(itemId: number, like: boolean): Observable<Partial<EduHubEventItem>> {
    const userId = this.authService.getUserId();
    if (userId == null) {
      return throwError(() => new Error('Unable to identify your account. Please sign in again.'));
    }

    const params = new HttpParams()
      .set('userId', String(userId))
      .set('id', String(itemId))
      .set('like', String(like));

    return this.http.post<Partial<EduHubEventItem>>(
      `${environment.apiUrl}/eduhub/like`,
      null,
      { headers: this.getHeaders(), params }
    ).pipe(tap(() => this.haptics?.play('tap')));
  }

  /**
   * Reuses the established EduHub contact-unlock interaction already used by
   * directory listings. The returned record is intentionally partial because
   * protected fields are added only after the server authorises the unlock.
   */
  unlockContact(itemId: number): Observable<Partial<EduHubEventItem>> {
    const userId = this.authService.getUserId();
    if (userId == null) {
      return throwError(() => new Error('Unable to identify your account. Please sign in again.'));
    }

    const params = new HttpParams()
      .set('userId', String(userId))
      .set('id', String(itemId));

    return this.http.post<Partial<EduHubEventItem>>(
      `${environment.apiUrl}/eduhub/unlock-contact`,
      null,
      { headers: this.getHeaders(), params }
    ).pipe(tap(response => {
      if (Number(response?.coinsSpent) > 0) this.haptics?.play('tap');
    }));
  }

  private getHeaders(): HttpHeaders {
    const token = this.authService.getToken();
    let headers = new HttpHeaders({
      Accept: 'application/json',
      'x-skip-loading': '1'
    });

    if (token) {
      headers = headers.set(
        'Authorization',
        token.startsWith('Bearer ') ? token : `Bearer ${token}`
      );
    }

    return headers;
  }
}
