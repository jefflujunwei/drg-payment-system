import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { v4 as uuid } from 'uuid';
import { getDb, nowStr } from '../../db/adapter';
import { requireAuth, requirePerm, signToken, recordAuditLog } from '../../middleware/authMiddleware';

const router = Router();

// Login (supports drg_test / WsWonders.300168 and all RBAC roles)
router.post('/login', async (req, res, next) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      res.status(400).json({ code: 400, msg: '请输入账号和密码' });
      return;
    }
    const db = getDb();
    const user = await db.queryOne<any>('SELECT * FROM sys_user WHERE username = ?', [String(username).trim()]);
    if (!user || Number(user.status) !== 1) {
      res.status(401).json({ code: 401, msg: '账号不存在或已被停用' });
      return;
    }
    const ok = bcrypt.compareSync(String(password), user.password_hash);
    if (!ok) {
      res.status(401).json({ code: 401, msg: '账号或密码错误' });
      return;
    }

    const now = nowStr();
    await db.execute('UPDATE sys_user SET last_login_at = ? WHERE id = ?', [now, user.id]);

    const authUser = {
      userId: user.id,
      username: user.username,
      realName: user.real_name,
      roleId: user.role_id,
      roleCode: user.role_code,
      deptCode: user.dept_code,
      doctorCode: user.doctor_code,
    };
    const token = signToken(authUser);

    const menus = await db.query<any>(
      `SELECT m.* FROM sys_menu m JOIN sys_role_menu rm ON rm.menu_id = m.id WHERE rm.role_id = ? AND m.status = 1 ORDER BY m.sort_order ASC`,
      [user.role_id]
    );
    const role = await db.queryOne<any>('SELECT * FROM sys_role WHERE id = ?', [user.role_id]);

    req.user = authUser;
    await recordAuditLog(req, 'auth', 'login', user.id, { username: user.username, role: user.role_code });

    res.json({
      code: 200,
      msg: '登录成功',
      data: {
        token,
        user: { ...authUser, roleName: role?.name || user.role_code, phone: user.phone, email: user.email },
        menus,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Profile & current menus
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const user = await db.queryOne<any>('SELECT id,username,real_name,role_id,role_code,dept_code,doctor_code,phone,email,last_login_at FROM sys_user WHERE id = ?', [req.user!.userId]);
    const role = await db.queryOne<any>('SELECT * FROM sys_role WHERE id = ?', [req.user!.roleId]);
    const menus = await db.query<any>(
      `SELECT m.* FROM sys_menu m JOIN sys_role_menu rm ON rm.menu_id = m.id WHERE rm.role_id = ? AND m.status = 1 ORDER BY m.sort_order ASC`,
      [req.user!.roleId]
    );
    res.json({ code: 200, data: { user, role, menus } });
  } catch (err) {
    next(err);
  }
});

// --- Item 48: RBAC 角色菜单管理 (Role + Independent Menu Management) ---
router.get('/roles', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const roles = await db.query<any>('SELECT * FROM sys_role ORDER BY created_at ASC');
    const links = await db.query<any>('SELECT role_id, menu_id FROM sys_role_menu');
    const linkMap = new Map<string, string[]>();
    for (const l of links) {
      const arr = linkMap.get(l.role_id) || [];
      arr.push(l.menu_id);
      linkMap.set(l.role_id, arr);
    }
    res.json({
      code: 200,
      data: roles.map((r) => ({ ...r, menuIds: linkMap.get(r.id) || [] })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/roles', requireAuth, requirePerm('sys:roles'), async (req, res, next) => {
  try {
    const db = getDb();
    const { code, name, description, data_scope = 'all', menuIds = [] } = req.body || {};
    if (!code || !name) {
      res.status(400).json({ code: 400, msg: '角色编码和名称不能为空' });
      return;
    }
    const id = `ROLE_${uuid().slice(0, 6).toUpperCase()}`;
    const now = nowStr();
    await db.transaction(async () => {
      await db.execute(
        `INSERT INTO sys_role (id,code,name,description,data_scope,status,created_at) VALUES (?,?,?,?,?,1,?)`,
        [id, code, name, description || '', data_scope, now]
      );
      for (const mid of menuIds as string[]) {
        await db.execute(`INSERT INTO sys_role_menu (id,role_id,menu_id) VALUES (?,?,?)`, [`RM_${uuid().slice(0, 8)}`, id, mid]);
      }
    });
    await recordAuditLog(req, 'rbac', 'create_role', id, { code, name, menuCount: menuIds.length });
    res.json({ code: 200, msg: '角色创建成功', data: { id, code, name } });
  } catch (err) {
    next(err);
  }
});

router.put('/roles/:id', requireAuth, requirePerm('sys:roles'), async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { name, description, data_scope, status, menuIds } = req.body || {};
    await db.transaction(async () => {
      await db.execute(
        `UPDATE sys_role SET name = COALESCE(?, name), description = COALESCE(?, description), data_scope = COALESCE(?, data_scope), status = COALESCE(?, status) WHERE id = ?`,
        [name ?? null, description ?? null, data_scope ?? null, status ?? null, id]
      );
      if (Array.isArray(menuIds)) {
        await db.execute('DELETE FROM sys_role_menu WHERE role_id = ?', [id]);
        for (const mid of menuIds) {
          await db.execute(`INSERT INTO sys_role_menu (id,role_id,menu_id) VALUES (?,?,?)`, [`RM_${uuid().slice(0, 8)}`, id, mid]);
        }
      }
    });
    await recordAuditLog(req, 'rbac', 'update_role', id, { name, menuCount: Array.isArray(menuIds) ? menuIds.length : undefined });
    res.json({ code: 200, msg: '角色权限已更新' });
  } catch (err) {
    next(err);
  }
});

router.delete('/roles/:id', requireAuth, requirePerm('sys:roles'), async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    if (id === 'ROLE_ADMIN' || id === 'ROLE_BIZ') {
      res.status(400).json({ code: 400, msg: '系统内置默认角色不可删除' });
      return;
    }
    await db.execute('DELETE FROM sys_role_menu WHERE role_id = ?', [id]);
    await db.execute('DELETE FROM sys_role WHERE id = ?', [id]);
    res.json({ code: 200, msg: '角色已删除' });
  } catch (err) {
    next(err);
  }
});

// Independent Menu Management
router.get('/menus', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const menus = await db.query<any>('SELECT * FROM sys_menu ORDER BY sort_order ASC');
    res.json({ code: 200, data: menus });
  } catch (err) {
    next(err);
  }
});

router.post('/menus', requireAuth, requirePerm('sys:roles'), async (req, res, next) => {
  try {
    const db = getDb();
    const { parent_id = null, code, name, path: menuPath, icon = 'Menu', menu_type = 'menu', perm_code = '', module_key = 'system', sort_order = 99 } = req.body || {};
    if (!code || !name) {
      res.status(400).json({ code: 400, msg: '菜单编码和名称不能为空' });
      return;
    }
    const id = `M_${uuid().slice(0, 6).toUpperCase()}`;
    await db.execute(
      `INSERT INTO sys_menu (id,parent_id,code,name,path,icon,menu_type,perm_code,module_key,sort_order,visible,status) VALUES (?,?,?,?,?,?,?,?,?,?,1,1)`,
      [id, parent_id, code, name, menuPath || '', icon, menu_type, perm_code, module_key, sort_order]
    );
    await recordAuditLog(req, 'rbac', 'create_menu', id, { code, name });
    res.json({ code: 200, msg: '菜单新增成功', data: { id, code, name } });
  } catch (err) {
    next(err);
  }
});

router.put('/menus/:id', requireAuth, requirePerm('sys:roles'), async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { name, path: menuPath, icon, sort_order, visible, status, perm_code } = req.body || {};
    await db.execute(
      `UPDATE sys_menu SET name = COALESCE(?, name), path = COALESCE(?, path), icon = COALESCE(?, icon), sort_order = COALESCE(?, sort_order), visible = COALESCE(?, visible), status = COALESCE(?, status), perm_code = COALESCE(?, perm_code) WHERE id = ?`,
      [name ?? null, menuPath ?? null, icon ?? null, sort_order ?? null, visible ?? null, status ?? null, perm_code ?? null, id]
    );
    res.json({ code: 200, msg: '菜单已更新' });
  } catch (err) {
    next(err);
  }
});

router.delete('/menus/:id', requireAuth, requirePerm('sys:roles'), async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    await db.execute('DELETE FROM sys_role_menu WHERE menu_id = ?', [id]);
    await db.execute('DELETE FROM sys_menu WHERE id = ?', [id]);
    res.json({ code: 200, msg: '菜单已删除' });
  } catch (err) {
    next(err);
  }
});

// --- Item 49: 用户管理 (RBAC User Management) ---
router.get('/users', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { keyword, roleCode } = req.query;
    let sql = `SELECT u.id,u.username,u.real_name,u.role_id,u.role_code,r.name AS role_name,u.dept_code,u.doctor_code,u.phone,u.email,u.status,u.last_login_at,u.created_at FROM sys_user u LEFT JOIN sys_role r ON u.role_id = r.id WHERE 1=1`;
    const params: any[] = [];
    if (keyword) {
      sql += ` AND (u.username LIKE ? OR u.real_name LIKE ? OR u.phone LIKE ?)`;
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
    }
    if (roleCode) {
      sql += ` AND u.role_code = ?`;
      params.push(String(roleCode));
    }
    sql += ' ORDER BY u.created_at ASC';
    const users = await db.query<any>(sql, params);
    res.json({ code: 200, data: users });
  } catch (err) {
    next(err);
  }
});

router.post('/users', requireAuth, requirePerm('sys:users'), async (req, res, next) => {
  try {
    const db = getDb();
    const { username, password = 'Drg@2026', real_name, role_id, dept_code = null, doctor_code = null, phone = '', email = '' } = req.body || {};
    if (!username || !real_name || !role_id) {
      res.status(400).json({ code: 400, msg: '用户名、姓名和角色为必填项' });
      return;
    }
    const role = await db.queryOne<any>('SELECT * FROM sys_role WHERE id = ?', [role_id]);
    if (!role) {
      res.status(400).json({ code: 400, msg: '指定的角色不存在' });
      return;
    }
    const id = `USR_${uuid().slice(0, 6).toUpperCase()}`;
    const hash = bcrypt.hashSync(String(password), 8);
    await db.execute(
      `INSERT INTO sys_user (id,username,password_hash,real_name,role_id,role_code,dept_code,doctor_code,phone,email,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,1,?)`,
      [id, username, hash, real_name, role.id, role.code, dept_code, doctor_code, phone, email, nowStr()]
    );
    await recordAuditLog(req, 'rbac', 'create_user', id, { username, role: role.code });
    res.json({ code: 200, msg: '用户创建成功', data: { id, username, real_name, role_code: role.code } });
  } catch (err) {
    next(err);
  }
});

router.put('/users/:id', requireAuth, requirePerm('sys:users'), async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { real_name, role_id, dept_code, doctor_code, phone, email, status, password } = req.body || {};
    let roleCode: string | null = null;
    if (role_id) {
      const role = await db.queryOne<any>('SELECT code FROM sys_role WHERE id = ?', [role_id]);
      roleCode = role?.code || null;
    }
    await db.execute(
      `UPDATE sys_user SET real_name = COALESCE(?, real_name), role_id = COALESCE(?, role_id), role_code = COALESCE(?, role_code), dept_code = COALESCE(?, dept_code), doctor_code = COALESCE(?, doctor_code), phone = COALESCE(?, phone), email = COALESCE(?, email), status = COALESCE(?, status) WHERE id = ?`,
      [real_name ?? null, role_id ?? null, roleCode, dept_code ?? null, doctor_code ?? null, phone ?? null, email ?? null, status ?? null, id]
    );
    if (password) {
      await db.execute('UPDATE sys_user SET password_hash = ? WHERE id = ?', [bcrypt.hashSync(String(password), 8), id]);
    }
    await recordAuditLog(req, 'rbac', 'update_user', id, { real_name, role_id, status });
    res.json({ code: 200, msg: '用户信息已更新' });
  } catch (err) {
    next(err);
  }
});

router.delete('/users/:id', requireAuth, requirePerm('sys:users'), async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    if (id === 'USR01' || id === 'USR02') {
      res.status(400).json({ code: 400, msg: '测试核心账号或内置管理员不可删除' });
      return;
    }
    await db.execute('DELETE FROM sys_user WHERE id = ?', [id]);
    res.json({ code: 200, msg: '用户已注销删除' });
  } catch (err) {
    next(err);
  }
});

router.get('/audit-logs', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const limit = Math.min(200, Number(req.query.limit || 50));
    const logs = await db.query<any>('SELECT * FROM sys_audit_log ORDER BY created_at DESC LIMIT ?', [limit]);
    res.json({ code: 200, data: logs });
  } catch (err) {
    next(err);
  }
});

export default router;
