import { initDb } from './adapter';
import { seedDatabase } from './seed';

async function main() {
  const force = process.argv.includes('--force');
  const db = await initDb();
  await seedDatabase(db, force);
  await db.close();
}

main().catch((err) => {
  console.error('[Seed] Failed:', err);
  process.exit(1);
});
