import { prisma } from '../prismaClient.js';
import { getProjectConfig } from './projectConfig.js';

/**
 * Estatísticas de um projeto em um período qualquer, para a visão geral e o relatório da
 * instituição no Janus. Faixas de idade: criança até 17 anos, adulto de 18 a 59, idoso com 60 ou mais.
 */

export type Band = 'crianca' | 'adulto' | 'idoso';
export type Gender = { m: number; f: number; o: number };
export type People = Record<Band, Gender>;

export const ageBand = (age: number): Band => (age < 18 ? 'crianca' : age < 60 ? 'adulto' : 'idoso');

export function countPeople(list: { age: number; gender: string }[]): People {
  const out: People = { crianca: { m: 0, f: 0, o: 0 }, adulto: { m: 0, f: 0, o: 0 }, idoso: { m: 0, f: 0, o: 0 } };
  for (const p of list) {
    const g = String(p.gender || '').toUpperCase();
    out[ageBand(p.age)][g === 'M' ? 'm' : g === 'F' ? 'f' : 'o']++;
  }
  return out;
}

/** Datas no fuso de Brasília (UTC-3). O dia final entra inteiro. Sem datas, vale tudo. */
export function parsePeriod(de?: string, ate?: string): { start?: Date; end?: Date } {
  const read = (value: string | undefined, plusDays: number) => {
    if (!value) return undefined;
    const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) throw new Error('Data inválida. Use o formato AAAA-MM-DD.');
    const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + plusDays, 3));
    if (Number.isNaN(date.getTime())) throw new Error('Data inválida.');
    return date;
  };
  const start = read(de, 0);
  const end = read(ate, 1);
  if (start && end && start >= end) throw new Error('A data inicial vem depois da final.');
  return { start, end };
}

/** AAAA-MM no fuso de Brasília. */
export const monthOf = (d: Date) => new Date(d.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 7);

export async function buildPeriodStats(de?: string, ate?: string) {
  const { start, end } = parsePeriod(de, ate);
  const inPeriod = (d: Date) => (!start || d >= start) && (!end || d < end);
  const date = start || end ? { ...(start ? { gte: start } : {}), ...(end ? { lt: end } : {}) } : undefined;

  // fora da música, o encontro regular se chama "Encontro", não "Ensaio"
  const area = (await getProjectConfig().catch(() => null))?.area ?? 'geral';
  const categoryName = (c: string | null | undefined) => {
    const name = c || 'Ensaio';
    return name === 'Ensaio' && area !== 'musica' ? 'Encontro' : name;
  };

  const [schools, collaborators, reports] = await Promise.all([
    prisma.school.findMany({
      orderBy: { name: 'asc' },
      include: {
        students: { select: { id: true, age: true, gender: true, status: true, dropoutDate: true, createdAt: true } },
        attendanceSessions: {
          where: { date },
          include: { attendanceRecords: { select: { isPresent: true, studentId: true } } },
        },
        eventSessions: { where: { date }, include: { photos: { select: { id: true } } } },
        rehearsalPhotos: { where: { date }, select: { id: true } },
      },
    }),
    prisma.user.count({ where: { role: 'TEACHER', isActive: true } }),
    prisma.monthlyReport.findMany({ select: { monthYear: true, status: true, eventPublicCounts: true } }),
  ]);

  // público informado nos relatórios mensais, por evento (vale o maior número informado)
  const audience = new Map<string, number>();
  for (const r of reports) {
    try {
      for (const [eventId, value] of Object.entries(JSON.parse(r.eventPublicCounts || '{}'))) {
        const n = Number(value);
        if (Number.isFinite(n) && n > 0) audience.set(eventId, Math.max(n, audience.get(eventId) || 0));
      }
    } catch {
      /* relatório com campo antigo: ignora */
    }
  }

  type Month = { mes: string; chamadas: number; presencas: number; faltas: number; eventos: number; atendidas: Set<string> };
  const months = new Map<string, Month>();
  const month = (d: Date) => {
    const key = monthOf(d);
    let m = months.get(key);
    if (!m) months.set(key, (m = { mes: key, chamadas: 0, presencas: 0, faltas: 0, eventos: 0, atendidas: new Set() }));
    return m;
  };

  const students = new Map<string, { age: number; gender: string }>();
  const attended = new Set<string>();
  const registered: { age: number; gender: string }[] = [];
  const categories: Record<string, number> = {};
  const events: { nome: string; data: string; local: string; publico: number | null; fotos: number }[] = [];
  let dropouts = 0;
  let meetingPhotos = 0;

  const locais = schools.map((school) => {
    const here = new Set<string>();
    let presencas = 0;
    let faltas = 0;
    let inscritas = 0;
    for (const s of school.students) {
      students.set(s.id, s);
      // inscrita no período: já cadastrada até o fim dele e sem ter desistido antes do começo
      const left = s.status === 'DROPOUT' ? s.dropoutDate : null;
      if ((!end || s.createdAt < end) && (!left || !start || left >= start)) {
        registered.push(s);
        inscritas++;
      }
      if (left && inPeriod(left)) dropouts++;
    }
    for (const session of school.attendanceSessions) {
      const cat = categoryName(session.category);
      categories[cat] = (categories[cat] || 0) + 1;
      const m = month(session.date);
      m.chamadas++;
      let p = 0;
      let f = 0;
      if (session.attendanceRecords.length > 0) {
        for (const r of session.attendanceRecords) {
          if (r.isPresent) {
            p++;
            here.add(r.studentId);
            attended.add(r.studentId);
            m.atendidas.add(r.studentId);
          } else f++;
        }
      } else {
        // lista externa (foto ou PDF): há os totais, sem saber quem
        p = session.countPresent;
        f = session.countAbsent;
      }
      presencas += p;
      faltas += f;
      m.presencas += p;
      m.faltas += f;
    }
    for (const e of school.eventSessions) {
      month(e.date).eventos++;
      events.push({
        nome: e.name,
        data: e.date.toISOString(),
        local: school.name,
        // o relatório mensal tem a palavra final; sem ele, vale o público informado no cadastro do evento
        publico: audience.get(e.id) ?? (e as any).publicCount ?? null,
        fotos: e.photos.length,
      });
    }
    meetingPhotos += school.rehearsalPhotos.length;
    return {
      nome: school.name,
      atendidas: here.size,
      inscritas,
      chamadas: school.attendanceSessions.length,
      presencas,
      faltas,
      eventos: school.eventSessions.length,
    };
  });

  const reportsInPeriod = reports.filter((r) => {
    const [m, y] = r.monthYear.split('_').map(Number);
    return m && y && inPeriod(new Date(Date.UTC(y, m - 1, 1, 3)));
  });
  const sum = (f: (l: (typeof locais)[number]) => number) => locais.reduce((n, l) => n + f(l), 0);

  return {
    de: de || null,
    ate: ate || null,
    atendidas: countPeople([...attended].map((id) => students.get(id)!).filter(Boolean)),
    inscritas: countPeople(registered),
    locais,
    chamadas: sum((l) => l.chamadas),
    presencas: sum((l) => l.presencas),
    faltas: sum((l) => l.faltas),
    categorias: categories,
    eventos: events.sort((a, b) => a.data.localeCompare(b.data)),
    publicoEventos: events.reduce((n, e) => n + (e.publico || 0), 0),
    fotosEventos: events.reduce((n, e) => n + e.fotos, 0),
    fotosEncontros: meetingPhotos,
    desistencias: dropouts,
    colaboradores: collaborators,
    relatorios: {
      enviados: reportsInPeriod.filter((r) => r.status !== 'DRAFT').length,
      rascunhos: reportsInPeriod.filter((r) => r.status === 'DRAFT').length,
    },
    meses: [...months.values()]
      .sort((a, b) => a.mes.localeCompare(b.mes))
      .map(({ atendidas, ...m }) => ({ ...m, atendidas: atendidas.size })),
  };
}
