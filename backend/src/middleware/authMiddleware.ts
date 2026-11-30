import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { ENV } from '../config/env.js';
import { currentProject, prisma } from '../prismaClient.js';

export interface AuthRequest extends Request {
  user?: {
    id: string;
    email: string;
    role: 'ADMIN' | 'TEACHER';
    mustChangePassword: boolean;
  };
}

export const authenticateToken = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Token de autenticação não fornecido' });
  }

  try {
    const decoded = jwt.verify(token, ENV.JWT_SECRET) as any;
    // A sessão vale só para o projeto em que foi aberta.
    if (decoded.project !== currentProject()) {
      return res.status(403).json({ error: 'Sessão de outro projeto. Abra o aplicativo pela tela inicial.' });
    }
    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: { id: true, email: true, isActive: true },
    });

    if (!user) {
      return res.status(401).json({ error: 'Usuário não encontrado' });
    }
    if (user.isActive === false) {
      return res.status(403).json({ error: 'Acesso desativado' });
    }

    // O papel vem da entrada escolhida no Janus (administração ou colaborador), não do cadastro:
    // a mesma pessoa pode administrar o projeto e também atuar nele como colaboradora.
    req.user = {
      id: user.id,
      email: user.email,
      role: decoded.role === 'ADMIN' ? 'ADMIN' : 'TEACHER',
      mustChangePassword: false,
    };
    next();
  } catch (err) {
    return res.status(403).json({ error: 'Token de autenticação inválido ou expirado' });
  }
};

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (req.user?.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Acesso restrito a Administradores' });
  }
  next();
};
