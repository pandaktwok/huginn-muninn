import { PrismaClient } from '@prisma/client';
import { AsyncLocalStorage } from 'async_hooks';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

/**
 * Um código, vários projetos: cada projeto tem o seu próprio banco SQLite em
 * PROJECTS_DIR/<slug>/app.db. O projeto da requisição fica no AsyncLocalStorage
 * e o `prisma` exportado abaixo aponta sempre para o banco desse projeto, então
 * o restante do código continua usando `prisma` como antes.
 */
export const PROJECTS_DIR = process.env.PROJECTS_DIR || path.join(process.cwd(), 'data', 'projects');

const SLUG = /^[a-z0-9][a-z0-9-]{1,48}$/;
export const isValidSlug = (slug: unknown): slug is string => typeof slug === 'string' && SLUG.test(slug);

const store = new AsyncLocalStorage<{ slug: string }>();
const clients = new Map<string, PrismaClient>();

const dbFile = (slug: string) => path.join(PROJECTS_DIR, slug, 'app.db');
const dbUrl = (slug: string) => `file:${dbFile(slug).replace(/\\/g, '/')}`;

export const projectExists = (slug: string) => isValidSlug(slug) && fs.existsSync(dbFile(slug));

export function listProjects(): string[] {
  if (!fs.existsSync(PROJECTS_DIR)) return [];
  return fs.readdirSync(PROJECTS_DIR).filter(projectExists);
}

/** Cria o banco do projeto (com todas as tabelas) se ainda não existir. */
export function ensureProject(slug: string): void {
  if (!isValidSlug(slug)) throw new Error('Identificador de projeto inválido');
  if (fs.existsSync(dbFile(slug))) return;
  fs.mkdirSync(path.dirname(dbFile(slug)), { recursive: true });
  const cli = path.join(process.cwd(), 'node_modules', 'prisma', 'build', 'index.js');
  try {
    execFileSync(process.execPath, [cli, 'db', 'push', '--skip-generate'], {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: dbUrl(slug) },
      stdio: 'pipe',
    });
  } catch (err) {
    fs.rmSync(path.dirname(dbFile(slug)), { recursive: true, force: true });
    throw err;
  }
}

/**
 * Atualiza a estrutura do banco de cada projeto existente (novas colunas e tabelas), sem apagar dados.
 * Roda ao iniciar o servidor: assim uma atualização pelo GitHub chega a todos os projetos.
 * O `db push` sem `--accept-data-loss` recusa qualquer mudança que apagaria dados.
 */
export function migrateAllProjects(): { ok: string[]; failed: { slug: string; error: string }[] } {
  const cli = path.join(process.cwd(), 'node_modules', 'prisma', 'build', 'index.js');
  const ok: string[] = [];
  const failed: { slug: string; error: string }[] = [];
  for (const slug of listProjects()) {
    try {
      execFileSync(process.execPath, [cli, 'db', 'push', '--skip-generate'], {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: dbUrl(slug) },
        stdio: 'pipe',
      });
      ok.push(slug);
    } catch (err: any) {
      failed.push({ slug, error: String(err?.stderr || err?.message || err).slice(-400) });
    }
  }
  return { ok, failed };
}

function clientFor(slug: string): PrismaClient {
  let client = clients.get(slug);
  if (!client) {
    client = new PrismaClient({ datasources: { db: { url: dbUrl(slug) } } });
    clients.set(slug, client);
  }
  return client;
}

export function currentProject(): string {
  const ctx = store.getStore();
  if (!ctx) throw new Error('Nenhum projeto selecionado para esta operação');
  return ctx.slug;
}

/** Executa `fn` com o `prisma` apontando para o banco do projeto. */
export function runInProject<T>(slug: string, fn: () => T): T {
  return store.run({ slug }, fn);
}

/** Roda uma tarefa de manutenção em cada projeto existente, um por vez. */
export async function forEachProject(fn: (slug: string) => Promise<unknown>): Promise<void> {
  for (const slug of listProjects()) {
    await runInProject(slug, () => fn(slug)).catch((err: Error) =>
      console.error(`Tarefa do projeto ${slug} falhou:`, err.message),
    );
  }
}

export const prisma = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = clientFor(currentProject());
    const value = (client as any)[prop];
    return typeof value === 'function' ? value.bind(client) : value;
  },
});

/**
 * Cópia consistente do banco de um projeto (para o backup do Janus).
 * Usa VACUUM INTO, que grava um arquivo novo sem travar quem está usando o banco.
 */
export async function snapshotProject(slug: string): Promise<string> {
  if (!projectExists(slug)) throw new Error('Projeto não encontrado');
  const tmp = path.join(PROJECTS_DIR, slug, `backup-${Date.now()}.db`);
  await clientFor(slug).$executeRawUnsafe(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
  return tmp;
}

/**
 * Troca o banco de um projeto pelo arquivo recebido (restauração de backup).
 * Confere se o arquivo é mesmo um SQLite, fecha a conexão aberta e só então substitui.
 * Depois atualiza a estrutura, caso o backup seja de uma versão mais antiga.
 */
export async function replaceProjectDb(slug: string, data: Buffer): Promise<void> {
  if (!isValidSlug(slug)) throw new Error('Identificador de projeto inválido');
  if (data.subarray(0, 16).toString('latin1') !== 'SQLite format 3\u0000') throw new Error('O arquivo não é um banco de dados válido.');
  const dir = path.join(PROJECTS_DIR, slug);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `restore-${Date.now()}.db`);
  fs.writeFileSync(tmp, data);
  const open = clients.get(slug);
  if (open) {
    await open.$disconnect().catch(() => undefined);
    clients.delete(slug);
  }
  for (const extra of ['-journal', '-wal', '-shm']) fs.rmSync(dbFile(slug) + extra, { force: true });
  fs.renameSync(tmp, dbFile(slug));
  const cli = path.join(process.cwd(), 'node_modules', 'prisma', 'build', 'index.js');
  execFileSync(process.execPath, [cli, 'db', 'push', '--skip-generate'], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: dbUrl(slug) },
    stdio: 'pipe',
  });
}

/** Apaga o projeto inteiro (banco e arquivos). Usado só pelo Janus, ao zerar antes de restaurar. */
export async function removeProject(slug: string): Promise<void> {
  if (!isValidSlug(slug)) throw new Error('Identificador de projeto inválido');
  const open = clients.get(slug);
  if (open) {
    await open.$disconnect().catch(() => undefined);
    clients.delete(slug);
  }
  fs.rmSync(path.join(PROJECTS_DIR, slug), { recursive: true, force: true });
}
