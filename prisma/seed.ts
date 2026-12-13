import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';

const prisma = new PrismaClient();
const N = (n: number) => n * 100; // naira -> kobo

type Opt = { name: string; required: boolean; min: number; max: number; choices: [string, number][] };
type Item = { name: string; desc: string; price: number; tags?: string[]; featured?: boolean; opts?: Opt[] };

const protein: Opt = { name: 'Protein', required: true, min: 1, max: 1, choices: [['Grilled chicken', 0], ['Beef', 500], ['Turkey', 1500], ['Fried fish', 1200]] };
const portion: Opt = { name: 'Portion', required: true, min: 1, max: 1, choices: [['Regular', 0], ['Large', 1200]] };
const swallow: Opt = { name: 'Swallow', required: true, min: 1, max: 1, choices: [['Pounded yam', 600], ['Eba', 0], ['Amala', 0], ['Semo', 0], ['Fufu', 300]] };
const sides: Opt = { name: 'Extras', required: false, min: 0, max: 3, choices: [['Fried plantain', 800], ['Moi moi', 700], ['Coleslaw', 600], ['Extra pepper sauce', 300]] };
const heat: Opt = { name: 'Spice level', required: false, min: 0, max: 1, choices: [['Mild', 0], ['Hot', 0], ['Fire', 0]] };

const MENU: { name: string; items: Item[] }[] = [
  { name: 'The House Signatures', items: [
    { name: 'White House Jollof', desc: 'Smoky party jollof cooked over open flame, served with sweet fried plantain and house pepper sauce.', price: 4500, tags: ['popular', 'chef'], featured: true, opts: [protein, portion, sides] },
    { name: 'Ofada & Ayamase', desc: 'Local ofada rice with the green designer stew: bleached palm oil, green peppers, assorted meat.', price: 5200, tags: ['spicy', 'chef'], featured: true, opts: [portion, heat] },
    { name: 'Peppered Goat Platter', desc: 'Slow-braised goat in a charred pepper glaze, finished with onions and thyme.', price: 6800, tags: ['spicy', 'popular'], featured: true, opts: [sides] },
    { name: 'Seafood Okra Royale', desc: 'Okra soup loaded with prawns, crab, calamari and smoked fish.', price: 7500, tags: ['chef'], featured: true, opts: [swallow] },
    { name: 'Half Roast Chicken', desc: 'Brined for a day, roasted with crushed pepper and lemon. Skin like glass.', price: 6500, tags: ['popular'], featured: true, opts: [sides] },
    { name: 'Garden Plate', desc: 'Grilled yam, sauteed vegetables, avocado, roasted peppers and tomato stew.', price: 3900, tags: ['veg'] },
  ] },
  { name: 'Rice & Grains', items: [
    { name: 'Smoky Fried Rice', desc: 'Curried fried rice with carrots, green beans and sweet corn.', price: 3800, tags: ['popular'], opts: [protein, portion] },
    { name: 'Coconut Rice', desc: 'Fragrant coconut-milk rice with crayfish and bell peppers.', price: 3600, opts: [protein, portion] },
    { name: 'Jollof Spaghetti', desc: 'Spaghetti tossed in jollof sauce with a crisp fried egg.', price: 3000, tags: ['spicy'], opts: [protein] },
    { name: 'Veggie Fried Rice', desc: 'Garden vegetables, spring onion and toasted sesame.', price: 3400, tags: ['veg'], opts: [portion] },
    { name: 'White Rice & Stew', desc: 'Steamed rice with deep tomato stew and your choice of protein.', price: 3300, opts: [protein] },
  ] },
  { name: 'Grills & Suya', items: [
    { name: 'Beef Suya', desc: 'Thin-sliced beef rubbed in yaji, grilled over charcoal with onions and tomato.', price: 3500, tags: ['spicy', 'popular'], opts: [heat] },
    { name: 'Chicken Suya', desc: 'Charcoal-grilled chicken strips in house yaji spice.', price: 3800, tags: ['spicy'], opts: [heat] },
    { name: 'Grilled Croaker', desc: 'Whole croaker marinated in herbs and chili, grilled and served with dodo.', price: 8000, tags: ['chef'] },
    { name: 'Asun', desc: 'Smoky peppered goat, chopped and flame-finished.', price: 4500, tags: ['spicy', 'popular'] },
    { name: 'Turkey Wings', desc: 'Sticky glazed turkey wings with pepper dust.', price: 5000 },
  ] },
  { name: 'Soups & Swallows', items: [
    { name: 'Egusi Soup', desc: 'Melon seed soup with spinach, stockfish and assorted meat.', price: 4200, tags: ['popular'], opts: [swallow] },
    { name: 'Efo Riro', desc: 'Rich spinach stew with locust beans and smoked fish.', price: 4200, opts: [swallow] },
    { name: 'Banga Soup', desc: 'Palm nut soup with catfish and fragrant spices.', price: 5000, opts: [swallow] },
    { name: 'Catfish Pepper Soup', desc: 'Light, peppery broth with fresh catfish and uziza.', price: 5500, tags: ['spicy'] },
    { name: 'Ogbono Soup', desc: 'Silky ogbono with ugu leaves and assorted meat.', price: 4300, opts: [swallow] },
  ] },
  { name: 'Sides & Small Chops', items: [
    { name: 'Fried Plantain', desc: 'Ripe plantain, caramelised at the edges.', price: 1200, tags: ['veg', 'popular'] },
    { name: 'Moi Moi', desc: 'Steamed bean pudding with egg and fish.', price: 1000 },
    { name: 'Small Chops Platter', desc: 'Spring rolls, samosa, puff-puff, chicken wings and dipping sauces.', price: 4800, tags: ['popular'] },
    { name: 'Puff-puff', desc: 'Warm, soft and dusted with sugar. Ten pieces.', price: 1500, tags: ['veg'] },
    { name: 'Coleslaw', desc: 'Crunchy and cool with a lemon dressing.', price: 1000, tags: ['veg'] },
  ] },
  { name: 'Drinks & Desserts', items: [
    { name: 'Zobo', desc: 'Chilled hibiscus infusion with ginger and pineapple.', price: 1500, tags: ['veg', 'popular'] },
    { name: 'Chapman', desc: 'The classic. Fanta, Sprite, grenadine, bitters, cucumber and orange.', price: 2200, tags: ['popular'] },
    { name: 'Fresh Pineapple Juice', desc: 'Pressed daily, no sugar added.', price: 2000, tags: ['veg'] },
    { name: 'Burnt Cheesecake', desc: 'Basque-style, caramelised top, creamy centre.', price: 3000, tags: ['chef'] },
    { name: 'Vanilla Ice Cream', desc: 'Two scoops with warm caramel.', price: 2000, tags: ['veg'] },
  ] },
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

async function main() {
  const email = (process.env.SEED_OWNER_EMAIL || 'owner@whitehouse.local').toLowerCase();
  let password = process.env.SEED_OWNER_PASSWORD;
  const generated = !password;
  if (!password) password = randomBytes(12).toString('base64url') + '#1';
  const existing = await prisma.adminUser.findUnique({ where: { email } });
  if (!existing) {
    await prisma.adminUser.create({
      data: { name: process.env.SEED_OWNER_NAME || 'White House Owner', email, role: 'OWNER', passwordHash: await argon2.hash(password, { type: argon2.argon2id }) },
    });
    console.log(`Created OWNER ${email}${generated ? `  password: ${password}  (change it after first login)` : ''}`);
  } else console.log(`Owner ${email} already exists, left unchanged.`);

  if ((await prisma.category.count()) > 0) { console.log('Menu already seeded, skipping.'); return; }
  let ci = 0;
  for (const c of MENU) {
    const cat = await prisma.category.create({ data: { name: c.name, slug: slug(c.name), sortOrder: ci++ } });
    let ii = 0;
    for (const it of c.items) {
      await prisma.menuItem.create({
        data: {
          categoryId: cat.id, name: it.name, slug: slug(it.name), description: it.desc, priceMinor: N(it.price),
          tags: it.tags ?? [], isFeatured: !!it.featured, sortOrder: ii++,
          optionGroups: { create: (it.opts ?? []).map((g, gi) => ({
            name: g.name, required: g.required, minSelect: g.min, maxSelect: g.max, sortOrder: gi,
            choices: { create: g.choices.map(([name, delta], k) => ({ name, priceDeltaMinor: N(delta), sortOrder: k })) },
          })) },
        },
      });
    }
  }
  console.log(`Seeded ${MENU.length} categories and ${MENU.reduce((s, c) => s + c.items.length, 0)} items.`);
  console.log('Add real photos in Admin > Menu. Set bank details in Admin > Settings.');
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
