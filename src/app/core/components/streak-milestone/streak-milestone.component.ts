import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output, AfterViewInit, OnChanges, OnDestroy } from '@angular/core';
import { InteractionHapticsService } from '../../services/interaction-haptics.service';
import { AuthService } from '../../services/auth.service';
import { streakMilestoneWindow } from './streak-milestones';

@Component({
  selector: 'app-streak-milestone',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './streak-milestone.component.html',
  styleUrls: ['./streak-milestone.component.scss'],
})
export class StreakMilestoneComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() days = 0;
  @Input() dailyCoins = 5;
  @Input() milestoneCoins: number | null = null;
  @Input() celebrateProgress = false;
  @Input() celebrateOnOpen = false;
  @Input() restoreMode = false;
  @Input() restoreCost = 5;
  @Input() restoreDisabled = false;
  @Input() restoring = false;
  @Input() notice = '';
  @Output() continue = new EventEmitter<void>();
  @Output() restore = new EventEmitter<void>();
  readonly assets = 'assets/figma/streak-milestones/';
  displayedDays = 0;
  celebrating = false;
  private lastDays: number | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  get milestones() { return streakMilestoneWindow(this.displayedDays); }

  constructor(private readonly haptics: InteractionHapticsService, private readonly auth: AuthService) {}

  ngAfterViewInit(): void {
    if (this.celebrateOnOpen && !this.restoreMode && this.auth.getUserRelationship() === 'CHILD') {
      this.haptics.play('celebrate');
    }
  }

  ngOnChanges(): void {
    const next = streakMilestoneWindow(Number(this.days)).completedDays;
    if (next === this.lastDays && !this.restoreMode) return;
    this.clearTimers();
    this.celebrating = false;
    const previous = this.lastDays ?? Math.max(0, next - 1);
    this.lastDays = next;
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!this.celebrateProgress || this.restoreMode || next <= previous || reduced) {
      this.displayedDays = next;
      return;
    }
    this.displayedDays = previous;
    this.timers.push(setTimeout(() => {
      this.displayedDays = next;
      this.celebrating = true;
      this.timers.push(setTimeout(() => { this.celebrating = false; }, 1600));
    }, 450));
  }

  private clearTimers(): void {
    this.timers.forEach(timer => clearTimeout(timer));
    this.timers = [];
  }

  ngOnDestroy(): void { this.clearTimers(); }
}
