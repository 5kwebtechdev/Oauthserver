import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, fakeAsync, TestBed, tick, waitForAsync } from '@angular/core/testing';
import { Capacitor } from '@capacitor/core';
import { CommonModule } from '@angular/common';

import { SupermeDatepickerComponent } from './superme-datepicker.component';

describe('SupermeDatepickerComponent', () => {
  let component: SupermeDatepickerComponent;
  let fixture: ComponentFixture<SupermeDatepickerComponent>;

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      declarations: [ SupermeDatepickerComponent ],
      imports: [CommonModule],
      schemas: [CUSTOM_ELEMENTS_SCHEMA]
    }).compileComponents();

    fixture = TestBed.createComponent(SupermeDatepickerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }));

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('opens without an editable input and keeps Done outside the scrolling content on iOS', fakeAsync(() => {
    spyOn(Capacitor, 'getPlatform').and.returnValue('ios');
    const selected = new Date(2027, 3, 16);
    component.writeValue(selected);
    const onChange = jasmine.createSpy();
    component.registerOnChange(onChange);
    fixture.detectChanges();
    const trigger: HTMLInputElement = fixture.nativeElement.querySelector('input');
    expect(trigger.type).toBe('button');
    trigger.click();
    fixture.detectChanges();
    tick(50);

    const overlay = document.body.querySelector<HTMLElement>('.calendar-overlay')!;
    expect(overlay).toBeTruthy();
    const body = overlay.querySelector<HTMLElement>('.picker-body')!;
    const done = overlay.querySelector<HTMLButtonElement>('.calendar-actions .done')!;
    expect(done.isConnected).toBeTrue();
    expect(body.contains(done)).toBeFalse();
    expect(getComputedStyle(body).overflowY).toBe('auto');
    expect(getComputedStyle(done.parentElement!).flexShrink).toBe('0');

    done.click();
    fixture.detectChanges();
    expect(onChange).toHaveBeenCalledWith(selected);
    expect(overlay.isConnected).toBeFalse();
  }));
});
