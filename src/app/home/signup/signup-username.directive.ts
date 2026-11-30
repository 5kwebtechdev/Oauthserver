import { DestroyRef, Directive, ElementRef, Renderer2, inject } from '@angular/core';

export function lowercaseSignupUsername(value: string): string {
  return value.replace(/[A-Z]/g, letter => letter.toLowerCase());
}

@Directive({
  selector: 'input[appSignupUsername]',
  standalone: true
})
export class SignupUsernameDirective {
  constructor() {
    const input = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
    const renderer = inject(Renderer2);
    const destroyRef = inject(DestroyRef);

    const normalize = () => {
      const value = lowercaseSignupUsername(input.value);
      if (value === input.value) return;

      const { selectionStart, selectionEnd, selectionDirection } = input;
      input.value = value;
      input.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined);
    };

    // Normalize before Angular's value accessor reads the input.
    for (const event of ['input', 'compositionend']) {
      destroyRef.onDestroy(renderer.listen(input, event, normalize, { capture: true }));
    }
  }
}
