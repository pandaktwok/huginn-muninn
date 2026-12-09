import { getSetting } from './settingsService.js';
import { currentProject } from '../prismaClient.js';

/**
 * Configuração do projeto, como o Janus envia (PUT /api/janus/projects/:slug).
 * É a fonte única de identidade (nome, logomarca, patrocinadores, edital, cor),
 * módulos, perguntas do relatório e dados da instituição.
 */

export type Sponsor = { name: string; logo: string };
export type ReportQuestion = { id: string; title: string; enabled: boolean; standard: boolean };
export type Institution = {
  name: string;
  cnpj: string;
  address: string;
  email: string;
  social: string;
  phone: string;
  site: string;
  legal: string;
  logo: string;
};
/** "musica" usa as opções de resposta de banda/fanfarra; "geral" serve para qualquer atividade. */
export type ProjectArea = 'musica' | 'geral';

export type ProjectConfig = {
  name: string;
  logo: string;
  edital: string;
  tag: string;
  color: string;
  area: ProjectArea;
  sponsors: Sponsor[];
  modules: { chamada: boolean; eventos: boolean };
  questions: ReportQuestion[];
  institution: Institution;
};

/** Seções do relatório padrão, na ordem. Os títulos podem ser trocados no Janus. */
export const STANDARD_QUESTIONS: { id: string; title: string }[] = [
  { id: 'atividades', title: 'Descrição das atividades planejadas/executadas' },
  { id: 'publico', title: 'Público beneficiário' },
  { id: 'indicadores', title: 'Indicadores de resultado e impacto' },
  { id: 'monitoramento', title: 'Monitoramento e avaliação' },
  { id: 'dificuldades', title: 'Dificuldades encontradas' },
  { id: 'resultados', title: 'Resultados alcançados' },
];

const COLOR = /^#[0-9a-fA-F]{6}$/;
const LOGO = /^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
const isLogo = (v: unknown): v is string => typeof v === 'string' && LOGO.test(v);
const str = (v: unknown, max = 300) => String(v ?? '').trim().slice(0, max);

const BLANK_INSTITUTION: Institution = {
  name: '', cnpj: '', address: '', email: '', social: '', phone: '', site: '', legal: '', logo: '',
};

/** Normaliza o que veio do Janus (ou de uma versão antiga, sem alguns campos). */
export function normalizeConfig(raw: any, slug = ''): ProjectConfig {
  const r = raw && typeof raw === 'object' ? raw : {};
  const inst = r.institution && typeof r.institution === 'object' ? r.institution : {};
  const questionsRaw: any[] = Array.isArray(r.questions) ? r.questions : [];
  const questions: ReportQuestion[] = questionsRaw.length
    ? questionsRaw
        .filter((q) => q && q.id && q.title)
        .map((q) => ({
          id: str(q.id, 60),
          title: str(q.title),
          enabled: q.enabled !== false,
          standard: STANDARD_QUESTIONS.some((s) => s.id === q.id),
        }))
    : STANDARD_QUESTIONS.map((q) => ({ ...q, enabled: true, standard: true }));
  return {
    name: str(r.name, 120),
    logo: isLogo(r.logo) ? r.logo : '',
    edital: str(r.edital),
    tag: str(r.tag, 40),
    color: typeof r.color === 'string' && COLOR.test(r.color) ? r.color : '',
    // O Músicos do Futuro nasceu como projeto de banda, antes de o tipo existir.
    area: r.area === 'musica' || r.area === 'geral' ? r.area : slug === 'musicos-do-futuro' ? 'musica' : 'geral',
    sponsors: (Array.isArray(r.sponsors) ? r.sponsors : [])
      .filter((s: any) => isLogo(s?.logo))
      .map((s: any) => ({ name: str(s.name, 80), logo: s.logo })),
    modules: { chamada: r.modules?.chamada !== false, eventos: r.modules?.eventos !== false },
    questions,
    institution: {
      ...BLANK_INSTITUTION,
      ...Object.fromEntries(Object.keys(BLANK_INSTITUTION).map((k) => [k, k === 'logo' ? (isLogo(inst.logo) ? inst.logo : '') : str(inst[k])])),
    } as Institution,
  };
}

/** Configuração do projeto aberto nesta requisição. */
export async function getProjectConfig(): Promise<ProjectConfig> {
  let raw: any = {};
  try {
    raw = JSON.parse((await getSetting('project.config')) || '{}');
  } catch {
    raw = {};
  }
  return normalizeConfig(raw, currentProject() || '');
}

/** O que o app (navegador) precisa saber do projeto: sem as imagens de patrocínio, que são grandes. */
export function publicConfig(c: ProjectConfig) {
  return {
    name: c.name,
    logo: c.logo,
    edital: c.edital,
    color: c.color,
    area: c.area,
    modules: c.modules,
    questions: c.questions,
    sponsors: c.sponsors.map((s) => s.name),
  };
}
