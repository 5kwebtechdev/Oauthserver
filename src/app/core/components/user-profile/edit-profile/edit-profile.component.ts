import { sessionStorageAdapter as localStorage } from '../../../storage/session-storage';
import { Component, OnInit, OnDestroy } from '@angular/core';
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { SupermeNavigatorComponent } from '../../superme-navigator/superme-navigator.component';
import { SupermeInputsModule } from '../../superme-inputs/superme-inputs.module';
import { SupermeButtonComponent } from '../../superme-button/superme-button.component';
import { Subscription, Subject, of } from 'rxjs';
import { ProfileEditInputComponent } from '../profile-edit-input/profile-edit-input.component';
import { AuthService as PackageAuthService } from '../../../../../package/api/auth.service';
import { AuthService as CoreAuthService } from '../../../services/auth.service';
import { CoreService } from '../../../services/core.service';
import { UserProfile, UserService } from '../../../services/user.service';
import { finalize, debounceTime, distinctUntilChanged, switchMap, filter, catchError } from 'rxjs/operators';
import { Router } from '@angular/router';
import { ApiGender, toApiGender, toStoredGender } from '../../../models/gender.model';
import { AvatarDefinition, AvatarService } from '../../../services/avatar.service';
import { USERNAME_MAX_LENGTH } from '../../../models/username-length';
import { USERNAME_RULE_MESSAGES, usernameRuleError } from '../../../models/username-rules';

type ProfileGender = 'Male' | 'Female' | 'PreferNotToSay';

@Component({
  selector: 'edit-profile',
  standalone: true,
  imports: [CommonModule, IonicModule, FormsModule, ReactiveFormsModule, SupermeNavigatorComponent, SupermeInputsModule, SupermeButtonComponent, ProfileEditInputComponent],
  templateUrl: './edit-profile.component.html',
  styleUrls: ['./edit-profile.component.scss']
})
export class EditProfileComponent implements OnInit, OnDestroy {
  readonly usernameMaxLength = USERNAME_MAX_LENGTH;
  profileEmail = '';
  profilePhone = '';
  isSubmitting = false;
  private subscription = new Subscription();

  profileForm = new FormGroup({
    // Date of birth is optional — user can update their profile without it.
    dob: new FormControl<string | null>(null, []),
  });

  // `username` is the preferred in-app identity. Older profiles may not have
  // one yet, so the username field falls back to the avatar name until it is
  // created by the user.
  username: string | null = null;
  avatarName: string | null = '';
  avatarImageName: string | null = '';  // New field for avatar image name (e.g., 'Avatar 8', 'Avatar 11')
  fullName: string | null = '';
  // Inline full name validation state
  fullNameError: string | null = null;
  showFullNameError = false;

  // Avatar suggestions
  private avatarInput$ = new Subject<string>();
  avatarSuggestions: string[] = [];
  showAvatarSuggestions = false;
  avatarSuggestionError: string | null = null;
  // Inline avatar name validation state
  avatarNameError: string | null = null;
  showAvatarNameError = false;

  gender: ProfileGender | null = null;

  // Avatar selection
  avatarSelected: string | null = null;

  // Birthday picker control
  openBirthdayPicker = false;
  usernameChangeLocked = false;
  usernameStatusLoading = true;
  usernameStatusUnavailable = false;
  usernameAvailability: 'idle' | 'checking' | 'available' | 'taken' | 'unavailable' = 'idle';
  private usernameCheckTimer: ReturnType<typeof setTimeout> | null = null;
  private usernameCheckSubscription?: Subscription;
  readonly usernameLockedMessage = 'Your username can only be changed once. It has already been updated. If it is incorrect, please contact support.';
  dobChangeLocked = false;
  dobStatusLoading = true;
  dobStatusUnavailable = false;
  showDobConfirmation = false;
  private pendingDobPayload: any | null = null;
  readonly dobLockedMessage = 'Your date of birth can only be changed once. It has already been updated. If it is incorrect, please contact support.';

  /**
   * Provide a null-safe initial date for the birthday picker.
   * Returns `string | Date | undefined` as expected by the picker input.
   */
  public get birthdayInitialDate(): string | Date | undefined {
    const val = this.profileForm.get('dob')?.value;
    return val == null ? undefined : val;
  }

  /** Value shown in the Username field. Null is the only fallback signal. */
  public get displayUsername(): string {
    return this.username !== null ? this.username : (this.avatarName || '');
  }
  // Account relationship: 'child' | 'parent' | 'self'
  accountType: 'child' | 'parent' | 'self' | null = null;

  // Age validation error (empty when valid)
  ageError: string = '';

  // Store current user data from backend
  currentUserData: any = null;

  // Store avatarId from backend for update payload
  private currentAvatarId: number | null = null;

  // Track initial values to detect changes
  private initialValues: {
    fullName: string | null;
    gender: ProfileGender | null;
    dob: string | null;
    avatarSelected: any;
    username: string | null;
    avatarName: string | null;
  } | null = null;

  constructor(
    private authService: PackageAuthService,
    private coreAuthService: CoreAuthService,
    private coreService: CoreService,
    private userService: UserService,
    private router: Router,
    private avatarService: AvatarService
  ) {}

  ngOnInit(): void {
    // Subscribe to user data changes from CoreAuthService (primary source of truth)
    this.subscription.add(
      this.coreAuthService.userData$.subscribe(userData => {
        if (userData) {
          console.log('[EditProfile] Received user data from CoreAuthService:', userData);
          this.prefillFormFromUserData(userData);
        }
      })
    );

    this.subscription.add(
      this.profileForm.get('dob')!.valueChanges.subscribe(() => this.ensureAvatarSelectionIsValid())
    );

    // Load current user profile data (fallback for initial load)
    this.loadUserProfile();

    // Avatar suggestions stream: debounce and call API when at least 4 chars
    this.subscription.add(
      this.avatarInput$.pipe(
        // Wait 3 seconds after the user stops typing before calling the API
        debounceTime(3000),
        distinctUntilChanged(),
        filter(s => (s || '').trim().length >= 4),
        switchMap(s => this.authService.getAvatarSuggestions((s || '').trim()).pipe(
          catchError(() => of([]))
        ))
      ).subscribe((list: string[] | any) => {
        this.avatarSuggestions = Array.isArray(list) ? list : [];
        this.showAvatarSuggestions = this.avatarSuggestions.length > 0;
      })
    );
  }

  private loadUserProfile(): void {
    this.subscription.add(
      this.authService.getProfileFromAPI().subscribe({
        next: (data) => {
          console.log('[EditProfile] Loaded profile from API:', data);
          this.prefillFormFromUserData(data);
          this.usernameStatusLoading = false;
          this.usernameStatusUnavailable = typeof data?.usernameChanged !== 'boolean';
          this.dobStatusLoading = false;
        },
        error: (err) => {
          console.error('[EditProfile] Failed to load profile from API:', err);
          this.usernameStatusLoading = false;
          this.usernameStatusUnavailable = true;
          this.dobStatusLoading = false;
          this.dobStatusUnavailable = true;
        }
      })
    );
  }

  /**
   * Prefill form from user data object (from CoreAuthService or localStorage)
   */
  private prefillFormFromUserData(userData: any): void {
    if (!userData) return;

    console.log('[EditProfile] Prefilling form with user data:', userData);
    if (userData.usernameChanged === true) {
      this.usernameChangeLocked = true;
      this.avatarSuggestions = [];
      this.showAvatarSuggestions = false;
      this.avatarNameError = null;
      this.showAvatarNameError = false;
    }
    if (userData.dobChanged === true) {
      this.dobChangeLocked = true;
      this.openBirthdayPicker = false;
    }

    // 1. Auto-fill Full Name
    if (userData.name) {
      this.fullName = userData.name;
      console.log('[EditProfile] Full Name set to:', this.fullName);
    }

    // 2. Auto-fill Gender from current and legacy backend values
    if (userData.gender) {
      this.gender = this.normalizeProfileGender(userData.gender);
      console.log('[EditProfile] Gender set to:', this.gender, 'from:', userData.gender);
    }

    // 3. Auto-fill Date of Birth
    if (userData.dateOfBirth || userData.dob) {
      const dobValue = userData.dateOfBirth || userData.dob;
      this.profileForm.patchValue({ dob: dobValue });
      console.log('[EditProfile] DOB set to:', dobValue);
    }

    this.profileEmail = userData.email ?? '';
    this.profilePhone = userData.phone ?? '';

    // 6. Determine Account Type from stored relationship
    const relationship = userData.relationship || userData.relationshipType;
    if (relationship) {
      const rel = String(relationship).toLowerCase();
      if (rel === 'child' || rel === 'parent' || rel === 'self') {
        this.accountType = rel as 'child' | 'parent' | 'self';
        console.log('[EditProfile] Account type set to:', this.accountType);
      }
    }

    // 7. Prefer the server username in the identity field. A null username is
    // an intentional legacy state, so keep the avatar name as its fallback.
    this.username = userData.username != null ? String(userData.username) : null;

    // 8. Auto-fill the same avatar for every role using the shared mapping.
    {
      const avatarInfo = userData.avatar || {};
      this.avatarName = userData.avatarName || avatarInfo.avatarName || this.avatarName;
      const avatarImageName = userData.avatarImageName || avatarInfo.avatarImageName;
      const avatarIdentifier = avatarImageName || userData.avatarName || avatarInfo.avatarName;

      // Store avatarId from API response (flat format)
      if (userData.avatarId != null) {
        this.currentAvatarId = userData.avatarId;
      }

      if (avatarIdentifier) {
        this.avatarImageName = avatarIdentifier;
        console.log('[EditProfile] Avatar Image Name set to:', this.avatarImageName);
      }

      if (avatarIdentifier) {
        // Resolve legacy and current identifiers through the same role/age
        // mapping used by signup. This also maps an older standard Parent
        // avatar onto the matching dedicated Parent artwork.
        const avatar = this.avatarService.getAvatarForUser({
          ...userData,
          relationship: this.accountType || relationship,
          dateOfBirth: userData.dateOfBirth || userData.dob,
          gender: this.gender || userData.gender,
          avatarImageName: avatarIdentifier
        });
        const allowedAvatar = this.getEquivalentAllowedAvatar(avatar);
        if (allowedAvatar) {
          this.avatarSelected = allowedAvatar.key;
          this.avatarImageName = allowedAvatar.imageName;
          console.log('[EditProfile] Avatar selected by image name:', allowedAvatar.key);
        }
      }
    }

    // 9. Store current user data for reference
    this.currentUserData = userData;

    // 10. Validate age based on account type
    if (userData.dateOfBirth || userData.dob) {
      this.validateAge();
    }

    // 11. Store initial values for change detection
    this.storeInitialValues();

    console.log('[EditProfile] Profile autofill complete');
  }

  /**
   * Update UserService immediately when API call is made to notify subscribers
   */
  private updateUserServiceImmediately(payload: any): void {
    // Get current user profile
    const currentProfile = this.userService.getUserProfile();

    // Create updated profile by merging current profile with new values
    const updatedProfile: any = {};

    // Copy all existing profile properties
    if (currentProfile) {
      Object.assign(updatedProfile, currentProfile);
    }

    // Update with new values from payload
    if (payload.name !== undefined) updatedProfile.name = payload.name;
    if (payload.username !== undefined) updatedProfile.username = payload.username;
    if (payload.dateOfBirth !== undefined) updatedProfile.dob = payload.dateOfBirth;
    if (payload.gender !== undefined) updatedProfile.gender = this.normalizeStoredGender(payload.gender);
    if (payload.avatarName !== undefined) {
      // avatarName remains as textual identifier only
      updatedProfile.avatarName = payload.avatarName;
    }
    // Only use avatarImageName to derive avatarUrl
    if (payload.avatarImageName) {
      updatedProfile.avatarUrl = this.deriveAvatarUrlFromImageName(payload.avatarImageName);
      updatedProfile.avatarImageName = payload.avatarImageName;
    }

    // Update the UserService with the new profile
    this.userService.setUserProfile(updatedProfile);
    console.log('[EditProfile] Updated UserService immediately with:', updatedProfile);
  }

  /**
   * Derive avatar URL from avatar image name
   */
  private deriveAvatarUrlFromImageName(imageName: string): string | undefined {
    return this.avatarService.getAvatarAsset(imageName)?.value;
  }

  /**
   * Update user_data in localStorage and notify all subscribers via CoreAuthService
   */
  private updateUserDataInLocalStorage(payload: any): void {
    try {
      // Build the update object matching the user_data structure
      const updateData: any = {};
      
      if (payload.name !== undefined) updateData.name = payload.name;
      if (payload.dateOfBirth !== undefined) updateData.dateOfBirth = payload.dateOfBirth;
      if (payload.gender !== undefined) updateData.gender = payload.gender;
      if (payload.username !== undefined) updateData.username = payload.username;
      
      // Handle avatar as nested object
      if (payload.avatarName !== undefined || payload.avatarImageName !== undefined) {
        const currentUserData = this.coreAuthService.getUserData();
        updateData.avatar = { ...(currentUserData?.avatar || {}) };
        if (payload.avatarName) updateData.avatar.avatarName = payload.avatarName;
        if (payload.avatarImageName) {
          updateData.avatarImageName = payload.avatarImageName;
          updateData.avatar.avatarImageName = payload.avatarImageName;
        }
      }
      
      // Use CoreAuthService to update and broadcast to all subscribers
      this.coreAuthService.updateUserData(updateData);
      console.log('[EditProfile] Updated user_data via CoreAuthService');
    } catch (e) {
      console.error('[EditProfile] Failed to update user_data:', e);
    }
  }

  /**
   * Store initial values for change detection
   */
  private storeInitialValues(): void {
    this.initialValues = {
      fullName: this.fullName,
      gender: this.gender,
      dob: this.profileForm.get('dob')?.value || null,
      avatarSelected: this.avatarSelected,
      username: this.username,
      avatarName: this.avatarName,
    };
    console.log('[EditProfile] Initial values stored:', this.initialValues);
  }

  ngOnDestroy(): void {
    if (this.usernameCheckTimer) clearTimeout(this.usernameCheckTimer);
    this.usernameCheckSubscription?.unsubscribe();
    this.subscription.unsubscribe();
  }
  saveProfile(): void {
    if (this.isSubmitting || this.showDobConfirmation) return;
    const currentUsername = this.displayUsername.trim();
    const originalUsername = this.initialValues?.username !== null
      ? (this.initialValues?.username || '').trim()
      : (this.initialValues?.avatarName || '').trim();
    if (currentUsername !== originalUsername) {
      if (this.usernameChangeLocked || this.usernameStatusLoading || this.usernameStatusUnavailable) {
        this.username = this.initialValues?.username ?? null;
        this.avatarName = this.initialValues?.avatarName ?? null;
        this.coreService.triggerToasrt(this.usernameChangeLocked ? this.usernameLockedMessage : 'We couldn’t verify whether your username can be changed. Please try again shortly.');
        return;
      }
      this.validateAvatarUsername(currentUsername);
      if (this.showAvatarNameError) return;
      if (this.usernameAvailability !== 'available') {
        this.coreService.triggerToasrt('Please wait until your username is confirmed available.');
        return;
      }
    }
    const currentDob = this.formatDateForBackend(this.profileForm.get('dob')?.value || '');
    const originalDob = this.initialValues?.dob ? this.formatDateForBackend(this.initialValues.dob) : '';
    if ((this.dobStatusLoading || this.dobStatusUnavailable) && currentDob !== originalDob) {
      this.coreService.triggerToasrt('We couldn’t verify whether your date of birth can be changed. Please try again shortly.');
      return;
    }
    if (this.dobChangeLocked && currentDob !== originalDob) {
      this.profileForm.patchValue({ dob: this.initialValues?.dob || null });
      this.coreService.triggerToasrt(this.dobLockedMessage);
      return;
    }
    // Validate required fields (avatarName is optional now)
    if (!this.fullName?.trim()) {
      this.coreService.triggerToasrt('Please enter your full name');
      return;
    }

    // Date of birth and gender are optional — users may save their profile
    // without providing them, and add them later if they choose to.

    // Build payload containing only changed fields
    const payload = this.buildChangedPayload();

    // If no changes detected, show message and return
    if (!payload || Object.keys(payload).length === 0) {
      this.coreService.triggerToasrt('No changes detected. Update a field to save.');
      return;
    }

    if (payload.dateOfBirth !== undefined) {
      this.pendingDobPayload = { ...payload };
      this.showDobConfirmation = true;
      return;
    }

    this.submitProfileUpdate(payload);
  }

  cancelDobConfirmation(): void {
    this.showDobConfirmation = false;
    this.pendingDobPayload = null;
  }

  confirmDobChange(): void {
    if (!this.showDobConfirmation || !this.pendingDobPayload || this.isSubmitting) return;
    if (this.dobChangeLocked || this.dobStatusLoading || this.dobStatusUnavailable) {
      this.cancelDobConfirmation();
      this.coreService.triggerToasrt(this.dobChangeLocked ? this.dobLockedMessage : 'We couldn’t verify whether your date of birth can be changed. Please try again shortly.');
      return;
    }
    const payload = this.pendingDobPayload;
    this.cancelDobConfirmation();
    this.submitProfileUpdate(payload);
  }

  private submitProfileUpdate(payload: any): void {
    console.log('[EditProfile] Sending only changed fields:', payload);

    // Submit to backend
    this.isSubmitting = true;
    this.subscription.add(
      this.authService.updateProfileOnAPI(payload)
        .pipe(finalize(() => { this.isSubmitting = false; }))
        .subscribe({
          next: (rawResponse) => {
            this.coreService.triggerToasrt('Profile updated successfully!', 'success');
            this.updateUserDataInLocalStorage(payload);
            this.updateUserServiceImmediately(payload);
            if (payload.dateOfBirth !== undefined) {
              this.dobChangeLocked = true;
              this.openBirthdayPicker = false;
              this.coreAuthService.updateUserData({ dobChanged: true });
            }
            if (payload.username !== undefined) {
              this.usernameChangeLocked = true;
              this.coreAuthService.updateUserData({ usernameChanged: true });
            }

            // Backend may return plain text instead of JSON — parse safely
            let response: any = rawResponse;
            if (typeof rawResponse === 'string') {
              try { response = JSON.parse(rawResponse); } catch { response = null; }
            }

            if (response && typeof response === 'object') {
              if (payload.dateOfBirth !== undefined) response.dobChanged = true;
              if (payload.username !== undefined) response.usernameChanged = true;
              // Response is a JSON object — sync profile from it
              const avatarImgName = response.avatarImageName || response.avatar?.avatarImageName;
              if (response.username !== undefined) {
                this.username = response.username != null ? String(response.username) : null;
              }
              this.userService.updateUserProfile({
                name: response.name,
                username: response.username,
                email: response.email,
                phone: response.phone,
                gender: this.normalizeStoredGender(response.gender),
                dob: response.dateOfBirth,
                avatarUrl: avatarImgName ? this.deriveAvatarUrlFromImageName(avatarImgName) : undefined,
                avatarName: response.avatarName || response.avatar?.avatarName,
                avatarImageName: avatarImgName
              });

              if (avatarImgName) this.avatarImageName = avatarImgName;
              if (response.avatarId != null) this.currentAvatarId = response.avatarId;

              this.currentUserData = response;
              this.syncUserDataStorage(response);
              this.storeInitialValues();
            }
            // Always navigate back on success regardless of response shape
            this.router.navigate(['/authed/user-profile']);
          },
          error: (error) => {
            console.error('Profile update error:', error);
            const apiMessage = this.getApiErrorMessage(error, '');
            if (payload.dateOfBirth !== undefined && /(?:date of birth|\bdob\b)/i.test(apiMessage) && /(?:once|already|change|update)/i.test(apiMessage)) {
              this.dobChangeLocked = true;
              this.openBirthdayPicker = false;
              this.profileForm.patchValue({ dob: this.initialValues?.dob || null });
              this.coreAuthService.updateUserData({ dobChanged: true });
              this.coreService.triggerToasrt(this.dobLockedMessage);
              return;
            }
            if (payload.username !== undefined && /username/i.test(apiMessage) && /(?:only once|already (?:changed|updated)|cannot be changed|can't be changed)/i.test(apiMessage)) {
              this.usernameChangeLocked = true;
              this.username = this.initialValues?.username ?? null;
              this.avatarName = this.initialValues?.avatarName ?? null;
              this.coreAuthService.updateUserData({ usernameChanged: true });
              this.coreService.triggerToasrt(this.usernameLockedMessage);
              return;
            }
            if (payload.username !== undefined && /username/i.test(apiMessage) && /(?:already exists|already taken|unavailable|duplicate)/i.test(apiMessage)) {
              this.usernameAvailability = 'taken';
              this.avatarNameError = 'Oops! Someone already has this username';
              this.showAvatarNameError = true;
              return;
            }

            if (error?.status === 400 && error?.error?.message === 'Avatar name can be changed only once') {
              this.avatarSuggestionError = error.error.message || 'Avatar name can be changed only once';
              this.avatarSuggestions = [];
              this.showAvatarSuggestions = false;
              return;
            }

            let errorMessage = 'Failed to update profile. Please try again.';
            if (error?.error?.message) {
              errorMessage = error.error.message;
            } else if (error?.message) {
              errorMessage = error.message;
            }
            this.coreService.triggerToasrt(errorMessage);
          }
        })
    );
  }

  /**
   * Build a payload that contains only fields that changed (normalized comparisons).
   * Returns null/{} when nothing changed.
   */
  private buildChangedPayload(): any | null {
    if (!this.initialValues) {
      // If we don't have initial values, be conservative and send everything
      const dobRaw = this.profileForm.get('dob')?.value;
      const base: any = {
        name: this.fullName?.trim(),
        gender: this.gender ? this.toApiGender(this.gender) : undefined,
        ...(this.username !== null
          ? { username: this.username.trim() }
          : { avatarName: this.avatarName?.trim() || undefined }),
        ...(this.avatarSelected ? { avatarImageName: this.avatarService.getAvatarAsset(this.avatarSelected)?.imageName } : {}),
      };
      if (dobRaw && !this.dobChangeLocked && !this.dobStatusLoading && !this.dobStatusUnavailable) {
        base.dateOfBirth = this.formatDateForBackend(dobRaw);
      }
      return base;
    }

    const payload: any = {};

    // Name
    const currentName = this.fullName?.trim() || '';
    const initialName = this.initialValues.fullName?.trim() || '';
    if (currentName && currentName !== initialName) payload.name = currentName;

    // DOB (normalize to YYYY-MM-DD)
    const currentDob = this.formatDateForBackend(this.profileForm.get('dob')?.value || '');
    const initialDob = this.initialValues.dob ? this.formatDateForBackend(this.initialValues.dob) : '';
    if (currentDob && currentDob !== initialDob && !this.dobChangeLocked && !this.dobStatusLoading && !this.dobStatusUnavailable) payload.dateOfBirth = currentDob;

    // Gender
    const currentGender = this.gender || null;
    const initialGender = this.initialValues.gender || null;
    if (currentGender && currentGender !== initialGender) payload.gender = this.toApiGender(currentGender);

    // Avatar selection
    if (this.avatarSelected !== this.initialValues.avatarSelected && this.avatarSelected) {
      const sel = this.avatarService.getAvatarAsset(this.avatarSelected);
      if (sel) payload.avatarImageName = sel.imageName;
    }

    // Edits to the visible identity are username changes, including on legacy
    // profiles whose username was missing and displayed an avatar-name fallback.
    const currentIdentity = this.displayUsername.trim();
    const initialIdentity = this.initialValues.username !== null
      ? (this.initialValues.username || '').trim()
      : (this.initialValues.avatarName || '').trim();
    if (currentIdentity !== initialIdentity) {
      payload.username = currentIdentity;
    }

    if (Object.keys(payload).length === 0) return null;

    // Preserve the server's legacy avatar id only when no new Figma avatar was selected.
    if (!payload.avatarId && this.currentAvatarId != null) payload.avatarId = this.currentAvatarId;
    if (!payload.avatarName && this.avatarName?.trim()) payload.avatarName = this.avatarName.trim();
    if (!payload.avatarImageName && this.avatarImageName?.trim()) payload.avatarImageName = this.avatarImageName.trim();

    return payload;
  }

  /**
   * Sync the backend response into `user_data` (localStorage + AuthService's
   * in-memory BehaviorSubject) so already-loaded pages — like the Profile
   * screen's age display — reflect the change immediately instead of only
   * after a fresh logout/login reloads everything from scratch.
   */
  private syncUserDataStorage(response: any): void {
    try {
      const merged: any = {};
      if (response.id !== undefined) merged.id = response.id;
      if (response.name !== undefined) merged.name = response.name;
      if (response.username !== undefined) merged.username = response.username;
      if (response.usernameChanged !== undefined) merged.usernameChanged = response.usernameChanged;
      if (response.email !== undefined) merged.email = response.email;
      if (response.phone !== undefined) merged.phone = response.phone;
      if (response.dateOfBirth !== undefined) merged.dateOfBirth = response.dateOfBirth;
      if (response.dobChanged !== undefined) merged.dobChanged = response.dobChanged;
      if (response.gender !== undefined) merged.gender = response.gender;
      if (response.avatar !== undefined) merged.avatar = response.avatar;
      const avatarImageName = response.avatarImageName || response.avatar?.avatarImageName;
      if (avatarImageName) {
        // Home and Profile read the nested avatar from the shared session.
        // Keep it in sync even when the API returns only the top-level field.
        merged.avatarImageName = avatarImageName;
        merged.avatar = { ...response.avatar, avatarImageName };
      }

      // The Profile page displays a precomputed `age` field rather than
      // deriving it live from dateOfBirth, so it must be refreshed here too —
      // otherwise a stale `age` silently overrides the new date of birth.
      if (response.age !== undefined) {
        merged.age = response.age;
      } else if (response.dateOfBirth !== undefined) {
        const computedAge = this.calculateAgeFromDob(response.dateOfBirth);
        if (computedAge !== null) merged.age = computedAge;
      }

      // IMPORTANT: this.authService is PackageAuthService (a different class
      // from package/api/auth.service.ts) — the Profile page actually reads
      // from CoreAuthService.userData$, so updates must go through that one.
      this.coreAuthService.updateUserData(merged);
      console.log('[EditProfile] Synced user_data via CoreAuthService.updateUserData', merged);
    } catch (e) {
      console.error('[EditProfile] Failed to sync user_data:', e);
    }
  }

  /**
   * Same age-calculation logic used elsewhere in the app (AuthService's
   * extractAgeFromUserData) so the recomputed value stays consistent.
   */
  private calculateAgeFromDob(dob: string): number | null {
    return this.avatarService.calculateAge(dob);
  }

  /**
   * Format date to YYYY-MM-DD for backend
   */
  private formatDateForBackend(dateString: string): string {
    // If already in YYYY-MM-DD format, return as is
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
      return dateString;
    }

    // Try to parse and format the date
    try {
      const date = new Date(dateString);
      if (isNaN(date.getTime())) {
        return dateString; // Return original if invalid
      }

      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    } catch (e) {
      return dateString; // Return original if parsing fails
    }
  }

  onUsernameChange(value: string | null): void {
    if (this.usernameChangeLocked || this.usernameStatusLoading || this.usernameStatusUnavailable) return;
    if (this.usernameCheckTimer) clearTimeout(this.usernameCheckTimer);
    this.usernameCheckSubscription?.unsubscribe();
    this.usernameAvailability = 'idle';
    // Clear any previous avatar-suggestion error when user types manually
    this.avatarSuggestionError = null;
    this.username = value || '';
    const v = (value || '').toString();
    const originalUsername = this.initialValues?.username !== null
      ? (this.initialValues?.username || '').trim()
      : (this.initialValues?.avatarName || '').trim();
    if (this.initialValues && v.trim() === originalUsername) {
      this.avatarNameError = null;
      this.showAvatarNameError = false;
    } else {
      this.validateAvatarUsername(v);
      if (!this.showAvatarNameError) this.scheduleUsernameCheck(v);
    }
    if (v.trim().length >= 4) {
      this.avatarInput$.next(v.trim());
    } else {
      // hide/clear suggestions when input too short
      this.avatarSuggestions = [];
      this.showAvatarSuggestions = false;
    }
  }

  /** Backwards-compatible handler for any existing callers. */
  onAvatarNameChange(value: string | null): void {
    this.onUsernameChange(value);
  }

  onSuggestionSelected(s: string): void {
    if (this.usernameChangeLocked || this.usernameStatusLoading || this.usernameStatusUnavailable) return;
    this.username = s;
    this.avatarSuggestions = [];
    this.showAvatarSuggestions = false;
    this.avatarSuggestionError = null;
    this.validateAvatarUsername(s);
    this.scheduleUsernameCheck(s);
  }

  private scheduleUsernameCheck(value: string): void {
    if (this.usernameCheckTimer) clearTimeout(this.usernameCheckTimer);
    this.usernameCheckSubscription?.unsubscribe();
    this.usernameAvailability = 'idle';
    if (this.showAvatarNameError) return;
    this.usernameCheckTimer = setTimeout(() => {
      if (this.displayUsername !== value) return;
      this.usernameAvailability = 'checking';
      this.usernameCheckSubscription = this.coreAuthService.checkUsernameExists(value).subscribe({
        next: exists => {
          if (this.displayUsername !== value) return;
          this.usernameAvailability = exists ? 'taken' : 'available';
          this.avatarNameError = exists ? 'Oops! Someone already has this username' : null;
          this.showAvatarNameError = exists;
        },
        error: () => {
          if (this.displayUsername !== value) return;
          this.usernameAvailability = 'unavailable';
          this.avatarNameError = 'Could not check this username. Please try again.';
          this.showAvatarNameError = true;
        }
      });
    }, 450);
  }

  /** Apply the PRD username rules while the user types in Edit Profile. */
  private validateAvatarUsername(value: string): void {
    const ruleError = usernameRuleError(value, this.fullName || '');
    if (!value) {
      this.avatarNameError = 'Username is required.';
      this.showAvatarNameError = true;
    } else if (ruleError) {
      this.avatarNameError = USERNAME_RULE_MESSAGES[ruleError];
      this.showAvatarNameError = true;
    } else {
      this.avatarNameError = null;
      this.showAvatarNameError = false;
    }
  }

  onFullNameChange(value: string | null): void {
    this.fullName = value || '';
    const v = (this.fullName || '').toString();
    if (v.length > 40) {
      this.fullNameError = 'Maximum limit is 40 characters';
      this.showFullNameError = true;
    } else {
      this.fullNameError = null;
      this.showFullNameError = false;
    }
    const originalUsername = this.initialValues?.username !== null
      ? (this.initialValues?.username || '').trim()
      : (this.initialValues?.avatarName || '').trim();
    if (this.displayUsername.trim() !== originalUsername) {
      this.validateAvatarUsername(this.displayUsername);
      if (this.showAvatarNameError) {
        if (this.usernameCheckTimer) clearTimeout(this.usernameCheckTimer);
        this.usernameCheckSubscription?.unsubscribe();
        this.usernameAvailability = 'idle';
      }
    }
  }

  private getApiErrorMessage(error: any, fallback: string): string {
    const errorBody = error?.error;

    if (typeof errorBody === 'string') {
      try {
        const parsed = JSON.parse(errorBody);
        if (parsed?.message) return parsed.message;
      } catch (e) {
        return errorBody || fallback;
      }
    }

    if (errorBody?.message) return errorBody.message;
    if (errorBody?.error?.message) return errorBody.error.message;
    if (error?.message) return error.message;
    return fallback;
  }

  openBirthdayPickerNow(): void {
    if (this.dobStatusUnavailable) {
      this.coreService.triggerToasrt('We couldn’t verify whether your date of birth can be changed. Please try again shortly.');
      return;
    }
    if (this.dobStatusLoading) {
      this.coreService.triggerToasrt('Checking your date of birth settings. Please try again in a moment.');
      return;
    }
    if (this.dobChangeLocked) {
      this.coreService.triggerToasrt(this.dobLockedMessage);
      return;
    }
    this.openBirthdayPicker = true;
  }

  birthdayChanged(date: any): void {
    if (this.dobChangeLocked || this.dobStatusLoading || this.dobStatusUnavailable) {
      this.openBirthdayPicker = false;
      return;
    }
    const parsedDate = new Date(date);
    if (isNaN(parsedDate.getTime())) {
      return;
    }

    // Update form control with YYYY-MM-DD format
    this.profileForm.patchValue({
      dob: parsedDate.toISOString().slice(0, 10)
    });

    // Close the picker after choosing a date
    this.openBirthdayPicker = false;

    // Validate age constraints based on account type
    this.validateAge();
  }

  /**
   * Calculate age in years from selected date of birth
   */
  get calculatedAge(): string {
    const dobValue = this.profileForm.get('dob')?.value;
    const age = this.avatarService.calculateAge(dobValue);
    return age === null ? '' : `${age} year${age !== 1 ? 's' : ''} old`;
  }

  /**
   * Validate age limits depending on selected account type
   */
  validateAge(): void {
    this.ageError = '';
    const dobValue = this.profileForm.get('dob')?.value;
    if (!dobValue) return;

    const age = this.avatarService.calculateAge(dobValue);
    if (age === null) return;

    if (this.accountType === 'child') {
      if (age > 18) {
        this.ageError = 'Your age cannot be more than 18 years old for child role';
      } else if (age < 8) {
        this.ageError = 'Your age cannot be less than 8 years old';
      }
    } else if (this.accountType === 'parent') {
      if (age < 24) {
        this.ageError = 'Your age cannot be less than 24 years old for parent role';
      }
    } else if (this.accountType === 'self') {
      if (age < 8) {
        this.ageError = 'Your age cannot be less than 8 years old';
      }
    }
  }

  /**
   * Returns true when any field has invalid data — disables the Update Info button.
   */
  get isFormInvalid(): boolean {
    // Full name: required, max 40 chars
    if (!this.fullName?.trim() || this.showFullNameError) return true;

    // Date of birth: optional — only block saving if an entered value fails
    // the age-range check, not for being empty.
    if (this.profileForm.get('dob')?.value && !!this.ageError) return true;

    // Gender: optional

    // An edited username must satisfy the current rules. A stored, unchanged
    // username may still be longer than the new limit.
    if (this.showAvatarNameError) return true;
    const originalUsername = this.initialValues?.username !== null
      ? (this.initialValues?.username || '').trim()
      : (this.initialValues?.avatarName || '').trim();
    if (this.displayUsername.trim() !== originalUsername && this.usernameAvailability !== 'available') return true;

    return false;
  }

  /**
   * Get filtered avatars for the selected gender
   */
  get avatarsFiltered(): AvatarDefinition[] {
    const selectedGender = this.gender || this.normalizeProfileGender(this.currentUserData?.gender);
    return this.avatarService.getAvatarsForUser(
      this.profileForm.get('dob')?.value,
      selectedGender,
      this.getAvatarRelationship()
    );
  }

  selectGender(gender: ProfileGender): void {
    this.gender = gender;
    this.ensureAvatarSelectionIsValid();
  }

  private normalizeProfileGender(value: unknown): ProfileGender | null {
    const normalized = toApiGender(value);
    if (normalized === 'male') return 'Male';
    if (normalized === 'female') return 'Female';
    if (normalized === 'prefer_not_to_say') return 'PreferNotToSay';
    return null;
  }

  private toApiGender(gender: ProfileGender): ApiGender {
    return toApiGender(gender);
  }

  private normalizeStoredGender(value: unknown): UserProfile['gender'] {
    return toStoredGender(value);
  }

  /**
   * Select an avatar and update the profile
   */
  selectAvatar(avatar: AvatarDefinition): void {
    if (!avatar) return;
    this.avatarSelected = avatar.key;
    this.avatarImageName = avatar.imageName;
    this.currentAvatarId = null;
    console.log('[EditProfile] Avatar selected:', {
      key: avatar.key,
      imageName: this.avatarImageName,
      path: avatar.value
    });
  }

  private ensureAvatarSelectionIsValid(): void {
    if (!this.avatarSelected) return;
    const currentAvatar = this.avatarService.getAvatarAsset(this.avatarSelected);
    const allowedAvatar = this.getEquivalentAllowedAvatar(currentAvatar);
    if (!allowedAvatar) {
      this.avatarSelected = null;
      this.avatarImageName = null;
      return;
    }

    // When DOB or gender changes, retain the same avatar position but switch
    // to the artwork belonging to the new age/gender/role group.
    this.avatarSelected = allowedAvatar.key;
    this.avatarImageName = allowedAvatar.imageName;
  }

  private getEquivalentAllowedAvatar(avatar: AvatarDefinition | null): AvatarDefinition | null {
    const options = this.avatarsFiltered;
    if (!options.length) return null;
    if (!avatar) return options[0];

    return options.find(option => option.key === avatar.key)
      || options.find(option => option.gender === avatar.gender && option.index === avatar.index)
      || options.find(option => option.index === avatar.index)
      || options[0];
  }

  private getAvatarRelationship(): 'child' | 'parent' | 'self' | undefined {
    if (this.accountType) return this.accountType;

    const relationship = this.currentUserData?.relationship
      || this.currentUserData?.relationshipType
      || this.coreAuthService.getUserData()?.relationship
      || this.coreAuthService.getUserData()?.relationshipType;
    const normalized = String(relationship || '').trim().toLowerCase();
    return normalized === 'child' || normalized === 'parent' || normalized === 'self'
      ? normalized
      : undefined;
  }
}
