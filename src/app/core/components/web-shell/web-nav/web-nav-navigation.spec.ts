import { provideLocationMocks } from '@angular/common/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, Router, RouterOutlet, Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Capacitor } from '@capacitor/core';
import { filter, firstValueFrom } from 'rxjs';
import { AppRoutingModule } from 'src/app/app-routing.module';
import { AuthService } from 'src/app/core/services/auth.service';
import { WebNavComponent } from './web-nav.component';

@Component({ standalone: true, template: 'Dashboard or tab content' })
class PageStub {}

@Component({ standalone: true, template: 'Legacy home child' })
class LegacyHomeStub {}

@Component({
  standalone: true,
  imports: [WebNavComponent, RouterOutlet],
  template: '<web-nav></web-nav><router-outlet></router-outlet>'
})
class ShellStub {}

describe('Signed-in web Home navigation', () => {
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AppRoutingModule],
      providers: [
        provideLocationMocks(),
        { provide: AuthService, useValue: { isParentUser: () => false } }
      ]
    });
    router = TestBed.inject(Router);
    spyOn(Capacitor, 'isNativePlatform').and.returnValue(false);

    // Keep the production route order and match guards. Stub out the lazy
    // pages and account guard so the spec needs no account or network.
    const signedInPages: Routes = [{
      path: '',
      component: ShellStub,
      children: [
        { path: '', component: PageStub, pathMatch: 'full' },
        { path: 'home', component: PageStub },
        { path: 'journal', component: PageStub }
      ]
    }];
    router.resetConfig(router.config
      .filter(route => route.path === 'home' || (route.path === '' && route.canActivate))
      .map(route => ({
        ...route,
        canActivate: undefined,
        loadChildren: () => route.canActivate ? signedInPages : [
          { path: '', component: LegacyHomeStub, pathMatch: 'full' },
          { path: 'reset-password', component: LegacyHomeStub }
        ]
      })));
  });

  it('keeps the same bar mounted and requests Home once', async () => {
    const harness = await RouterTestingHarness.create('/home');
    const nav = harness.routeNativeElement?.querySelector('web-nav');
    expect(nav).toBeTruthy();

    await harness.navigateByUrl('/journal', ShellStub);
    expect(harness.routeNativeElement?.querySelector('web-nav')).toBe(nav);

    const home = harness.routeNativeElement?.querySelector<HTMLAnchorElement>('a.web-header__brand');
    expect(home).toBeTruthy();
    const navigate = spyOn(router, 'navigateByUrl').and.callThrough();
    const navigationEnd = firstValueFrom(router.events.pipe(filter(event => event instanceof NavigationEnd)));
    home?.click();
    await navigationEnd;
    harness.detectChanges();

    expect(navigate).toHaveBeenCalledTimes(1);
    expect(router.url).toBe('/home');
    expect(harness.routeNativeElement?.querySelector('web-nav')).toBe(nav);
  });

  it('keeps legacy nested Home URLs available', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/home/reset-password', LegacyHomeStub);
    expect(harness.routeNativeElement?.textContent).toBe('Legacy home child');
  });
});
