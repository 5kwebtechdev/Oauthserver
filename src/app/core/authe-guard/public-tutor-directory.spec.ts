import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, provideRouter, Router, RouterOutlet } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { filter, firstValueFrom } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { publicTutorDirectoryCanMatch } from './authe-guard';

@Component({ standalone: true, template: 'Public tutor preview' })
class TutorPreview {}

@Component({ standalone: true, template: 'Directory content' })
class DirectoryContent {}

@Component({
    standalone: true,
    imports: [RouterOutlet],
    template: '<nav aria-label="Signed-in navigation">EduHub</nav><router-outlet></router-outlet>'
})
class SignedInShell {}

describe('Tutor directory route selection', () => {
    let signedIn: boolean;

    beforeEach(() => {
        signedIn = true;
        TestBed.configureTestingModule({ providers: [
            provideLocationMocks(),
            { provide: AuthService, useValue: { isLoggedIn: () => signedIn } },
            provideRouter([
                { path: 'find-a-tutor', canMatch: [publicTutorDirectoryCanMatch], component: TutorPreview },
                {
                    path: '',
                    component: SignedInShell,
                    children: [
                        { path: 'academies', component: DirectoryContent },
                        { path: 'find-a-tutor', component: DirectoryContent },
                        { path: 'tutors/:id', component: DirectoryContent }
                    ]
                }
            ])
        ] });
    });

    it('keeps the same navigation bar mounted from Academies to Tutor and back', async () => {
        const harness = await RouterTestingHarness.create('/academies');
        const router = TestBed.inject(Router);
        const nav = harness.routeNativeElement?.querySelector('nav');
        expect(nav).toBeTruthy();

        await harness.navigateByUrl('/find-a-tutor?city=Mumbai', SignedInShell);
        expect(router.url).toBe('/find-a-tutor?city=Mumbai');
        expect(harness.routeNativeElement?.querySelector('nav')).toBe(nav);
        await harness.navigateByUrl('/tutors/42', SignedInShell);
        expect(harness.routeNativeElement?.querySelector('nav')).toBe(nav);

        router.setUpLocationChangeListener();
        const navigationEnd = firstValueFrom(router.events.pipe(filter(event => event instanceof NavigationEnd)));
        TestBed.inject(Location).back();
        await navigationEnd;
        harness.detectChanges();
        expect(router.url).toBe('/find-a-tutor?city=Mumbai');
        expect(harness.routeNativeElement?.querySelector('nav')).toBe(nav);
    });

    it('keeps the preview available when signed out', async () => {
        signedIn = false;
        const harness = await RouterTestingHarness.create();
        await harness.navigateByUrl('/find-a-tutor', TutorPreview);
        expect(harness.routeNativeElement?.textContent).toBe('Public tutor preview');
    });
});
