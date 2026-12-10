import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../services/auth.service';
import { ListingKind } from './listing-payment.service';

const endpoints: Record<ListingKind, string> = {
  TUTOR: 'tutor-claim',
  EDUHUB: 'edu-item-claim',
  PG_HOSTEL: 'pg-hostel-claim',
};

function requireSuccess(response: unknown): void {
  const result = response as { success?: boolean; message?: string } | null;
  if (result?.success !== true) throw new Error(result?.message || 'The server could not confirm this request. Please try again.');
}

export interface ClaimListingTarget {
  kind: ListingKind;
  id: number;
}

export type VerificationChannel = 'EMAIL' | 'WHATSAPP';

export interface VerificationMethod {
  channel: VerificationChannel;
  maskedContact: string;
}

export interface ClaimListingStatus {
  name?: string;
  photoUrl?: string;
  availableVerificationMethods?: VerificationMethod[];
  claimStatus: string;
  claimedByUserId?: number;
  latestClaimStatus?: string;
}

export interface ClaimListingProfile {
  name?: string;
  title?: string;
  phone?: string;
  email?: string;
  city?: string;
  state?: string;
  country?: string;
  description?: string;
  bio?: string;
  address?: string;
  pincode?: string;
  languages?: string[] | string;
  organizer?: string;
  venue?: string;
  regLink?: string;
  contactPerson?: string;
  accommodationType?: string;
  suitableFor?: string;
}

export interface ClaimCertificate {
  isVerified: boolean;
  verifiedDate?: string;
  certificateUrl?: string;
}

@Injectable({ providedIn: 'root' })
export class ClaimListingApiService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  status(target: ClaimListingTarget) {
    return this.http.get<ClaimListingStatus>(this.url(target, 'status'), this.options());
  }

  profile(target: ClaimListingTarget) {
    const listingPaths: Record<ListingKind, string> = {
      TUTOR: 'tutors', EDUHUB: 'eduhub', PG_HOSTEL: 'public/pg-hostels',
    };
    return this.http.get<ClaimListingProfile & { tutor?: ClaimListingProfile; data?: ClaimListingProfile }>(
      `${environment.apiUrl}/${listingPaths[target.kind]}/${target.id}`,
      this.options(),
    ).pipe(map(listing => listing.tutor ?? listing.data ?? listing));
  }

  startVerification(target: ClaimListingTarget, channel: VerificationChannel) {
    const params = new HttpParams().set('channel', channel);
    return this.http.post(this.url(target, 'otp/start'), null, { ...this.options(), params }).pipe(map(requireSuccess));
  }

  verifyCode(target: ClaimListingTarget, channel: VerificationChannel, otp: string) {
    const params = new HttpParams().set('channel', channel);
    const body = params.set('otp', otp);
    return this.http.post(this.url(target, 'otp/verify'), body, { ...this.options(), params }).pipe(map(requireSuccess));
  }

  document(
    target: ClaimListingTarget,
    document: File,
    type: string,
    identity: { name: string; phone: string; email: string },
  ) {
    const body = new FormData();
    body.append('document', document);
    body.append('documentType', type);
    const prefix = target.kind === 'EDUHUB' ? 'organizer' : target.kind === 'PG_HOSTEL' ? 'owner' : '';
    if (prefix) {
      body.append(prefix + 'Name', identity.name);
      body.append(prefix + 'Phone', identity.phone);
      body.append(prefix + 'Email', identity.email);
    }
    return this.http.post(this.url(target, 'document'), body, this.options()).pipe(map(requireSuccess));
  }

  updateBasicDetails(target: ClaimListingTarget, fields: Record<string, string>) {
    const body = new HttpParams({ fromObject: fields });
    return this.http.put(this.url(target, 'basic-details'), body, this.options()).pipe(map(requireSuccess));
  }

  updateProfile(target: ClaimListingTarget, fields: Record<string, string | number>) {
    const body = new FormData();
    for (const [field, value] of Object.entries(fields)) body.append(field, String(value));
    return this.http.put(this.url(target, 'complete-profile'), body, this.options()).pipe(map(requireSuccess));
  }

  updatePhoto(target: ClaimListingTarget, photo: Blob, headline: string) {
    const body = new FormData();
    body.append(target.kind === 'PG_HOSTEL' ? 'photos' : 'photo', photo, 'listing-photo.jpg');
    if (target.kind === 'TUTOR') body.append('headline', headline);
    return this.http.put(this.url(target, 'photo'), body, this.options()).pipe(map(requireSuccess));
  }

  specializations() {
    return this.http.get<{ specializations: string[] }>(
      `${environment.apiUrl}/tutor-claim/specializations`, this.options(),
    );
  }

  certificate(target: ClaimListingTarget) {
    return this.http.get<ClaimCertificate>(this.url(target, 'certificate'), this.options());
  }

  remove(target: ClaimListingTarget, reason: string, note: string) {
    let body = new HttpParams().set('reason', reason);
    if (note) body = body.set('note', note);
    return this.http.post(this.url(target, 'request-removal'), body, this.options()).pipe(map(requireSuccess));
  }

  private url(target: ClaimListingTarget, path: string): string {
    return `${environment.apiUrl}/${endpoints[target.kind]}/${target.id}/${path}`;
  }

  private options() {
    const token = this.auth.getToken();
    if (!token) throw new Error('Sign in to continue.');
    return { headers: new HttpHeaders().set('Authorization', `Bearer ${token}`) };
  }
}
