'use client';

import React, { useState, useEffect } from 'react';
import { LogOut, MapPin, Wifi, WifiOff } from 'lucide-react';
import { api, isOnline, JANUS_URL } from '../lib/api';
import { clearStoredConfig, refreshConfig, visitKey } from '../lib/projectConfig';
import { applyBrand, brandAsset, brandOf, BRANDS, brandTone, readPass, type Brand } from '../lib/brand';
import { Watermark } from '../components/common/Watermark';
import { BentoCard } from '../components/bento/BentoCard';
import { StackedFolders } from '../components/folders/StackedFolders';
import { AdminDashboard } from '../components/admin/AdminDashboard';
import { EventNotificationBanner } from '../components/common/EventNotificationBanner';

interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'TEACHER';
  mustChangePassword: boolean;
  avatarColor: string;
  initialAvatar: string;
}

interface SchoolItem {
  id: string;
  name: string;
  boardName?: string;
  address?: string;
  themeColor: string;
  initialAvatar: string;
  _count?: { students: number };
}

export default function HomePage() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [onlineStatus, setOnlineStatus] = useState(true);
  // 'abrindo' enquanto troca o passe do Janus pela sessão; 'erro' se o passe não valeu
  const [entry, setEntry] = useState<'ok' | 'abrindo' | 'erro'>('ok');
  const [project, setProject] = useState<{ slug: string; name: string; logo?: string } | null>(null);
  // Huginn para a administração, Muninn para o colaborador
  const [brand, setBrand] = useState<Brand | null>(null);
  // nome do hub de onde a pessoa vem: o da instituição ou "Janus"
  const [casa, setCasa] = useState('Janus');

  // Teacher session state
  const [teacherSchools, setTeacherSchools] = useState<SchoolItem[]>([]);
  const [selectedSchool, setSelectedSchool] = useState<SchoolItem | null>(null);
  const [pendingFeedbackReports, setPendingFeedbackReports] = useState<any[]>([]);
  const [teacherAlerts, setTeacherAlerts] = useState<any[]>([]);

  useEffect(() => {
    // Online/Offline detection
    const handleOnline = () => setOnlineStatus(true);
    const handleOffline = () => setOnlineStatus(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const startSession = (u: AuthUser) => {
      setUser(u);
      setBrand(brandOf(u.role));
      localStorage.setItem('cultural_brand', brandOf(u.role));
      if (u.role === 'TEACHER') {
        fetchTeacherSchools();
        fetchPendingFeedback();
        fetchTeacherAlerts();
      }
    };

    // Entrada vinda do Janus: o passe chega depois do # para não ficar em histórico nem em log
    const pass = new URLSearchParams(window.location.hash.slice(1)).get('janus');
    // enquanto não há sessão, vale a marca do passe ou a do último acesso neste aparelho
    const last = localStorage.getItem('cultural_brand') === 'huginn' ? 'huginn' : 'muninn';
    const claims = pass ? readPass(pass) : {};
    setBrand(pass ? brandOf(claims.role) : last);
    if (claims.casa) localStorage.setItem('cultural_casa', claims.casa);
    setCasa(claims.casa || localStorage.getItem('cultural_casa') || 'Janus');
    if (pass) {
      window.history.replaceState(null, '', window.location.pathname);
      setEntry('abrindo');
      api
        .post('/janus/entrar', { token: pass })
        .then((res) => {
          localStorage.setItem('cultural_token', res.data.token);
          localStorage.setItem('cultural_user', JSON.stringify(res.data.user));
          localStorage.setItem('cultural_project', JSON.stringify(res.data.project));
          refreshConfig();
          setProject(res.data.project);
          setEntry('ok');
          startSession(res.data.user);
        })
        .catch(() => setEntry('erro'));
    } else {
      // Retoma a sessão guardada neste aparelho
      const savedUser = localStorage.getItem('cultural_user');
      const savedProject = localStorage.getItem('cultural_project');
      if (savedUser && savedProject) {
        try {
          setProject(JSON.parse(savedProject));
          startSession(JSON.parse(savedUser));
        } catch (err) {
          console.error(err);
        }
      }
    }

    // Se o app já estava aberto nesta aba, um novo passe chega só como troca do "#": recarrega para entrar com ele.
    const handleHash = () => {
      if (window.location.hash.startsWith('#janus=')) window.location.reload();
    };
    window.addEventListener('hashchange', handleHash);

    return () => {
      window.removeEventListener('hashchange', handleHash);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (project) document.title = project.name;
  }, [project]);

  useEffect(() => {
    if (brand) applyBrand(brand);
  }, [brand]);

  const fetchTeacherSchools = async () => {
    try {
      if (isOnline()) {
        const res = await api.get('/schools');
        setTeacherSchools(res.data);
      }
    } catch (err) {
      console.error('Error fetching teacher schools:', err);
    }
  };

  const fetchTeacherAlerts = async () => {
    try {
      if (isOnline()) {
        const res = await api.get('/alerts/mine');
        if (Array.isArray(res.data)) setTeacherAlerts(res.data);
      }
    } catch (err) {
      console.error('Error fetching alerts:', err);
    }
  };

  const ackAlert = async (id: string) => {
    setTeacherAlerts((list) => list.filter((a) => a.id !== id));
    try {
      await api.post(`/alerts/${id}/ack`);
    } catch {
      fetchTeacherAlerts();
    }
  };

  const fetchPendingFeedback = async () => {
    try {
      if (isOnline()) {
        const res = await api.get('/reports/monthly/pending-feedback');
        if (Array.isArray(res.data)) {
          setPendingFeedbackReports(res.data);
        }
      }
    } catch (err) {
      console.error('Error fetching pending feedback:', err);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('cultural_token');
    localStorage.removeItem('cultural_user');
    localStorage.removeItem('cultural_project');
    clearStoredConfig();
    window.location.href = JANUS_URL;
  };

  // Sem sessão: o login é feito no Janus
  if (!user) {
    return (
      <main className="min-h-screen bg-chrome text-chrome-text flex items-center justify-center p-4">
        {brand && (
          <div className="max-w-md w-full space-y-6 text-center">
            <img src={brandAsset(brand, `logo-${brandTone(brand)}.svg`)} alt={BRANDS[brand].name} className="h-52 mx-auto" />
            <p className="titulo-marca text-lg text-chrome-accent">{BRANDS[brand].tagline}</p>
            {entry === 'abrindo' ? (
              <p className="text-sm font-bold">Abrindo o aplicativo…</p>
            ) : (
              <>
                <h1 className="text-2xl leading-tight">
                  {entry === 'erro' ? 'Não foi possível abrir o aplicativo' : 'Entre pela tela inicial'}
                </h1>
                <p className="text-sm text-chrome-soft">
                  {entry === 'erro'
                    ? `A entrada expirou ou não é válida. Volte para ${casa} e abra o aplicativo de novo.`
                    : `O acesso a este aplicativo é feito em ${casa}. Entre lá e clique no projeto.`}
                </p>
                <a
                  href={JANUS_URL}
                  className="flex items-center justify-center w-full min-h-[56px] rounded-full font-bold text-base bg-charcoal transition shadow-lg"
                >
                  Ir para {casa}
                </a>
              </>
            )}
          </div>
        )}
      </main>
    );
  }

  const current = brandOf(user.role);

  return (
    <div className="min-h-screen bg-bgLight">
      {/* Top Bar Header: a logomarca do projeto (sem ela, a do programa) e a pessoa */}
      <header className="bg-chrome text-chrome-text border-b border-chrome-line sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {project?.logo ? (
              <div className="w-12 h-12 rounded-xl bg-white p-1 flex items-center justify-center shrink-0">
                <img src={project.logo} alt={project.name} className="w-full h-full object-contain" />
              </div>
            ) : (
              <img src={brandAsset(current, `icone-${brandTone(current)}.svg`)} alt={BRANDS[current].name} className="w-12 h-12 shrink-0" />
            )}
            <div
              style={{ backgroundColor: user.avatarColor }}
              className="w-9 h-9 rounded-full text-white font-extrabold hidden sm:flex items-center justify-center text-sm shrink-0"
            >
              {user.initialAvatar}
            </div>
            <div className="min-w-0">
              <p className="font-bold text-sm leading-tight truncate">{user.name}</p>
              <span className="block truncate text-[10px] font-bold text-chrome-accent">
                {project ? `${project.name} · ` : ''}{user.role === 'ADMIN' ? 'Administração' : 'Colaborador'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <span
              aria-label={onlineStatus ? 'Online' : 'Offline'}
              className={`flex items-center gap-1 text-[11px] font-extrabold px-2.5 sm:px-3 py-1.5 rounded-full ${
                onlineStatus ? 'bg-chrome-hover text-chrome-ok' : 'bg-amber-100 text-amber-800'
              }`}
            >
              {onlineStatus ? <Wifi size={12} /> : <WifiOff size={12} />}
              <span className="hidden sm:inline">{onlineStatus ? 'Online' : 'Offline (Local-First)'}</span>
            </span>

            <button
              type="button"
              onClick={handleLogout}
              className="p-2.5 rounded-full text-chrome-soft hover:text-chrome-text hover:bg-chrome-hover transition"
              title={`Voltar para ${casa}`}
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>

      {/* Upcoming Event Quick Notification Banner */}
      <EventNotificationBanner activeSchoolId={selectedSchool?.id} />

      {/* Avisos da coordenação */}
      {user.role === 'TEACHER' && teacherAlerts.length > 0 && (
        <div className="px-3 pt-3 space-y-2">
          {teacherAlerts.map((a) => (
            <div
              key={a.id}
              role="alert"
              className={`max-w-6xl mx-auto rounded-2xl border-2 p-3.5 flex items-start gap-3 ${
                a.severity === 'URGENT' ? 'bg-rose-50 border-rose-300' : a.severity === 'WARNING' ? 'bg-amber-50 border-amber-300' : 'bg-sky-50 border-sky-200'
              }`}
            >
              <span className="text-xl leading-none mt-0.5" aria-hidden>{a.severity === 'URGENT' ? '🚨' : a.severity === 'WARNING' ? '⚠️' : '📢'}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold text-gray-900">{a.title}</p>
                <p className="text-sm text-gray-700 font-medium whitespace-pre-line mt-0.5">{a.message}</p>
              </div>
              <button
                type="button"
                onClick={() => ackAlert(a.id)}
                className="min-h-[44px] px-4 rounded-full bg-charcoal text-white text-xs font-extrabold shrink-0 active:scale-[0.97]"
              >
                Entendi
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Yellow Revision Banner for Admin Pendencies */}
      {user.role === 'TEACHER' && pendingFeedbackReports.length > 0 && (
        <div className="bg-amber-400 text-amber-950 px-4 py-3 border-b border-amber-500 shadow-md">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-4 flex-wrap">
            {pendingFeedbackReports.map((report) => (
              <div key={report.id} className="flex items-center gap-2.5 text-xs font-bold flex-wrap">
                <span className="px-2 py-0.5 bg-amber-500 text-amber-950 rounded-full font-extrabold">⚠️ Revisão Necessária</span>
                <span>
                  Seu relatório de <strong>{report.monthYear}</strong> ({report.school?.name || 'Local'}) possui itens questionados pela diretoria.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const target = teacherSchools.find((s) => s.id === report.schoolId);
                    if (target) setSelectedSchool(target);
                  }}
                  className="px-3 py-1 bg-amber-950 text-amber-100 rounded-full font-extrabold hover:bg-black transition shadow-sm text-[11px]"
                >
                  Clique aqui para revisar
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Container */}
      <main className="max-w-6xl mx-auto p-4 sm:p-6">
        {user.role === 'ADMIN' ? (
          <AdminDashboard project={project} />
        ) : selectedSchool ? (
          <StackedFolders
            schoolId={selectedSchool.id}
            schoolName={selectedSchool.name}
            onBackToSchools={() => setSelectedSchool(null)}
          />
        ) : (
          /* Teacher Hub of School Cards */
          <div className="space-y-6 max-w-4xl mx-auto">
            {/* marca d'água no espaço que sobra abaixo de poucos locais */}
            <div>
              <h1 className="text-2xl font-extrabold text-gray-900 tracking-tight">Seus Locais Parceiros</h1>
              <p className="text-xs text-gray-500 font-medium">Selecione um local para abrir a sessão pedagógica do dia.</p>
            </div>

            {teacherSchools.length === 0 ? (
              <div className="bento-card p-12 text-center text-gray-400 space-y-2">
                <MapPin size={40} className="mx-auto text-gray-300" />
                <h3 className="font-extrabold text-base text-gray-700">Nenhum local vinculado ao seu perfil</h3>
                <p className="text-xs text-gray-500">Solicite à Diretoria/Administração o vínculo com o seu local parceiro.</p>
                <Watermark className="h-48 !mt-8" />
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {teacherSchools.map((school) => {
                  const isCompleted = typeof window !== 'undefined' && localStorage.getItem(visitKey('completed', school.id)) === 'true';
                  const isStarted = typeof window !== 'undefined' && localStorage.getItem(visitKey('started', school.id)) && !isCompleted;

                  return (
                    <BentoCard
                      key={school.id}
                      title={school.name}
                      subtitle={school.boardName || school.address || ''}
                      badge={
                        isCompleted
                          ? '🟩 Visita Concluída'
                          : isStarted
                          ? '🟡 Em Atendimento'
                          : `${school._count?.students || 0} alunos`
                      }
                      bgColor={school.themeColor}
                      textColor="#FFFFFF"
                      onClick={() => setSelectedSchool(school)}
                    >
                      <div className="mt-4 pt-4 border-t border-white/20 flex items-center justify-between text-xs font-bold">
                        <span>{isCompleted ? 'Ver Dados da Visita' : isStarted ? 'Continuar Visita' : 'Iniciar Visita'}</span>
                        <span>→</span>
                      </div>
                    </BentoCard>
                  );
                })}
              </div>
            )}
            {teacherSchools.length > 0 && teacherSchools.length <= 2 && <Watermark className="h-52 !mt-12" />}
          </div>
        )}
      </main>

    </div>
  );
}
