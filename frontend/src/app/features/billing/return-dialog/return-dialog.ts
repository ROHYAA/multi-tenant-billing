import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { ApiError } from '../../../core/models/api-response.model';
import { newKey } from '../../../shared/utils/new-key';
import { Bill, BillLine } from '../bill.model';
import { BillService } from '../bill.service';

/** Lines of a finalized bill that still have stock with the customer. */
export function returnableLines(bill: Bill): BillLine[] {
  if (bill.status !== 'OPEN' && bill.status !== 'PAID') return [];
  return bill.items?.filter((i) => i.stockTracked && i.quantity > (i.returnedQuantity ?? 0)) ?? [];
}

@Component({
  selector: 'app-return-dialog',
  imports: [ReactiveFormsModule, MatButtonModule, MatDialogModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  templateUrl: './return-dialog.html',
})
export class ReturnDialog {
  protected readonly data = inject<{ bill: Bill }>(MAT_DIALOG_DATA);
  private readonly billService = inject(BillService);
  private readonly ref = inject(MatDialogRef<ReturnDialog>);

  protected readonly lines = returnableLines(this.data.bill);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  private lastSent: { body: string; key: string } | null = null;

  protected readonly form = inject(FormBuilder).nonNullable.group({
    itemId: this.lines.length === 1 ? this.lines[0].id : (null as number | null),
    quantity: 1,
    condition: 'RESELLABLE' as 'RESELLABLE' | 'DAMAGED',
    reason: '',
  });

  protected left(line: BillLine): number {
    return line.quantity - (line.returnedQuantity ?? 0);
  }

  save(): void {
    const { itemId, ...value } = this.form.getRawValue();
    const problem = !itemId
      ? 'Select the item.'
      : !(value.quantity > 0)
        ? 'Enter the quantity.'
        : !value.reason.trim()
          ? 'Enter a reason.'
          : null;
    this.error.set(problem);
    if (!itemId || problem || this.saving()) return;

    const body = JSON.stringify([itemId, value]);
    if (this.lastSent?.body !== body) this.lastSent = { body, key: newKey() };
    this.saving.set(true);
    this.billService.returnItem(this.data.bill.id, { idempotencyKey: this.lastSent.key, itemId, ...value }).subscribe({
      next: () => {
        this.saving.set(false);
        this.ref.close(true);
      },
      error: (err: ApiError) => {
        this.saving.set(false);
        this.error.set(err.message);
      },
    });
  }
}
