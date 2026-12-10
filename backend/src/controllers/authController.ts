import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { prisma, projectExists, runInProject } from '../prismaClient.js';
import { ENV } from '../config/env.js';
import { getProjectInfo } from '../services/settingsService.js';
import { AuthRequest } from '../middleware/authMiddleware.js';

/**
 * O login é do Janus. Este app não guarda senha de ninguém: ele recebe do Janus um
 * passe assinado e de curta duração, dizendo quem é a pessoa, em qual projeto e com
 * qual papel, e troca esse passe por uma sessão própria.
 */

const PASTEL_COLORS = ['#FF85A1', '#FFB074', '#3D8A7E', '#8F94FB', '#FFD166', '#4E9F8E', '#FA7268', '#A5A6F6'];
const ADMIN_COLOR = '#2468A8';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const digits = (doc: string) => String(doc || '').replace(/\D/g, '');

/**
 * Garante que a pessoa vinda do Janus exista no banco do projeto atual (a chave é o CPF/CNPJ).
 * No cadastro, quem é colaborador fica como TEACHER para aparecer nas listas de colaboradores,
 * mesmo que também entre como administrador.
 */
export async function upsertJanusUser(input: { doc: string; name: string; role: 'ADMIN' | 'TEACHER'; phone?: string; email?: string }) {
  const cpf = digits(input.doc);
  const name = input.name.trim();
  if (cpf.length !== 11 && cpf.length !== 14) throw new Error('CPF/CNPJ inválido');
  if (!name) throw new Error('Nome obrigatório');

  const existing = await prisma.user.findUnique({ where: { cpf } });
  // E-mail do cadastro do Janus (sai na capa do relatório). A coluna é única: se outra pessoa já usa
  // esse e-mail, fica o endereço interno.
  const wanted = String(input.email || '').trim().toLowerCase();
  let email = `${cpf}@janus.local`;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(wanted)) {
    const other = await prisma.user.findFirst({ where: { email: wanted, NOT: { cpf } } });
    if (!other) email = wanted;
  }
  if (existing) {
    const role = input.role === 'TEACHER' ? 'TEACHER' : existing.role;
    return prisma.user.update({
      where: { id: existing.id },
      data: { name, initialAvatar: getInitials(name), role, isActive: true, phone: input.phone || existing.phone, email },
    });
  }
  return prisma.user.create({
    data: {
      name,
      cpf,
      phone: input.phone || null,
      email,
      password: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10), // ninguém entra por senha
      role: input.role,
      mustChangePassword: false,
      avatarColor: input.role === 'ADMIN' ? ADMIN_COLOR : PASTEL_COLORS[Math.floor(Math.random() * PASTEL_COLORS.length)],
      initialAvatar: getInitials(name),
    },
  });
}

/** Troca o passe do Janus por uma sessão do app. Rota pública: a segurança é a assinatura do passe. */
export const janusLogin = async (req: Request, res: Response) => {
  let pass: any;
  try {
    pass = jwt.verify(String(req.body?.token || ''), ENV.JANUS_SHARED_SECRET, {
      algorithms: ['HS256'],
      audience: 'app-base',
      issuer: 'janus',
    });
  } catch {
    return res.status(401).json({ error: 'Entrada inválida ou expirada. Abra o aplicativo de novo pela tela inicial.' });
  }
  if (!projectExists(pass.project)) {
    return res.status(404).json({ error: 'Projeto não encontrado.' });
  }
  const role: 'ADMIN' | 'TEACHER' = pass.role === 'ADMIN' ? 'ADMIN' : 'TEACHER';

  try {
    // No cadastro, só vira colaborador quem é colaborador do projeto. Quem administra e entra pela
    // porta de colaborador para conferir o app continua como administrador no cadastro.
    const stored: 'ADMIN' | 'TEACHER' = role === 'TEACHER' && pass.member !== false ? 'TEACHER' : 'ADMIN';
    const user = await runInProject(pass.project, () =>
      upsertJanusUser({ doc: pass.doc, name: pass.name, role: stored, phone: pass.phone, email: pass.email }),
    );
    const info = await runInProject(pass.project, () => getProjectInfo());
    const token = jwt.sign({ id: user.id, role, project: pass.project }, ENV.JWT_SECRET, { expiresIn: '7d' });
    return res.json({
      token,
      project: { slug: pass.project, name: pass.projectName || info.name || pass.project, logo: info.logo },
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        cpf: user.cpf,
        role,
        mustChangePassword: false,
        avatarColor: role === 'ADMIN' ? ADMIN_COLOR : user.avatarColor,
        initialAvatar: user.initialAvatar || getInitials(user.name),
      },
    });
  } catch (error) {
    console.error('Erro na entrada pelo Janus:', error);
    return res.status(500).json({ error: 'Erro interno ao abrir o aplicativo' });
  }
};

export const getUsers = async (req: AuthRequest, res: Response) => {
  try {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        cpf: true,
        phone: true,
        role: true,
        mustChangePassword: true,
        avatarColor: true,
        initialAvatar: true,
        createdAt: true,
        isActive: true,
        teacherSchools: {
          include: {
            school: true,
          },
        },
      },
      orderBy: { name: 'asc' },
    });

    return res.json(users);
  } catch (error) {
    console.error('Error fetching users:', error);
    return res.status(500).json({ error: 'Erro ao buscar usuários' });
  }
};

/** Troca os locais de um colaborador (usado pelo painel do app e pelo Janus). */
export async function setUserSchools(userId: string, schoolIds: string[]) {
  await prisma.teacherSchool.deleteMany({ where: { teacherId: userId } });
  if (schoolIds.length > 0) {
    await prisma.teacherSchool.createMany({
      data: schoolIds.map((schoolId) => ({ teacherId: userId, schoolId })),
    });
  }
}

export const updateUserSchools = async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const { schoolIds } = req.body;

  if (!Array.isArray(schoolIds)) {
    return res.status(400).json({ error: 'schoolIds deve ser um array de IDs' });
  }

  try {
    await setUserSchools(id, schoolIds);
    return res.json({ message: 'Vínculos de locais atualizados com sucesso!' });
  } catch (error) {
    console.error('Error updating user schools:', error);
    return res.status(500).json({ error: 'Erro ao atualizar vínculos de locais' });
  }
};

// Quantos registros o usuário tem (para o popup de confirmação).
export const getUserImpact = async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  try {
    const [sessions, reports, rehearsals, events] = await Promise.all([
      prisma.attendanceSession.count({ where: { teacherId: id } }),
      prisma.monthlyReport.count({ where: { teacherId: id } }),
      prisma.rehearsalPhoto.count({ where: { teacherId: id } }),
      prisma.eventSession.count({ where: { teacherId: id } }),
    ]);
    return res.json({ sessions, reports, rehearsals, events, hasHistory: sessions + reports + rehearsals + events > 0 });
  } catch (error) {
    return res.status(500).json({ error: 'Erro ao consultar histórico' });
  }
};
