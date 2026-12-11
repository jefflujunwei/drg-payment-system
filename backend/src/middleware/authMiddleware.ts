import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { v4 as uuid } from 'uuid';
import { env } from '../config/env';
import { getDb, toJson, nowStr } from '../db/adapter';

export interface AuthUser {
  userId: string;
  username: string;
  realName: string;
  roleId: string;
  roleCode: string;
  deptCode: string | null;
  doctorCode: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign(user, env.jwtSecret, { expiresIn: env.jwtExpiresIn as any });
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : queryToken;

  if (!token) {
    res.status(401).json({ code: 401, msg: '未登录或令牌已失效，请先登录' });
    return;
  }

  try {
    const decoded = jwt.verify(token, env.jwtSecret) as AuthUser;
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ code: 401, msg: '身份令牌无效或已过期' });
  }
}

export function requirePerm(permCode: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ code: 401, msg: '未认证请求' });
      return;
    }
    if (req.user.roleCode === 'super_admin' || req.user.roleCode === 'biz_role') {
      next();
      return;
    }
    const db = getDb();
    const row = await db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM sys_role_menu rm JOIN sys_menu m ON rm.menu_id = m.id WHERE rm.role_id = ? AND m.perm_code = ?`,
      [req.user.roleId, permCode]
    );
    if (!row || Number(row.cnt) === 0) {
      res.status(403).json({ code: 403, msg: `当前角色无权限执行该操作 (${permCode})` });
      return;
    }
    next();
  };
}

export async function recordAuditLog(
  req: Request,
  module: string,
  action: string,
  targetId: string | null,
  detail: unknown
): Promise<void> {
  try {
    const db = getDb();
    await db.execute(
      `INSERT INTO sys_audit_log (id,user_id,username,module,action,target_id,detail_json,ip_addr,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        `ALOG_${uuid().slice(0, 8).toUpperCase()}`,
        req.user?.userId || null,
        req.user?.username || 'system',
        module,
        action,
        targetId,
        toJson(detail),
        req.ip || '127.0.0.1',
        nowStr(),
      ]
    );
  } catch {
    // Non-blocking audit logging
  }
}
