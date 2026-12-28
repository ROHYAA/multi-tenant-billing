import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { ApiError } from '../../../core/models/api-response.model';
import { PageHeader } from '../../../shared/components/page-header/page-header';
import { AI_TEXT_FIELDS, AiStockDraft } from './ai-stock.model';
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
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly maxPhotos = MAX_PHOTOS;
  protected readonly photos = signal<Photo[]>([]);
  protected readonly photoError = signal<string | null>(null);
  protected readonly analyzing = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly showForm = signal(false);
  protected readonly warnings = signal<string[]>([]);
  private readonly verify = signal<ReadonlySet<string>>(new Set());

  protected readonly detailFields = [
    { key: 'brand', label: 'Brand' },
    { key: 'model', label: 'Model' },
    { key: 'modelNumber', label: 'Model number' },
    { key: 'category', label: 'Category' },
    { key: 'manufacturer', label: 'Manufacturer' },
    { key: 'ram', label: 'RAM' },
    { key: 'storage', label: 'Storage' },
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
    const controls = this.form.controls;
    for (const key of AI_TEXT_FIELDS) {
      if (controls[key].pristine) controls[key].setValue(product[key] ?? '');
    }
    if (controls.name.pristine) {
      const memory = [product.ram, product.storage].filter(Boolean).join('/');
      controls.name.setValue([product.brand, product.model, memory, product.colour].filter(Boolean).join(' ').slice(0, 255));
    }

    const serialised = !!(product.imei1 || product.imei2 || product.serialNumbers.length);
    if (controls.trackingMode.pristine) controls.trackingMode.setValue(serialised ? 'SERIALIZED' : 'QUANTITY');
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

  startOver(): void {
    this.photos().forEach((p) => URL.revokeObjectURL(p.url));
    this.photos.set([]);
    this.form.controls.units.clear();
    this.form.controls.units.push(this.newUnit());
    this.form.reset();
    this.warnings.set([]);
    this.verify.set(new Set());
    this.error.set(null);
    this.photoError.set(null);
    this.showForm.set(false);
  }
}
