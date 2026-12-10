import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../../environments/environment';

export type ListingKind = 'EDUHUB' | 'PG_HOSTEL' | 'TUTOR';

export interface ListingCheckout {
  subscriptionId: string;
  keyId: string;
  amount: number; // paise charged today
  currency: string;
  nextChargeAmount: number; // paise charged monthly afterwards
  nextChargeAt: number; // epoch seconds of the first recurring charge
  alreadyPaid: boolean;
}

export interface RazorpaySuccess {
  razorpay_payment_id: string;
  razorpay_subscription_id: string;
  razorpay_signature: string;
}

const RAZORPAY_SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';

@Injectable({ providedIn: 'root' })
export class ListingPaymentService {
  private scriptPromise?: Promise<void>;

  constructor(private http: HttpClient) {}

  private get base(): string {
    return `${environment.apiUrl.replace(/\/$/, '')}/public/listing-payments`;
  }

  checkout(kind: ListingKind, listingId: number, email: string): Observable<ListingCheckout> {
    return this.http.post<ListingCheckout>(`${this.base}/checkout`, { kind, listingId, email });
  }

  verify(kind: ListingKind, listingId: number, r: RazorpaySuccess): Observable<{ paid: boolean }> {
    return this.http.post<{ paid: boolean }>(`${this.base}/verify`, {
      kind,
      listingId,
      paymentId: r.razorpay_payment_id,
      subscriptionId: r.razorpay_subscription_id,
      signature: r.razorpay_signature,
    });
  }

  loadRazorpay(): Promise<void> {
    if ((window as any).Razorpay) return Promise.resolve();
    if (!this.scriptPromise) {
      this.scriptPromise = new Promise<void>((resolve, reject) => {
        const script = document.createElement('script');
        script.src = RAZORPAY_SCRIPT;
        script.onload = () => resolve();
        script.onerror = () => {
          this.scriptPromise = undefined;
          reject(new Error('Could not load the payment window. Check your connection and try again.'));
        };
        document.body.appendChild(script);
      });
    }
    return this.scriptPromise;
  }

  /** Opens Razorpay Checkout for the subscription. Resolves with the success payload, rejects if dismissed/failed. */
  open(
    checkout: ListingCheckout,
    prefill: { name: string; email: string },
    description: string,
  ): Promise<RazorpaySuccess> {
    return new Promise((resolve, reject) => {
      const rzp = new (window as any).Razorpay({
        key: checkout.keyId,
        subscription_id: checkout.subscriptionId,
        name: 'SuperMeApp',
        description,
        prefill,
        theme: { color: '#90214d' },
        handler: (response: RazorpaySuccess) => resolve(response),
        modal: { ondismiss: () => reject(new Error('dismissed')) },
      });
      rzp.on('payment.failed', (e: any) =>
        reject(new Error(e?.error?.description || 'Payment failed. Please try again.')),
      );
      rzp.open();
    });
  }
}
