import { db, pool } from '../models/db';

const BUSINESS_TYPES = [
  {
    slug: 'real_estate',
    name: 'Real Estate',
    qualifying_questions: [
      { key: 'intent', prompt: 'Are you looking to buy, sell, or rent a property?' },
      { key: 'budget', prompt: 'What is your approximate budget or price range?' },
      { key: 'location', prompt: 'Which city or neighborhood are you interested in?' },
      { key: 'timeline', prompt: 'When are you looking to make this move?' },
    ],
  },
  {
    slug: 'bakery',
    name: 'Bakery / Pastry Shop',
    qualifying_questions: [
      { key: 'occasion', prompt: 'What is the occasion? (e.g., birthday, wedding, corporate event)' },
      { key: 'guests', prompt: 'How many guests are you expecting?' },
      { key: 'dietary', prompt: 'Do you have any dietary restrictions or allergies we should know about?' },
      { key: 'delivery', prompt: 'Will you be picking up the order or do you need delivery?' },
    ],
  },
  {
    slug: 'healthcare',
    name: 'Healthcare / Clinic',
    qualifying_questions: [
      { key: 'service_type', prompt: 'Are you looking for a general consultation, specialist, or a specific procedure?' },
      { key: 'urgency', prompt: 'Is this urgent or can it be scheduled within the next few weeks?' },
      { key: 'insurance', prompt: 'Do you have health insurance? If so, which provider?' },
      { key: 'preferred_time', prompt: 'What days and times work best for you?' },
    ],
  },
  {
    slug: 'ecommerce',
    name: 'E-commerce / Online Store',
    qualifying_questions: [
      { key: 'product_interest', prompt: 'What type of product are you looking for?' },
      { key: 'budget', prompt: 'What is your budget range?' },
      { key: 'shipping_location', prompt: 'What country or region would we be shipping to?' },
    ],
  },
  {
    slug: 'legal',
    name: 'Legal / Law Firm',
    qualifying_questions: [
      { key: 'case_type', prompt: 'What type of legal matter do you need help with? (e.g., civil, criminal, family, corporate)' },
      { key: 'urgency', prompt: 'Is there an upcoming court date or deadline we should be aware of?' },
      { key: 'prior_representation', prompt: 'Have you worked with an attorney on this matter before?' },
    ],
  },
  {
    slug: 'custom',
    name: 'Custom',
    qualifying_questions: [],
  },
];

async function seed() {
  console.log('Seeding business types...');
  for (const bt of BUSINESS_TYPES) {
    await db.upsertBusinessType(bt);
    console.log(`  ✓ ${bt.name}`);
  }
  console.log('Seed complete.');
  await pool.end();
}

seed().catch(err => {
  console.error('Seed failed:', err);
  process.exit(1);
});
