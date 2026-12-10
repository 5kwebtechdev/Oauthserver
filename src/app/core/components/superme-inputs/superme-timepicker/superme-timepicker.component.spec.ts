import { ComponentFixture, fakeAsync, TestBed, tick, waitForAsync } from '@angular/core/testing';
import { Capacitor } from '@capacitor/core';
import { CommonModule } from '@angular/common';

import { SupermeTimepickerComponent } from './superme-timepicker.component';

describe('SupermeTimepickerComponent', () => {
  let component: SupermeTimepickerComponent;
  let fixture: ComponentFixture<SupermeTimepickerComponent>;

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      declarations: [ SupermeTimepickerComponent ],
      imports: [CommonModule]
    }).compileComponents();

    fixture = TestBed.createComponent(SupermeTimepickerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }));

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('opens without an editable input and keeps Done outside the scrolling content on iOS', fakeAsync(() => {
    spyOn(Capacitor, 'getPlatform').and.returnValue('ios');
    component.seedTime = '07:15 PM';
    const onChange = jasmine.createSpy();
    component.registerOnChange(onChange);
    fixture.detectChanges();
    const trigger: HTMLInputElement = fixture.nativeElement.querySelector('input');
    expect(trigger.type).toBe('button');
    trigger.click();
    fixture.detectChanges();
    tick(50);

    const overlay = document.body.querySelector<HTMLElement>('.overlay')!;
    expect(overlay).toBeTruthy();
    const body = overlay.querySelector<HTMLElement>('.picker-body')!;
    const done = overlay.querySelector<HTMLButtonElement>('.wheel-footer .wheel-done')!;
    expect(done.isConnected).toBeTrue();
    expect(body.contains(done)).toBeFalse();
    expect(getComputedStyle(body).overflowY).toBe('auto');
    expect(getComputedStyle(done.parentElement!).flexShrink).toBe('0');

    done.click();
    fixture.detectChanges();
    expect(onChange).toHaveBeenCalledWith('07:15 PM');
    expect(overlay.isConnected).toBeFalse();
  }));
});
