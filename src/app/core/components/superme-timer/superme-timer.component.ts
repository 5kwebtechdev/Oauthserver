import { InteractionHapticsService } from '../../services/interaction-haptics.service';
import { sessionStorageAdapter as localStorage } from '../../storage/session-storage';
import { ChangeDetectorRef, Component, Input, NgZone, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule, ModalController } from '@ionic/angular';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { PluginListenerHandle } from '@capacitor/core';
import { firstValueFrom } from 'rxjs';
import { HabitApi } from '../../api/habit.api';
import { TaskApi } from '../../api/task.api';
import { HabitService } from '../activity-section/habit.service';
import { AutoAbortService } from '../activity-section/auto-abort.service';
import { BadgePopupService } from '../../services/badge-popup.service';
import { PetAgeService, PetType } from '../../services/pet-age.service';
import { CalendarService } from '../../services/calendar.service';
import { SupermePopupComponent, SupermePopupConfig } from '../superme-popup/superme-popup.component';
import { timerSnapshot } from './timer-state';
import { ActiveTimerPresentationService } from '../../services/active-timer-presentation.service';

@Component({
  selector: 'app-superme-timer', standalone: true,
  templateUrl: './superme-timer.component.html', styleUrls: ['./superme-timer.component.scss'],
  imports: [IonicModule, CommonModule, SupermePopupComponent]
})
export class SupermeTimerComponent implements OnInit, OnDestroy {
  @Input() title = '';
  @Input() activityId = '';
  @Input() activityType: 'habits' | 'tasks' = 'habits';
  @Input() startTime = 0;
  @Input() endTime = 0;
  readonly assets = 'assets/figma/focus-timer/';
  readonly timerPetImages: Record<PetType, string> = {
    panda: 'pet.png',
    owl: 'other-pets.png',
    dragon: 'other-pets.png',
    llama: 'llama.png'
  };
  readonly sounds = [
    { id: 'lofi', lines: ['Sound', 'healing'], label: 'Sound healing', file: 'Sound healing.mp3' },
    { id: 'ocean', lines: ['On the', 'beach'], label: 'On the beach', file: 'On the beach.mp3' },
    { id: 'rain', lines: ['Morning', 'Sunlight'], label: 'Morning Sunlight', file: 'Morning Sunlight.mp3' },
    { id: 'forest', lines: ['In the', 'nature'], label: 'In the nature', file: 'In the nature.mp3' }
  ];
  remainingSeconds = 0;
  progress = 0;
  playingSound: string | null = null;
  audioError = '';
  completionError = '';
  busy = false;
  completed = false;
  confirmVisible = false;
  confirmConfig: SupermePopupConfig = {};
  private expired = false;
  private presented = false;
  private runningInForeground = false;
  private appActive = true;
  invalidSchedule = false;
  private destroyed = false;
  private frame = 0;
  private lastFrame = 0;
  private audio?: HTMLAudioElement;
  private soundRequest = 0;
  private appListener?: PluginListenerHandle;
  private visibility = () => {
    if (document.hidden) {
      this.runningInForeground = false;
      this.stopSound();
    } else {
      this.zone.run(() => this.tick());
    }
  };

  constructor(private modal: ModalController, private router: Router,
    private zone: NgZone, private cd: ChangeDetectorRef,
    private habitApi: HabitApi, private taskApi: TaskApi, private habits: HabitService,
    private autoAbort: AutoAbortService, private badges: BadgePopupService,
    private petAge: PetAgeService, private calendar: CalendarService,
    private presentation: ActiveTimerPresentationService,
    private readonly haptics?: InteractionHapticsService) {}

  get formattedTime(): string {
    return String(Math.floor(this.remainingSeconds / 60)).padStart(2, '0') + ':' + String(this.remainingSeconds % 60).padStart(2, '0');
  }
  get scheduledTime(): string {
    if (!Number.isFinite(this.startTime) || !Number.isFinite(this.endTime) || this.startTime <= 0 || this.endTime <= this.startTime) return '';
    const format = (timestamp: number) => new Date(timestamp).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
    return `${format(this.startTime)} - ${format(this.endTime)}`;
  }
  get dotX(): number { return 126 + 118.5 * Math.sin(this.progress * 2 * Math.PI); }
  get dotY(): number { return 126 - 118.5 * Math.cos(this.progress * 2 * Math.PI); }
  get canRetryCompletion(): boolean { return this.expired && !this.busy && !this.completed; }
  get timerPet(): PetType { return this.petAge.getCurrentPetType() ?? 'panda'; }

  ionViewDidEnter(): void {
    this.presented = true;
    this.tick();
    if (!this.invalidSchedule && !this.expired && this.activityId) this.presentation.start(this.title, this.endTime);
    if (this.expired) void this.complete();
  }

  ngOnInit(): void {
    // Own expiry while open so a delayed abort cannot race completion on resume.
    this.autoAbort.cancelAutoAbort(this.activityId, this.activityType);
    this.tick();
    document.addEventListener('visibilitychange', this.visibility);
    void App.addListener('appStateChange', ({ isActive }) => {
      this.zone.run(() => {
        this.appActive = isActive;
        if (isActive) { this.presentation.foreground(); this.tick(); }
        else {
          this.runningInForeground = false;
          this.stopSound();
          if (!this.completed && !this.invalidSchedule && !this.expired) this.presentation.background(this.title, this.endTime);
        }
      });
    }).then(handle => { if (this.destroyed) void handle.remove(); else this.appListener = handle; })
      .catch(() => { /* Browser visibilitychange remains available. */ });
    this.zone.runOutsideAngular(() => {
      const animate = (now: number) => {
        if (this.destroyed) return;
        if (now - this.lastFrame >= 32 && !document.hidden) {
          this.lastFrame = now;
          this.zone.run(() => this.tick());
        }
        if (!this.expired && !this.invalidSchedule) this.frame = requestAnimationFrame(animate);
      };
      if (!this.expired && !this.invalidSchedule) this.frame = requestAnimationFrame(animate);
    });
  }

  private tick(): void {
    if (this.destroyed || this.expired) return;
    const snapshot = timerSnapshot(this.startTime, this.endTime, Date.now());
    if (!snapshot) {
      this.invalidSchedule = true;
      this.completionError = 'The activity schedule is unavailable. Please return and reopen the activity.';
      return;
    }
    this.remainingSeconds = snapshot.remainingSeconds;
    this.progress = snapshot.progress;
    this.cd.markForCheck();
    if (!snapshot.finished) {
      this.runningInForeground = this.presented && this.appActive && !document.hidden;
    } else {
      if (this.activityId && this.runningInForeground && this.appActive && !document.hidden) {
        this.haptics?.timerFinished({ id: this.activityId, type: this.activityType }, this.endTime);
      }
      this.expired = true;
      this.stopSound();
      if (this.presented) void this.complete();
    }
  }

  async toggleSound(id: string): Promise<void> {
    const sound = this.sounds.find(sound => sound.id === id);
    if (this.expired || this.invalidSchedule || !sound) return;
    if (this.playingSound === id) { this.stopSound(); return; }
    this.stopSound();
    const request = this.soundRequest;
    const audio = new Audio('assets/audio/focus/' + encodeURIComponent(sound.file));
    audio.loop = true;
    audio.volume = 0.4;
    this.audio = audio;
    this.audioError = '';
    try {
      await audio.play();
      if (request !== this.soundRequest || this.destroyed) { audio.pause(); return; }
      this.playingSound = id;
    } catch {
      if (request === this.soundRequest) this.audioError = 'Unable to play this sound. Please try again.';
    }
    this.cd.markForCheck();
  }

  private stopSound(): void {
    this.soundRequest++;
    this.audio?.pause();
    if (this.audio) { this.audio.removeAttribute('src'); this.audio.load(); }
    this.audio = undefined;
    this.playingSound = null;
  }

  async complete(confirmed = false): Promise<void> {
    if (this.busy || this.completed || this.destroyed || !this.presented || this.invalidSchedule || !this.activityId) return;
    this.busy = true;
    this.confirmVisible = false;
    this.completionError = '';
    try {
      const result: any = await firstValueFrom(this.activityType === 'tasks'
        ? this.taskApi.completeTask(this.activityId, confirmed)
        : this.habitApi.completeHabit(this.activityId, confirmed));
      if (result?.requiresConfirmation) {
        this.confirmConfig = {
          image: 'assets/Images-Transparent/Image-Home-GreatWork.webp', heading: 'Daily Coin Limit Reached',
          subtitle: result.message || 'Mark this activity complete without additional coins?',
          primaryCTA: { text: 'Yes, mark complete', buttonStyle: 'green', buttonMedium: true },
          secondaryCTA: { text: 'Cancel', buttonStyle: 'bronze-transparent', buttonMedium: true },
          showCloseButton: false, backdrop: true, ctaDirection: 'row'
        };
        this.confirmVisible = true;
        return;
      }
      if (!this.expired) this.haptics?.play('success');
      this.completed = true;
      this.presentation.stop();
      localStorage.removeItem('ongoing_' + this.activityType + '_' + this.activityId);
      this.autoAbort.cancelAutoAbort(this.activityId, this.activityType);
      this.calendar.clearCache();
      this.taskApi.clearCache();
      if (this.activityType === 'tasks') this.habits.notifyTaskCompleted();
      else this.habits.completeHabit(this.activityId);
      this.petAge.recordActivity(this.activityType);
      const coinsAwarded = result?.coinsAwarded ?? result?.coinsEarned;
      await this.modal.dismiss(coinsAwarded == null
        ? { completed: true }
        : { completed: true, coinsAwarded }, 'completed');
      this.badges.check();
    } catch {
      this.haptics?.play('error');
      this.completionError = 'Completion could not be saved. Please try again.';
    } finally {
      this.busy = false;
      if (!this.destroyed) this.cd.markForCheck();
    }
  }

  cancelConfirmation(): void {
    this.confirmVisible = false;
    this.completionError = 'Completion has not been saved. You can try again or return home.';
  }

  async abort(): Promise<void> {
    if (this.busy || this.completed || !this.activityId) return;
    this.busy = true;
    this.completionError = '';
    try {
      await firstValueFrom(this.activityType === 'tasks'
        ? this.taskApi.abortTask(this.activityId)
        : this.habitApi.abortHabit(this.activityId));
      localStorage.removeItem('ongoing_' + this.activityType + '_' + this.activityId);
      this.autoAbort.cancelAutoAbort(this.activityId, this.activityType);
      this.calendar.clearCache();
      this.taskApi.clearCache();
      if (this.activityType === 'tasks') this.habits.notifyTaskUpdated();
      else this.habits.notifyHabitStarted();
      this.completed = true;
      this.presentation.stop();
      this.stopSound();
      await this.modal.dismiss({ aborted: true }, 'aborted');
    } catch {
      this.haptics?.play('error');
      this.completionError = 'Unable to abort this activity. Please try again.';
    } finally {
      this.busy = false;
      if (!this.destroyed) this.cd.markForCheck();
    }
  }

  async onBack(home = false): Promise<void> {
    if (this.busy) return;
    this.stopSound();
    await this.modal.dismiss();
    if (home) await this.router.navigate(['/home']);
  }

  ngOnDestroy(): void {
    this.presentation.stop();
    this.destroyed = true;
    cancelAnimationFrame(this.frame);
    document.removeEventListener('visibilitychange', this.visibility);
    void this.appListener?.remove();
    this.stopSound();
    if (!this.completed && this.endTime > Date.now()) {
      this.autoAbort.scheduleAutoAbort({ id: this.activityId, type: this.activityType, endTimeStamp: this.endTime });
    }
  }
}
