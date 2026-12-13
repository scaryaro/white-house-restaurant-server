import { BadRequestException } from '@nestjs/common';
import { Fulfillment } from '@prisma/client';
import type { DeliverySettings } from '../settings/settings.service';

export interface PricingChoice { id: string; name: string; priceDeltaMinor: number }
export interface PricingGroup { id: string; name: string; required: boolean; minSelect: number; maxSelect: number; choices: PricingChoice[] }
export interface PricingItem {
  id: string; name: string; priceMinor: number; isAvailable: boolean;
  category: { isActive: boolean }; optionGroups: PricingGroup[];
}
export interface LineInput { itemId: string; quantity: number; choiceIds: string[]; note?: string }
export interface PricedLine {
  menuItemId: string; itemName: string; unitPriceMinor: number; quantity: number; note: string | null;
  selectedOptions: { groupId: string; groupName: string; choiceId: string; name: string; priceDeltaMinor: number }[];
  lineTotalMinor: number;
}
export interface PricedOrder { lines: PricedLine[]; subtotalMinor: number; deliveryFeeMinor: number; totalMinor: number }

/** Shared delivery fee calculation for checkout and the customer assistant. */
export function estimateDeliveryFeeMinor(
  subtotalMinor: number,
  deliveryZone: string | null | undefined,
  delivery: DeliverySettings,
): number {
  if (!delivery.deliveryEnabled) throw new BadRequestException('Delivery is not available right now');

  let fee: number;
  if (delivery.zones.length) {
    const zone = delivery.zones.find((x) => x.name === deliveryZone);
    if (!zone) throw new BadRequestException('Choose a delivery area');
    fee = zone.feeMinor;
  } else fee = delivery.baseFeeMinor;

  if (delivery.freeAboveMinor != null && subtotalMinor >= delivery.freeAboveMinor) return 0;
  return fee;
}

/** Server-side price calculation. The client's totals are never trusted. */
export function priceOrder(
  input: { lines: LineInput[]; fulfillment: Fulfillment; deliveryZone?: string | null },
  items: PricingItem[],
  delivery: DeliverySettings,
): PricedOrder {
  const byId = new Map(items.map((i) => [i.id, i]));
  const lines: PricedLine[] = input.lines.map((l) => {
    const item = byId.get(l.itemId);
    if (!item || !item.category.isActive) throw new BadRequestException('An item in your cart is no longer on the menu');
    if (!item.isAvailable) throw new BadRequestException(`"${item.name}" is sold out right now`);
    if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 50) throw new BadRequestException('Invalid quantity');

    const unique = Array.from(new Set(l.choiceIds || []));
    if (unique.length !== (l.choiceIds || []).length) throw new BadRequestException('Duplicate option selected');
    const known = new Map<string, { group: PricingGroup; choice: PricingChoice }>();
    for (const g of item.optionGroups) for (const c of g.choices) known.set(c.id, { group: g, choice: c });
    for (const id of unique) if (!known.has(id)) throw new BadRequestException(`Invalid option for "${item.name}"`);

    const selected: PricedLine['selectedOptions'] = [];
    for (const g of item.optionGroups) {
      const picked = unique.filter((id) => known.get(id)!.group.id === g.id);
      const min = g.required ? Math.max(1, g.minSelect) : g.minSelect;
      if (picked.length < min) throw new BadRequestException(`Choose ${min > 1 ? `at least ${min}` : 'an option'} for "${g.name}" on ${item.name}`);
      if (picked.length > g.maxSelect) throw new BadRequestException(`Too many choices for "${g.name}" on ${item.name}`);
      for (const id of picked) {
        const { choice } = known.get(id)!;
        selected.push({ groupId: g.id, groupName: g.name, choiceId: choice.id, name: choice.name, priceDeltaMinor: choice.priceDeltaMinor });
      }
    }
    const unit = item.priceMinor + selected.reduce((s, o) => s + o.priceDeltaMinor, 0);
    if (unit < 0) throw new BadRequestException('Invalid price');
    return {
      menuItemId: item.id, itemName: item.name, unitPriceMinor: unit, quantity: l.quantity,
      note: l.note?.trim() ? l.note.trim().slice(0, 200) : null, selectedOptions: selected, lineTotalMinor: unit * l.quantity,
    };
  });

  const subtotalMinor = lines.reduce((s, l) => s + l.lineTotalMinor, 0);
  if (subtotalMinor < delivery.minOrderMinor) throw new BadRequestException('Your order is below the minimum order amount');

  const deliveryFeeMinor = input.fulfillment === 'DELIVERY'
    ? estimateDeliveryFeeMinor(subtotalMinor, input.deliveryZone, delivery)
    : 0;
  if (input.fulfillment === 'PICKUP' && !delivery.pickupEnabled) throw new BadRequestException('Pickup is not available right now');

  return { lines, subtotalMinor, deliveryFeeMinor, totalMinor: subtotalMinor + deliveryFeeMinor };
}
