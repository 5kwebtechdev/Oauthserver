import { DOCUMENT } from '@angular/common';
import { Injectable, NgZone, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import type { Components } from '@ionic/core';

export type HapticPattern = 'tick' | 'tap' | 'success' | 'warning' | 'error' | 'celebrate';

@Injectable({ providedIn: 'root' })
export class InteractionHapticsService {
  private readonly document = inject(DOCUMENT);
  private readonly zone = inject(NgZone);
  private celebrating = false;
  private selecting = false;
  private readonly finishedTimers = new Map<string, number>();

  play(pattern: HapticPattern): void {
    if (this.document.hidden || (pattern === 'celebrate' && this.celebrating)) return;
    if (!Capacitor.isNativePlatform()) {
      const patterns: Record<HapticPattern, number | number[]> = {
        tick: 4, tap: 8, success: [12, 35, 18], warning: [20, 50, 20],
        error: [25, 40, 25, 40, 25], celebrate: [14, 46, 14, 106, 18, 35, 20],
      };
      try {
        this.document.defaultView?.navigator.vibrate?.(patterns[pattern]);
      } catch {
        // Browser or device does not support vibration.
      }
      return;
    }
    void this.playNative(pattern).catch(() => undefined);
  }

  timerFinished(activity: { id: string | number; type?: string }, deadline: number): void {
    if (this.document.hidden || deadline <= 0) return;
    const key = `${activity.type || 'habits'}:${activity.id}`;
    if (this.finishedTimers.get(key) === deadline) return;
    for (const [timer, end] of this.finishedTimers) {
      if (end < Date.now() - 60_000) this.finishedTimers.delete(timer);
    }
    this.finishedTimers.set(key, deadline);
    this.play('success');
  }

  listen(): () => void {
    return this.zone.runOutsideAngular(() => this.listenToControls());
  }

  private listenToControls(): () => void {
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    const refreshGestures = new WeakMap<Element, { played: boolean }>();
    this.document.addEventListener('click', event => {
      if (!event.isTrusted || !(event.target instanceof Element)) return;
      const tab = event.target.closest('[role="tab"][aria-selected="false"]:not(ion-segment-button)');
      const navLink = event.target.closest(
        '.web-header__brand, .web-header__nav-link[href]:not(.active), .web-header__dropdown-link, .mobile-web-tabs a:not([aria-current="page"])'
      );
      if (navLink instanceof HTMLAnchorElement && !event.ctrlKey && !event.metaKey
        && !event.shiftKey && !event.altKey
        && navLink.pathname + navLink.search !== location.pathname + location.search) {
        this.play('tick');
      } else if (tab && !tab.matches(':disabled, [aria-disabled="true"]')) {
        this.play('tick');
      }
    }, options);
    this.document.addEventListener('change', event => {
      if (event.isTrusted && event.target instanceof HTMLInputElement && event.target.type === 'checkbox') {
        this.play('tap');
      }
    }, options);
    this.document.addEventListener('input', event => {
      if (event.isTrusted && ((event.target instanceof HTMLInputElement && event.target.type === 'range')
        || event.target instanceof HTMLSelectElement)) {
        this.play('tick');
      }
    }, options);
    this.document.addEventListener('ionChange', event => {
      // Ionic emits these change events for user actions, not when values are assigned.
      if (!(event.target instanceof Element)) return;
      if (event.target.matches('ion-toggle, ion-checkbox')) this.play('tap');
      if (event.target.matches('ion-segment, ion-picker')) this.play('tick');
    }, options);
    this.document.addEventListener('ionInput', event => {
      if (event.target instanceof Element && event.target.matches('ion-range')) this.play('tick');
    }, options);
    this.document.addEventListener('ionStart', event => {
      if (event.target instanceof Element && event.target.matches('ion-refresher')) {
        refreshGestures.set(event.target, { played: false });
      }
    }, options);
    this.document.addEventListener('ionPull', event => {
      if (!(event.target instanceof Element) || !event.target.matches('ion-refresher')) return;
      const refresher = event.target as Element & Components.IonRefresher;
      const gesture = refreshGestures.get(refresher);
      if (!gesture || gesture.played || this.usesIonicRefreshHaptics(refresher)) return;
      const threshold = refresher.classList.contains('refresher-native') ? 0.4 : 1;
      void refresher.getProgress().then(progress => {
        if (controller.signal.aborted || refreshGestures.get(refresher) !== gesture || gesture.played) return;
        if (progress > threshold || (threshold === 1 && progress === threshold)) {
          gesture.played = true;
          this.play('tap');
        }
      }).catch(() => undefined);
    }, options);
    this.document.addEventListener('ionRefresh', event => {
      if (!(event.target instanceof Element) || !event.target.matches('ion-refresher')) return;
      if (!refreshGestures.get(event.target)?.played && !this.usesIonicRefreshHaptics(event.target)) this.play('tap');
      refreshGestures.delete(event.target);
    }, options);
    return () => controller.abort();
  }

  private usesIonicRefreshHaptics(refresher: Element): boolean {
    return Capacitor.getPlatform() === 'ios' && refresher.matches('.refresher-native.ios');
  }

  private async playNative(pattern: HapticPattern): Promise<void> {
    switch (pattern) {
      case 'tick':
        if (this.selecting) return;
        this.selecting = true;
        try {
          await Haptics.selectionStart();
          await Haptics.selectionChanged();
        } finally {
          try {
            await Haptics.selectionEnd();
          } finally {
            this.selecting = false;
          }
        }
        return;
      case 'tap':
        await Haptics.impact({ style: ImpactStyle.Light });
        return;
      case 'success':
        await Haptics.notification({ type: NotificationType.Success });
        return;
      case 'warning':
        await Haptics.notification({ type: NotificationType.Warning });
        return;
      case 'error':
        await Haptics.notification({ type: NotificationType.Error });
        return;
      case 'celebrate':
        this.celebrating = true;
        try {
          await Haptics.impact({ style: ImpactStyle.Medium });
          await this.wait(60);
          if (this.document.hidden) return;
          await Haptics.impact({ style: ImpactStyle.Medium });
          await this.wait(120);
          if (!this.document.hidden) await Haptics.notification({ type: NotificationType.Success });
        } finally {
          this.celebrating = false;
        }
    }
  }

  private wait(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
