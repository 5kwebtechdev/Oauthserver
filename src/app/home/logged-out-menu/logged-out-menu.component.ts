import { ChangeDetectionStrategy, Component, ElementRef, EventEmitter, Output, signal, ViewChild } from '@angular/core';
import { Browser } from '@capacitor/browser';

interface NavLink {
  label: string;
  href: string;
}

interface NavItem {
  label: string;
  href: string;
  items: NavLink[];
}

const NAV_ITEMS: NavItem[] = [
  {
    label: 'Grow',
    href: '/habit-tracker',
    items: [
      { label: 'Habit', href: '/habit-tracker' },
      { label: 'Task', href: '/task-manager' },
      { label: 'Journal', href: '/daily-journal' },
    ],
  },
  {
    label: 'Plan',
    href: '/routine-planner',
    items: [
      { label: 'Planner', href: '/routine-planner' },
      { label: 'Calendar', href: '/productivity-calendar' },
      { label: 'Notes', href: '/note-taking-app' },
    ],
  },
  {
    label: 'Learn',
    href: '/quiz',
    items: [
      { label: 'Quiz', href: '/quiz' },
      { label: 'MasterClass', href: '/master-class' },
      { label: 'Reels', href: '/reels' },
    ],
  },
  {
    label: 'Parenting',
    href: '/blogs',
    items: [
      { label: 'Blogs', href: '/blogs' },
      { label: 'Insights', href: '/insights' },
    ],
  },
  {
    label: 'EduHub',
    href: '/eduhub',
    items: [
      { label: 'Find a Tutor', href: '/find-a-tutor' },
      { label: 'Find an Academy', href: '/find-an-academy' },
      { label: 'Find Events / Workshops', href: '/find-events' },
      { label: 'Find Second-hand Books', href: '/find-second-hand-book' },
      { label: 'Find a Counselor', href: '/find-a-counselor' },
      { label: 'Find a Stationery Shop', href: '/find-a-stationery-shop' },
      { label: 'Find a Book Store', href: '/find-a-book-store' },
      { label: 'Find a Sports Shop', href: '/find-a-sport-shop' },
      { label: 'Find PG / Hostel', href: '/find-pg-hostel' },
    ],
  },
  {
    label: 'Shop',
    href: '/shop',
    items: [],
  },
];

@Component({
  selector: 'app-logged-out-menu',
  standalone: true,
  templateUrl: './logged-out-menu.component.html',
  styleUrl: './logged-out-menu.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoggedOutMenuComponent {
  @Output() readonly signUp = new EventEmitter<void>();
  @ViewChild('menu', { static: true }) private menu!: ElementRef<HTMLDialogElement>;

  readonly items = [...NAV_ITEMS, { label: 'Get Listed', href: '/get-listed', items: [] }];
  expanded: string | null = null;
  readonly navigationError = signal('');

  get isOpen(): boolean {
    return this.menu.nativeElement.open;
  }

  open(): void {
    if (this.isOpen) return;
    this.expanded = null;
    this.navigationError.set('');
    this.menu.nativeElement.showModal();
  }

  close(): void {
    this.menu.nativeElement.close();
  }

  startSignup(): void {
    this.close();
    this.signUp.emit();
  }

  siteUrl(path: string): string {
    return 'https://supermeapp.com' + path;
  }

  async openSite(event: MouseEvent, path: string): Promise<void> {
    event.preventDefault();
    this.navigationError.set('');
    try {
      await Browser.open({ url: this.siteUrl(path) });
      this.close();
    } catch {
      this.navigationError.set('Couldn’t open this page. Please try again.');
    }
  }
}
