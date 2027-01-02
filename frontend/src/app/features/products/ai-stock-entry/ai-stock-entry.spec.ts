import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../core/auth/auth';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AiStockDraft } from './ai-stock.model';
import { AiStockEntry } from './ai-stock-entry';
import { AiStockService } from './ai-stock.service';

const draft: AiStockDraft = {
  analysisId: 'a1',
  product: {
    brand: 'Acme',
    model: 'X1',
    modelNumber: null,
    category: null,
    manufacturer: null,
    ram: '8 GB',
    storage: '128 GB',
    colour: null,
    variantLabel: null,
    barcode: null,
    description: null,
    imei1: '356938035643809',
    imei2: null,
    serialNumbers: [],
  },
  confidence: { brand: 0.99, model: 0.3 },
  fieldsRequiringVerification: ['model', 'imei1'],
  warnings: ['Glare on label'],
};

describe('AiStockEntry', () => {
  let service: jasmine.SpyObj<AiStockService>;

  async function setup() {
    service = jasmine.createSpyObj<AiStockService>('AiStockService', ['analyze', 'receive', 'stockableProducts']);
    service.stockableProducts.and.returnValue(of([]));
    await TestBed.configureTestingModule({
      imports: [AiStockEntry],
      providers: [provideRouter([]), provideNoopAnimations(), { provide: AiStockService, useValue: service }, { provide: AuthService, useValue: { phoneFeatures: () => true } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AiStockEntry);
    const component = fixture.componentInstance as any;
    component.ai = true; // the AI photo section, on in the Laravel build
    const input = {
      files: [new File(['x'], 'box.png', { type: 'image/png' })],
      value: '',
    } as unknown as HTMLInputElement;
    await component.addPhotos(input);
    return { fixture, component };
  }

  it('fills the draft and flags unsure fields', async () => {
    const { fixture, component } = await setup();
    service.analyze.and.returnValue(of(draft));
    component.analyze();
    fixture.detectChanges();

    const value = component.form.getRawValue();
    expect(value.name).toBe('Acme X1 8 GB/128 GB');
    expect(value.trackingMode).toBe('SERIALIZED');
    expect(value.units[0].imei1).toBe('356938035643809');
    expect(value.sellingPrice).toBeNull();
    expect(component.needsCheck('model')).toBeTrue();
    expect(component.needsCheck('brand')).toBeFalse();
  });

  it('does not overwrite edited fields on a second analysis', async () => {
    const { component } = await setup();
    component.form.controls.brand.setValue('Mine');
    component.form.controls.brand.markAsDirty();
    service.analyze.and.returnValue(of(draft));
    component.analyze();

    expect(component.form.controls.brand.value).toBe('Mine');
    expect(component.form.controls.model.value).toBe('X1');
  });

  it('shows the server message when analysis fails', async () => {
    const { fixture, component } = await setup();
    service.analyze.and.returnValue(throwError(() => ({ message: 'Daily AI limit reached for this shop.' })));
    component.analyze();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Daily AI limit reached');
    expect(component.analyzing()).toBeFalse();
  });

  it('saves only when complete, and retries with the same key', async () => {
    const { component } = await setup();
    service.analyze.and.returnValue(of(draft));
    service.receive.and.returnValue(throwError(() => ({ message: 'offline' })));
    component.analyze();
    component.save();
    expect(service.receive).not.toHaveBeenCalled();

    component.form.patchValue({ sellingPrice: 100, purchaseUnitCost: 60 });
    component.save();
    component.save();

    const [first, second] = service.receive.calls.allArgs().map(([request]) => request);
    expect(first.idempotencyKey).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(first.analysisIds).toEqual(['a1']);
    expect(first.items[0].quantity).toBe(1);
    expect(first.items[0].units[0].imei1).toBe('356938035643809');
  });
});
