import { AfterViewInit, Component, ElementRef, Input, NgZone, OnDestroy } from '@angular/core';
import { AuthService } from '../../services/auth.service';
import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';

interface AdPosition {
  id: string;
  placement: AdPlacement;
  visible: boolean;
  load: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
  viewport: number;
}

export type AdPlacement = 'article' | 'learning' | 'masterclass' | 'eduhub' | 'shop';

export function canShowAndroidAds(auth?: AuthService): boolean {
  if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('AdMobAds') || !auth?.isLoggedIn()) return false;
  const profile = auth.getUserData();
  const role = String(auth.getUserRelationship() ?? '').toUpperCase();
  const age = auth.getCurrentUserAge();
  if (!profile || age == null || age < 18) return false;
  return role === 'CHILD' || ((role === 'PARENT' || role === 'SELF') && profile.asChild !== true);
}

export const AdMobAds = registerPlugin<{
  addListener(name: 'slotUnavailable', callback: (data: { id: string }) => void): Promise<PluginListenerHandle>;
  privacyStatus(): Promise<{ required: boolean }>;
  showPrivacyOptions(): Promise<void>;
  prepareQuiz(): Promise<void>;
  showQuiz(): Promise<void>;
  rewardedTestAvailable(): Promise<{ available: boolean }>;
  showRewarded(options: { claimToken?: string }): Promise<{ earned: boolean }>;
  position(options: AdPosition): Promise<void>;
  remove(options: { id: string }): Promise<void>;
}>('AdMobAds');

@Component({
  selector: 'app-android-ad',
  standalone: true,
  template: `@if (enabled) { <div aria-hidden="true" [style.height.px]="placement === 'learning' ? 60 : 250"></div> }`,
  styles: [':host { display: block; }'],
})
export class AndroidAdComponent implements AfterViewInit, OnDestroy {
  @Input({ required: true }) placement!: AdPlacement;
  private static nextId = 0;
  private readonly id = `android-ad-${++AndroidAdComponent.nextId}`;
  private unavailable = false;
  private listener?: PluginListenerHandle;
  get enabled(): boolean { return !this.unavailable && canShowAndroidAds(this.auth); }
  private frame = 0;
  private previous = '';
  private destroyed = false;
  private pending?: Promise<void>;

  constructor(private readonly element: ElementRef<HTMLElement>, private readonly zone: NgZone, private readonly auth: AuthService) {}

  ngAfterViewInit(): void {
    if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('AdMobAds')) return;
    void AdMobAds.addListener('slotUnavailable', ({ id }) => {
      if (id === this.id && !this.destroyed) this.zone.run(() => { this.unavailable = true; });
    }).then(listener => {
      if (this.destroyed) return listener.remove();
      this.listener = listener;
      this.zone.runOutsideAngular(() => this.trackPosition());
      return undefined;
    }).catch(() => { this.unavailable = true; });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.frame);
    void this.listener?.remove();
    if (this.previous) {
      void (this.pending ?? Promise.resolve()).then(() => AdMobAds.remove({ id: this.id })).catch(() => undefined);
    }
  }

  private trackPosition(): void {
    if (this.destroyed) return;
    this.frame = requestAnimationFrame(() => this.trackPosition());
    if (this.pending) return;

    const slot = this.element.nativeElement;
    const { x, y, width, height } = slot.getBoundingClientRect();
    const load = this.enabled && document.visibilityState === 'visible' && width > 2 && height > 2 &&
      x < window.innerWidth && x + width > 0 && y < window.innerHeight && y + height > 0;
    const visible = load &&
      slot.contains(document.elementFromPoint(x + 1, y + 1)) &&
      slot.contains(document.elementFromPoint(x + width - 1, y + height - 1));
    const options: AdPosition = {
      id: this.id, placement: this.placement, visible, load,
      left: Math.round(x), top: Math.round(y),
      width: Math.round(width), height: Math.round(height),
      viewport: window.innerWidth,
    };
    const key = visible ? JSON.stringify(options) : load ? 'prefetch' : 'hidden';
    if (key === this.previous) return;
    this.previous = key;
    this.pending = AdMobAds.position(options).catch(error => {
      console.warn('Android ad could not be positioned', error);
    }).finally(() => { this.pending = undefined; });
  }
}
