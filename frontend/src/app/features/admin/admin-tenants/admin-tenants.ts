import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatChipsModule } from '@angular/material/chips';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Sort } from '@angular/material/sort';
import { ApiError, PageResponse } from '../../../core/models/api-response.model';
import { AdminAuthService } from '../../../core/auth/admin-auth';
import { ConfirmDialogService } from '../../../shared/components/confirm-dialog/confirm-dialog.service';
import { DataTable, DataTableColumn } from '../../../shared/components/data-table/data-table';
import { PageHeader } from '../../../shared/components/page-header/page-header';
import { AdminTenant, ApproveTenantRequest, TenantStatus } from '../admin-tenant.model';
import { AdminTenantService } from '../admin-tenant.service';
import { PlanEntryDialog, PlanEntryDialogData } from '../plan-entry-dialog/plan-entry-dialog';
import { Router } from '@angular/router';

/** Shop is within its 5-day expiry-reminder window (mirrors SubscriptionExpiryJob's alert window). */
function isExpiringSoon(tenant: AdminTenant): boolean {
  if (tenant.status !== 'ACTIVE' || !tenant.subscriptionExpiresAt) return false;
  const daysLeft = Math.ceil(
    (new Date(tenant.subscriptionExpiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24),
  );
  return daysLeft >= 0 && daysLeft <= 5;
}

@Component({
  selector: 'app-admin-tenants',
  imports: [MatButtonModule, MatChipsModule, MatIconModule, DataTable, PageHeader],
  templateUrl: './admin-tenants.html',
})
export class AdminTenants {
  private readonly tenantService = inject(AdminTenantService);
  private readonly adminAuth = inject(AdminAuthService);
  private readonly confirmDialogService = inject(ConfirmDialogService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);

  protected readonly isExpiringSoon = isExpiringSoon;

  protected readonly page = signal<PageResponse<AdminTenant> | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Row currently mid-request (approve/suspend/reactivate) — disables its own button only. */
  protected readonly busyId = signal<number | null>(null);
  protected readonly pendingOnly = signal(false);

  private pageIndex = 0;
  private readonly pageSize = 20;
  private sort: Sort | null = null;

  protected readonly columns: DataTableColumn<AdminTenant>[] = [
    { key: 'name', header: 'Shop', sortable: true, mobilePriority: 1, cell: (t) => t.name },
    { key: 'schemaName', header: 'Schema', cell: (t) => t.schemaName },
    {
      key: 'status',
      header: 'Status',
      mobilePriority: 2,
      type: 'badge',
      cell: (t) => (isExpiringSoon(t) ? 'EXPIRING SOON' : t.status),
      badgeClass: (t) =>
        isExpiringSoon(t)
          ? 'bg-[var(--mat-sys-error-container)] text-[var(--mat-sys-on-error-container)]'
          : t.status === 'PENDING_APPROVAL'
            ? 'bg-[var(--mat-sys-error-container)] text-[var(--mat-sys-on-error-container)]'
            : t.status === 'ACTIVE'
              ? 'bg-[var(--mat-sys-tertiary-container)] text-[var(--mat-sys-on-tertiary-container)]'
              : 'bg-[var(--mat-sys-surface-container-highest)] text-[var(--mat-sys-on-surface-variant)]',
    },
    { key: 'planName', header: 'Plan', mobilePriority: 3, cell: (t) => t.planName ?? '—' },
    {
      key: 'subscriptionExpiresAt',
      header: 'Expires',
      mobilePriority: 4,
      align: 'right',
      cell: (t) => (t.subscriptionExpiresAt ? new Date(t.subscriptionExpiresAt).toLocaleDateString() : '—'),
    },
    { key: 'userCount', header: 'Users', mobilePriority: 5, align: 'right', cell: (t) => String(t.userCount) },
    { key: 'createdAt', header: 'Signed up', sortable: true, align: 'right', cell: (t) => new Date(t.createdAt).toLocaleDateString() },
  ];

  constructor() {
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.error.set(null);

    const status: TenantStatus | undefined = this.pendingOnly() ? 'PENDING_APPROVAL' : undefined;
    this.tenantService.list(this.pageIndex, this.pageSize, status).subscribe({
      next: (page) => {
        this.page.set(page);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.loading.set(false);
        this.error.set(err.message || 'Failed to load tenants.');
      },
    });
  }

  onPageChange(pageIndex: number): void {
    this.pageIndex = pageIndex;
    this.load();
  }

  onSortChange(sort: Sort): void {
    this.sort = sort.direction ? sort : null;
    this.pageIndex = 0;
    this.load();
  }

  toggleFilter(): void {
    this.pendingOnly.set(!this.pendingOnly());
    this.pageIndex = 0;
    this.load();
  }

  grantLifetime(tenant: AdminTenant): void {
    this.confirmDialogService
      .confirm({
        title: 'Grant lifetime?',
        message: `Unlock ${tenant.name} forever after you received the ₹150 UPI screenshot.`,
        confirmLabel: 'Grant lifetime',
      })
      .subscribe((confirmed) => {
        if (!confirmed) return;
        this.busyId.set(tenant.id);
        this.tenantService.grantLifetime(tenant.id).subscribe({
          next: () => {
            this.busyId.set(null);
            this.snackBar.open(`${tenant.name} is lifetime. Billing writes stay open.`, 'Dismiss', { duration: 5000 });
            this.load();
          },
          error: (err: ApiError) => {
            this.busyId.set(null);
            this.snackBar.open(err.message, 'Dismiss', { duration: 6000 });
          },
        });
      });
  }

  approve(tenant: AdminTenant): void {
    this.openPlanDialog(
      {
        title: 'Approve shop',
        message: `${tenant.name} will get full write access. Enter the plan they've paid for and when it expires.`,
        confirmLabel: 'Approve',
        initialPlanName: tenant.planName,
        initialExpiresAt: tenant.subscriptionExpiresAt,
      },
      (request) => {
        this.busyId.set(tenant.id);
        this.tenantService.approve(tenant.id, request).subscribe({
          next: () => {
            this.busyId.set(null);
            this.snackBar.open(`${tenant.name} approved — the owner can now create/edit/delete.`, 'Dismiss', { duration: 5000 });
            this.load();
          },
          error: (err: ApiError) => {
            this.busyId.set(null);
            this.snackBar.open(err.message, 'Dismiss', { duration: 6000 });
          },
        });
      },
    );
  }

  suspend(tenant: AdminTenant): void {
    this.confirmDialogService
      .confirm({
        title: 'Suspend shop?',
        message: `${tenant.name} will lose all access immediately — the owner won't be able to log in at all until reactivated. Use this when their payment lapses.`,
        confirmLabel: 'Suspend',
        danger: true,
      })
      .subscribe((confirmed) => {
        if (!confirmed) return;
        this.changeStatus(tenant, 'SUSPENDED', 'Suspended by admin — payment not received');
      });
  }

  reactivate(tenant: AdminTenant): void {
    this.openPlanDialog(
      {
        title: 'Reactivate shop',
        message: `${tenant.name} will regain full access immediately. Enter the plan they've paid for and when it expires.`,
        confirmLabel: 'Reactivate',
        initialPlanName: tenant.planName,
        initialExpiresAt: tenant.subscriptionExpiresAt,
      },
      (request) => {
        this.busyId.set(tenant.id);
        this.tenantService.reactivate(tenant.id, request).subscribe({
          next: () => {
            this.busyId.set(null);
            this.snackBar.open(`${tenant.name} reactivated.`, 'Dismiss', { duration: 5000 });
            this.load();
          },
          error: (err: ApiError) => {
            this.busyId.set(null);
            this.snackBar.open(err.message, 'Dismiss', { duration: 6000 });
          },
        });
      },
    );
  }

  private openPlanDialog(data: PlanEntryDialogData, onConfirm: (request: ApproveTenantRequest) => void): void {
    this.dialog
      .open<PlanEntryDialog, PlanEntryDialogData, ApproveTenantRequest | undefined>(PlanEntryDialog, { data })
      .afterClosed()
      .subscribe((request) => {
        if (request) onConfirm(request);
      });
  }

  private changeStatus(tenant: AdminTenant, status: TenantStatus, reason: string): void {
    this.busyId.set(tenant.id);
    this.tenantService.changeStatus(tenant.id, status, reason).subscribe({
      next: () => {
        this.busyId.set(null);
        this.snackBar.open(`${tenant.name} is now ${status}.`, 'Dismiss', { duration: 5000 });
        this.load();
      },
      error: (err: ApiError) => {
        this.busyId.set(null);
        this.snackBar.open(err.message, 'Dismiss', { duration: 6000 });
      },
    });
  }

  retry(): void {
    this.load();
  }

  logout(): void {
    this.adminAuth.logout().subscribe(() => void this.router.navigateByUrl('/admin/login'));
  }
}
