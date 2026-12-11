import { env } from './config/env';
import { initDb } from './db/adapter';
import { cache } from './db/cache';
import { seedDatabase } from './db/seed';
import { createApp } from './app';

async function bootstrap() {
  const db = await initDb();
  await seedDatabase(db, false);
  await cache.init();

  const app = createApp();
  const server = app.listen(env.port, '0.0.0.0', () => {
    console.log('===============================================================');
    console.log(`  疾病诊断相关分组（DRG）支付管理系统 V1.0 后端服务已启动`);
    console.log(`  监听地址: http://0.0.0.0:${env.port}`);
    console.log(`  数据库模式: ${env.dbType.toUpperCase()} | Redis: ${env.redis.enabled ? 'ENABLED' : 'MEMORY_FALLBACK'}`);
    console.log(`  万达6001实时接口: POST http://localhost:${env.port}/zfjg/prior/drgyjpt`);
    console.log('===============================================================');
  });

  const shutdown = async () => {
    console.log('\n[Server] Shutting down gracefully...');
    server.close(async () => {
      await cache.close();
      await db.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[Bootstrap] Fatal error:', err);
  process.exit(1);
});
