import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ApiError, PageResponse } from '../../../core/models/api-response.model';
import { ConfirmDialogService } from '../../../shared/components/confirm-dialog/confirm-dialog.service';
import { PageHeader } from '../../../shared/components/page-header/page-header';
import { ReceiptSummary, StockReceiptsService } from '../stock-receipts.service';

@Component({
  selector: 'app-receipts-page',
  imports: [CurrencyPipe, DatePipe, MatButtonModule, MatIconModule, PageHeader],
  templateUrl: './receipts-page.html',
})
export class ReceiptsPage {
  private readonly service = inject(StockReceiptsService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly page = signal<PageResponse<ReceiptSummary> | null>(null);
  protected readonly error = signal<string | null>(null);
  protected pageIndex = 0;

  constructor() {
    this.load();
  }

  load(pageIndex = this.pageIndex): void {
    this.pageIndex = pageIndex;
    this.error.set(null);
    this.service.list(pageIndex).subscribe({
      next: (page) => this.page.set(page),
      error: (err: ApiError) => this.error.set(err.message || 'Could not load receipts.'),
    });
  }

  protected total(receipt: ReceiptSummary): number {
    return receipt.lines.reduce((sum, line) => sum + line.quantity * line.purchaseUnitCost, 0);
  }

  cancel(receipt: ReceiptSummary): void {
    this.confirm
      .confirm({
        title: `Cancel ${receipt.receiptNumber}?`,
        message: 'Its quantities will be removed from stock. This cannot be undone.',
        confirmLabel: 'Cancel receipt',
        danger: true,
      })
      .subscribe((yes) => {
        if (!yes) return;
        this.service.void(receipt.id).subscribe({
          next: () => {
            this.snackBar.open('Receipt cancelled', 'Dismiss', { duration: 4000 });
            this.load();
          },
          error: (err: ApiError) => this.snackBar.open(err.message, 'Dismiss', { duration: 7000 }),
        });
      });
  }
}
