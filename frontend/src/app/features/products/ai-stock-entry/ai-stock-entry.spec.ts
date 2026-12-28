import { TestBed } from '@angular/core/testing';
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
    service = jasmine.createSpyObj<AiStockService>('AiStockService', ['analyze']);
    await TestBed.configureTestingModule({
      imports: [AiStockEntry],
      providers: [provideRouter([]), provideNoopAnimations(), { provide: AiStockService, useValue: service }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AiStockEntry);
    const component = fixture.componentInstance as any;
    const input = {
      files: [new File(['x'], 'box.png', { type: 'image/png' })],
      value: '',
    } as unknown as HTMLInputElement;
    await component.addPhotos(input);
    return { fixture, component };
  }

  it('fills the draft, flags unsure fields and keeps saving disabled', async () => {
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
    const save = Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save to stock'),
    );
    expect(save?.disabled).toBeTrue();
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
});
