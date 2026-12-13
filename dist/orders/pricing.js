"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.estimateDeliveryFeeMinor = estimateDeliveryFeeMinor;
exports.priceOrder = priceOrder;
const common_1 = require("@nestjs/common");
function estimateDeliveryFeeMinor(subtotalMinor, deliveryZone, delivery) {
    if (!delivery.deliveryEnabled)
        throw new common_1.BadRequestException('Delivery is not available right now');
    let fee;
    if (delivery.zones.length) {
        const zone = delivery.zones.find((x) => x.name === deliveryZone);
        if (!zone)
            throw new common_1.BadRequestException('Choose a delivery area');
        fee = zone.feeMinor;
    }
    else
        fee = delivery.baseFeeMinor;
    if (delivery.freeAboveMinor != null && subtotalMinor >= delivery.freeAboveMinor)
        return 0;
    return fee;
}
function priceOrder(input, items, delivery) {
    const byId = new Map(items.map((i) => [i.id, i]));
    const lines = input.lines.map((l) => {
        const item = byId.get(l.itemId);
        if (!item || !item.category.isActive)
            throw new common_1.BadRequestException('An item in your cart is no longer on the menu');
        if (!item.isAvailable)
            throw new common_1.BadRequestException(`"${item.name}" is sold out right now`);
        if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 50)
            throw new common_1.BadRequestException('Invalid quantity');
        const unique = Array.from(new Set(l.choiceIds || []));
        if (unique.length !== (l.choiceIds || []).length)
            throw new common_1.BadRequestException('Duplicate option selected');
        const known = new Map();
        for (const g of item.optionGroups)
            for (const c of g.choices)
                known.set(c.id, { group: g, choice: c });
        for (const id of unique)
            if (!known.has(id))
                throw new common_1.BadRequestException(`Invalid option for "${item.name}"`);
        const selected = [];
        for (const g of item.optionGroups) {
            const picked = unique.filter((id) => known.get(id).group.id === g.id);
            const min = g.required ? Math.max(1, g.minSelect) : g.minSelect;
            if (picked.length < min)
                throw new common_1.BadRequestException(`Choose ${min > 1 ? `at least ${min}` : 'an option'} for "${g.name}" on ${item.name}`);
            if (picked.length > g.maxSelect)
                throw new common_1.BadRequestException(`Too many choices for "${g.name}" on ${item.name}`);
            for (const id of picked) {
                const { choice } = known.get(id);
                selected.push({ groupId: g.id, groupName: g.name, choiceId: choice.id, name: choice.name, priceDeltaMinor: choice.priceDeltaMinor });
            }
        }
        const unit = item.priceMinor + selected.reduce((s, o) => s + o.priceDeltaMinor, 0);
        if (unit < 0)
            throw new common_1.BadRequestException('Invalid price');
        return {
            menuItemId: item.id, itemName: item.name, unitPriceMinor: unit, quantity: l.quantity,
            note: l.note?.trim() ? l.note.trim().slice(0, 200) : null, selectedOptions: selected, lineTotalMinor: unit * l.quantity,
        };
    });
    const subtotalMinor = lines.reduce((s, l) => s + l.lineTotalMinor, 0);
    if (subtotalMinor < delivery.minOrderMinor)
        throw new common_1.BadRequestException('Your order is below the minimum order amount');
    const deliveryFeeMinor = input.fulfillment === 'DELIVERY'
        ? estimateDeliveryFeeMinor(subtotalMinor, input.deliveryZone, delivery)
        : 0;
    if (input.fulfillment === 'PICKUP' && !delivery.pickupEnabled)
        throw new common_1.BadRequestException('Pickup is not available right now');
    return { lines, subtotalMinor, deliveryFeeMinor, totalMinor: subtotalMinor + deliveryFeeMinor };
}
//# sourceMappingURL=pricing.js.map