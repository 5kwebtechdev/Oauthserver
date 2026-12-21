import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';

import { environment } from '../../../environments/environment';
import { LOCATION_COUNTRIES } from '../components/education-section/eduhub-location-picker/location.data';
import { AuthService } from './auth.service';

export interface EduHubResolvedLocation {
  country: string;
  countryCode?: string;
  state: string;
  city: string;
  source: 'device' | 'ip' | 'default';
}

@Injectable({ providedIn: 'root' })
export class EduHubLocationApi {
  constructor(private readonly http: HttpClient, private readonly auth: AuthService) {}

  resolve(coords?: { lat: number; lng: number }): Observable<EduHubResolvedLocation> {
    const token = this.auth.getToken();
    let headers = new HttpHeaders({ Accept: 'application/json', 'Accept-Language': 'en' });
    if (token) headers = headers.set('Authorization', token.startsWith('Bearer ') ? token : `Bearer ${token}`);
    // No coordinates are sent after permission denial or geolocation failure.
    return this.http.post<EduHubResolvedLocation>(
      `${environment.apiUrl}/eduhub/location/resolve`,
      coords ? { lat: coords.lat, lng: coords.lng } : {},
      { headers }
    ).pipe(map(englishEduHubLocation));
  }
}

/** Prefer the English country catalog and normalize known localized fallback names. */
export function englishEduHubLocation(location: EduHubResolvedLocation): EduHubResolvedLocation {
  if (!location) return location;
  const country = LOCATION_COUNTRIES.find(item => item.code === location.countryCode?.trim().toUpperCase());
  const aliases: Record<string, string> = {
    'இந்தியா': 'India', 'தமிழ் நாடு': 'Tamil Nadu', 'தமிழ்நாடு': 'Tamil Nadu', 'சென்னை': 'Chennai'
  };
  const englishLabel = (value: string): string => {
    const label = value?.trim() || '';
    return aliases[label] ?? (/\p{L}/u.test(label.replace(/\p{Script=Latin}/gu, '')) ? '' : label);
  };
  return { ...location, country: country?.name || englishLabel(location.country),
    state: englishLabel(location.state), city: englishLabel(location.city) };
}
