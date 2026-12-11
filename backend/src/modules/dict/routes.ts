import { Router } from 'express';
import { getDb, fromJson } from '../../db/adapter';
import { requireAuth } from '../../middleware/authMiddleware';

const router = Router();

router.get('/items', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { dictType } = req.query;
    const rows = dictType
      ? await db.query<any>('SELECT * FROM dict_item WHERE dict_type = ? ORDER BY sort_order ASC', [String(dictType)])
      : await db.query<any>('SELECT * FROM dict_item ORDER BY dict_type ASC, sort_order ASC');
    res.json({ code: 200, data: rows });
  } catch (err) {
    next(err);
  }
});

// ICD-10 Fuzzy Search with National CC/MCC Badges (Item 2)
router.get('/icd10', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const q = String(req.query.q || '').trim().toUpperCase();
    const rows = q
      ? await db.query<any>(
          `SELECT * FROM dict_icd10 WHERE UPPER(code) LIKE ? OR name LIKE ? OR UPPER(pinyin) LIKE ? LIMIT 30`,
          [`%${q}%`, `%${q}%`, `%${q}%`]
        )
      : await db.query<any>('SELECT * FROM dict_icd10 ORDER BY code ASC LIMIT 60');
    res.json({
      code: 200,
      data: rows.map((r) => ({
        ...r,
        excludeCodes: fromJson<string[]>(r.exclude_codes_json, []),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// ICD-9 Fuzzy Search + Smart Surgery Recommendation by Main Diagnosis (Item 2 / Contract 21)
router.get('/icd9', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const q = String(req.query.q || '').trim().toUpperCase();
    const mainDiagCode = String(req.query.mainDiagCode || '').trim().toUpperCase();
    let rows = q
      ? await db.query<any>(
          `SELECT * FROM dict_icd9 WHERE UPPER(code) LIKE ? OR name LIKE ? OR UPPER(pinyin) LIKE ? LIMIT 30`,
          [`%${q}%`, `%${q}%`, `%${q}%`]
        )
      : await db.query<any>('SELECT * FROM dict_icd9 ORDER BY code ASC LIMIT 50');

    const prefix = mainDiagCode.slice(0, 3);
    const enriched = rows.map((r) => {
      const prefixes = fromJson<string[]>(r.related_diag_prefixes_json, []);
      const recommended = prefix ? prefixes.includes(prefix) : false;
      return { ...r, relatedDiagPrefixes: prefixes, recommended };
    });
    enriched.sort((a, b) => Number(b.recommended) - Number(a.recommended));
    res.json({ code: 200, data: enriched });
  } catch (err) {
    next(err);
  }
});

router.get('/drg-catalog', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const q = String(req.query.q || '').trim();
    const mdc = String(req.query.mdc || '').trim();
    let sql = 'SELECT * FROM drg_catalog WHERE 1=1';
    const params: any[] = [];
    if (q) {
      sql += ' AND (drg_code LIKE ? OR drg_name LIKE ?)';
      params.push(`%${q}%`, `%${q}%`);
    }
    if (mdc) {
      sql += ' AND mdc_code = ?';
      params.push(mdc);
    }
    sql += ' ORDER BY drg_code ASC';
    const rows = await db.query<any>(sql, params);
    res.json({ code: 200, data: rows });
  } catch (err) {
    next(err);
  }
});

router.get('/org', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const [campuses, depts, medGroups, doctors] = await Promise.all([
      db.query<any>('SELECT * FROM sys_campus ORDER BY code ASC'),
      db.query<any>('SELECT * FROM sys_dept ORDER BY code ASC'),
      db.query<any>('SELECT * FROM sys_med_group ORDER BY code ASC'),
      db.query<any>('SELECT * FROM sys_doctor ORDER BY code ASC'),
    ]);
    res.json({ code: 200, data: { campuses, depts, medGroups, doctors } });
  } catch (err) {
    next(err);
  }
});

export default router;
