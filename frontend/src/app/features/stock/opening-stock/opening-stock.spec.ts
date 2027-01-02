import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../core/auth/auth';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { StockReceiptsService } from '../stock-receipts.service';
import { OpeningStock } from './opening-stock';

describe('OpeningStock', () => {
  it('lists only untracked products and sends the filled rows once per key', async () => {
    const service = jasmine.createSpyObj<StockReceiptsService>('StockReceiptsService', ['activeProducts', 'receive']);
    service.activeProducts.and.returnValue(
      of([
        { id: 1, name: 'Cable' },
        { id: 2, name: 'Charger' },
        { id: 3, name: 'Tracked', inventory: { trackingMode: 'QUANTITY', onHand: 1 } },
        { id: 4, name: 'Used phone', imei: '356938035643809' },
      ] as any),
    );
    service.receive.and.returnValue(throwError(() => ({ message: 'offline' })));
    await TestBed.configureTestingModule({
      imports: [OpeningStock],
      providers: [provideRouter([]), { provide: StockReceiptsService, useValue: service }, { provide: AuthService, useValue: { phoneFeatures: () => true } }],
    }).compileComponents();
    const component = TestBed.createComponent(OpeningStock).componentInstance as any;

    expect(component.visible().map((p: { id: number }) => p.id)).toEqual([1, 2]);
    component.save();
    expect(service.receive).not.toHaveBeenCalled();

    component.set(1, 'quantity', '5');
    component.save();
    component.save();

    const [first, second] = service.receive.calls.allArgs().map(([request]) => request);
    expect(first.items).toEqual([
      { existingProductId: 1, variant: { trackingMode: 'QUANTITY' }, quantity: 5, purchaseUnitCost: 0 },
    ]);
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
  });
});
