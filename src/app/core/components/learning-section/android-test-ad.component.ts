import { AfterViewInit, Component, ElementRef, Input, NgZone, OnDestroy } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';

interface AdPosition {
  id: string;
  format: 'banner' | 'native';
  visible: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
  viewport: number;
}

const TestAds = registerPlugin<{
  position(options: AdPosition): Promise<void>;
  remove(options: { id: string }): Promise<void>;
}>('TestAds');

@Component({
  selector: 'app-android-test-ad',
  standalone: true,
  template: `@if (enabled) { <div aria-hidden="true" [style.height.px]="format === 'banner' ? 60 : 180"></div> }`,
  styles: [':host { display: block; }'],
})
export class AndroidTestAdComponent implements AfterViewInit, OnDestroy {
  @Input({ required: true }) format!: AdPosition['format'];
  private static nextId = 0;
  private readonly id = `test-ad-${++AndroidTestAdComponent.nextId}`;
  readonly enabled = Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('TestAds');
  private frame = 0;
  private previous = '';
  private destroyed = false;
  private pending?: Promise<void>;

  constructor(private readonly element: ElementRef<HTMLElement>, private readonly zone: NgZone) {}

  ngAfterViewInit(): void {
    if (this.enabled) this.zone.runOutsideAngular(() => this.trackPosition());
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.frame);
    if (this.enabled) {
      void (this.pending ?? Promise.resolve()).then(() => TestAds.remove({ id: this.id })).catch(() => undefined);
    }
  }

  private trackPosition(): void {
    if (this.destroyed) return;
    this.frame = requestAnimationFrame(() => this.trackPosition());
    if (this.pending) return;

    const slot = this.element.nativeElement;
    const { x, y, width, height } = slot.getBoundingClientRect();
    const visible = width > 2 && height > 2 &&
      slot.contains(document.elementFromPoint(x + 1, y + 1)) &&
      slot.contains(document.elementFromPoint(x + width - 1, y + height - 1));
    const options: AdPosition = {
      id: this.id, format: this.format, visible,
      left: Math.round(x), top: Math.round(y),
      width: Math.round(width), height: Math.round(height),
      viewport: window.innerWidth,
    };
    const key = visible ? JSON.stringify(options) : 'hidden';
    if (key === this.previous) return;
    this.previous = key;
    this.pending = TestAds.position(options).catch(error => {
      console.warn('Android test ad could not be positioned', error);
    }).finally(() => { this.pending = undefined; });
  }
}
