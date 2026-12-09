import { Response } from 'express';
import { z } from 'zod';
import { AuthRequest } from '../middleware/authMiddleware.js';
import { generateSccsReport, listLogos, SccsReportError } from '../services/sccsReportService.js';
import { FIXED_LOGOS } from '../services/sccsSpec.js';
import { getProjectConfig } from '../services/projectConfig.js';
import { prisma } from '../prismaClient.js';
import { googleDriveService } from '../services/googleDriveService.js';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
/** "Novembro de 2026" → 1º de novembro de 2026 (para a pasta do mês no Drive). Sem ano/mês reconhecível, usa hoje. */
export function monthFromLabel(label: string, now = new Date()): Date {
  const l = label.toLowerCase();
  const m = MESES.findIndex((x) => l.includes(x));
  const y = Number(/(20\d{2})/.exec(l)?.[1]);
  return m >= 0 && y ? new Date(y, m, 1, 12) : now;
}

const str = (max = 5000) => z.string().max(max);
const idList = z.array(z.string().regex(/^[a-z0-9-]+$/)).max(8);
const rate = z.number().nullable();

const payloadSchema = z.object({
  /** Local do relatório: usado para buscar o responsável e os contatos dele. */
  schoolId: z.string().max(80).optional(),
  monthLabel: str(60),
  schoolName: str(200),
  directorName: str(200),
  instructorName: str(200),
  locationCityDate: str(200),
  nominataColumns: z.union([z.literal(2), z.literal(3)]),
  texts: z.object({
    activitiesFocus: str(),
    impactIndicators: str(),
    monitoringEvaluation: str(),
    hasDifficulties: z.boolean(),
    difficultiesDetails: str(),
    achievedResults: str(),
  }),
  extras: z.array(z.object({ title: str(300), answer: str(3000) })).max(20).optional(),
  stats: z.object({
    totalStudents: z.number(),
    boys: z.number(),
    girls: z.number(),
    totalPresences: z.number(),
    totalAbsences: z.number(),
    averageRate: rate,
    audience: z.object({ children: z.number(), teens: z.number(), others: z.number() }),
  }),
  encounters: z
    .array(z.object({ dateShort: str(20), dateFull: str(20), category: str(60), present: z.number(), absent: z.number(), rate }))
    .max(60),
  students: z
    .array(
      z.object({
        name: str(200),
        age: z.number(),
        sex: str(2),
        marks: z.array(z.enum(['P', 'F', '-'])).max(60),
        present: z.number(),
        absent: z.number(),
        rate,
      })
    )
    .max(600),
  events: z.array(z.object({ name: str(200), dateFull: str(20), publicCount: z.number() })).max(40),
  photos: z.array(z.object({ url: z.string().max(25_000_000), group: str(200), title: str(300), when: str(80) })).max(60),
});

/** Nome do arquivo: Relatorio_<Projeto>_<Local>_<Mês>.pdf, sem perder os acentos. */
export function reportFileName(project: string, school: string, month: string): string {
  const part = (v: string) => v.normalize('NFC').replace(/[\\/:*?"<>|\r\n]+/g, '').replace(/\s+/g, '_').slice(0, 50);
  return ['Relatorio', part(project), part(school), part(month)].filter(Boolean).join('_') + '.pdf';
}

export const getSccsLogos = async (_req: AuthRequest, res: Response) => {
  try {
    return res.json(await listLogos());
  } catch (err) {
    console.error('Erro ao listar logos SCCS:', err);
    return res.status(500).json({ error: 'Não foi possível ler o cadastro de logos.' });
  }
};

export const generateSccsReportPdf = async (req: AuthRequest, res: Response) => {
  const parsed = payloadSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Dados do relatório inválidos.', details: parsed.error.issues.slice(0, 5) });
  }
  try {
    // Logomarcas, nome, edital, cor, perguntas e instituição vêm da configuração do projeto no Janus.
    // O aplicativo não escolhe logos: qualquer valor enviado por ele é ignorado.
    const config = await getProjectConfig();
    const [me, school] = await Promise.all([
      req.user?.id ? prisma.user.findUnique({ where: { id: req.user.id }, select: { phone: true, email: true } }).catch(() => null) : null,
      parsed.data.schoolId
        ? prisma.school.findUnique({ where: { id: parsed.data.schoolId } }).catch(() => null)
        : null,
    ]);
    const local = (school || {}) as any;
    const { pdf, skippedPhotos } = await generateSccsReport(
      { ...parsed.data, logos: FIXED_LOGOS },
      {
        config,
        contacts: {
          colaborador: { phone: me?.phone, email: me?.email },
          local: { name: local.directorName || parsed.data.directorName, phone: local.phone, email: local.email },
        },
      },
    );
    const file = reportFileName(config.name, parsed.data.schoolName, parsed.data.monthLabel);
    res.setHeader('Content-Type', 'application/pdf');
    const ascii = file.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file)}`);
    res.setHeader('X-Skipped-Photos', String(skippedPhotos));
    res.setHeader('Access-Control-Expose-Headers', 'X-Skipped-Photos, Content-Disposition');
    // Cópia no Drive, na pasta de relatórios do mês (sem atrasar o download).
    void (async () => {
      const folder = await googleDriveService.ensureReportFolder(monthFromLabel(parsed.data.monthLabel));
      if (folder) await googleDriveService.upsertFile(file, pdf, 'application/pdf', folder);
    })().catch((e) => console.error('Drive: não foi possível guardar o relatório:', (e as Error).message));
    return res.send(pdf);
  } catch (err) {
    if (err instanceof SccsReportError) return res.status(err.status).json({ error: err.message });
    console.error('Erro ao gerar relatório SCCS:', err);
    return res.status(500).json({ error: 'Erro inesperado ao gerar o PDF.' });
  }
};
