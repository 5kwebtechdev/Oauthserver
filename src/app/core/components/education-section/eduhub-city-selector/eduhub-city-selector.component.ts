import { LocationSheetComponent, LocationOption } from '../eduhub-location-picker/location-sheet.component';
import { LOCATION_COUNTRIES } from '../eduhub-location-picker/location.data';
import { INDIA_STATES } from '../../../constants/india-location-options';
import { secureTemporaryStorage as sessionStorage } from '../../../storage/session-storage';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Input, ViewChild, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom, Subscription } from 'rxjs';

import { INDIA_STATE_OPTIONS } from '../../../constants/india-location-options';
import { ALL_EDUHUB_LOCATIONS, EduHubCityService } from '../../../services/eduhub-city.service';
import { LocationService } from '../../../services/location.service';
import { EduHubLocationApi, EduHubResolvedLocation } from '../../../services/eduhub-location.api';

const CURRENT_LOCATION_OPTION = '__current_location__';
const EDUHUB_LOCATION_PROMPTED_KEY = 'superme_eduhub_location_prompted';

@Component({
  selector: 'eduhub-city-selector',
  standalone: true,
  imports: [CommonModule, FormsModule, LocationSheetComponent],
  templateUrl: './eduhub-city-selector.component.html',
  styleUrls: ['./eduhub-city-selector.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EduHubCitySelectorComponent implements OnInit, OnDestroy {
  @Input() automaticOnly = false;
  @ViewChild(LocationSheetComponent) picker?: LocationSheetComponent;
  pickerKind: 'country' | 'city' = 'city';
  get country() { return LOCATION_COUNTRIES.find(item => item.code === this.cityService.country) || LOCATION_COUNTRIES[0]; }
  get allCountries(): boolean { return this.cityService.country === ALL_EDUHUB_LOCATIONS; }
  get displayedCity(): string { return this.cityService.allCities ? 'All' : this.cityService.resolvedCity || this.cityService.city || this.cityService.state || ''; }
  get pickerTitle(): string { return this.pickerKind === 'country' ? 'Select country' : 'Select city'; }
  get pickerSelected(): string {
    return this.pickerKind === 'country' ? this.cityService.country :
      this.cityService.allCities ? ALL_EDUHUB_LOCATIONS : this.displayedCity;
  }
  get pickerOptions(): LocationOption[] {
    const all = { value: ALL_EDUHUB_LOCATIONS, label: 'All' };
    if (this.pickerKind === 'country') return [all, ...LOCATION_COUNTRIES.map(item => ({ value: item.code, label: `${item.flag} ${item.name}` }))];
    const countries = this.allCountries ? LOCATION_COUNTRIES : [this.country];
    const cities = ([] as string[]).concat(...countries.map(country => country.cities));
    if (countries.some(country => country.code === 'IN')) {
      for (const group of Object.values(INDIA_STATES)) cities.push(...group);
    }
    if (this.cityService.city && !this.cityService.allCities) cities.push(this.displayedCity);
    return [{ value: CURRENT_LOCATION_OPTION, label: 'Use current location' }, all, ...[...new Set(cities)].sort((a, b) => a.localeCompare(b)).map(value => ({ value, label: value }))];
  }
  openPicker(kind: 'country' | 'city'): void {
    this.pickerKind = kind;
    this.cdr.detectChanges();
    const frame = this.host.nativeElement.closest<HTMLElement>('ion-content') || document.documentElement;
    this.picker?.open(frame);
  }
  pickLocation(value: string): void {
    if (value === CURRENT_LOCATION_OPTION) {
      void this.picker?.close();
      void this.useCurrentLocation();
      return;
    }
    this.manualSelectionVersion++;
    if (this.pickerKind === 'country') {
      const country = LOCATION_COUNTRIES.find(item => item.code === value);
      if (country || value === ALL_EDUHUB_LOCATIONS) this.cityService.selectCountry(value, ALL_EDUHUB_LOCATIONS);
    } else this.cityService.selectCity(value);
    this.syncRouteLocation();
    void this.picker?.close();
  }
  readonly currentLocationOption = CURRENT_LOCATION_OPTION;
  selectedLocation = '';
  isDetectingLocation = false;
  locationMessage = '';
  private manualSelectionVersion = 0;
  private readonly subscriptions = new Subscription();
  readonly states = INDIA_STATE_OPTIONS;
  readonly stateLabels: Record<string, string> = {
    'Andaman & Nicobar Islands': 'Andaman Nicobar',
    'Dadra & Nagar Haveli and Daman & Diu': 'Daman Diu',
    'Jammu & Kashmir': 'Jammu Kashmir'
  };

  constructor(
    readonly cityService: EduHubCityService,
    private readonly host: ElementRef<HTMLElement>,
    private readonly locationService: LocationService,
    private readonly locationApi: EduHubLocationApi,
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.selectedLocation = this.cityService.state || this.cityService.city;
    this.subscriptions.add(this.cityService.location$.subscribe(() => {
      this.selectedLocation = this.cityService.state || this.cityService.city;
      this.cdr.markForCheck();
    }));

    if (this.automaticOnly) {
      if (!this.cityService.hasSavedCity() && !this.cityService.hasSavedState()) void this.resolveHomeLocation();
      return;
    }

    // An explicit city in an inner-page URL always wins. Automatically asking
    // for the device location here could overwrite a city the user just chose
    // when the Ionic page is recreated or refreshed.
    const routeCity = String(this.route.snapshot.queryParamMap.get('city') ?? '').trim();
    const routeState = String(this.route.snapshot.queryParamMap.get('state') ?? '').trim();
    const routeCountry = this.route.snapshot.queryParamMap.get('country');
    const country = LOCATION_COUNTRIES.find(item => item.code === routeCountry);
    if (routeCountry === ALL_EDUHUB_LOCATIONS) this.cityService.selectCountry(routeCountry, routeCity || ALL_EDUHUB_LOCATIONS);
    if (country && country.code !== this.cityService.country) this.cityService.selectCountry(country.code, routeCity || ALL_EDUHUB_LOCATIONS);
    if (routeCity && routeCity !== this.cityService.city) this.cityService.selectCity(routeCity);
    const canonicalRouteState = this.canonicalState(routeState);
    if (canonicalRouteState && canonicalRouteState !== this.cityService.state) this.cityService.selectState(canonicalRouteState);
    if (!routeCity && !routeState && !this.cityService.hasSavedCity() && !this.cityService.hasSavedState() && !this.cityService.isAutomaticLocation && !this.wasLocationPromptedThisSession()) {
      this.markLocationPromptedThisSession();
      void this.useCurrentLocation();
    }
  }

  ngOnDestroy(): void {
    this.manualSelectionVersion++;
    this.subscriptions.unsubscribe();
  }

  selectLocation(location: string): void {
    if (location === CURRENT_LOCATION_OPTION) {
      void this.useCurrentLocation();
      return;
    }

    this.manualSelectionVersion++;
    this.locationMessage = '';
    const state = this.canonicalState(location);
    if (state) this.cityService.selectState(state);
    else this.cityService.selectCity(location); // Preserve an existing city deep link.
    this.syncRouteLocation();
  }

  private async resolveHomeLocation(): Promise<void> {
    const version = this.manualSelectionVersion;
    const revision = this.cityService.locationRevision;
    try {
      const {coords} = await this.locationService.getCurrentPosition();
      if (revision !== this.cityService.locationRevision || version !== this.manualSelectionVersion) return;
      const lat = coords.latitude, lng = coords.longitude;
      const result = await firstValueFrom(this.locationApi.resolve({lat, lng})).catch(() => null);
      if (revision !== this.cityService.locationRevision || version !== this.manualSelectionVersion) return;
      const location = result?.source === 'default' ? null : result;
      const raw = location?.countryCode?.trim() || location?.country?.trim() || '';
      const match = LOCATION_COUNTRIES.find(item => [item.code, item.name, item.shortName].some(v => v?.toLowerCase() === raw.toLowerCase()));
      if (location?.state?.trim()) {
        this.applyResolvedLocation({...location, country: raw});
        return;
      }
      if (!location?.city && coords.accuracy <= 10000) {
        // Use the nearby state only, never infer a specific town.
        const response = await fetch(new URL('assets/edu-states-v1.json', document.baseURI));
        if (!response.ok) return;
        const {cities}: {cities: [number,number,string,string][]} = await response.json();
        if (revision !== this.cityService.locationRevision || version !== this.manualSelectionVersion) return;
        const scale = Math.cos(lat * Math.PI / 180);
        let best = 15 ** 2;
        let nearest: { state: string; country: string } | undefined;
        for (const [y,x,code,name] of cities) {
          if (Math.abs(y-lat) > 0.14 || (match && match.code !== code)) continue;
          const distance = ((y-lat)*111)**2 + ((x-lng)*111*scale)**2;
          if (distance >= best) continue;
          best = distance;
          nearest = { country: code, state: name };
        }
        if (nearest) this.cityService.applyResolvedLocation({...nearest, city: '', source: 'device'});
      } else if (location?.city) {
        this.applyResolvedLocation({...location, country: raw});
      }
    } catch {
      // Device position or local lookup unavailable. Keep the directory country.
    } finally {
      if (version === this.manualSelectionVersion) this.cdr.markForCheck();
    }
  }

  async useCurrentLocation(): Promise<void> {
    if (this.isDetectingLocation) return;

    const revision = this.cityService.locationRevision;
    const selectionVersion = this.manualSelectionVersion;
    this.isDetectingLocation = true;
    this.locationMessage = 'Detecting current location…';
    this.cdr.markForCheck();

    try {
      let coordinates: { lat: number; lng: number } | undefined;
      try {
        const position = await this.locationService.getCurrentPosition();
        coordinates = { lat: position.coords.latitude, lng: position.coords.longitude };
      } catch {
        // The backend resolves the request IP when device coordinates are unavailable.
      }
      const location = await firstValueFrom(this.locationApi.resolve(coordinates));
      if (revision !== this.cityService.locationRevision || selectionVersion !== this.manualSelectionVersion) return;
      this.applyResolvedLocation(location);
    } catch {
      if (selectionVersion === this.manualSelectionVersion) this.locationMessage = 'Location unavailable. Select a city.';
    } finally {
      this.isDetectingLocation = false;
      this.cdr.markForCheck();
    }
  }

  private applyResolvedLocation(location: EduHubResolvedLocation): void {
    if (!location || location.source === 'default' || (!location.city && !location.state)) {
      this.locationMessage = 'Location unavailable. Select a city.';
      return;
    }
    const state = this.canonicalState(location.state);
    const country = LOCATION_COUNTRIES.find(item => [item.name, item.code, item.shortName].some(value => value.toLowerCase() === location.country.toLowerCase()));
    this.cityService.applyResolvedLocation({
      city: location.city,
      country: country?.code || this.cityService.country,
      state: state || location.state || '',
      source: location.source
    });
    this.syncRouteLocation();
    this.locationMessage = `${[location.city, location.state, location.country].filter(Boolean).join(', ')} (${location.source} location)`;
  }

  private syncRouteLocation(): void {
    if (this.automaticOnly) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { country: this.cityService.country, city: this.cityService.allCities ? ALL_EDUHUB_LOCATIONS : this.cityService.city || null, state: this.cityService.city ? null : this.cityService.state || null },
      queryParamsHandling: 'merge',
      replaceUrl: true
    });
  }

  private canonicalState(value: string): string {
    const normalized = String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const aliases: Record<string, string> = {
      jammukashmir: 'Jammu & Kashmir',
      damandiu: 'Dadra & Nagar Haveli and Daman & Diu',
      dadranagarhaveli: 'Dadra & Nagar Haveli and Daman & Diu',
      andamannicobar: 'Andaman & Nicobar Islands',
      nctofdelhi: 'Delhi',
      pondicherry: 'Puducherry',
      orissa: 'Odisha',
      uttaranchal: 'Uttarakhand'
    };
    return aliases[normalized] || this.states.find(state => state.toLowerCase().replace(/[^a-z0-9]/g, '') === normalized) || '';
  }

  private wasLocationPromptedThisSession(): boolean {
    try {
      return sessionStorage.getItem(EDUHUB_LOCATION_PROMPTED_KEY) === 'true';
    } catch {
      return false;
    }
  }

  private markLocationPromptedThisSession(): void {
    try {
      sessionStorage.setItem(EDUHUB_LOCATION_PROMPTED_KEY, 'true');
    } catch {
      // Session storage can be unavailable in privacy-restricted browsers.
    }
  }
}
