import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { SignupUsernameDirective } from './signup-username.directive';

@Component({
  standalone: true,
  imports: [ReactiveFormsModule, SignupUsernameDirective],
  template: '<input appSignupUsername [formControl]="username">'
})
class SignupUsernameTestHost {
  username = new FormControl('');
}

describe('SignupUsernameDirective', () => {
  it('lowercases typed and pasted text before updating the form and preserves the caret', () => {
    const fixture = TestBed.createComponent(SignupUsernameTestHost);
    fixture.detectChanges();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
    const changes: (string | null)[] = [];
    fixture.componentInstance.username.valueChanges.subscribe(value => changes.push(value));

    input.value = 'ts';
    input.setRangeText('S', 1, 1, 'end');
    input.dispatchEvent(new InputEvent('input', { inputType: 'insertText', bubbles: true }));
    expect(input.value).toBe('tss');
    expect(input.selectionStart).toBe(2);
    expect(input.selectionEnd).toBe(2);

    input.setRangeText('Vivek123', 0, 3, 'end');
    input.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste', bubbles: true }));
    expect(input.value).toBe('vivek123');
    expect(input.selectionStart).toBe(8);
    expect(changes).toEqual(['tss', 'vivek123']);
  });
});
