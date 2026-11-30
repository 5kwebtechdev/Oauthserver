import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { ActivatedRoute, Router } from '@angular/router';

import { ReelsExpandComponent } from '../reel-expand/reels-expand.component';
import { ReelService, YoutubeReel } from '../../../services/reel.service';
import { ReelBookmarksService } from '../../../services/reel-bookmarks.service';

interface ReelCategory {
  label: string;
  icon: string;
}

interface ReelItem {
  id: number;
  videoId: string;
  category: string;
  author: string;
  title: string;
  duration: string;
  likes: string;
  tags: string;
  image: string;
  avatar: string;
  video: string;
  aiGenerated?: boolean;
  saved: boolean;
  liked: boolean;
  likeCount: number;
  commentCount: number;
  link?: string;
}

@Component({
  selector: 'reel-category',
  templateUrl: './reel-category.component.html',
  styleUrls: ['./reel-category.component.scss'],
  standalone: true,
  imports: [CommonModule, IonicModule, ReelsExpandComponent]
})
export class ReelCategoryComponent implements OnInit, OnDestroy {
  readonly categories: ReelCategory[] = [
    { label: 'Education', icon: 'assets/figma/reels/categories/education.webp' },
    { label: 'How-to', icon: 'assets/figma/reels/categories/how-to.webp' },
    { label: 'Arts & Creativity', icon: 'assets/figma/reels/categories/arts-creativity.webp' },
    { label: 'Entertainment', icon: 'assets/figma/reels/categories/entertainment.webp' },
    { label: 'Fitness', icon: 'assets/figma/reels/categories/fitness.webp' },
    { label: 'Animals & Nature', icon: 'assets/figma/reels/categories/animals-nature.webp' },
    { label: 'Food', icon: 'assets/figma/reels/categories/food.webp' },
    { label: 'STEM', icon: 'assets/figma/reels/categories/stem.webp' },
    { label: 'Motivational', icon: 'assets/figma/reels/categories/motivational.webp' },
    { label: 'Gaming', icon: 'assets/figma/reels/categories/gaming.webp' },
    { label: 'People & Vlogs', icon: 'assets/figma/reels/categories/people-vlogs.webp' },
    { label: 'Productivity', icon: 'assets/figma/reels/categories/productivity.webp' }
  ];

  readonly quickCategories = ['All', 'Education', 'How-to'];
  categoriesOpen = false;

  slides: ReelItem[] = [];

  selectedCategory = 'All';
  searchTerm = '';
  private readonly watchedReelIds = new Set<number>();
  private boundReelViewed?: EventListener;

  constructor(
    private readonly router: Router,
    private readonly route: ActivatedRoute,
    private readonly reelService: ReelService,
    private readonly reelBookmarks: ReelBookmarksService
  ) {}

  ngOnInit(): void {
    this.boundReelViewed = ((event: Event) => this.markReelAsWatched(event as CustomEvent<{ id?: number }>)) as EventListener;
    window.addEventListener('reelViewed', this.boundReelViewed);
    this.loadReels();
  }

  ngOnDestroy(): void {
    if (this.boundReelViewed) {
      window.removeEventListener('reelViewed', this.boundReelViewed);
    }
  }

  get hasWatchedAllReels(): boolean {
    return this.slides.length > 0 && this.slides.every(reel => this.watchedReelIds.has(reel.id));
  }

  get filteredSlides(): ReelItem[] {
    const query = this.normalizeSearch(this.searchTerm).split(/\s+/).filter(Boolean);
    return this.slides.filter(reel => {
      const matchesCategory = this.selectedCategory === 'All' || this.normalizeSearch(reel.category) === this.normalizeSearch(this.selectedCategory);
      const searchableText = this.normalizeSearch([reel.title, reel.author, reel.category, reel.tags].join(' '));
      const matchesSearch = query.every(term => searchableText.includes(term));
      return matchesCategory && matchesSearch;
    });
  }

  goBack(): void {
    window.history.back();
  }

  openBookmarks(): void {
    this.router.navigate(['/authed/bookmark-reels']);
  }

  goToMyReels(): void {
    this.router.navigate(['/authed/bookmark-reels'], { queryParams: { source: 'my-reels' } });
  }

  openUpload(): void {
    this.router.navigate(['/authed/upload-reel']);
  }

  selectCategory(category: string): void {
    this.selectedCategory = category;
    this.categoriesOpen = false;
  }

  onSearch(event: Event): void {
    this.searchTerm = (event.target as HTMLInputElement).value;
  }

  submitSearch(event: Event, input: HTMLInputElement): void {
    event.preventDefault();
    this.searchTerm = input.value;
    input.blur();
  }

  openReel(reel: ReelItem, event?: Event): void {
    event?.stopPropagation();
    const playlist = this.filteredSlides;
    const startIndex = playlist.findIndex(item => item.id === reel.id);
    window.dispatchEvent(new CustomEvent('openReelPlayAll', {
      detail: {
        slides: playlist,
        startIndex: Math.max(0, startIndex)
      }
    }));
  }

  toggleSave(reel: ReelItem, event: Event): void {
    event.stopPropagation();
    reel.saved = this.reelBookmarks.toggle(reel.id);
  }

  onCardKeydown(event: KeyboardEvent, reel: ReelItem): void {
    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      this.openReel(reel, event);
    }
  }

  trackCategory(_index: number, category: ReelCategory): string {
    return category.label;
  }

  trackReel(_index: number, reel: ReelItem): number {
    return reel.id;
  }

  private loadReels(): void {
    this.reelService.getReels().subscribe({
      next: reels => {
        this.slides = reels.map(reel => this.toReelItem(reel));
        const requestedReelId = Number(this.route.snapshot.queryParamMap.get('reel'));
        const requestedReel = this.slides.find(reel => reel.id === requestedReelId);
        if (requestedReel) {
          // Wait for the player component to finish registering its open event.
          setTimeout(() => this.openReel(requestedReel), 0);
        }
      },
      error: () => {
        this.slides = [];
      }
    });
  }

  private markReelAsWatched(event: CustomEvent<{ id?: number }>): void {
    const reelId = Number(event.detail?.id);
    if (Number.isFinite(reelId) && this.slides.some(reel => reel.id === reelId)) {
      this.watchedReelIds.add(reelId);
    }
  }

  private toReelItem(reel: YoutubeReel): ReelItem {
    const source = reel as Record<string, unknown>;
    const videoId = String(reel.videoId || '').trim();
    const category = this.firstText(source['categoryName'], this.nestedName(source['category']), source['category']) || '';
    const author = this.firstText(source['author'], source['authorName'], source['creatorName'], this.nestedName(source['author']), this.nestedName(source['creator']), this.nestedName(source['user'])) || 'SuperMe Creator';
    const title = this.firstText(source['title'], source['reelTitle'], source['caption'], source['description']) || 'YouTube Reel';
    const duration = this.firstText(source['duration'], source['timeDuration']) || '';
    const image = this.firstText(source['thumbnailUrl'], source['thumbnail'])
      || (videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg` : 'assets/figma/reels/reel-volcano.webp');
    const avatar = this.firstText(source['authorAvatarUrl'], source['avatarUrl']) || 'assets/figma/reels/avatar.webp';

    return {
      id: reel.id,
      videoId,
      category,
      author,
      title,
      duration,
      likes: this.formatCount(reel.likeCount),
      tags: this.firstText(source['tags'], source['hashtags']) || '',
      image,
      avatar,
      video: '',
      aiGenerated: Boolean(source['aiGenerated']),
      saved: this.reelBookmarks.isSaved(reel.id),
      liked: Boolean(reel.liked),
      likeCount: Number(reel.likeCount) || 0,
      commentCount: Number(reel.commentCount) || 0,
      link: videoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}` : undefined
    };
  }

  private normalizeSearch(value: string): string {
    return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }

  private nestedName(value: unknown): unknown {
    return value && typeof value === 'object' && 'name' in value ? value.name : undefined;
  }

  private firstText(...values: unknown[]): string | undefined {
    const match = values.find(value => typeof value === 'string' && value.trim());
    return typeof match === 'string' ? match.trim() : undefined;
  }

  private formatCount(value: unknown): string {
    const count = Number(value) || 0;
    return count >= 1000
      ? `${Number((count / 1000).toFixed(count >= 10000 ? 0 : 1))}K`
      : String(count);
  }
}
