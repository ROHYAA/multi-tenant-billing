import { Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { forkJoin } from 'rxjs';
import { AuthService } from '../../../core/auth/auth';
import { ApiError, PageResponse } from '../../../core/models/api-response.model';
import { BarChart, BarChartPoint } from '../../../shared/components/bar-chart/bar-chart';
import { printPdf } from '../../../shared/utils/file-output';
import { environment } from '../../../../environments/environment';
import { LowStock } from '../../stock/low-stock/low-stock';
import { Bill } from '../../billing/bill.model';
import { BillService } from '../../billing/bill.service';
import { Customer } from '../../customers/customer.model';
import { CustomerFormDialog } from '../../customers/customer-form-dialog/customer-form-dialog';
import { Product } from '../../products/product.model';
import { ProductFormDialog } from '../../products/product-form-dialog/product-form-dialog';
import { OutstandingReport, RevenueReport } from '../../reports/report.model';
import { ReportService } from '../../reports/report.service';

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

@Component({
  selector: 'app-dashboard-page',
  imports: [DecimalPipe, RouterLink, MatButtonModule, MatIconModule, BarChart, LowStock],
  templateUrl: './dashboard-page.html',
  styleUrl: './dashboard-page.scss',
})
export class DashboardPage {
  private readonly authService = inject(AuthService);
  protected readonly stockFeatures = environment.aiStockEntry;
  private readonly billService = inject(BillService);
  private readonly reportService = inject(ReportService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly currentUser = this.authService.currentUser;
  protected readonly userName = computed(() => {
    const name = this.currentUser()?.name?.trim();
    return name ? name.split(/\s+/)[0] : 'there';
  });
  protected readonly canViewBilling = computed(
    () => this.currentUser()?.permissions.includes('BILLING_MANAGE') ?? false,
  );
  protected readonly canManageCustomers = computed(
    () => this.currentUser()?.permissions.includes('CUSTOMER_MANAGE') ?? false,
  );
  protected readonly canManageProducts = computed(
    () => this.currentUser()?.permissions.includes('PRODUCT_MANAGE') ?? false,
  );

  protected readonly todayRevenue = signal<number | null>(null);
  protected readonly todayLoading = signal(true);
  protected readonly todayError = signal<string | null>(null);
  protected readonly monthlyReport = signal<RevenueReport | null>(null);
  protected readonly monthlyLoading = signal(true);
  protected readonly monthlyError = signal<string | null>(null);
  protected readonly outstandingReport = signal<OutstandingReport | null>(null);
  protected readonly outstandingLoading = signal(true);
  protected readonly outstandingError = signal<string | null>(null);
  protected readonly recentBills = signal<Bill[]>([]);
  protected readonly totalBills = signal<number | null>(null);
  protected readonly billsLoading = signal(true);
  protected readonly billsError = signal<string | null>(null);
  protected readonly chartData = signal<BarChartPoint[]>([]);
  protected readonly chartLoading = signal(true);
  protected readonly chartError = signal<string | null>(null);
  protected readonly hasTrendData = computed(() => this.chartData().some((point) => point.value > 0));
  protected readonly paymentMethods = computed(() =>
    Object.entries(this.monthlyReport()?.revenueByMethod ?? {}).filter(([, amount]) => amount !== undefined),
  );

  protected readonly todayLabel = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date());
  protected readonly currencyFormatter = (value: number) => this.formatCurrency(value);
  protected readonly compactCurrencyFormatter = (value: number) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(value);

  constructor() {
    if (!this.currentUser()?.name) {
      this.authService.refreshCurrentUserProfile().subscribe({ error: () => undefined });
    }

    if (this.canViewBilling()) {
      this.loadTodayRevenue();
      this.loadMonthlyRevenue();
      this.loadOutstanding();
      this.loadBills();
      this.loadTrend();
    } else {
      this.todayLoading.set(false);
      this.monthlyLoading.set(false);
      this.outstandingLoading.set(false);
      this.billsLoading.set(false);
      this.chartLoading.set(false);
    }
  }

  protected loadTodayRevenue(): void {
    const now = new Date();
    this.todayLoading.set(true);
    this.todayError.set(null);
    this.reportService.getRevenueReport(startOfDay(now), now).subscribe({
      next: (report) => {
        this.todayRevenue.set(report.totalRevenue);
        this.todayLoading.set(false);
      },
      error: (err: ApiError) => {
        this.todayError.set(err.message || 'Today’s sales could not be loaded.');
        this.todayLoading.set(false);
      },
    });
  }

  protected loadMonthlyRevenue(): void {
    const now = new Date();
    this.monthlyLoading.set(true);
    this.monthlyError.set(null);
    this.reportService.getRevenueReport(startOfMonth(now), now).subscribe({
      next: (report) => {
        this.monthlyReport.set(report);
        this.monthlyLoading.set(false);
      },
      error: (err: ApiError) => {
        this.monthlyError.set(err.message || 'Monthly revenue could not be loaded.');
        this.monthlyLoading.set(false);
      },
    });
  }

  protected loadOutstanding(): void {
    this.outstandingLoading.set(true);
    this.outstandingError.set(null);
    this.reportService.getOutstandingReport().subscribe({
      next: (report) => {
        this.outstandingReport.set(report);
        this.outstandingLoading.set(false);
      },
      error: (err: ApiError) => {
        this.outstandingError.set(err.message || 'Outstanding balance could not be loaded.');
        this.outstandingLoading.set(false);
      },
    });
  }

  protected loadBills(): void {
    this.billsLoading.set(true);
    this.billsError.set(null);
    this.billService.list({ page: 0, size: 5, sort: 'createdAt,desc' }).subscribe({
      next: (page: PageResponse<Bill>) => {
        this.recentBills.set(page.content);
        this.totalBills.set(page.totalElements);
        this.billsLoading.set(false);
      },
      error: (err: ApiError) => {
        this.billsError.set(err.message || 'Bills could not be loaded.');
        this.billsLoading.set(false);
      },
    });
  }

  protected loadTrend(): void {
    const now = new Date();
    const currentYear = now.getFullYear();
    this.chartLoading.set(true);
    this.chartError.set(null);
    forkJoin({
      current: this.reportService.getMonthlySummary(currentYear),
      previous: this.reportService.getMonthlySummary(currentYear - 1),
    }).subscribe({
      next: ({ current, previous }) => {
        const start = new Date(currentYear, now.getMonth() - 11, 1);
        const rows = [...previous, ...current]
          .filter((row) => {
            const month = new Date(row.year, row.month - 1, 1);
            return month >= start && month <= startOfMonth(now);
          })
          .slice(-12);
        this.chartData.set(
          rows.map((row) => ({
            label: `${row.monthName} '${String(row.year).slice(-2)}`,
            value: row.collected,
          })),
        );
        this.chartLoading.set(false);
      },
      error: (err: ApiError) => {
        this.chartError.set(err.message || 'Sales trend could not be loaded.');
        this.chartLoading.set(false);
      },
    });
  }

  protected addCustomer(): void {
    this.dialog
      .open(CustomerFormDialog, { width: '560px', maxWidth: 'calc(100vw - 24px)', data: {} })
      .afterClosed()
      .subscribe((customer: Customer | undefined) => {
        if (customer) this.snackBar.open('Customer added successfully.', 'Dismiss', { duration: 3500 });
      });
  }

  protected addProduct(): void {
    this.dialog
      .open(ProductFormDialog, { width: '560px', maxWidth: 'calc(100vw - 24px)', data: {} })
      .afterClosed()
      .subscribe((product: Product | undefined) => {
        if (product) this.snackBar.open('Product added successfully.', 'Dismiss', { duration: 3500 });
      });
  }

  protected reprint(bill: Bill): void {
    this.billService.downloadPdf(bill.id, 'DUPLICATE').subscribe({
      next: (blob) => {
        void printPdf(blob, `${bill.invoiceNumber}-duplicate.pdf`).catch((err: unknown) =>
          this.snackBar.open((err as Error)?.message || 'Could not open the PDF.', 'Dismiss', { duration: 5000 }),
        );
      },
      error: (err: ApiError) =>
        this.snackBar.open(err.message || 'Bill PDF could not be loaded.', 'Dismiss', { duration: 5000 }),
    });
  }

  protected billStatusClass(status: Bill['status']): string {
    switch (status) {
      case 'PAID':
        return 'dashboard-status-paid';
      case 'OPEN':
        return 'dashboard-status-open';
      case 'VOID':
      case 'UNCOLLECTIBLE':
        return 'dashboard-status-error';
      default:
        return 'dashboard-status-neutral';
    }
  }

  protected billDate(value: string): string {
    return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(value));
  }

  private formatCurrency(value: number): string {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(
      value,
    );
  }
}
