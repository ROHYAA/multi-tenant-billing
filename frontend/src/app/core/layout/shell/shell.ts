import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatSidenavModule } from '@angular/material/sidenav';
import { BreakpointObserver } from '@angular/cdk/layout';
import { Capacitor } from '@capacitor/core';
import { filter, map } from 'rxjs';
import { AuthService } from '../../auth/auth';
import { Sidebar } from '../sidebar/sidebar';
import { Topbar } from '../topbar/topbar';

const MOBILE_BREAKPOINT = '(max-width: 767.98px)';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, MatIconModule, MatSidenavModule, Sidebar, Topbar],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell {
  private readonly breakpointObserver = inject(BreakpointObserver);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly isMobile = toSignal(
    this.breakpointObserver.observe(MOBILE_BREAKPOINT).pipe(map((result) => result.matches)),
    { initialValue: false },
  );

  protected readonly mobileMenuOpen = signal(false);
  protected readonly sidebarCollapsed = signal(false);
  /** Android app: the native AdMob banner overlays the bottom of the WebView, so content needs room to scroll clear of it. */
  protected readonly nativeApp = Capacitor.isNativePlatform();

  constructor() {
    this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.mobileMenuOpen.set(false));
  }

  protected readonly statusBanner = computed(() => {
    const user = this.authService.currentUser();
    switch (user?.tenantStatus) {
      case 'PENDING_APPROVAL':
        return {
          icon: 'hourglass_top',
          text: 'Shop pending approval.',
          restrictionText: 'Writes are locked until approval.',
        };
      case 'SUSPENDED':
        return {
          icon: 'block',
          text: 'Shop suspended.',
          restrictionText: 'Writes are locked while the shop is suspended.',
        };
      default:
        return null;
    }
  });

  toggleMobileMenu(): void {
    this.mobileMenuOpen.update((open) => !open);
  }

  toggleNavigation(): void {
    if (this.isMobile()) {
      this.toggleMobileMenu();
      return;
    }
    this.sidebarCollapsed.update((collapsed) => !collapsed);
  }
}
