import { environment } from '../../../../environments/environment';
import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { ApiError } from '../../../core/models/api-response.model';
import { newKey } from '../../../shared/utils/new-key';
import { Product } from '../product.model';
import { StockAdjustment, StockDetail, StockService } from './stock.service';

const LABELS: Record<string, string> = {
  RECEIPT: 'Received',
  RECEIPT_VOID: 'Receipt cancelled',
  SALE: 'Sold',
  SALE_REVERSAL: 'Bill voided',
  RETURN: 'Customer return',
  DAMAGE: 'Damaged',
  LOSS: 'Lost',
  ADJUSTMENT: 'Correction',
};

/** Stock history for one product, with damage, loss and count corrections. */
@Component({
  selector: 'app-stock-dialog',
  imports: [
    DatePipe,
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
  ],
  templateUrl: './stock-dialog.html',
})
export class StockDialog {
  protected readonly data = inject<{ product: Product }>(MAT_DIALOG_DATA);
  private readonly service = inject(StockService);
  /** Alert level and corrections are not in the Java API yet. */
  protected readonly corrections = environment.aiStockEntry;
  private readonly ref = inject(MatDialogRef<StockDialog>);

  protected readonly stock = signal<StockDetail | null>(null);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  private changed = false;
  private lastSent: { body: string; key: string } | null = null;

  protected readonly form = inject(FormBuilder).nonNullable.group({
    type: 'DAMAGE' as StockAdjustment['type'],
    quantity: null as number | null,
    unitId: null as number | null,
    reason: '',
  });

  constructor() {
    this.service.get(this.data.product.id).subscribe({
      next: (stock) => this.stock.set(stock),
      error: (err: ApiError) => this.error.set(err.message),
    });
    this.form.controls.type.valueChanges.subscribe(() => this.form.controls.unitId.setValue(null));
  }

  protected unitName(unit: StockDetail['units'][number]): string {
    return unit.imei1 ? `IMEI ${unit.imei1}` : `S/N ${unit.serialNumber}`;
  }

  protected label(type: string): string {
    return LABELS[type] ?? type;
  }

  /** Removing needs a unit in stock; a correction brings a damaged or lost one back. */
  protected choosableUnits() {
    const back = this.form.controls.type.value === 'ADJUSTMENT';
    return this.stock()?.units.filter((u) => (u.status === 'IN_STOCK') !== back) ?? [];
  }

  saveLevel(input: string): void {
    const level = input.trim() === '' ? null : Number(input);
    if (level !== null && !(level >= 0)) {
      this.error.set('The alert level cannot be negative.');
      return;
    }
    this.error.set(null);
    this.service.setReorderLevel(this.data.product.id, level).subscribe({
      next: (stock) => {
        this.changed = true;
        this.stock.set(stock);
      },
      error: (err: ApiError) => this.error.set(err.message),
    });
  }

  save(): void {
    const value = this.form.getRawValue();
    const serialized = this.stock()?.trackingMode === 'SERIALIZED';
    const problem =
      serialized && !value.unitId
        ? 'Select the unit.'
        : !serialized && !value.quantity
          ? 'Enter the quantity.'
          : !value.reason.trim()
            ? 'Enter a reason.'
            : null;
    this.error.set(problem);
    if (problem || this.saving()) return;

    const body = JSON.stringify(value);
    if (this.lastSent?.body !== body) this.lastSent = { body, key: newKey() };
    this.saving.set(true);
    this.service.adjust(this.data.product.id, { idempotencyKey: this.lastSent.key, ...value }).subscribe({
      next: (stock) => {
        this.saving.set(false);
        this.changed = true;
        this.lastSent = null;
        this.stock.set(stock);
        this.form.reset({ type: value.type });
      },
      error: (err: ApiError) => {
        this.saving.set(false);
        this.error.set(err.message);
      },
    });
  }

  close(): void {
    this.ref.close(this.changed);
  }
}
