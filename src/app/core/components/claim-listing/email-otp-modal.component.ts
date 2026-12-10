import { Component, ElementRef, EventEmitter, Input, OnDestroy, OnInit, Output, QueryList, ViewChildren } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../environments/environment';

const OTP_LENGTH = 6; // matches POST /public/listing-otp/send
const RESEND_SECONDS = 30;

/** Verifies that the visitor owns an email address before they can submit a listing. */
@Component({
  selector: 'app-email-otp-modal',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="otp-backdrop" (click)="closed.emit()">
      <div class="otp-card" role="dialog" aria-modal="true" aria-labelledby="otp-title" (click)="$event.stopPropagation()">
        <button type="button" class="otp-close" aria-label="Close" (click)="closed.emit()">&times;</button>
        <h2 id="otp-title">Verify email address</h2>
        <p class="otp-sub">Enter the {{ length }}-digit OTP sent to {{ masked }}</p>

        <div class="otp-boxes">
          <input
            *ngFor="let d of digits; let i = index"
            #box
            type="text"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="1"
            placeholder="&mdash;"
            [value]="d"
            [attr.aria-label]="'Digit ' + (i + 1)"
            (input)="onInput(i, $event)"
            (keydown)="onKey(i, $event)"
            (paste)="onPaste($event)"
          />
        </div>

        <p *ngIf="error" class="otp-error">{{ error }}</p>

        <div class="otp-row">
          <span>Didn't receive the code?</span>
          <button type="button" class="otp-link" [disabled]="cooldown > 0 || sending" (click)="send()">
            {{ cooldown > 0 ? 'Resend in ' + cooldown + 's' : 'Resend OTP' }}
          </button>
        </div>

        <button type="button" class="otp-primary" [disabled]="busy || code.length < length" (click)="verify()">
          {{ busy ? 'Verifying…' : 'Verify OTP' }}
        </button>
      </div>
    </div>
  `,
  styles: [`
    .otp-backdrop { position: fixed; inset: 0; background: rgba(40,37,39,.5); display: flex; align-items: center; justify-content: center; z-index: 1000; padding: 16px; }
    .otp-card { position: relative; background: #fff; border-radius: 20px; padding: 22px 20px 20px; width: 100%; max-width: 380px; font-family: 'Nunito', sans-serif; box-shadow: 0 10px 40px rgba(0,0,0,.18); }
    .otp-close { position: absolute; top: 14px; right: 16px; background: none; border: 0; font-size: 22px; line-height: 1; color: #6b656a; cursor: pointer; }
    h2 { margin: 0 0 4px; font-size: 17px; font-weight: 800; color: #282527; }
    .otp-sub { margin: 0 0 16px; font-size: 12px; color: #6b656a; font-weight: 500; }
    .otp-boxes { display: flex; gap: 8px; justify-content: space-between; margin-bottom: 12px; }
    .otp-boxes input { width: 100%; min-width: 0; height: 44px; text-align: center; font-size: 18px; font-weight: 700; color: #282527; border: 1.5px solid #dfe3f7; border-radius: 10px; outline: none; background: #f6f7ff; font-family: inherit; }
    .otp-boxes input::placeholder { color: #b9bfe0; }
    .otp-boxes input:focus { border-color: #1b2a8f; background: #fff; }
    .otp-error { margin: 0 0 8px; font-size: 12px; font-weight: 700; color: #bb2124; }
    .otp-row { display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: #6b656a; margin: 6px 0 14px; }
    .otp-link { background: none; border: 0; color: #1b2a8f; font-weight: 800; font-size: 11px; cursor: pointer; font-family: inherit; }
    .otp-link:disabled { color: #9a959a; cursor: default; }
    .otp-primary { width: 100%; height: 44px; border: 0; border-bottom: 3px solid #0f1a63; border-radius: 12px; background: #1b2a8f; color: #fff; font-weight: 800; font-size: 14px; cursor: pointer; font-family: inherit; }
    .otp-primary:disabled { opacity: .5; cursor: default; }
  `],
})
export class EmailOtpModalComponent implements OnInit, OnDestroy {
  @Input({ required: true }) email = '';
  @Output() verified = new EventEmitter<void>();
  @Output() closed = new EventEmitter<void>();
  @ViewChildren('box') boxes!: QueryList<ElementRef<HTMLInputElement>>;

  readonly length = OTP_LENGTH;
  digits: string[] = Array(OTP_LENGTH).fill('');
  error = '';
  busy = false;
  sending = false;
  cooldown = 0;
  private timer?: ReturnType<typeof setInterval>;

  constructor(private http: HttpClient) {}

  private get base(): string {
    return `${environment.apiUrl.replace(/\/$/, '')}/public/listing-otp`;
  }

  get code(): string {
    return this.digits.join('');
  }

  get masked(): string {
    const [name, domain] = this.email.split('@');
    return name && domain ? `${name[0]}${'•'.repeat(Math.max(name.length - 1, 3))}@${domain}` : this.email;
  }

  ngOnInit(): void {
    this.send();
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  send(): void {
    this.sending = true;
    this.error = '';
    this.http.post(`${this.base}/send`, { email: this.email }).subscribe({
      next: () => {
        this.sending = false;
        this.startCooldown();
      },
      error: (e) => {
        this.sending = false;
        this.error = e?.error?.message || 'Could not send the OTP. Please try again.';
      },
    });
  }

  verify(): void {
    if (this.busy || this.code.length < this.length) return;
    this.busy = true;
    this.error = '';
    this.http.post(`${this.base}/verify`, { email: this.email, otp: this.code }).subscribe({
      next: () => {
        this.busy = false;
        this.verified.emit();
      },
      error: (e) => {
        this.busy = false;
        this.error = e?.error?.message || 'Incorrect OTP. Please try again.';
        this.digits = Array(OTP_LENGTH).fill('');
        this.focus(0);
      },
    });
  }

  onInput(i: number, event: Event): void {
    const input = event.target as HTMLInputElement;
    const v = input.value.replace(/\D/g, '').slice(-1);
    input.value = v;
    this.digits[i] = v;
    if (v && i < this.length - 1) this.focus(i + 1);
    if (this.code.length === this.length) this.verify();
  }

  onKey(i: number, event: KeyboardEvent): void {
    if (event.key === 'Backspace' && !this.digits[i] && i > 0) this.focus(i - 1);
  }

  onPaste(event: ClipboardEvent): void {
    const text = (event.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, this.length);
    if (!text) return;
    event.preventDefault();
    this.digits = Array.from({ length: this.length }, (_, i) => text[i] || '');
    this.boxes.forEach((b, i) => (b.nativeElement.value = this.digits[i]));
    if (text.length === this.length) this.verify();
  }

  private focus(i: number): void {
    this.boxes?.get(i)?.nativeElement.focus();
  }

  private startCooldown(): void {
    this.cooldown = RESEND_SECONDS;
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => {
      this.cooldown--;
      if (this.cooldown <= 0 && this.timer) clearInterval(this.timer);
    }, 1000);
  }
}
