import { DOCUMENT } from '@angular/common';
import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Capacitor } from '@capacitor/core';
import { InteractionHapticsService } from './interaction-haptics.service';

describe('InteractionHapticsService', () => {
  let haptics: InteractionHapticsService;
  let vibrate: jasmine.Spy;
  let stopListening: (() => void) | undefined;

  beforeEach(() => {
    const view = { navigator: { vibrate: jasmine.createSpy('vibrate') } };
    vibrate = view.navigator.vibrate;
    spyOn(Capacitor, 'isNativePlatform').and.returnValue(false);
    const hapticDocument = Object.create(document, {
      defaultView: { value: view },
      hidden: { value: false, writable: true },
      addEventListener: { value: document.addEventListener.bind(document) },
    });
    haptics = Injector.create({
      parent: TestBed.inject(Injector),
      providers: [{ provide: DOCUMENT, useValue: hapticDocument }, InteractionHapticsService],
    }).get(InteractionHapticsService);
  });

  afterEach(() => {
    stopListening?.();
    stopListening = undefined;
  });

  it('uses six distinct vibration patterns in compatible browsers', () => {
    haptics.play('tick');
    haptics.play('tap');
    haptics.play('success');
    haptics.play('warning');
    haptics.play('error');
    haptics.play('celebrate');
    expect(new Set(vibrate.calls.allArgs().map(args => JSON.stringify(args))).size).toBe(6);
  });

  it('reports the same activity expiry once across multiple observers', () => {
    const deadline = Date.now();
    haptics.timerFinished({ id: 42, type: 'tasks' }, deadline);
    haptics.timerFinished({ id: 42, type: 'tasks' }, deadline);
    haptics.timerFinished({ id: 42, type: 'habits' }, deadline);
    expect(vibrate).toHaveBeenCalledTimes(2);
  });

  it('plays the toggle and tab patterns for Ionic control changes', () => {
    stopListening = haptics.listen();
    const toggle = document.createElement('ion-toggle');
    const segment = document.createElement('ion-segment');
    document.body.append(toggle, segment);
    try {
      toggle.dispatchEvent(new Event('ionChange'));
      segment.dispatchEvent(new Event('ionChange'));
      expect(vibrate.calls.allArgs()).toEqual([[8], [4]]);
    } finally {
      toggle.remove();
      segment.remove();
    }
  });

  it('fires once when a refresh gesture reaches the threshold', async () => {
    stopListening = haptics.listen();
    const refresher = document.createElement('ion-refresher');
    let progress = 0.5;
    Object.defineProperty(refresher, 'getProgress', { value: () => Promise.resolve(progress) });
    document.body.append(refresher);
    try {
      refresher.dispatchEvent(new Event('ionStart'));
      refresher.dispatchEvent(new Event('ionPull'));
      await Promise.resolve();
      expect(vibrate).not.toHaveBeenCalled();
      progress = 1;
      refresher.dispatchEvent(new Event('ionPull'));
      refresher.dispatchEvent(new Event('ionPull'));
      await Promise.resolve();
      refresher.dispatchEvent(new Event('ionRefresh'));
      expect(vibrate).toHaveBeenCalledOnceWith(8);
    } finally {
      refresher.remove();
    }
  });
});
