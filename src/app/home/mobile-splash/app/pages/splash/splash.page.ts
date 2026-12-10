import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Inject,
  NgZone,
  OnDestroy,
  Output,
  PLATFORM_ID,
  ViewEncapsulation,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { IonContent } from '@ionic/angular/standalone';
import { initHomeHero } from '../home-landing/components/home-hero/home-hero.runtime';
import { LoggedOutMenuComponent } from '../../../../logged-out-menu/logged-out-menu.component';
import { initSplash } from './splash.runtime';

/**
 * First-run splash: six slides, each answering one question in the order people ask them
 * (What is it? · My day? · Why come back? · Help nearby? · School things? · What do parents get?).
 * The slides advance automatically or via Next. The last screen offers Continue.
 * `?from=eduhub|shop|…` (any slide's data-key) puts that slide first, for visitors arriving from those pages.
 *
 * Slide 1 reuses the website hero animation (home-hero.runtime.ts and its stylesheet). The other stories live in
 * splash.runtime.ts (framework-free, also run by the static preview). Both run outside Angular's zone and are
 * released in ngOnDestroy. ViewEncapsulation.None: the runtimes create DOM that must be styled; selectors are prefixed sp-.
 */
@Component({
  selector: 'sm-splash-page',
  standalone: true,
  imports: [IonContent, LoggedOutMenuComponent],
  templateUrl: './splash.page.html',
  styleUrls: ['../../../theme/superme-tokens.css', './splash.page.scss', '../home-landing/components/home-hero/home-hero.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
})
export class SplashPage implements AfterViewInit, OnDestroy {
  @Output() readonly completed = new EventEmitter<void>();

  readonly showNavigation = Capacitor.getPlatform() !== 'android';

  private destroy: Array<() => void> = [];

  constructor(
    private readonly el: ElementRef<HTMLElement>,
    private readonly zone: NgZone,
    private readonly route: ActivatedRoute,
    @Inject(PLATFORM_ID) private readonly platformId: object,
  ) {}

  ngAfterViewInit(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    const host = this.el.nativeElement;
    const first = this.route.snapshot.queryParamMap.get('from');
    this.zone.runOutsideAngular(() => {
      this.destroy.push(initSplash(host, { first, onDone: () => this.zone.run(() => this.completed.emit()) }));
      this.destroy.push(initHomeHero(host));
    });
  }

  ngOnDestroy(): void {
    this.destroy.forEach((d) => d());
  }

  goBack(): boolean {
    const back = this.el.nativeElement.querySelector<HTMLButtonElement>('[data-back]:not(.is-off)');
    if (!back) return false;
    back.click();
    return true;
  }
}
