import { priceOrder, PricingItem } from '../src/orders/pricing';
import { normalizePhone } from '../src/common/util';
import { isWithinHours } from '../src/common/hours';
import { detectMime } from '../src/orders/proof';

const delivery = { deliveryEnabled: true, pickupEnabled: true, baseFeeMinor: 150000, freeAboveMinor: null, minOrderMinor: 0, zones: [] as { name: string; feeMinor: number }[] };
const jollof: PricingItem = {
  id: 'i1', name: 'Jollof', priceMinor: 450000, isAvailable: true, category: { isActive: true },
  optionGroups: [
    { id: 'g1', name: 'Protein', required: true, minSelect: 1, maxSelect: 1, choices: [{ id: 'c1', name: 'Chicken', priceDeltaMinor: 0 }, { id: 'c2', name: 'Beef', priceDeltaMinor: 50000 }] },
    { id: 'g2', name: 'Extras', required: false, minSelect: 0, maxSelect: 2, choices: [{ id: 'c3', name: 'Plantain', priceDeltaMinor: 80000 }, { id: 'c4', name: 'Moi moi', priceDeltaMinor: 70000 }] },
  ],
};
const line = (over: Partial<{ itemId: string; quantity: number; choiceIds: string[] }> = {}) => ({ itemId: 'i1', quantity: 2, choiceIds: ['c2', 'c3'], ...over });

describe('priceOrder', () => {
  it('adds option deltas, quantities and delivery fee', () => {
    const r = priceOrder({ lines: [line()], fulfillment: 'DELIVERY' }, [jollof], delivery);
    expect(r.lines[0].unitPriceMinor).toBe(450000 + 50000 + 80000);
    expect(r.subtotalMinor).toBe(2 * 580000);
    expect(r.deliveryFeeMinor).toBe(150000);
    expect(r.totalMinor).toBe(1160000 + 150000);
  });
  it('charges no delivery for pickup and respects free-delivery threshold', () => {
    expect(priceOrder({ lines: [line()], fulfillment: 'PICKUP' }, [jollof], delivery).deliveryFeeMinor).toBe(0);
    const free = { ...delivery, freeAboveMinor: 1000000 };
    expect(priceOrder({ lines: [line()], fulfillment: 'DELIVERY' }, [jollof], free).deliveryFeeMinor).toBe(0);
  });
  it('uses the zone fee when zones exist and requires a valid zone', () => {
    const z = { ...delivery, zones: [{ name: 'Wuse', feeMinor: 200000 }] };
    expect(priceOrder({ lines: [line()], fulfillment: 'DELIVERY', deliveryZone: 'Wuse' }, [jollof], z).deliveryFeeMinor).toBe(200000);
    expect(() => priceOrder({ lines: [line()], fulfillment: 'DELIVERY', deliveryZone: 'Mars' }, [jollof], z)).toThrow();
  });
  it('rejects missing required options, unknown choices and too many choices', () => {
    expect(() => priceOrder({ lines: [line({ choiceIds: [] })], fulfillment: 'PICKUP' }, [jollof], delivery)).toThrow(/Protein/);
    expect(() => priceOrder({ lines: [line({ choiceIds: ['c1', 'nope'] })], fulfillment: 'PICKUP' }, [jollof], delivery)).toThrow();
    expect(() => priceOrder({ lines: [line({ choiceIds: ['c1', 'c2'] })], fulfillment: 'PICKUP' }, [jollof], delivery)).toThrow(/Too many/);
  });
  it('rejects sold-out items, bad quantities and orders below the minimum', () => {
    expect(() => priceOrder({ lines: [line()], fulfillment: 'PICKUP' }, [{ ...jollof, isAvailable: false }], delivery)).toThrow(/sold out/);
    expect(() => priceOrder({ lines: [line({ quantity: 0 })], fulfillment: 'PICKUP' }, [jollof], delivery)).toThrow();
    expect(() => priceOrder({ lines: [line()], fulfillment: 'PICKUP' }, [jollof], { ...delivery, minOrderMinor: 99999999 })).toThrow(/minimum/);
  });
  it('never trusts a client price: only ids are read', () => {
    const r = priceOrder({ lines: [{ ...line(), price: 1 } as never], fulfillment: 'PICKUP' }, [jollof], delivery);
    expect(r.totalMinor).toBe(1160000);
  });
});

describe('normalizePhone', () => {
  it.each([['08012345678', '+2348012345678'], ['+234 801 234 5678', '+2348012345678'], ['2348012345678', '+2348012345678'], ['8012345678', '+2348012345678']])('%s', (i, o) => expect(normalizePhone(i, '234')).toBe(o));
  it('rejects junk', () => { expect(normalizePhone('abc')).toBeNull(); expect(normalizePhone('123')).toBeNull(); });
});

describe('isWithinHours', () => {
  const day = { closed: false, open: '10:00', close: '22:00' };
  const hours = { sun: day, mon: day, tue: day, wed: day, thu: day, fri: { closed: false, open: '18:00', close: '02:00' }, sat: { closed: true, open: '00:00', close: '00:00' } };
  it('handles normal, closed and overnight ranges (UTC)', () => {
    expect(isWithinHours(hours, 'UTC', new Date('2026-12-02T12:00:00Z'))).toBe(true); // Wed noon
    expect(isWithinHours(hours, 'UTC', new Date('2026-12-02T23:00:00Z'))).toBe(false);
    expect(isWithinHours(hours, 'UTC', new Date('2026-12-05T01:00:00Z'))).toBe(true); // Sat 01:00: Friday's overnight window runs to 02:00
    expect(isWithinHours(hours, 'UTC', new Date('2026-12-05T03:00:00Z'))).toBe(false); // Sat 03:00: after it closed, and Saturday is closed
  });
});

describe('detectMime', () => {
  it('uses magic bytes, not names', () => {
    expect(detectMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('image/jpeg');
    expect(detectMime(Buffer.from('%PDF-1.7 hello world'))).toBe('application/pdf');
    expect(detectMime(Buffer.from('<?php echo 1; ?> not an image'))).toBeNull();
  });
});
