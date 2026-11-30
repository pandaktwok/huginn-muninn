import { Request, Response, NextFunction } from 'express';
import { projectExists, runInProject } from '../prismaClient.js';

// O Google volta para esta rota sem cabeçalhos; o projeto vem dentro do "state" assinado.
const WITHOUT_PROJECT = ['/admin/settings/drive/oauth/callback', '/health'];

/**
 * Descobre de qual projeto é a requisição (cabeçalho X-Project, ou ?p= nos links públicos)
 * e executa o restante dela com o banco desse projeto.
 */
export function withProject(req: Request, res: Response, next: NextFunction) {
  if (WITHOUT_PROJECT.includes(req.path)) return next();
  const slug = String(req.headers['x-project'] || req.query.p || '');
  if (!projectExists(slug)) {
    return res.status(404).json({ error: 'Projeto não encontrado. Abra o aplicativo pela tela inicial.' });
  }
  runInProject(slug, next);
}
