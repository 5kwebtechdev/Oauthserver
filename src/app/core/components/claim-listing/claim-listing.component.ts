import { Platform } from '@ionic/angular';
import { Subscription } from 'rxjs';
import { Component, ElementRef, OnDestroy, OnInit, ViewChild, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { dialCodes, documentGuides } from './document-guides';
import { EmailOtpModalComponent } from './email-otp-modal.component';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom, catchError, of, forkJoin, timeout } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../services/auth.service';
import { ListingCheckout, ListingPaymentService } from './listing-payment.service';
import { ClaimCertificate, ClaimListingApiService, ClaimListingProfile, ClaimListingStatus, ClaimListingTarget, VerificationMethod } from './claim-listing-api.service';

type Screen = 'listing' | 'verify' | 'code' | 'verified' | 'details' |
  'photo' | 'crop' | 'edit' | 'certificate' | 'payment' |
  'remove' | 'confirm' | 'removed' | 'upload' | 'identity' | 'submitted';

@Component({
  selector: 'app-claim-listing',
  standalone: true,
  imports: [FormsModule, EmailOtpModalComponent],
  templateUrl: './claim-listing.component.html',
  styleUrl: './claim-listing.component.scss',
})
export class ClaimListingComponent implements OnInit, OnDestroy {
  @ViewChild('screenHeading') heading?: ElementRef<HTMLElement>;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  private readonly api = inject(ClaimListingApiService);
  private readonly payment = inject(ListingPaymentService);
  target?: ClaimListingTarget;
  statusReady = false;
  listingPhoto = '';
  methods: VerificationMethod[] = [];
  selectedMethod?: VerificationMethod;
  challengeMethod?: VerificationMethod;
  pendingReview = false;
  ownedByAnotherUser = false;
  busy = false;
  paid = false;
  checkout?: ListingCheckout;
  checkoutEmail = '';
  unavailable = '';
  emailChallenge = '';
  verifiedEmail = '';
  feedback = '';
  certificate?: ClaimCertificate;
  listing?: ClaimListingProfile;
  private documentFile?: File;
  name = '';
  private readonly location = inject(Location);
  readonly countries = Object.keys(dialCodes);
  readonly codes = [...new Set(Object.values(dialCodes))];
  country = '';
  category = 'tutor';
  get guide() { return documentGuides[this.category]; }
  get documents() { return this.guide.options[this.country] ?? []; }

  selectCountry(country: string): void {
    this.country = country;
    this.identity.dialCode = dialCodes[country] ?? '+91';
    this.documentType = this.documents[0] ?? '';
    this.documentFile = undefined;
    this.documentName = '';
  }

  readonly benefits = [
    ['verified', 'Get a verified badge on your listing'],
    ['certificate', 'Get the Verified certificate from us'],
    ['visibility', 'Higher visibility in your category'],
    ['contact', 'Get contacted by students and parents on your correct details'],
    ['details', 'Keep your details up to date whenever you like'],
    ['edit', 'Only you can edit your listing'],
  ];
  readonly profile = { name: this.name, phone: '', email: '', qualification: '', specialization: '', experience: '', fee: '', city: '', headline: '' };
  readonly additionalFields: Record<string, string> = {};
  get listingFields(): { key: string; label: string }[] {
    const fields = [{ key: 'address', label: 'Address' }];
    if (this.category === 'event') {
      fields.push({ key: 'organizer', label: 'Organizer' }, { key: 'venue', label: 'Venue' },
        { key: 'regLink', label: 'Registration link' }, { key: 'description', label: 'Event description' });
    } else if (this.category === 'store') {
      fields.push({ key: 'contactPerson', label: 'Contact person' }, { key: 'description', label: 'Store description' });
    } else if (this.category === 'hostel') {
      fields.push({ key: 'accommodationType', label: 'Accommodation type' },
        { key: 'suitableFor', label: 'Suitable for' }, { key: 'description', label: 'Property description' });
    } else {
      fields.push({ key: 'languages', label: 'Languages spoken' }, { key: 'bio', label: 'About' },
        { key: 'pincode', label: 'Postal code' });
    }
    return fields;
  }

  readonly identity = { name: '', dialCode: '+91', phone: '', email: '' };
  screen: Screen = 'listing';
  otp = '';
  private readonly now = signal(Date.now());
  private readonly otpWaitUntil = new Map<string, number>();
  private readonly lockedUntil = new Map<string, number>();
  private otpTimer?: ReturnType<typeof setInterval>;
  specializations?: string[];

  otpWait(method?: VerificationMethod, verify = false): number {
    return Math.max(0, Math.ceil((((verify ? this.lockedUntil : this.otpWaitUntil).get(method?.channel ?? '') ?? 0) - this.now()) / 1000));
  }

  private waitForOtp(method: VerificationMethod, seconds: number, locked = false): void {
    this.now.set(Date.now());
    this.otpWaitUntil.set(method.channel, this.now() + seconds * 1000);
    if (locked) this.lockedUntil.set(method.channel, this.now() + seconds * 1000);
    this.otpTimer ??= setInterval(() => {
      this.now.set(Date.now());
      if ([...this.otpWaitUntil.values()].every(deadline => deadline <= this.now())) {
        clearInterval(this.otpTimer);
        this.otpTimer = undefined;
      }
    }, 1000);
  }

  loadSpecializations(): void {
    void this.run(async () => {
      const result = await firstValueFrom(this.api.specializations().pipe(timeout(15000)));
      this.specializations = result.specializations;
    });
  }
  history: Screen[] = [];
  documentType = '';
  documentName = '';
  photo = '';
  zoom = 1;
  offset = { x: 0, y: 0 };
  private drag?: { x: number; y: number; frame: HTMLElement };
  error = '';
  claimed = false;
  removalRequested = false;
  reason = '';
  note = '';
  private initialClaimEntry = true;
  editingTutorLocation = false;
  tutorLocation = { country: '', state: '', city: '' };

  private readonly platform = inject(Platform);
  private hardwareBack?: Subscription;

  ionViewWillEnter(): void {
    this.hardwareBack = this.platform.backButton.subscribeWithPriority(20, () => { if (this.emailChallenge) this.emailChallenge = ''; else if (!this.busy) this.back(); });
  }

  ionViewDidLeave(): void {
    this.hardwareBack?.unsubscribe();
    this.documentFile = undefined;
    this.documentName = '';
    this.otp = '';
    this.challengeMethod = undefined;
    this.history = [];
    this.screen = 'listing';
    this.statusReady = false;
    this.initialClaimEntry = true;
  }

  ionViewDidEnter(): void {
    if (!this.statusReady && !this.busy && this.target) this.loadListing();
  }

  ngOnInit(): void {
    const { paramMap } = this.route.snapshot;
    const kind = paramMap.get('kind');
    const id = Number(paramMap.get('id'));
    if ((kind !== 'TUTOR' && kind !== 'EDUHUB' && kind !== 'PG_HOSTEL') || !Number.isSafeInteger(id) || id < 1) {
      this.error = 'This listing reference is invalid.';
      return;
    }
    const target: ClaimListingTarget = { kind, id };
    this.target = target;
    const requested = this.route.snapshot.queryParamMap.get('category');
    this.category = kind === 'PG_HOSTEL' ? 'hostel' :
      kind === 'EDUHUB' ? (requested === 'event' ? 'event' : 'store') :
      requested === 'academy' || requested === 'counselor' ? requested : 'tutor';
    this.name = { TUTOR: 'Tutor', EDUHUB: 'EduHub listing', PG_HOSTEL: 'PG / Hostel' }[kind];
    this.profile.name = '';
    this.identity.name = '';
    this.loadListing();
  }

  loadListing(): void {
    const target = this.target;
    if (!target) return;
    void this.run(async () => {
      const { status, listing } = await firstValueFrom(forkJoin({
        status: this.api.status(target),
        listing: this.api.profile(target).pipe(timeout(10000), catchError(() => of({} as ClaimListingProfile))),
      }).pipe(timeout(15000)));
      this.listing = listing;
      const country = listing.country?.trim().toLowerCase();
      const aliases: Record<string, string> = { usa: 'United States', uae: 'United Arab Emirates', uk: 'United Kingdom' };
      this.selectCountry(this.category === 'event' ? 'India' :
        this.countries.find(value => value.toLowerCase() === country) ?? aliases[country ?? ''] ?? '');
      this.methods = (status.availableVerificationMethods ?? []).filter(method =>
        (method.channel === 'EMAIL' || method.channel === 'WHATSAPP') && method.maskedContact?.trim());
      this.selectedMethod = this.methods[0];
      this.listingPhoto = status.photoUrl ?? '';
      this.profile.name = status.name || listing.name || listing.title || '';
      this.profile.phone = String(listing.phone ?? '').trim();
      this.profile.email = listing.email?.trim() || '';
      this.verifiedEmail = this.profile.email;
      for (const { key } of this.listingFields) {
        const value = listing[key as keyof ClaimListingProfile];
        this.additionalFields[key] = Array.isArray(value) ? value.join(', ') : String(value ?? '');
      }
      this.profile.city = listing.city || '';
      this.name = status.name?.trim() || listing.name?.trim() || listing.title?.trim() || this.name;
      this.applyStatus(status);
      if (this.initialClaimEntry) {
        this.initialClaimEntry = false;
        if (this.claimed) this.open('edit');
        else if (!this.unavailable && !this.ownedByAnotherUser && !this.pendingReview) {
          this.open('verify');
        }
      }
    });
  }

  private applyStatus(status: ClaimListingStatus): void {
    if (!status?.claimStatus) throw new Error('Listing status is unavailable. Please try again.');
    this.unavailable = '';
    if (status.claimStatus === 'REMOVED') this.unavailable = 'This listing has been removed.';
    else if (status.claimStatus === 'REMOVAL_REQUESTED') this.unavailable = 'Removal has been requested for this listing.';
    else if (!['UNCLAIMED', 'DOCUMENT_PENDING_REVIEW', 'CLAIMED', 'OTP_PENDING', 'DOCUMENT_REJECTED'].includes(status.claimStatus)) {
      this.unavailable = 'This listing is currently unavailable.';
    }
    this.claimed = status.claimStatus === 'CLAIMED' &&
      status.claimedByUserId != null && String(status.claimedByUserId) === this.auth.getUserId();
    this.ownedByAnotherUser = status.claimStatus === 'CLAIMED' && !this.claimed;
    this.pendingReview = status.claimStatus === 'DOCUMENT_PENDING_REVIEW';
    this.statusReady = true;
  }

  get progress(): number {
    const stages: Partial<Record<Screen, number>> = {
      verify: 22, code: 22, verified: 33, upload: 33, identity: 67, submitted: 100,
      details: 50, photo: 50,
    };
    return stages[this.screen] ?? 0;
  }

  get isEditing(): boolean {
    return this.claimed;
  }

  open(screen: Screen): void {
    this.history.push(this.screen);
    this.show(screen);
    if (screen === 'details' && this.target?.kind === 'TUTOR' && !this.specializations) {
      this.loadSpecializations();
    }
  }

  back(): void {
    if (!this.history.length || this.history[this.history.length - 1] === 'listing') {
      this.exit();
      return;
    }
    this.show(this.history.pop()!);
  }

  exit(): void {
    if (this.busy) return;
    if (window.history.state?.navigationId > 1) this.location.back();
    else if (this.screen !== 'listing') this.close();
    else void this.router.navigateByUrl('/home', { replaceUrl: true });
  }

  close(): void {
    this.history = [];
    this.show('listing');
  }

  sendCode(): void {
    const target = this.target;
    const method = this.screen === 'code' ? this.challengeMethod : this.selectedMethod;
    if (this.unavailable || !target || !method || !this.statusReady || this.claimed || this.pendingReview || this.ownedByAnotherUser) return;
    if (this.otpWait(method)) return;

    void this.run(async () => {
      await firstValueFrom(this.api.startVerification(target, method.channel).pipe(timeout(15000)));
      this.challengeMethod = method;
      this.waitForOtp(method, 30);
      this.otp = '';
      if (this.screen !== 'code') this.open('code');
    });
  }

  setOtp(value: string): void {
    this.otp = value.replace(/\D/g, '').slice(0, 6);
    this.error = '';
  }

  get validOtp(): boolean {
    return /^\d{6}$/.test(this.otp);
  }

  verifyCode(): void {
    const target = this.target;
    const method = this.challengeMethod;
    if (!target || !method || !this.validOtp || this.screen !== 'code' || this.otpWait(method, true)) return;

    void this.run(async () => {
      try {
        await firstValueFrom(this.api.verifyCode(target, method.channel, this.otp).pipe(timeout(15000)));
      } catch (error) {
        const problem = error as { status?: number; error?: { message?: string } };
        const lockout = /Too many incorrect attempts\. Please try again in (\d+) seconds/i.exec(problem.error?.message ?? '');
        if (problem.status === 400 && lockout) {
          this.waitForOtp(method, Number(lockout[1]), true);
          return;
        }
        throw error;
      }
      // The OTP may already be consumed if this follow-up read fails.
      this.otp = '';
      this.statusReady = false;
      this.close();
      this.applyStatus(await firstValueFrom(this.api.status(target).pipe(timeout(15000))));
      if (this.claimed) {
        this.history = ['listing'];
        this.show('verified');
      } else {
        this.close();
        this.error = 'The backend has not confirmed ownership of this listing yet.';
      }
    });
  }

  selectDocument(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    this.error = '';
    this.documentName = '';
    this.documentFile = undefined;
    if (!file) return;
    if (!file.size || file.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png', 'application/pdf'].includes(file.type)) {
      this.error = 'Choose a JPG, PNG or PDF up to 5MB.';
      input.value = '';
      return;
    }
    this.documentFile = file;
    this.documentName = file.name;
  }

  selectPhoto(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (!file.size || file.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png'].includes(file.type)) {
      this.error = 'Choose a JPG or PNG up to 5MB.';
      input.value = '';
      return;
    }
    if (this.photo) URL.revokeObjectURL(this.photo);
    this.photo = URL.createObjectURL(file);
    this.zoom = 1;
    this.offset = { x: 0, y: 0 };
    this.open('crop');
  }

  get photoTransform(): string {
    return `translate(${this.offset.x}%, ${this.offset.y}%) scale(${this.zoom})`;
  }

  setZoom(zoom: number): void {
    this.zoom = zoom;
    this.movePhoto(this.offset.x, this.offset.y);
  }

  startDrag(event: PointerEvent, frame: HTMLElement): void {
    frame.setPointerCapture(event.pointerId);
    this.drag = { x: event.clientX, y: event.clientY, frame };
  }

  dragPhoto(event: PointerEvent): void {
    if (!this.drag) return;
    const { x, y, frame } = this.drag;
    this.movePhoto(
      this.offset.x + (event.clientX - x) * 100 / frame.clientWidth,
      this.offset.y + (event.clientY - y) * 100 / frame.clientHeight,
    );
    this.drag = { x: event.clientX, y: event.clientY, frame };
  }

  endDrag(): void {
    this.drag = undefined;
  }

  private movePhoto(x: number, y: number): void {
    const limit = (this.zoom - 1) * 50;
    const clamp = (value: number) => Math.max(-limit, Math.min(limit, value));
    this.offset = { x: clamp(x), y: clamp(y) };
  }

  submitDocument(): void {
    if (this.unavailable || !this.target || !this.documentFile || !this.statusReady || this.claimed || this.pendingReview || this.ownedByAnotherUser) return;
    if (!this.documents.includes(this.documentType)) return;
    if (this.target.kind !== 'TUTOR' && (!this.identity.name.trim() ||
        !/^\+[1-9]\d{6,14}$/.test(this.identity.dialCode + this.identity.phone.trim()) ||
        !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(this.identity.email.trim()))) {
      this.error = 'Enter your name, a valid phone number, and an email address.';
      return;
    }
    const target = this.target;
    const document = this.documentFile;
    void this.run(async () => {
      await firstValueFrom(this.api.document(target, document, this.documentType, {
        name: this.identity.name.trim(),
        phone: this.identity.dialCode + this.identity.phone.trim(),
        email: this.identity.email.trim(),
      }).pipe(timeout(30000)));
      this.pendingReview = true;
      this.documentFile = undefined;
      this.documentName = '';
      this.history = [];
      this.show('submitted');
    });
  }

  saveProfile(): void {
    if (!this.target || !this.claimed) return;
    const target = this.target;
    const { name, phone, email, city, qualification, experience, fee } = this.profile;
    if (phone.trim() && !/^\+?[1-9]\d{6,14}$/.test(phone.trim())) {
      this.error = 'Enter a valid phone number including the country code.';
      return;
    }
    if (!name.trim()) {
      this.error = 'Enter the listing name.';
      return;
    }
    if (email.trim() && email.trim() !== this.verifiedEmail) {
      this.emailChallenge = email.trim();
      return;
    }
    const basic: Record<string, string> = { name: name.trim() };
    if (phone.trim()) basic['phone'] = phone.trim();
    const extra: Record<string, string> = {};
    for (const { key } of this.listingFields) {
      const value = this.additionalFields[key]?.trim();
      if (!value || value === String(this.listing?.[key as keyof ClaimListingProfile] ?? '')) continue;
      if (key === 'regLink' && !/^https?:\/\/[^\s/]+/i.test(value)) {
        this.error = 'Enter a complete registration link beginning with https:// or http://.';
        return;
      }
      extra[key] = value;
    }
    if (target.kind === 'TUTOR' && this.editingTutorLocation) {
      const location = this.tutorLocation;
      const country = location.country.trim();
      const state = location.state.trim();
      const city = location.city.trim();
      if (!country || !state || !city) {
        this.error = 'Enter the country, state or union territory, and city to change the location.';
        return;
      }
      Object.assign(extra, { country, state, city });
    } else if (target.kind !== 'TUTOR' && city.trim()) {
      extra['city'] = city.trim();
    }
    if (email.trim()) {
      const destination = target.kind === 'PG_HOSTEL' ? extra : basic;
      destination['email'] = email.trim();
    }
    if (target.kind === 'TUTOR') {
      if (this.specializations?.includes(this.profile.specialization)) extra['specialization'] = this.profile.specialization;
      if (qualification.trim()) extra['qualification'] = qualification.trim();
      if (experience.trim()) extra['experience'] = experience.trim();
    }
    if ((target.kind === 'TUTOR' || this.category === 'event') && fee != null && String(fee).trim()) {
      extra[target.kind === 'TUTOR' ? 'fees' : 'fee'] = String(fee);
    }
    void this.run(async () => {
      await firstValueFrom(this.api.updateBasicDetails(target, basic).pipe(timeout(15000)));
      this.name = basic['name'];
      this.listing = { ...this.listing, ...basic };
      if (Object.keys(extra).length) {
        await firstValueFrom(this.api.updateProfile(target, extra).pipe(timeout(15000)));
        this.listing = { ...this.listing, ...extra };
      }
      if (target.kind === 'TUTOR' && this.editingTutorLocation) {
        this.listing = { ...this.listing, country: extra['country'], state: extra['state'], city: extra['city'] };
        this.profile.city = extra['city'];
        this.editingTutorLocation = false;
      }
      this.back();
      this.feedback = 'Listing updated.';
    });
  }

  changeTutorLocation(): void {
    this.editingTutorLocation = !this.editingTutorLocation;
    this.tutorLocation = { country: this.listing?.country ?? '', state: '', city: '' };
  }

  savePhoto(): void {
    if (!this.target || !this.claimed || !this.photo) return;
    const target = this.target;
    void this.run(async () => {
      const image = new Image();
      image.src = this.photo;
      await image.decode();
      const size = Math.min(720, image.naturalWidth, image.naturalHeight);
      const drawnSize = size * this.zoom;
      const scale = drawnSize / Math.min(image.naturalWidth, image.naturalHeight);
      const width = image.naturalWidth * scale;
      const height = image.naturalHeight * scale;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Could not prepare the photo.');
      context.drawImage(image, (size - width) / 2 + size * this.offset.x / 100,
        (size - height) / 2 + size * this.offset.y / 100, width, height);
      const file = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', .92));
      if (!file) throw new Error('Could not prepare the photo.');
      await firstValueFrom(this.api.updatePhoto(target, file, this.profile.headline).pipe(timeout(30000)));
      this.back();
      this.feedback = 'Photo updated.';
    });
  }

  openCertificate(): void {
    if (!this.target || !this.claimed || this.target.kind === 'EDUHUB') return;
    const target = this.target;
    void this.run(async () => {
      this.certificate = await firstValueFrom(this.api.certificate(target).pipe(timeout(15000)));
      this.open('certificate');
    });
  }

  amount(value: number, currency: string): string {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(value / 100);
  }

  renewalDate(seconds: number): string {
    return new Date(seconds * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  completePayment(): void {
    if (!this.target || !this.claimed) return;
    const target = this.target;
    const email = this.profile.email.trim();
    if (!email) {
      this.error = 'Enter the email saved on this listing.';
      return;
    }
    void this.run(async () => {
      if (!this.checkout || this.checkoutEmail !== email) {
        const quote = await firstValueFrom(this.payment.checkout(target.kind, target.id, email).pipe(timeout(15000)));
        if (quote.alreadyPaid === true) {
          this.paid = true;
          return;
        }
        if (!quote.subscriptionId || !quote.currency || !(quote.amount > 0) ||
            !(quote.nextChargeAmount > 0) || !(quote.nextChargeAt > 0)) {
          throw new Error('Payment information is unavailable. Please retry.');
        }
        this.checkout = quote;
        this.checkoutEmail = email;
        return;
      }
      const checkout = this.checkout;
      if (!checkout.alreadyPaid) {
        const expectedKey = environment.production ? 'rzp_live_' : 'rzp_test_';
        if (!checkout.keyId?.startsWith(expectedKey)) throw new Error('Checkout is unavailable in this environment.');
        await this.payment.loadRazorpay();
        const result = await this.payment.open(checkout, { name: this.profile.name, email }, this.name);
        const verification = await firstValueFrom(this.payment.verify(target.kind, target.id, result).pipe(timeout(15000)));
        if (!verification.paid) throw new Error('Payment has not been confirmed.');
      }
      this.paid = true;
    });
  }

  requestRemoval(): void {
    if (!this.target || !this.claimed || !this.paid || !this.reason.trim() || this.removalRequested) return;
    const target = this.target;
    void this.run(async () => {
      await firstValueFrom(this.api.remove(target, this.reason.trim(), this.note.trim()).pipe(timeout(15000)));
      this.removalRequested = true;
      this.unavailable = 'Removal has been requested for this listing.';
      this.history = [];
      this.show('removed');
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    try {
      await action();
    } catch (error: unknown) {
      const problem = error as { error?: { message?: string; error?: string }; message?: string; status?: number };
      this.error = problem.status === 401 ? 'Your session has expired. Sign in again.' :
        problem.status === 0 ? 'Check your connection and try again.' :
        problem.status === 404 ? 'This listing is no longer available.' :
        problem.status === 429 ? 'Too many attempts. Please wait and try again.' :
        problem.error?.message || (problem.status == null ? problem.message : '') || 'Could not complete the request. Please try again.';
      setTimeout(() => this.host.nativeElement.querySelector('[role=alert]')?.scrollIntoView({ block: 'nearest' }));
    } finally {
      this.busy = false;
    }
  }

  ngOnDestroy(): void {
    this.hardwareBack?.unsubscribe();
    clearInterval(this.otpTimer);
    if (this.photo) URL.revokeObjectURL(this.photo);
  }

  private show(screen: Screen): void {
    this.emailChallenge = '';
    this.feedback = '';
    this.screen = screen;
    this.error = '';
    setTimeout(() => {
      this.host.nativeElement.scrollTop = 0;
      this.heading?.nativeElement.focus({ preventScroll: true });
      if (screen === 'code') this.host.nativeElement.querySelector<HTMLInputElement>('[name=otp]')?.focus();
    });
  }
}
