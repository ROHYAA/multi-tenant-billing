import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { ApiError } from '../../../core/models/api-response.model';
import { PageHeader } from '../../../shared/components/page-header/page-header';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../core/auth/auth';
import { newKey } from '../../../shared/utils/new-key';
import { Product } from '../product.model';
import { AI_TEXT_FIELDS, AiStockDraft, StockReceiptRequest } from './ai-stock.model';
import { AiStockService } from './ai-stock.service';
import { shrinkImage } from './shrink-image';

export const MAX_PHOTOS = 4;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

interface Photo {
  file: File;
  url: string;
}

@Component({
  selector: 'app-ai-stock-entry',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    PageHeader,
  ],
  templateUrl: './ai-stock-entry.html',
})
export class AiStockEntry {
  private readonly service = inject(AiStockService);
  protected readonly phoneFeatures = inject(AuthService).phoneFeatures;
  /** Without the AI service this is a plain "receive stock" form. */
  protected readonly ai = environment.aiStockEntry;
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly products = signal<Product[]>([]);
  protected readonly existing = signal<Product | null>(null);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<string | null>(null);
  private analysisId: string | null = null;
  /** Reused when the same data is sent again, so a retry cannot receive the stock twice. */
  private lastSent: { body: string; key: string } | null = null;

  protected readonly maxPhotos = MAX_PHOTOS;
  protected readonly photos = signal<Photo[]>([]);
  protected readonly photoError = signal<string | null>(null);
  protected readonly analyzing = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly showForm = signal(!environment.aiStockEntry);
  protected readonly warnings = signal<string[]>([]);
  private readonly verify = signal<ReadonlySet<string>>(new Set());

  protected readonly detailFields = [
    { key: 'brand', label: 'Brand' },
    { key: 'model', label: 'Model' },
    { key: 'modelNumber', label: 'Model number' },
    { key: 'category', label: 'Category' },
    { key: 'manufacturer', label: 'Manufacturer' },
    { key: 'ram', label: 'RAM', phoneOnly: true },
    { key: 'storage', label: 'Storage', phoneOnly: true },
    { key: 'colour', label: 'Colour' },
    { key: 'variantLabel', label: 'Variant' },
    { key: 'barcode', label: 'Barcode' },
  ] as const;

  protected readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(255)]],
    brand: '',
    model: '',
    modelNumber: '',
    category: '',
    manufacturer: '',
    ram: '',
    storage: '',
    colour: '',
    variantLabel: '',
    barcode: '',
    description: '',
    sellingPrice: [null as number | null, [Validators.required, Validators.min(0)]],
    taxPercentage: [0, Validators.min(0)],
    hsnSacCode: ['', Validators.maxLength(20)],
    unitOfMeasure: 'pcs',
    trackingMode: 'QUANTITY' as 'QUANTITY' | 'SERIALIZED',
    quantity: [1, [Validators.required, Validators.min(0.01)]],
    purchaseUnitCost: [null as number | null, [Validators.required, Validators.min(0)]],
    supplierName: '',
    supplierInvoiceNumber: '',
    purchaseDate: new Date().toLocaleDateString('en-CA'),
    units: this.fb.array([this.newUnit()]),
  });

  constructor() {
    this.destroyRef.onDestroy(() => this.photos().forEach((p) => URL.revokeObjectURL(p.url)));
    this.service
      .stockableProducts()
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (products) => this.products.set(products), error: () => this.products.set([]) });
  }

  private newUnit() {
    return this.fb.nonNullable.group({ imei1: '', imei2: '', serialNumber: '' });
  }

  async addPhotos(input: HTMLInputElement): Promise<void> {
    const files = Array.from(input.files ?? []);
    input.value = ''; // lets the same file be picked again after removal
    this.photoError.set(null);

    for (const file of files) {
      if (!PHOTO_TYPES.includes(file.type)) {
        this.photoError.set('Use JPG, PNG or WEBP photos.');
        continue;
      }
      try {
        const ready = await shrinkImage(file);
        if (this.photos().length >= MAX_PHOTOS) {
          this.photoError.set(`You can add up to ${MAX_PHOTOS} photos.`);
          return;
        }
        this.photos.update((list) => [...list, { file: ready, url: URL.createObjectURL(ready) }]);
      } catch {
        this.photoError.set(`Could not use "${file.name}". Try a smaller photo.`);
      }
    }
  }

  removePhoto(photo: Photo): void {
    URL.revokeObjectURL(photo.url);
    this.photos.update((list) => list.filter((p) => p !== photo));
  }

  analyze(): void {
    if (!this.photos().length || this.analyzing()) return;
    this.analyzing.set(true);
    this.error.set(null);

    this.service
      .analyze(this.photos().map((p) => p.file))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (draft) => {
          this.analyzing.set(false);
          this.apply(draft);
        },
        error: (err: ApiError) => {
          this.analyzing.set(false);
          this.error.set(err.message || 'Analysis failed.');
        },
      });
  }

  enterManually(): void {
    this.showForm.set(true);
  }

  /** Fills only fields the user has not edited, so a second analysis never overwrites typed values. */
  private apply(draft: AiStockDraft): void {
    const { product } = draft;
    this.analysisId = draft.analysisId;
    const controls = this.form.controls;
    for (const key of AI_TEXT_FIELDS) {
      if (controls[key].pristine) controls[key].setValue(product[key] ?? '');
    }
    if (controls.name.pristine) {
      const memory = [product.ram, product.storage].filter(Boolean).join('/');
      controls.name.setValue([product.brand, product.model, memory, product.colour].filter(Boolean).join(' ').slice(0, 255));
    }

    const serialised = !!(product.imei1 || product.imei2 || product.serialNumbers.length);
    if (controls.trackingMode.pristine) controls.trackingMode.setValue(serialised && this.phoneFeatures() ? 'SERIALIZED' : 'QUANTITY');
    if (controls.units.pristine) {
      controls.units.at(0).setValue({
        imei1: product.imei1 ?? '',
        imei2: product.imei2 ?? '',
        serialNumber: product.serialNumbers[0] ?? '',
      });
    }

    const warnings = [...draft.warnings];
    if (product.serialNumbers.length > 1) warnings.push(`Other serial numbers read: ${product.serialNumbers.slice(1).join(', ')}`);
    this.warnings.set(warnings);
    this.verify.set(new Set(draft.fieldsRequiringVerification));
    this.showForm.set(true);
  }

  /** True while an AI-filled value is unsure and the user has not edited it. */
  protected needsCheck(key: string): boolean {
    const control = this.form.get(key);
    return this.verify().has(key) && !!control?.value && control.pristine;
  }

  protected unitNeedsCheck(): boolean {
    const units = this.form.controls.units;
    const { imei1, imei2, serialNumber } = units.at(0).getRawValue();
    return this.verify().size > 0 && units.pristine && !!(imei1 || imei2 || serialNumber);
  }

  addUnit(): void {
    this.form.controls.units.push(this.newUnit());
    this.form.controls.units.markAsDirty();
  }

  removeUnit(index: number): void {
    this.form.controls.units.removeAt(index);
    this.form.controls.units.markAsDirty();
  }

  selectExisting(id: number | null): void {
    const product = this.products().find((p) => p.id === id) ?? null;
    this.existing.set(product);
    const mode = this.form.controls.trackingMode;
    if (product?.inventory) {
      mode.setValue(product.inventory.trackingMode);
      mode.disable();
    } else {
      mode.enable();
    }
  }

  /** A product with the same name. Shown as a suggestion only: nothing is merged without a click. */
  protected sameName(): Product | null {
    const name = this.form.controls.name.value.trim().toLowerCase();
    return this.existing() || !name ? null : (this.products().find((p) => p.name.toLowerCase() === name) ?? null);
  }

  private missing(): string | null {
    const v = this.form.getRawValue();
    if (!this.existing() && !v.name.trim()) return 'Enter the product name.';
    if (!this.existing() && !(v.sellingPrice !== null && v.sellingPrice >= 0)) return 'Enter the selling price.';
    if (!(v.purchaseUnitCost !== null && v.purchaseUnitCost >= 0)) return 'Enter the purchase cost.';
    if (!v.purchaseDate) return 'Enter the purchase date.';
    if (v.trackingMode === 'QUANTITY') return v.quantity > 0 ? null : 'Enter the quantity.';
    return v.units.every((u) => u.imei1.trim() || u.imei2.trim() || u.serialNumber.trim())
      ? null
      : 'Every unit needs an IMEI or a serial number.';
  }

  private request(): Omit<StockReceiptRequest, 'idempotencyKey'> {
    const v = this.form.getRawValue();
    const text = (value: string | null | undefined) => value?.trim() || null;
    const existing = this.existing();
    const serialized = v.trackingMode === 'SERIALIZED';

    return {
      analysisIds: this.analysisId ? [this.analysisId] : [],
      supplierName: text(v.supplierName),
      supplierInvoiceNumber: text(v.supplierInvoiceNumber),
      purchaseDate: v.purchaseDate,
      items: [
        {
          existingProductId: existing?.id ?? null,
          product: existing
            ? null
            : {
                name: v.name.trim(),
                description: text(v.description),
                sellingPrice: v.sellingPrice!,
                taxPercentage: v.taxPercentage || 0,
                hsnSacCode: text(v.hsnSacCode),
                unitOfMeasure: text(v.unitOfMeasure),
              },
          family: {
            brand: text(v.brand),
            model: text(v.model),
            modelNumber: text(v.modelNumber),
            category: text(v.category),
            manufacturer: text(v.manufacturer),
          },
          variant: {
            trackingMode: v.trackingMode,
            ram: text(v.ram),
            storage: text(v.storage),
            colour: text(v.colour),
            variantLabel: text(v.variantLabel),
            barcode: text(v.barcode),
          },
          quantity: serialized ? v.units.length : v.quantity,
          purchaseUnitCost: v.purchaseUnitCost!,
          units: serialized
            ? v.units.map((u) => ({ imei1: text(u.imei1), imei2: text(u.imei2), serialNumber: text(u.serialNumber) }))
            : [],
        },
      ],
    };
  }

  save(): void {
    if (this.saving()) return;
    const problem = this.missing();
    this.saveError.set(problem);
    if (problem) return;

    const payload = this.request();
    const body = JSON.stringify(payload);
    if (this.lastSent?.body !== body) this.lastSent = { body, key: newKey() };
    this.saving.set(true);

    this.service.receive({ idempotencyKey: this.lastSent.key, ...payload }).subscribe({
      next: (receipt) => {
        this.saving.set(false);
        this.snackBar.open(`Stock received: ${receipt.receiptNumber}`, 'Dismiss', { duration: 6000 });
        this.router.navigate(['/products']);
      },
      error: (err: ApiError) => {
        this.saving.set(false);
        this.saveError.set(err.message || 'Could not save the stock.');
      },
    });
  }

  startOver(): void {
    this.analysisId = null;
    this.saveError.set(null);
    this.selectExisting(null);
    this.photos().forEach((p) => URL.revokeObjectURL(p.url));
    this.photos.set([]);
    this.form.controls.units.clear();
    this.form.controls.units.push(this.newUnit());
    this.form.reset();
    this.warnings.set([]);
    this.verify.set(new Set());
    this.error.set(null);
    this.photoError.set(null);
    this.showForm.set(!this.ai);
  }
}
