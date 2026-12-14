import { provideRouter } from '@angular/router';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChristmasHeaderComponent, Mood, Pet } from './christmas-header.component';

describe('ChristmasHeaderComponent', () => {
  const key = (user = '') => `christmas-header-${new Date().getFullYear()}-${user}`;
  let fixture: ComponentFixture<ChristmasHeaderComponent>;
  const phase = () => fixture.componentInstance.phase();
  const find = <T extends Element>(selector: string) => fixture.nativeElement.querySelector(selector) as T;
  const moodButton = () => find<HTMLButtonElement>('.mood');
  const file = (selector: string) => find<HTMLImageElement>(selector).src.split('/').pop();
  const set = (inputs: Record<string, unknown>) => {
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
  };
  const endIntro = () => {
    moodButton().dispatchEvent(new Event('animationend'));
    fixture.detectChanges();
  };

  beforeEach(() => {
    localStorage.removeItem(key());
    localStorage.removeItem(key('b'));
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(ChristmasHeaderComponent);
    // First open of the day: the mood pop-up covers the screen.
    set({ pet: 'panda', mood: null, overlayOpen: true, message: 'Hi', moodIcon: 'x.webp', streak: 1, rank: '#1', badges: 1 });
  });

  it('starts only when a mood is picked and the overlay has gone', () => {
    expect(phase()).toBe('waiting');
    set({ mood: 'Happy' });
    expect(phase()).toBe('waiting');
    expect(fixture.nativeElement.classList).toContain('is-paused');
    expect(find('.ride')).toBeNull();

    set({ overlayOpen: false });
    expect(phase()).toBe('intro');
    expect(moodButton().disabled).toBeTrue();
  });

  it('shows the finished preview when no mood has been saved and still plays the intro after check-in', () => {
    set({ showSceneBeforeMood: true, overlayOpen: false });
    expect(phase()).toBe('settled');
    expect(find('.ride')).toBeNull();
    set({ mood: 'Happy' });
    expect(phase()).toBe('intro');
  });

  it('does not start if the overlay closes without a mood', () => {
    set({ overlayOpen: false });
    expect(phase()).toBe('waiting');
  });

  it('stays assembled when the mood is changed later', () => {
    set({ mood: 'Happy', overlayOpen: false });
    endIntro();
    expect(phase()).toBe('settled');
    expect(moodButton().disabled).toBeFalse();

    set({ overlayOpen: true });
    expect(phase()).toBe('settled');
    set({ mood: 'Sad', overlayOpen: false });
    expect(phase()).toBe('settled');
    expect(file('.pet-img')).toBe('panda-negative.webp');
  });

  it('does not replay on the next visit, but does play for a sibling', () => {
    localStorage.setItem(key(), '1');
    set({ mood: 'Happy', overlayOpen: false });
    expect(phase()).toBe('settled');

    set({ userId: 'b' });
    expect(phase()).toBe('intro');
  });

  it('shows only the selected pet, in the picture that matches the mood', () => {
    const variants: Record<Mood, string> = {
      Happy: 'positive', Calm: 'positive', Excited: 'positive',
      Sad: 'negative', Anxious: 'negative', Frustrated: 'negative',
    };
    set({ overlayOpen: false });
    for (const pet of ['panda', 'owl', 'dragon', 'llama'] as Pet[]) {
      for (const [mood, variant] of Object.entries(variants)) {
        set({ pet, mood });
        expect(file('.sleigh-pet')).toBe(`${pet}-positive.webp`);
        expect(file('.pet-img')).toBe(`${pet}-${variant}.webp`);
      }
    }
  });
});
