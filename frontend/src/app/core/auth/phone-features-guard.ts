import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth';

export const phoneFeaturesGuard: CanActivateFn = () =>
  inject(AuthService).phoneFeatures() || inject(Router).createUrlTree(['/dashboard']);
