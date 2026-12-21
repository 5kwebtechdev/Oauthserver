import { Component, Input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ListingKind } from './listing-payment.service';

@Component({
  selector: 'app-claim-action',
  standalone: true,
  imports: [RouterLink],
  template: `
    @if (id) {
      <a [routerLink]="['/claim-listing', kind, id]" [queryParams]="{ category }">Claim this listing</a>
    }
  `,
  styles: [`
    :host { display: block; grid-column: 2; min-width: 0; }
    a {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 40px;
      margin-top: var(--claim-margin-top, 6px);
      padding: 7px var(--claim-padding-inline, 12px);
      background: white;
      border: 1px solid #3158a8;
      color: #1432a8;
      border-radius: 24px;
      font: 700 var(--claim-font-size, 13px)/1.4 var(--font-sans, Nunito, sans-serif);
      text-decoration: none;
    }
    a:focus-visible { outline: 2px solid #1432a8; outline-offset: 2px; }
  `]
})
export class ClaimActionComponent {
  @Input({ required: true }) id!: number | string;
  @Input({ required: true }) kind!: ListingKind;
  @Input({ required: true }) category!: string;
}
