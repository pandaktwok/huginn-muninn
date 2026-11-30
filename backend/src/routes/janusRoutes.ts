import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { ENV } from '../config/env.js';
import { ensureProject, isValidSlug, prisma, projectExists, runInProject } from '../prismaClient.js';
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
  const members: { doc: string; name: string; phone?: string }[] = Array.isArray(req.body?.members) ? req.body.members : [];
  try {
    const docs: string[] = [];
    for (const m of members) {
      const u = await upsertJanusUser({ doc: m.doc, name: m.name, role: 'TEACHER', phone: m.phone });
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
