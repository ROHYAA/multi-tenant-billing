import { CurrencyPipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MatAutocompleteModule, MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatChipsModule } from '@angular/material/chips';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { catchError, debounceTime, distinctUntilChanged, of, switchMap } from 'rxjs';
import { ApiError } from '../../../core/models/api-response.model';
import { CustomerFormDialog } from '../../customers/customer-form-dialog/customer-form-dialog';
import { Customer } from '../../customers/customer.model';
import { CustomerService } from '../../customers/customer.service';
import { PageHeader } from '../../../shared/components/page-header/page-header';
import { BillDraftStore } from '../bill-draft.store';
import { CreateBillRequest, PaymentMethod, Product, StockUnit } from '../bill.model';
import { BillService } from '../bill.service';
import { printPdf, sendOnWhatsApp, shareFile } from '../../../shared/utils/file-output';
import { AuthService } from '../../../core/auth/auth';
import { billWhatsAppText } from '../bill-message';

const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'CREDIT', label: 'Pay Later' },
];

@Component({
  selector: 'app-bill-create',
  providers: [BillDraftStore],
  imports: [
    ReactiveFormsModule,
    CurrencyPipe,
    MatAutocompleteModule,
    MatButtonModule,
    MatChipsModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    PageHeader,
  ],
  templateUrl: './bill-create.html',
  styleUrl: './bill-create.scss',
})
export class BillCreate {
  private readonly customerService = inject(CustomerService);
  private readonly billService = inject(BillService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly authService = inject(AuthService);

  protected readonly store = inject(BillDraftStore);
  protected readonly paymentMethods = PAYMENT_METHODS;

  // ── Customer search ──────────────────────────────────────────────────────
  protected readonly customerSearch = new FormControl('', { nonNullable: true });
  protected readonly customerResults = signal<Customer[]>([]);

  // ── Product search / item staging row ───────────────────────────────────
  protected readonly productSearch = new FormControl('', { nonNullable: true });
  private readonly allProducts = signal<Product[]>([]);
  private readonly productSearchText = toSignal(this.productSearch.valueChanges, { initialValue: '' });
  protected readonly filteredProducts = computed(() => {
    const term = this.productSearchText().trim().toLowerCase();
    if (!term) return [];
    const products = this.allProducts();
    const digits = term.replace(/[\s-]/g, '');
    return products
      .filter((p) => p.name.toLowerCase().includes(term) || (digits.length >= 4 && !!p.imei?.includes(digits)))
      .sort((a, b) => {
        const aStarts = a.name.toLowerCase().startsWith(term) ? 0 : 1;
        const bStarts = b.name.toLowerCase().startsWith(term) ? 0 : 1;
        return aStarts - bStarts;
      })
      .slice(0, 8);
  });

  protected readonly stagingProduct = signal<Product | null>(null);
  private readonly stagingUnits = signal<StockUnit[]>([]);
  protected readonly stagingUnitId = signal<number | null>(null);
  protected readonly stagingSerialized = computed(() => this.stagingProduct()?.inventory?.trackingMode === 'SERIALIZED');
  /** In-stock units not already on this bill. */
  protected readonly availableUnits = computed(() => {
    const used = new Set(this.store.items().map((line) => line.inventoryUnitId));
    return this.stagingUnits().filter((unit) => !used.has(unit.id));
  });
  protected readonly unitQuery = signal('');
  /** Matches any part of an IMEI or serial, so the last few digits are enough. */
  protected readonly matchingUnits = computed(() => {
    const term = this.unitQuery().replace(/\s/g, '').toLowerCase();
    const units = this.availableUnits();
    // Once a unit is chosen the box holds its label; show the whole list again.
    if (!term || this.stagingUnitId()) return units;
    return units.filter((u) => [u.imei1, u.imei2, u.serialNumber].some((v) => v?.toLowerCase().includes(term)));
  });
  protected readonly stagingDescription = signal('');
  protected readonly stagingQty = signal(1);
  protected readonly stagingRate = signal(0);
  protected readonly stagingCgstPercentage = signal(0);
  protected readonly stagingSgstPercentage = signal(0);
  protected readonly stagingAmount = computed(() => round2(this.stagingQty() * this.stagingRate()));

  protected readonly loadingCatalog = signal(true);
  protected readonly submitting = signal(false);
  protected readonly savedBillId = signal<number | null>(null);
  private readonly savedInvoiceNumber = signal<string | null>(null);
  private readonly savedTotal = signal<number | null>(null);
  protected readonly printing = signal(false);

  constructor() {
    // Default to the Walk-in Customer so a cash sale needs zero customer interaction.
    this.customerService.getWalkIn().subscribe((customer) => this.store.setCustomer(customer));

    this.loadCatalog();

    this.customerSearch.valueChanges
      .pipe(
        debounceTime(300),
        distinctUntilChanged(),
        switchMap((term) => {
          const trimmed = term.trim();
          if (!trimmed) return of([]);
          return this.customerService.list({ search: trimmed, size: 8 }).pipe(
            catchError(() => of({ content: [] as Customer[] })),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((page) => this.customerResults.set('content' in page ? page.content : page));
  }

  private loadCatalog(): void {
    this.billService.listActiveProducts().subscribe({
      next: (products) => {
        this.allProducts.set(products);
        this.loadingCatalog.set(false);
      },
      error: () => this.loadingCatalog.set(false),
    });
  }

  // ── Customer ──────────────────────────────────────────────────────────────

  selectCustomer(customer: Customer): void {
    this.store.setCustomer(customer);
    this.customerSearch.setValue('');
    this.customerResults.set([]);
  }

  clearCustomer(): void {
    this.store.setCustomer(null);
  }

  addNewCustomer(): void {
    this.dialog
      .open(CustomerFormDialog, { width: '480px', data: {} })
      .afterClosed()
      .subscribe((customer: Customer | undefined) => {
        if (customer) this.selectCustomer(customer);
      });
  }

  // ── Item staging ──────────────────────────────────────────────────────────

  onProductSelected(event: MatAutocompleteSelectedEvent): void {
    const product = event.option.value as Product;
    this.stagingProduct.set(product);
    this.stagingDescription.set(product.name);
    this.stagingRate.set(product.price);
    // Catalog products only store one combined tax rate — split evenly as a starting point, editable either way.
    this.stagingCgstPercentage.set(round2(product.taxPercentage / 2));
    this.stagingSgstPercentage.set(round2(product.taxPercentage / 2));
    this.stagingQty.set(1);
    this.productSearch.setValue(product.name);
    this.clearUnits();
    if (product.inventory?.trackingMode === 'SERIALIZED') {
      this.billService.listStockUnits(product.id).subscribe({
        next: (units) => {
          if (this.stagingProduct()?.id === product.id) this.stagingUnits.set(units);
        },
        error: (err: ApiError) => this.snackBar.open(err.message, 'Dismiss', { duration: 6000 }),
      });
    }
  }

  protected unitLabel(unit: StockUnit): string {
    return unit.imei1 ? `IMEI ${unit.imei1}` : `S/N ${unit.serialNumber}`;
  }

  /** A scanned or fully typed number selects its unit without a click. */
  onUnitSearch(text: string): void {
    this.unitQuery.set(text);
    const term = text.replace(/\s/g, '').toLowerCase();
    const exact = this.availableUnits().find((u) =>
      [u.imei1, u.imei2, u.serialNumber].some((v) => v?.toLowerCase() === term),
    );
    this.stagingUnitId.set(exact?.id ?? null);
  }

  onUnitSelected(unit: StockUnit): void {
    this.stagingUnitId.set(unit.id);
    this.unitQuery.set(this.unitLabel(unit));
  }

  protected readonly displayUnit = (unit: StockUnit | string | null): string =>
    !unit ? '' : typeof unit === 'string' ? unit : this.unitLabel(unit);

  private clearUnits(): void {
    this.unitQuery.set('');
    this.stagingUnits.set([]);
    this.stagingUnitId.set(null);
  }

  onProductSearchInput(): void {
    // Free-typed text (no catalog match chosen) becomes the manual item's description.
    const text = this.productSearch.value;
    if (this.stagingProduct()?.name !== text) {
      this.stagingProduct.set(null);
      this.clearUnits();
    }
    this.stagingDescription.set(text);
  }

  addToCart(): void {
    const description = this.stagingDescription().trim();
    const qty = this.stagingQty();
    const rate = this.stagingRate();
    if (!description || qty <= 0 || rate < 0) {
      this.snackBar.open('Enter an item name, quantity, and rate before adding.', 'Dismiss', { duration: 4000 });
      return;
    }

    const product = this.stagingProduct();
    const unit = this.availableUnits().find((u) => u.id === this.stagingUnitId());
    if (this.stagingSerialized() && !unit) {
      this.snackBar.open('Select which unit (IMEI or serial number) you are selling.', 'Dismiss', { duration: 4000 });
      return;
    }
    this.store.addItem({
      productId: product?.id ?? null,
      description,
      imei: unit ? unit.imei1 : (product?.imei ?? null),
      stockProductId: product?.inventory ? product.id : null,
      inventoryUnitId: unit?.id ?? null,
      unitLabel: unit ? this.unitLabel(unit) : null,
      quantity: unit ? 1 : qty,
      unitPrice: rate,
      cgstPercentage: this.stagingCgstPercentage(),
      sgstPercentage: this.stagingSgstPercentage(),
    });

    this.stagingProduct.set(null);
    this.stagingDescription.set('');
    this.stagingQty.set(1);
    this.stagingRate.set(0);
    this.stagingCgstPercentage.set(0);
    this.stagingSgstPercentage.set(0);
    this.productSearch.setValue('');
    this.clearUnits();
  }

  updateItemQty(localId: string, value: string): void {
    const qty = Number(value);
    if (Number.isFinite(qty) && qty > 0) this.store.updateItem(localId, { quantity: qty });
  }

  updateItemRate(localId: string, value: string): void {
    const rate = Number(value);
    if (Number.isFinite(rate) && rate >= 0) this.store.updateItem(localId, { unitPrice: rate });
  }

  updateItemCgst(localId: string, value: string): void {
    const cgstPercentage = Number(value);
    if (Number.isFinite(cgstPercentage) && cgstPercentage >= 0) this.store.updateItem(localId, { cgstPercentage });
  }

  updateItemSgst(localId: string, value: string): void {
    const sgstPercentage = Number(value);
    if (Number.isFinite(sgstPercentage) && sgstPercentage >= 0) this.store.updateItem(localId, { sgstPercentage });
  }

  removeItem(localId: string): void {
    this.store.removeItem(localId);
  }

  // ── Discount / payment ───────────────────────────────────────────────────

  updateDiscount(value: string): void {
    this.store.setDiscountAmount(Number(value));
  }

  selectPaymentMethod(method: PaymentMethod): void {
    this.store.setPaymentMethod(method);
  }

  // ── Save / Print ──────────────────────────────────────────────────────────

  save(): void {
    const customer = this.store.customer();
    if (!customer) {
      this.snackBar.open('Select a customer first.', 'Dismiss', { duration: 4000 });
      return;
    }
    if (this.store.items().length === 0) {
      this.snackBar.open('Add at least one item before saving.', 'Dismiss', { duration: 4000 });
      return;
    }

    const products = this.allProducts();
    const usedPhoneLines = this.store.items().filter((line) => {
      const product = line.productId ? products.find((p) => p.id === line.productId) : undefined;
      return !!product?.usedPhonePurchaseId || (!!line.imei && products.some((p) => p.usedPhonePurchaseId && p.imei === line.imei));
    });
    if (usedPhoneLines.length) {
      if (customer.isWalkin || !customer.phone?.trim()) {
        this.snackBar.open(
          'Used phone sale: select or add the buyer with their name and mobile number (needed for your records).',
          'Dismiss',
          { duration: 7000 },
        );
        return;
      }
      if (usedPhoneLines.some((line) => line.quantity !== 1)) {
        this.snackBar.open('Each used phone line must have quantity 1.', 'Dismiss', { duration: 5000 });
        return;
      }
    }

    // Catch a shortage here: the server would reject it only after saving a draft bill.
    const short = products.find(
      (p) =>
        p.inventory &&
        this.store
          .items()
          .filter((line) => line.productId === p.id)
          .reduce((sum, line) => sum + line.quantity, 0) > p.inventory.onHand,
    );
    if (short) {
      this.snackBar.open(`Only ${short.inventory!.onHand} of "${short.name}" in stock.`, 'Dismiss', { duration: 6000 });
      return;
    }

    const request: CreateBillRequest = {
      customerId: customer.id,
      discountAmount: this.store.discountAmount(),
      items: this.store.items().map((line) => {
        // Backend only stores one combined tax rate per line — CGST+SGST is a display/entry convenience.
        const taxPercentage = round2(line.cgstPercentage + line.sgstPercentage);
        const catalogProduct = line.productId ? products.find((p) => p.id === line.productId) : undefined;
        const matchesCatalog =
          catalogProduct && catalogProduct.price === line.unitPrice && catalogProduct.taxPercentage === taxPercentage;

        const unit = line.inventoryUnitId ? { inventoryUnitId: line.inventoryUnitId } : {};
        return matchesCatalog
          ? { productId: line.productId, quantity: line.quantity, ...unit }
          : {
              productId: null,
              description: line.description,
              imei: line.imei || null,
              ...(line.stockProductId ? { stockProductId: line.stockProductId } : {}),
              ...unit,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              taxPercentage,
            };
      }),
    };

    const isCredit = this.store.paymentMethod() === 'CREDIT';

    this.submitting.set(true);
    this.billService
      .create(request)
      .pipe(
        switchMap((bill) => this.billService.finalize(bill.id).pipe(switchMap(() => of(bill)))),
        // Credit is now recorded as a PENDING payment on the backend (see
        // PaymentService.record()) instead of being skipped here — it never
        // marks the bill PAID, so the bill still stays OPEN and shows up on
        // the Payments page as due, exactly like before.
        switchMap((bill) =>
          this.billService
            .recordPayment(bill.id, { amount: this.store.grandTotal(), method: this.store.paymentMethod() })
            .pipe(switchMap(() => of(bill))),
        ),
      )
      .subscribe({
        next: (bill) => {
          this.submitting.set(false);
          this.loadCatalog(); // stock counts changed
          this.savedBillId.set(bill.id);
          this.savedInvoiceNumber.set(bill.invoiceNumber);
          this.savedTotal.set(bill.totalAmount);
          this.snackBar.open(
            isCredit
              ? `Bill ${bill.invoiceNumber} saved — due for collection later (see Payments).`
              : `Bill ${bill.invoiceNumber} saved successfully`,
            'Dismiss',
            { duration: 5000 },
          );
        },
        error: (err: ApiError) => {
          this.submitting.set(false);
          this.snackBar.open(err.message || 'Failed to save bill.', 'Dismiss', { duration: 6000 });
        },
      });
  }

  print(): void {
    this.withPdf((blob, fileName) => printPdf(blob, fileName));
  }

  share(): void {
    this.withPdf((blob, fileName) => shareFile(blob, fileName));
  }

  /** WhatsApp straight to the customer's chat (by their mobile) with the bill PDF and a message. */
  whatsapp(): void {
    const customer = this.store.customer();
    const text = billWhatsAppText({
      customerName: customer?.name,
      isWalkin: customer?.isWalkin,
      shopName: this.authService.currentUser()?.tenantName,
      invoiceNumber: this.savedInvoiceNumber() ?? '',
      total: this.savedTotal() ?? this.store.grandTotal(),
    });
    this.withPdf((blob, fileName) => sendOnWhatsApp(blob, fileName, customer?.phone, text));
  }

  private withPdf(action: (blob: Blob, fileName: string) => Promise<void>): void {
    const billId = this.savedBillId();
    if (!billId) return;

    this.printing.set(true);
    this.billService.downloadPdf(billId).subscribe({
      next: (blob) => {
        action(blob, `${this.savedInvoiceNumber() ?? 'bill-' + billId}.pdf`)
          .catch((err: unknown) =>
            this.snackBar.open((err as Error)?.message || 'Could not open the PDF.', 'Dismiss', { duration: 6000 }),
          )
          .finally(() => this.printing.set(false));
      },
      error: (err: ApiError) => {
        this.printing.set(false);
        this.snackBar.open(err.message || 'Failed to generate PDF.', 'Dismiss', { duration: 6000 });
      },
    });
  }

  startNewBill(): void {
    this.store.reset();
    this.savedBillId.set(null);
    this.savedInvoiceNumber.set(null);
    this.savedTotal.set(null);
    this.customerService.getWalkIn().subscribe((customer) => this.store.setCustomer(customer));
  }
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
