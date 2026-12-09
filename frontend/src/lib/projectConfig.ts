import { useEffect, useState } from 'react';
import { api, isOnline } from './api';

/**
 * Configuração do projeto feita no Janus: módulos (chamada, eventos), perguntas do relatório,
 * área (música ou geral), cor e edital. Fica guardada no aparelho para funcionar sem internet.
 */
export type ReportQuestion = { id: string; title: string; enabled: boolean; standard: boolean };
export type ProjectConfig = {
  name: string;
  edital: string;
  color: string;
  area: 'musica' | 'geral';
  modules: { chamada: boolean; eventos: boolean };
  questions: ReportQuestion[];
  sponsors: string[];
};

const KEY = 'cultural_project_config';

export const STANDARD_TITLES: Record<string, string> = {
  atividades: 'Descrição das atividades planejadas/executadas',
  publico: 'Público beneficiário',
  indicadores: 'Indicadores de resultado e impacto',
  monitoramento: 'Monitoramento e avaliação',
  dificuldades: 'Dificuldades encontradas',
  resultados: 'Resultados alcançados',
};

export const DEFAULT_CONFIG: ProjectConfig = {
  name: '',
  edital: '',
  color: '',
  area: 'geral',
  modules: { chamada: true, eventos: true },
  questions: Object.entries(STANDARD_TITLES).map(([id, title]) => ({ id, title, enabled: true, standard: true })),
  sponsors: [],
};

export function readStoredConfig(): ProjectConfig {
  if (typeof window === 'undefined') return DEFAULT_CONFIG;
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    return c ? { ...DEFAULT_CONFIG, ...c, modules: { ...DEFAULT_CONFIG.modules, ...(c.modules || {}) } } : DEFAULT_CONFIG;
  } catch {
    return DEFAULT_CONFIG;
  }
}

/** Busca a configuração atual no servidor e guarda no aparelho. */
export async function refreshConfig(): Promise<ProjectConfig> {
  if (!isOnline()) return readStoredConfig();
  try {
    const res = await api.get('/project/config');
    localStorage.setItem(KEY, JSON.stringify(res.data));
    window.dispatchEvent(new Event('project-config'));
    return readStoredConfig();
  } catch {
    return readStoredConfig();
  }
}

export function clearStoredConfig() {
  if (typeof window !== 'undefined') localStorage.removeItem(KEY);
}

/** Configuração do projeto em uso, atualizada quando o servidor responde. */
export function useProjectConfig(): ProjectConfig {
  const [config, setConfig] = useState<ProjectConfig>(DEFAULT_CONFIG);
  useEffect(() => {
    setConfig(readStoredConfig());
    const on = () => setConfig(readStoredConfig());
    window.addEventListener('project-config', on);
    refreshConfig();
    return () => window.removeEventListener('project-config', on);
  }, []);
  return config;
}

/** A pergunta está ligada no Janus? (sem configuração, todas as padrão estão) */
export const questionOn = (c: ProjectConfig, id: string) => c.questions.some((q) => q.id === id && q.enabled);

/** Título configurado no Janus, quando foi trocado; senão, null (a tela usa a pergunta amigável de sempre). */
export function customTitle(c: ProjectConfig, id: string): string | null {
  const q = c.questions.find((x) => x.id === id);
  if (!q) return null;
  return q.title.trim() && q.title.trim() !== STANDARD_TITLES[id] ? q.title.trim() : null;
}

/** Perguntas criadas no Janus para este projeto (fora das padrão), ligadas. */
export const projectQuestions = (c: ProjectConfig) => c.questions.filter((q) => !q.standard && q.enabled);

/** Nome de arquivo com projeto, local e mês, sem perder acentos. */
export function reportFileName(project: string, school: string, month: string): string {
  const part = (v: string) => v.normalize('NFC').replace(/[\\/:*?"<>|\r\n]+/g, '').replace(/\s+/g, '_').slice(0, 50);
  return ['Relatorio', part(project), part(school), part(month)].filter(Boolean).join('_') + '.pdf';
}

/**
 * Chave da visita guardada no aparelho: por projeto, por pessoa e por local. Assim, duas pessoas que
 * usam o mesmo celular (ou o mesmo local em projetos diferentes) não bloqueiam a visita uma da outra.
 */
export function visitKey(kind: 'started' | 'completed' | 'ended_time' | 'category', schoolId: string): string {
  if (typeof window === 'undefined') return `visit_${kind}_${schoolId}`;
  let who = '';
  try {
    const u = JSON.parse(localStorage.getItem('cultural_user') || '{}');
    const p = JSON.parse(localStorage.getItem('cultural_project') || '{}');
    who = `${p.slug || ''}_${u.id || ''}_`;
  } catch {
    /* sem sessão */
  }
  return `visit_${kind}_${who}${schoolId}`;
}
