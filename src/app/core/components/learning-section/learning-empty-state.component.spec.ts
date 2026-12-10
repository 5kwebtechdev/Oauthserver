import { TestBed } from '@angular/core/testing';
import { LearningEmptyState, LearningEmptyStateComponent } from './learning-empty-state.component';

describe('Learning empty state', () => {
  const variants: ReadonlyArray<[LearningEmptyState, string, string, number, number]> = [
    ['quizzes', 'All Quizzes Conquered!', 'all-quizzes-conquered.png', 96, 75],
    ['masterclass', 'All Skills Mastered!', 'all-skills-mastered.png', 96, 75],
    ['pending', 'The whole list? Cleared. All of it.', 'pending-cleared.png', 136, 100],
    ['completed', 'Nothing started yet!', 'nothing-completed.png', 136, 100]
  ];

  for (const [variant, title, asset, width, height] of variants) {
    it(`renders the ${variant} Figma state at mobile, tablet, and desktop widths`, () => {
      const fixture = TestBed.createComponent(LearningEmptyStateComponent);
      fixture.componentRef.setInput('variant', variant);
      const host: HTMLElement = fixture.nativeElement;

      for (const viewport of [320, 768, 1280]) {
        host.style.width = `${viewport}px`;
        fixture.detectChanges();

        const artwork = host.querySelector('img')!;
        const heading = host.querySelector('h2')!;
        expect(artwork.getAttribute('src')).toBe(`assets/figma/learnings-empty/${asset}`);
        expect(artwork.width).toBe(width);
        expect(artwork.height).toBe(height);
        expect(heading.textContent?.trim()).toBe(title);
        expect(host.scrollWidth).toBeLessThanOrEqual(viewport);
      }
    });
  }
});
