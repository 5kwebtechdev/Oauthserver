import { Component, Input } from '@angular/core';

export type LearningEmptyState = 'quizzes' | 'quiz-category' | 'masterclass' | 'pending' | 'completed';

const states = {
  quizzes: {
    artwork: 'all-quizzes-conquered.png',
    title: 'All Quizzes Conquered!',
    message: "New quizzes will appear here once they're uploaded."
  },
  'quiz-category': {
    artwork: 'all-quizzes-conquered.png',
    title: 'No quizzes match',
    message: 'Try another category or progress filter.'
  },
  masterclass: {
    artwork: 'all-skills-mastered.png',
    title: 'All Skills Mastered!',
    message: 'New courses will appear here once uploaded.'
  },
  pending: {
    artwork: 'pending-cleared.png',
    title: 'The whole list? Cleared. All of it.',
    message: 'You completed every learning content here. New contents on its way'
  },
  completed: {
    artwork: 'nothing-completed.png',
    title: 'Nothing started yet!',
    message: 'Complete your learning items to make them appear here.'
  }
};

@Component({
  selector: 'app-learning-empty-state',
  standalone: true,
  template: `
    <div class="learning-empty" [class.learning-empty--compact]="compact" role="status">
      <img [src]="'assets/figma/learnings-empty/' + state.artwork"
        [width]="compact ? 96 : 136" [height]="compact ? 75 : 100" alt="">
      <h2>{{ state.title }}</h2>
      <p>{{ state.message }}</p>
    </div>
  `,
  styles: [`
    :host { display: block; width: 100%; min-width: 0; }
    .learning-empty {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 24px 16px;
      text-align: center;
      background: #fffdfd;
    }
    img { display: block; max-width: 100%; object-fit: contain; }
    h2 { margin: 8px 0 0; color: #282527; font: 700 17px/1.3 Nunito, sans-serif; }
    p { max-width: 279px; margin: 4px 0 0; color: #6b656a; font: 600 15px/1.4 Nunito, sans-serif; }
    .learning-empty--compact { padding: 8px 0; background: transparent; }
    .learning-empty--compact h2 { font-size: 15px; }
    .learning-empty--compact p { max-width: none; font-size: 13px; }
  `]
})
export class LearningEmptyStateComponent {
  @Input({ required: true }) variant!: LearningEmptyState;

  get state() { return states[this.variant]; }
  get compact(): boolean { return this.variant === 'quizzes' || this.variant === 'quiz-category' || this.variant === 'masterclass'; }
}
