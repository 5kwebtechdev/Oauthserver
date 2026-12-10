import { Component, Input, ViewChild, ElementRef, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SupermeCardHeaderComponent } from 'src/app/core/components/superme-navigator/superme-card-header/superme-card-header.component';
import { Router } from '@angular/router';
import { banOutline, closeOutline, cloudUploadOutline, documentOutline, flameOutline, lockClosedOutline,
    megaphoneOutline, sendOutline, shieldCheckmarkOutline, starOutline, timeOutline, warningOutline } from 'ionicons/icons';
import { FormsModule } from '@angular/forms';
import { IonContent, IonicModule, ToastController } from '@ionic/angular';
import { Capacitor } from '@capacitor/core';
import { VideoCompressionService, CompressionProgress } from 'src/app/core/services/video/video-compression.service';
import { VideoUploadService, UploadProgress } from 'src/app/core/services/video/video-upload.service';
import { Subscription } from 'rxjs';
import { ActiveConfig } from 'src/app/core/config/video.config';
import { ReelCategory, ReelService } from '../../../services/reel.service';

@Component({
    selector: 'upload-reel',
    templateUrl: './upload-reel.component.html',
    styleUrls: ['./upload-reel.component.scss'],
    standalone: true,
    imports: [CommonModule, IonicModule, FormsModule, SupermeCardHeaderComponent]
})
export class UploadReelComponent implements OnInit, OnDestroy {
    @Input() items: any[] = [];
    @ViewChild('uploadContent') uploadContent?: IonContent;
    @ViewChild('fileInput') fileInput!: ElementRef<HTMLInputElement>;

    // Video upload state
    selectedVideoFile: File | null = null;
    videoPreviewUrl: string | null = null;
    showMetaPage = false;
    showUploadSuccess = false;
    rightsConfirmed = false;
    isValidatingVideo = false;
    private destroyed = false;

    readonly icons = { banOutline, closeOutline, cloudUploadOutline, sendOutline, shieldCheckmarkOutline, starOutline };
    readonly uploadGuidelines = [
        { icon: timeOutline, title: 'Video length', description: 'Your video can be 5 seconds to 3 minutes long.' },
        { icon: documentOutline, title: 'Video format', description: 'Use MP4 or MOV files up to 100 MB, preferably vertical (9:16) for the best viewing experience.' },
        { icon: shieldCheckmarkOutline, title: 'Keep it clear & appropriate', description: 'Share original, positive and engaging content that is suitable for the SuperMeApp community.' },
        { icon: lockClosedOutline, title: 'Respect copyright', description: 'Only upload videos, music and other content that you have permission to use.' }
    ];
    readonly restrictedContent = [
        { icon: banOutline, title: 'Inappropriate or sexual content', description: 'No nudity, sexually explicit content or inappropriate behaviour.' },
        { icon: warningOutline, title: 'Bullying, harassment or hate', description: 'No bullying, threats, hateful content or content targeting others.' },
        { icon: warningOutline, title: 'Dangerous activities or challenges', description: 'No content encouraging dangerous acts, risky challenges or harmful behaviour.' },
        { icon: lockClosedOutline, title: 'Personal information', description: 'Don’t share phone numbers, home addresses, passwords or other private information.' },
        { icon: flameOutline, title: 'Violence or harmful content', description: 'No graphic violence, threats or content that promotes harm.' },
        { icon: megaphoneOutline, title: 'Spam or misleading content', description: 'No scams, misleading content or repetitive promotional videos.' }
    ];

    // Compressed video data
    compressedVideoBlob: Blob | null = null;
    thumbnailBlob: Blob | null = null;

    // Progress tracking
    compressionProgress: CompressionProgress = {
        percentage: 0,
        time: 0,
        speed: 0,
        status: 'Idle'
    };
    uploadProgress: UploadProgress = {
        percentage: 0,
        loaded: 0,
        total: 0,
        speed: 0,
        estimatedTimeRemaining: 0,
        status: 'Idle'
    };
    isCompressing: boolean = false;
    isUploading: boolean = false;

    // Subscriptions
    private compressionSub?: Subscription;
    private uploadSub?: Subscription;
    private thumbnailSub?: Subscription;
    private categoriesSub?: Subscription;
    private compressionProgressSub?: Subscription;
    private uploadProgressSub?: Subscription;

    // Validation constants
    readonly MAX_FILE_SIZE = 100 * 1024 * 1024; // 100 MB in bytes
    readonly MIN_VIDEO_DURATION = 5; // seconds
    readonly MAX_VIDEO_DURATION = 180; // seconds
    readonly MAX_TITLE_LENGTH = 40;
    readonly ALLOWED_FORMATS = ['video/mp4', 'video/quicktime'];
    readonly ALLOWED_EXTENSIONS = ['.mp4', '.mov'];

    // Form fields
    reelTitle: string = '';
    reelHashtags: string = '';
    hashtagCount: number = 0;
    readonly maxHashtags = 4;
    reelCategory: string = '';
    categories: ReelCategory[] = [];
    isLoadingCategories = false;

    constructor(
        private toastController: ToastController,
        private compressionService: VideoCompressionService,
        private uploadService: VideoUploadService,
        private reelService: ReelService,
        private router: Router
    ) {
        // Subscribe to compression progress
        this.compressionProgressSub = this.compressionService.progress$.subscribe(
            progress => this.compressionProgress = progress
        );

        // Subscribe to upload progress
        this.uploadProgressSub = this.uploadService.uploadProgress$.subscribe(
            progress => this.uploadProgress = progress
        );
    }

    ngOnInit(): void {
        this.loadCategories();
    }

    loadCategories(): void {
        if (this.isLoadingCategories) return;
        this.isLoadingCategories = true;
        this.categoriesSub = this.reelService.getCategories().subscribe({
            next: categories => {
                this.categories = categories
                    .filter(category => Boolean(category?.name?.trim()))
                    .sort((first, second) => first.name.localeCompare(second.name));
                this.isLoadingCategories = false;
            },
            error: () => {
                this.categories = [];
                this.isLoadingCategories = false;
            }
        });
    }

    onHashtagsInput(event: Event) {
        const input = event.target as HTMLInputElement;
        if (!input) return;
        let value = input.value || '';

        // Extract hashtags (words starting with #)
        const hashtags = value.match(/#[A-Za-z0-9_-]+/g) || [];

        // Limit to max 4 hashtags
        if (hashtags.length > this.maxHashtags) {
            // Keep only first 4 hashtags
            const limited = hashtags.slice(0, this.maxHashtags).join(' ');
            this.reelHashtags = limited;
            input.value = limited;
            this.hashtagCount = this.maxHashtags;
        } else {
            this.reelHashtags = value;
            this.hashtagCount = hashtags.length;
        }
    }

    goBack(): void {
        if (this.isUploading) return;
        if (this.showMetaPage) {
            this.resetUpload();
            this.scrollToTop();
            return;
        }
        void this.router.navigate(['/authed/reel-section'], { replaceUrl: true });
    }

    uploadAnotherReel(): void {
        this.showUploadSuccess = false;
        this.scrollToTop();
    }

    goToMyReels(): void {
        void this.router.navigate(['/authed/bookmark-reels'], {
            queryParams: { source: 'my-reels' }, replaceUrl: true
        });
    }

    /**
     * Trigger the hidden file input when Upload Reel button is clicked
     */
    onUploadClick(): void {
        if (!this.isValidatingVideo) this.fileInput.nativeElement.click();
    }

    /**
     * Handle file selection with comprehensive validation
     */
    async onFileSelected(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];

        if (!file || this.isValidatingVideo) return;

        // Reset file input to allow re-selecting same file
        input.value = '';

        // Validate file type
        if (!this.isValidFileType(file)) {
            await this.showToast('Please select only MP4 or MOV video files', 'danger');
            return;
        }

        // Validate file size (100 MB max)
        if (file.size > this.MAX_FILE_SIZE) {
            const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
            await this.showToast(`File size (${sizeMB} MB) exceeds the 100 MB limit`, 'danger');
            return;
        }

        // Validate video duration
        this.isValidatingVideo = true;
        const isValidDuration = await this.validateVideoDuration(file);
        this.isValidatingVideo = false;
        if (this.destroyed) return;
        if (!isValidDuration) {
            await this.showToast('Choose a playable video between 5 seconds and 3 minutes long', 'danger');
            return;
        }

        // All validations passed - process the video
        this.processVideo(file);
    }

    /**
     * Validate file type against allowed formats and extensions
     */
    private isValidFileType(file: File): boolean {
        const hasValidMimeType = this.ALLOWED_FORMATS.includes(file.type);
        const hasValidExtension = this.ALLOWED_EXTENSIONS.some(ext =>
            file.name.toLowerCase().endsWith(ext)
        );
        return hasValidMimeType || hasValidExtension;
    }

    /**
     * Validate video duration using HTML5 video element
     */
    private validateVideoDuration(file: File): Promise<boolean> {
        return new Promise((resolve) => {
            const video = document.createElement('video');
            video.preload = 'metadata';

            const url = URL.createObjectURL(file);
            const finish = (valid: boolean) => {
                clearTimeout(timeout);
                video.onloadedmetadata = null;
                video.onerror = null;
                video.removeAttribute('src');
                video.load();
                URL.revokeObjectURL(url);
                resolve(valid);
            };
            const timeout = setTimeout(() => finish(false), 10_000);
            video.onloadedmetadata = () => finish(
                video.duration >= this.MIN_VIDEO_DURATION && video.duration <= this.MAX_VIDEO_DURATION
            );
            video.onerror = () => finish(false);
            video.src = url;
        });
    }

    /**
     * Process valid video file and navigate to metadata page
     */
    private async processVideo(file: File): Promise<void> {
        // Clean up previous video preview URL if exists
        if (this.videoPreviewUrl) {
            URL.revokeObjectURL(this.videoPreviewUrl);
        }

        // Store the file and create preview URL
        this.selectedVideoFile = file;
        this.videoPreviewUrl = URL.createObjectURL(file);

        // Show metadata page
        this.showMetaPage = true;

        // Scroll to top for better UX
        this.scrollToTop();

        // Start video compression in background
        this.startVideoCompression(file);
    }

    /**
     * Start video compression
     */
    private startVideoCompression(file: File): void {
        this.isCompressing = true;

        // Check if we're on web platform
        const isWeb = Capacitor.getPlatform() === 'web';

        if (isWeb) {
            console.log('Running on web platform - compression will be skipped');
        }

        this.compressionSub = this.compressionService.compressVideo(file, {
            quality: ActiveConfig.compression.quality,
            preset: ActiveConfig.compression.preset,
            maxWidth: ActiveConfig.compression.maxResolution.width,
            maxHeight: ActiveConfig.compression.maxResolution.height
        }).subscribe({
            next: (result) => {
                // Enhanced logging with platform info
                if (isWeb) {
                    console.log('📱 WEB PLATFORM - Original file used (no compression):', {
                        platform: 'Web Browser',
                        fileSize: this.formatBytes(result.originalSize),
                        compressionStatus: 'Skipped (FFmpeg not available on web)',
                        note: 'Compression will work on Android/iOS device'
                    });
                } else {
                    console.log('📱 NATIVE PLATFORM - Compression complete:', {
                        platform: Capacitor.getPlatform(),
                        originalSize: this.formatBytes(result.originalSize),
                        compressedSize: this.formatBytes(result.compressedSize),
                        reduction: ((1 - result.compressionRatio) * 100).toFixed(0) + '%',
                        time: (result.processingTime / 1000).toFixed(1) + 's'
                    });
                }

                this.compressedVideoBlob = result.outputBlob;
                this.isCompressing = false;

                // Extract thumbnail if enabled
                if (ActiveConfig.features.enableThumbnails) {
                    this.extractThumbnail(file);
                }

                // Show appropriate message based on platform
                if (isWeb) {
                    this.showToast(
                        '✅ Video ready! (Compression works on mobile app)',
                        'success'
                    );
                } else if (result.compressionRatio < 1.0) {
                    this.showToast(
                        `✅ Video compressed! Size reduced by ${((1 - result.compressionRatio) * 100).toFixed(0)}%`,
                        'success'
                    );
                } else {
                    this.showToast('✅ Video ready for upload!', 'success');
                }
            },
            error: (error) => {
                console.error('❌ Compression error:', error);
                console.log('Platform:', Capacitor.getPlatform());
                this.isCompressing = false;

                if (isWeb) {
                    console.log('ℹ️ Using original video (expected on web platform)');
                    this.showToast('✅ Using original video (compression works on mobile)', 'success');
                } else {
                    console.error('⚠️ Native compression failed - using original file as fallback');
                    this.showToast('⚠️ Compression failed. Using original file.', 'warning');
                }

                // Fallback: use original file as blob
                this.compressedVideoBlob = file;
            }
        });
    }

    /**
     * Extract thumbnail from video
     */
    private extractThumbnail(file: File): void {
        this.thumbnailSub = this.compressionService.extractThumbnail(file, {
            timeInSeconds: ActiveConfig.thumbnail.extractionTime,
            width: ActiveConfig.thumbnail.width,
            height: ActiveConfig.thumbnail.height,
            quality: ActiveConfig.thumbnail.quality
        }).subscribe({
            next: (blob) => {
                this.thumbnailBlob = blob;
                console.log('Thumbnail extracted successfully');
            },
            error: (error) => {
                console.error('Thumbnail extraction error:', error);
                // Non-critical - continue without thumbnail
            }
        });
    }

    /**
     * Reset upload state and return to guidelines
     */
    private resetUpload(): void {
        // Clean up blob URL
        if (this.videoPreviewUrl) {
            URL.revokeObjectURL(this.videoPreviewUrl);
        }

        // Cancel any ongoing operations
        if (this.isCompressing) {
            this.compressionService.cancelCompression();
        }

        // Unsubscribe from active subscriptions
        this.compressionSub?.unsubscribe();
        this.uploadSub?.unsubscribe();
        this.thumbnailSub?.unsubscribe();

        this.selectedVideoFile = null;
        this.videoPreviewUrl = null;
        this.compressedVideoBlob = null;
        this.thumbnailBlob = null;
        this.showMetaPage = false;
        this.reelTitle = '';
        this.reelHashtags = '';
        this.hashtagCount = 0;
        this.reelCategory = '';
        this.aiLabel = false;
        this.rightsConfirmed = false;
        this.isCompressing = false;
        this.isUploading = false;
    }

    /**
     * Scroll to top of the page
     */
    private scrollToTop(): void {
        void this.uploadContent?.scrollToTop(0);
    }

    /**
     * Show toast notification
     */
    private async showToast(message: string, color: 'success' | 'danger' | 'warning' = 'danger'): Promise<void> {
        const toast = await this.toastController.create({
            message,
            duration: 3000,
            color,
            position: 'top',
            cssClass: 'custom-toast'
        });
        await toast.present();
    }

    // Whether to include an AI label for the reel
    aiLabel: boolean = false;

    get canSubmit(): boolean {
        return !!this.selectedVideoFile && !!this.reelTitle.trim()
            && this.reelTitle.length <= this.MAX_TITLE_LENGTH
            && this.categories.some(category => category.name === this.reelCategory)
            && this.rightsConfirmed && !this.isCompressing && !this.isUploading;
    }

    onRequestPublish(): void {
        const file = this.selectedVideoFile;
        if (!file || !this.canSubmit) return;

        // Use compressed video if available, otherwise use original
        const videoToUpload = this.compressedVideoBlob || file;

        // Start upload
        this.isUploading = true;

        // Get API endpoint from config
        const API_ENDPOINT = ActiveConfig.upload.apiEndpoint;

        this.uploadSub = this.uploadService.uploadVideo(API_ENDPOINT, {
            videoBlob: videoToUpload,
            thumbnailBlob: this.thumbnailBlob || undefined,
            title: this.reelTitle.trim(),
            hashtags: this.reelHashtags,
            category: this.reelCategory,
            aiLabel: this.aiLabel
        }).subscribe({
            next: response => {
                if (response?.success === false) {
                    this.isUploading = false;
                    void this.showToast('Upload failed. Please try again.', 'danger');
                    return;
                }
                this.resetUpload();
                this.showUploadSuccess = true;
                this.scrollToTop();
            },
            error: error => {
                console.error('Upload error:', error);
                this.isUploading = false;
                void this.showToast('Upload failed. Please try again.', 'danger');
            }
        });
    }

    /**
     * Format bytes to human-readable string
     */
    formatBytes(bytes: number, decimals: number = 2): string {
        if (bytes === 0) return '0 Bytes';

        const k = 1024;
        const dm = decimals < 0 ? 0 : decimals;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];

        const i = Math.floor(Math.log(bytes) / Math.log(k));

        return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
    }

    /**
     * Clean up on component destroy
     */
    ngOnDestroy(): void {
        this.destroyed = true;
        this.categoriesSub?.unsubscribe();
        this.thumbnailSub?.unsubscribe();
        // Clean up blob URLs to prevent memory leaks
        if (this.videoPreviewUrl) {
            URL.revokeObjectURL(this.videoPreviewUrl);
        }

        // Unsubscribe from all subscriptions
        this.compressionSub?.unsubscribe();
        this.uploadSub?.unsubscribe();
        this.compressionProgressSub?.unsubscribe();
        this.uploadProgressSub?.unsubscribe();

        // Cancel any ongoing operations
        if (this.isCompressing) {
            this.compressionService.cancelCompression();
        }
    }
}
