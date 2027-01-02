import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ApiError } from '../../../core/models/api-response.model';
import { PageHeader } from '../../../shared/components/page-header/page-header';
import { AuthService } from '../../../core/auth/auth';
import { newKey } from '../../../shared/utils/new-key';
import { Product } from '../../products/product.model';
import { StockReceiptsService } from '../stock-receipts.service';

/** Server limit on lines in one receipt. */
const MAX_LINES = 50;

interface Entry {
  quantity: string;
  cost: string;
}

/** Enter the shelf count for many products at once. Only products not yet tracked are listed. */
@Component({
  selector: 'app-opening-stock',
  imports: [MatButtonModule, PageHeader],
  templateUrl: './opening-stock.html',
})
export class OpeningStock {
  private readonly service = inject(StockReceiptsService);
  private readonly router = inject(Router);
  protected readonly phoneFeatures = inject(AuthService).phoneFeatures;
  private readonly snackBar = inject(MatSnackBar);

  protected readonly products = signal<Product[] | null>(null);
  protected readonly search = signal('');
  protected readonly entries = signal<Record<number, Entry>>({});
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  private lastSent: { body: string; key: string } | null = null;

  protected readonly visible = computed(() => {
    const term = this.search().trim().toLowerCase();
    return (this.products() ?? []).filter((p) => p.name.toLowerCase().includes(term));
  });
  protected readonly filled = computed(() => Object.values(this.entries()).filter((e) => e.quantity.trim()).length);

  constructor() {
    this.service.activeProducts().subscribe({
      // Single phones carry their own IMEI and already count as one.
      next: (all) => this.products.set(all.filter((p) => !p.inventory && !p.imei && !p.usedPhonePurchaseId)),
      error: (err: ApiError) => this.error.set(err.message || 'Could not load products.'),
    });
  }

  set(productId: number, field: keyof Entry, value: string): void {
    this.entries.update((all) => ({
      ...all,
      [productId]: { ...(all[productId] ?? { quantity: '', cost: '' }), [field]: value },
    }));
  }

  save(): void {
    const rows = Object.entries(this.entries()).filter(([, e]) => e.quantity.trim());
    const items = rows.map(([id, e]) => ({
      existingProductId: Number(id),
      variant: { trackingMode: 'QUANTITY' as const },
      quantity: Number(e.quantity),
      purchaseUnitCost: Number(e.cost || 0),
    }));
    const problem = !items.length
      ? 'Enter a quantity for at least one product.'
      : items.length > MAX_LINES
        ? `Save up to ${MAX_LINES} products at a time.`
        : items.some((i) => !(i.quantity > 0) || !(i.purchaseUnitCost >= 0))
          ? 'Quantities must be above 0 and costs cannot be negative.'
          : null;
    this.error.set(problem);
    if (problem || this.saving()) return;

    const payload = { supplierName: 'Opening stock', purchaseDate: new Date().toLocaleDateString('en-CA'), items };
    const body = JSON.stringify(payload);
    if (this.lastSent?.body !== body) this.lastSent = { body, key: newKey() };
    this.saving.set(true);
    this.service.receive({ idempotencyKey: this.lastSent.key, ...payload }).subscribe({
      next: (receipt) => {
        this.saving.set(false);
        this.snackBar.open(`Opening stock saved: ${receipt.receiptNumber}`, 'Dismiss', { duration: 5000 });
        this.router.navigate(['/products']);
      },
      error: (err: ApiError) => {
        this.saving.set(false);
        this.error.set(err.message || 'Could not save.');
      },
    });
  }
}
