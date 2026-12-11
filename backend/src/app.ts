import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import fs from 'fs';
import path from 'path';
import authRoutes from './modules/auth/routes';
import dictRoutes from './modules/dict/routes';
import drgOpsRoutes, { handleWandaPriorApi } from './modules/drgOps/routes';
import emrQcRoutes from './modules/emrQc/routes';
import setlQcRoutes from './modules/setlQc/routes';
import setlUploadRoutes from './modules/setlUpload/routes';
import smartAuditRoutes from './modules/smartAudit/routes';
import { env } from './config/env';

export function createApp() {
  const app = express();

  app.use(helmet({ crossOriginResourcePolicy: false, contentSecurityPolicy: false }));
  app.use(cors());
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Health & Version Info
  app.get('/api/health', (_req, res) => {
    res.json({
      code: 200,
      status: 'ok',
      software: '疾病诊断相关分组（DRG）支付管理系统',
      version: 'V1.0',
      hospital: '中国人民解放军海军军医大学第三附属医院',
      dbType: env.dbType,
      redisEnabled: env.redis.enabled,
      timestamp: new Date().toISOString(),
    });
  });

  // Wanda Standard Real-Time Interface 6001 (No JWT required for direct HIS/EMR integration simulation)
  app.post('/zfjg/prior/drgyjpt', handleWandaPriorApi);
  app.post('/zfjg/prior/dipyjpt', handleWandaPriorApi);

  // Core Business Modules
  app.use('/api/auth', authRoutes);
  app.use('/api/dict', dictRoutes);
  app.use('/api/drg', drgOpsRoutes);
  app.use('/api/emr-qc', emrQcRoutes);
  app.use('/api/setl-qc', setlQcRoutes);
  app.use('/api/setl-upload', setlUploadRoutes);
  app.use('/api/smart-audit', smartAuditRoutes);

  // Optional static SPA hosting when frontend/dist is built (enables zero-Nginx single-port local demo)
  const frontendDist = path.resolve(process.cwd(), '../frontend/dist');
  if (fs.existsSync(path.join(frontendDist, 'index.html'))) {
    app.use(express.static(frontendDist));
    app.get(/^(?!\/api\/|\/zfjg\/).*/, (_req, res) => {
      res.sendFile(path.join(frontendDist, 'index.html'));
    });
  }

  // 404 Handler
  app.use((req, res) => {
    res.status(404).json({ code: 404, msg: `接口路径不存在: ${req.method} ${req.originalUrl}` });
  });

  // Unified Error Handler
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[API Error]', err);
    const status = Number(err?.status || 500);
    res.status(status >= 400 && status < 600 ? status : 500).json({
      code: status >= 400 && status < 600 ? status : 500,
      msg: err?.message || '服务器内部错误',
    });
  });

  return app;
}
