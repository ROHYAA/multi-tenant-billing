import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { Product } from '../../products/product.model';
import { StockReceiptsService } from '../stock-receipts.service';

const SHOWN = 8;

/** Dashboard warning. Renders nothing when no tracked product is running out. */
@Component({
  selector: 'app-low-stock',
  imports: [RouterLink, MatIconModule],
  template: `
    @if (items().length) {
      <section
        class="mb-4 rounded-lg border border-[var(--mat-sys-error)] p-3"
        aria-label="Low stock"
      >
        <h2 class="mb-1 flex items-center gap-2 font-medium">
          <mat-icon class="text-[var(--mat-sys-error)]">warning</mat-icon>
          Low stock ({{ items().length }})
        </h2>
        <ul class="text-sm">
          @for (p of items().slice(0, shown); track p.id) {
            <li class="flex justify-between gap-3">
              <span>{{ p.name }}</span>
              <span>{{ p.inventory!.onHand ? p.inventory!.onHand + ' left' : 'Out of stock' }}</span>
            </li>
          }
        </ul>
        <a class="text-sm underline" routerLink="/products">
          {{ items().length > shown ? 'And ' + (items().length - shown) + ' more · ' : '' }}Open products
        </a>
      </section>
    }
  `,
})
export class LowStock {
  protected readonly shown = SHOWN;
  protected readonly items = signal<Product[]>([]);

  constructor() {
    // A failure here must not disturb the dashboard.
    inject(StockReceiptsService)
      .lowStock()
      .subscribe({ next: (items) => this.items.set(items), error: () => this.items.set([]) });
  }
}
