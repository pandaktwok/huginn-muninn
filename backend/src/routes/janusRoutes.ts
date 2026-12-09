import express, { Router, Request, Response, NextFunction } from 'express';
import fs from 'fs';
import { pipeline } from 'stream/promises';
import crypto from 'crypto';
import { ENV } from '../config/env.js';
import { ensureProject, isValidSlug, listProjects, prisma, projectExists, removeProject, replaceProjectDb, runInProject, snapshotProject } from '../prismaClient.js';
import { googleDriveService } from '../services/googleDriveService.js';
import { triggerSync } from '../services/driveSyncService.js';
import { AuthRequest } from '../middleware/authMiddleware.js';
import { janusLogin, setUserSchools, upsertJanusUser } from '../controllers/authController.js';
import { createSchool, deleteSchool, getSchools, updateSchool } from '../controllers/schoolController.js';
import { setSetting, getSetting } from '../services/settingsService.js';
import { buildPeriodStats, parsePeriod } from '../services/periodStats.js';

/**
 * Rotas usadas pelo Janus, de servidor para servidor, para criar e configurar projetos,
 * cadastrar locais e manter os colaboradores. Autorizadas pelo segredo compartilhado.
 */
const router = Router();

// Troca do passe por sessão: chamada pelo navegador, protegida pela assinatura do passe.
router.post('/entrar', janusLogin);

function sharedSecret(req: Request, res: Response, next: NextFunction) {
  const given = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer /, ''));
  const expected = Buffer.from(ENV.JANUS_SHARED_SECRET);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return res.status(401).json({ error: 'Não autorizado' });
  }
  next();
}
router.use(sharedSecret);

const fail = (res: Response, e: unknown, status = 500) =>
  res.status(status).json({ error: (e as Error).message || 'Erro interno' });

/** Cria o projeto (banco próprio) se não existir e grava a configuração enviada pelo Janus. */
router.put('/projects/:slug', async (req, res) => {
  const { slug } = req.params;
  if (!isValidSlug(slug)) return res.status(400).json({ error: 'Identificador de projeto inválido' });
  try {
    const created = !projectExists(slug);
    ensureProject(slug);
    await runInProject(slug, async () => {
      const old = await getSetting('project.config');
      await setSetting('project.config', JSON.stringify({ ...(old ? JSON.parse(old) : {}), ...(req.body || {}) }));
    });
    return res.json({ slug, created });
  } catch (e) {
    console.error('Erro ao criar projeto:', e);
    return fail(res, e);
  }
});

/** Lista dos projetos que existem neste app (para o backup completo do Janus). */
router.get('/projects', (_req, res) => res.json({ projects: listProjects() }));

/**
 * Restaura o banco de um projeto a partir do backup (corpo binário, SQLite).
 * Fica antes da checagem de existência porque, depois de zerar, o projeto não existe mais.
 */
router.put('/projects/:slug/backup', express.raw({ type: 'application/octet-stream', limit: '2gb' }), async (req, res) => {
  const { slug } = req.params;
  if (!isValidSlug(slug)) return res.status(400).json({ error: 'Identificador de projeto inválido' });
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ error: 'Backup vazio' });
  try {
    await replaceProjectDb(slug, req.body);
    googleDriveService.reset();
    return res.json({ ok: true, slug, bytes: req.body.length });
  } catch (e) {
    console.error('Erro ao restaurar projeto:', e);
    return fail(res, e, 400);
  }
});

/** Apaga o projeto inteiro. Só o Janus chama, ao zerar tudo antes de restaurar um backup. */
router.delete('/projects/:slug', async (req, res) => {
  const { slug } = req.params;
  if (!isValidSlug(slug)) return res.status(400).json({ error: 'Identificador de projeto inválido' });
  try {
    await removeProject(slug);
    return res.json({ ok: true });
  } catch (e) {
    return fail(res, e);
  }
});

// Daqui para baixo, tudo acontece dentro do banco do projeto, com poderes de administração.
router.use('/projects/:slug', (req: AuthRequest, res, next) => {
  if (!projectExists(req.params.slug)) return res.status(404).json({ error: 'Projeto não encontrado' });
  req.user = { id: 'janus', email: '', role: 'ADMIN', mustChangePassword: false };
  runInProject(req.params.slug, next);
});

router.get('/projects/:slug', async (_req, res) => {
  const raw = await getSetting('project.config');
  return res.json(raw ? JSON.parse(raw) : {});
});

/** Estatísticas de um período (?de=AAAA-MM-DD&ate=AAAA-MM-DD; sem datas, tudo). */
router.get('/projects/:slug/estatisticas', async (req, res) => {
  const de = req.query.de ? String(req.query.de) : undefined;
  const ate = req.query.ate ? String(req.query.ate) : undefined;
  try {
    parsePeriod(de, ate);
  } catch (e) {
    return fail(res, e, 400);
  }
  try {
    return res.json(await buildPeriodStats(de, ate));
  } catch (e) {
    console.error('Erro nas estatísticas do projeto:', e);
    return fail(res, e);
  }
});

/** Cópia do banco do projeto, para o backup completo feito no Janus. */
router.get('/projects/:slug/backup', async (req, res) => {
  let tmp = '';
  try {
    tmp = await snapshotProject(req.params.slug);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', String(fs.statSync(tmp).size));
    await pipeline(fs.createReadStream(tmp), res);
  } catch (e) {
    if (!res.headersSent) return fail(res, e);
  } finally {
    if (tmp) fs.rmSync(tmp, { force: true });
  }
});

/** Google Drive configurado uma vez no Janus e enviado a cada programa. */
router.put('/projects/:slug/drive', async (req, res) => {
  const b = req.body || {};
  try {
    await googleDriveService.saveFromJanus({
      mode: b.mode === 'service_account' ? 'service_account' : 'oauth',
      clientId: b.clientId,
      clientSecret: b.clientSecret,
      refreshToken: b.refreshToken,
      email: b.email,
      serviceAccountJson: b.serviceAccountJson,
      rootFolderId: String(b.rootFolderId || ''),
      basePath: Array.isArray(b.basePath) ? b.basePath : [],
    });
    const test = await googleDriveService.testConnection();
    if (test.ok) triggerSync();
    return res.json(test);
  } catch (e) {
    return fail(res, e, 400);
  }
});

/** Depois de o Drive ser apagado: marca todas as fotos como não enviadas e manda de novo. */
router.post('/projects/:slug/drive/reenviar', async (_req, res) => {
  const where = { photoUrl: { startsWith: 'data:' } };
  const [a, b] = await Promise.all([
    prisma.rehearsalPhoto.updateMany({ where, data: { googleDriveFileId: null } }),
    prisma.eventPhoto.updateMany({ where, data: { googleDriveFileId: null } }),
  ]);
  triggerSync();
  return res.json({ ok: true, fotos: a.count + b.count });
});

router.delete('/projects/:slug/drive', async (_req, res) => {
  await googleDriveService.disconnect();
  return res.json({ ok: true });
});

// Locais (tabela School)
router.get('/projects/:slug/locais', getSchools);
router.post('/projects/:slug/locais', createSchool);
router.put('/projects/:slug/locais/:id', updateSchool);
router.delete('/projects/:slug/locais/:id', deleteSchool);

// Colaboradores do projeto e os locais de cada um
router.get('/projects/:slug/colaboradores', async (_req, res) => {
  const users = await prisma.user.findMany({
    where: { role: 'TEACHER' },
    select: { cpf: true, name: true, isActive: true, teacherSchools: { select: { schoolId: true } } },
    orderBy: { name: 'asc' },
  });
  return res.json(
    users.map((u) => ({ doc: u.cpf, name: u.name, active: u.isActive, localIds: u.teacherSchools.map((t) => t.schoolId) })),
  );
});

/** Recebe a lista completa de colaboradores do projeto: cria quem falta e desativa quem saiu. */
router.put('/projects/:slug/colaboradores', async (req, res) => {
  const members: { doc: string; name: string; phone?: string; email?: string }[] = Array.isArray(req.body?.members) ? req.body.members : [];
  try {
    const docs: string[] = [];
    for (const m of members) {
      const u = await upsertJanusUser({ doc: m.doc, name: m.name, role: 'TEACHER', phone: m.phone, email: m.email });
      docs.push(u.cpf!);
    }
    // Quem saiu não é apagado, para o histórico de atendimentos continuar valendo.
    await prisma.user.updateMany({ where: { role: 'TEACHER', cpf: { notIn: docs } }, data: { isActive: false } });
    return res.json({ ok: true, total: docs.length });
  } catch (e) {
    return fail(res, e, 400);
  }
});

router.put('/projects/:slug/colaboradores/:doc/locais', async (req, res) => {
  const localIds: string[] = Array.isArray(req.body?.localIds) ? req.body.localIds : [];
  const user = await prisma.user.findUnique({ where: { cpf: req.params.doc.replace(/\D/g, '') } });
  if (!user) return res.status(404).json({ error: 'Colaborador não encontrado neste projeto' });
  try {
    await setUserSchools(user.id, localIds);
    return res.json({ ok: true });
  } catch (e) {
    return fail(res, e, 400);
  }
});

export default router;
