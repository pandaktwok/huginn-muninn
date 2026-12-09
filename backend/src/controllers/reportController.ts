import { getProjectConfig } from '../services/projectConfig.js';
import { Response } from 'express';
import { prisma } from '../prismaClient.js';
import { AuthRequest } from '../middleware/authMiddleware.js';

// Igual ao texto do app (ReportWizard): se for diferente, o app o trata como dificuldade escrita à mão.
const STANDARD_NO_DIFFICULTIES_TEXT =
  'Não foram observadas dificuldades ou empecilhos de ordem técnica, pedagógica ou operacional no decorrer das atividades do mês.';

export const getOrCreateMonthlyReport = async (req: AuthRequest, res: Response) => {
  const { schoolId, monthYear } = req.query; // e.g. schoolId, monthYear="08_2026"
  const teacherId = req.user?.id;

  if (!schoolId || !monthYear || !teacherId) {
    return res.status(400).json({ error: 'schoolId, monthYear e colaborador são obrigatórios' });
  }

  try {
    let report = await prisma.monthlyReport.findUnique({
      where: {
        schoolId_teacherId_monthYear: {
          schoolId: schoolId as string,
          teacherId,
          monthYear: monthYear as string,
        },
      },
      include: {
        school: true,
        teacher: {
          select: { id: true, name: true, email: true, role: true },
        },
      },
    });

    if (!report) {
      report = await prisma.monthlyReport.create({
        data: {
          schoolId: schoolId as string,
          teacherId,
          monthYear: monthYear as string,
          hasDifficulties: false,
          difficultiesDetails: STANDARD_NO_DIFFICULTIES_TEXT,
          standardTextUsed: true,
          status: 'DRAFT',
        },
        include: {
          school: true,
          teacher: {
            select: { id: true, name: true, email: true, role: true },
          },
        },
      });
    }

    // Also fetch all schools assigned to teacher for multi-school report metadata
    const teacherSchools = await prisma.teacherSchool.findMany({
      where: { teacherId },
      include: { school: true },
    });

    return res.json({
      ...report,
      teacherSchools: teacherSchools.map((ts) => ts.school),
    });
  } catch (error) {
    console.error('Error in getOrCreateMonthlyReport:', error);
    return res.status(500).json({ error: 'Erro ao buscar ou criar relatório mensal' });
  }
};

export const saveMonthlyReport = async (req: AuthRequest, res: Response) => {
  const {
    id,
    schoolId,
    monthYear,
    projectTitle,
    grantorName,
    fundingAgreementNo,
    responsibleName,
    activitiesFocus,
    eventPublicCounts,
    impactIndicators,
    monitoringEvaluation,
    hasDifficulties,
    difficultiesDetails,
    achievedResults,
    selectedRehearsalPhotos,
    selectedEventPhotos,
    referenceMonthLabel,
    locationCityDate,
    pdfUrl,
    customAnswers,
  } = req.body;

  const teacherId = req.user?.id;
  // "Finalizar relatório" envia o relatório (status SUBMITTED). Rascunho salvo a cada passo não mexe no status.
  const finalize = req.body?.finalize === true || !!pdfUrl;

  if (!schoolId || !monthYear || !teacherId) {
    return res.status(400).json({ error: 'schoolId, monthYear e colaborador são obrigatórios' });
  }

  try {
    // Nome do projeto e edital vêm do Janus (antes eram textos fixos de exemplo).
    const config = await getProjectConfig();
    const title = config.name || projectTitle || '';
    const agreement = config.edital || fundingAgreementNo || '';
    const finalDifficultiesText = hasDifficulties
      ? difficultiesDetails
      : STANDARD_NO_DIFFICULTIES_TEXT;

    const report = await prisma.monthlyReport.upsert({
      where: {
        schoolId_teacherId_monthYear: {
          schoolId,
          teacherId,
          monthYear,
        },
      },
      update: {
        projectTitle: title,
        grantorName: grantorName || '',
        fundingAgreementNo: agreement,
        responsibleName: responsibleName || '',
        activitiesFocus: activitiesFocus || undefined,
        eventPublicCounts: typeof eventPublicCounts === 'object' ? JSON.stringify(eventPublicCounts) : (eventPublicCounts || undefined),
        impactIndicators: impactIndicators || undefined,
        monitoringEvaluation: monitoringEvaluation || undefined,
        hasDifficulties: !!hasDifficulties,
        difficultiesDetails: finalDifficultiesText,
        achievedResults: achievedResults || undefined,
        standardTextUsed: !hasDifficulties,
        selectedRehearsalPhotos: selectedRehearsalPhotos
          ? JSON.stringify(selectedRehearsalPhotos)
          : undefined,
        selectedEventPhotos: selectedEventPhotos
          ? JSON.stringify(selectedEventPhotos)
          : undefined,
        referenceMonthLabel: referenceMonthLabel || undefined,
        locationCityDate: locationCityDate || undefined,
        customAnswers: customAnswers && typeof customAnswers === 'object' ? JSON.stringify(customAnswers) : undefined,
        pdfUrl: pdfUrl || undefined,
        ...(finalize ? { status: 'SUBMITTED' } : {}),
      },
      create: {
        id: id || undefined,
        schoolId,
        teacherId,
        monthYear,
        projectTitle: title,
        grantorName: grantorName || '',
        fundingAgreementNo: agreement,
        responsibleName: responsibleName || '',
        activitiesFocus: activitiesFocus || null,
        eventPublicCounts: typeof eventPublicCounts === 'object' ? JSON.stringify(eventPublicCounts) : (eventPublicCounts || null),
        impactIndicators: impactIndicators || null,
        monitoringEvaluation: monitoringEvaluation || null,
        hasDifficulties: !!hasDifficulties,
        difficultiesDetails: finalDifficultiesText,
        achievedResults: achievedResults || null,
        standardTextUsed: !hasDifficulties,
        selectedRehearsalPhotos: selectedRehearsalPhotos
          ? JSON.stringify(selectedRehearsalPhotos)
          : null,
        selectedEventPhotos: selectedEventPhotos
          ? JSON.stringify(selectedEventPhotos)
          : null,
        referenceMonthLabel: referenceMonthLabel || null,
        locationCityDate: locationCityDate || null,
        customAnswers: customAnswers && typeof customAnswers === 'object' ? JSON.stringify(customAnswers) : null,
        pdfUrl: pdfUrl || null,
        googleDriveFileId: null,
        status: finalize ? 'SUBMITTED' : 'DRAFT',
      },
    });

    return res.json(report);
  } catch (error) {
    console.error('Error saving monthly report:', error);
    return res.status(500).json({ error: 'Erro ao salvar relatório mensal' });
  }
};

export const getAnnualConsolidatedReport = async (req: AuthRequest, res: Response) => {
  const { year } = req.query; // e.g. "2026"
  const targetYear = year || new Date().getFullYear().toString();

  try {
    const schools = await prisma.school.findMany({
      include: {
        students: true,
        attendanceSessions: true,
        rehearsalPhotos: true,
        eventSessions: {
          include: { photos: true },
        },
        monthlyReports: true,
      },
    });

    const summary = schools.map((school) => {
      const activeStudents = school.students.filter((s) => s.status === 'ACTIVE').length;
      const dropoutStudents = school.students.filter((s) => s.status === 'DROPOUT').length;

      let totalPresentCount = 0;
      let totalAbsentCount = 0;

      school.attendanceSessions.forEach((session) => {
        totalPresentCount += session.countPresent;
        totalAbsentCount += session.countAbsent;
      });

      const totalCalls = totalPresentCount + totalAbsentCount;
      const attendancePercentage =
        totalCalls > 0 ? ((totalPresentCount / totalCalls) * 100).toFixed(1) : '100.0';

      return {
        schoolId: school.id,
        schoolName: school.name,
        boardName: school.boardName,
        totalStudents: school.students.length,
        activeStudents,
        dropoutStudents,
        totalRehearsals: school.rehearsalPhotos.length,
        totalEvents: school.eventSessions.length,
        attendancePercentage: `${attendancePercentage}%`,
        submittedReportsCount: school.monthlyReports.filter((r) => r.status !== 'DRAFT').length,
      };
    });

    return res.json({
      year: targetYear,
      consolidatedSchools: summary,
    });
  } catch (error) {
    console.error('Error getting annual report:', error);
    return res.status(500).json({ error: 'Erro ao consolidar relatório anual' });
  }
};

export const questionReportField = async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const { fieldKey, comment } = req.body;
  const adminUser = req.user;

  if (!fieldKey || !comment) {
    return res.status(400).json({ error: 'fieldKey e comment são obrigatórios' });
  }

  try {
    const existing = await prisma.monthlyReport.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Relatório não encontrado' });
    }

    let feedbackList: any[] = [];
    if (existing.adminFeedback) {
      try {
        feedbackList = JSON.parse(existing.adminFeedback);
      } catch (e) {
        feedbackList = [];
      }
    }

    // Filter out previous feedback for same field if any, then add new item
    feedbackList = feedbackList.filter((item: any) => item.fieldKey !== fieldKey);
    feedbackList.push({
      fieldKey,
      comment,
      createdAt: new Date().toISOString(),
      status: 'PENDING_REVISION',
    });

    const updated = await prisma.monthlyReport.update({
      where: { id },
      data: {
        adminFeedback: JSON.stringify(feedbackList),
        status: 'REVISION_REQUESTED',
      },
    });

    const dbAdminUser = adminUser?.id ? await prisma.user.findUnique({ where: { id: adminUser.id } }) : null;

    // Create Audit Log
    await prisma.reportAuditLog.create({
      data: {
        monthlyReportId: id,
        userId: adminUser?.id || 'admin-id',
        userRole: adminUser?.role || 'ADMIN',
        userName: dbAdminUser?.name || 'Coordenação Geral',
        action: 'QUESTIONED',
        details: `Campo (${fieldKey}) questionado: "${comment}"`,
      },
    });

    return res.json(updated);
  } catch (error) {
    console.error('Error questioning report field:', error);
    return res.status(500).json({ error: 'Erro ao questionar campo do relatório' });
  }
};

export const approveReportStatus = async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const adminUser = req.user;

  try {
    const updated = await prisma.monthlyReport.update({
      where: { id },
      data: {
        status: 'APPROVED',
      },
    });

    const dbAdminUser = adminUser?.id ? await prisma.user.findUnique({ where: { id: adminUser.id } }) : null;

    // Create Audit Log
    await prisma.reportAuditLog.create({
      data: {
        monthlyReportId: id,
        userId: adminUser?.id || 'admin-id',
        userRole: adminUser?.role || 'ADMIN',
        userName: dbAdminUser?.name || 'Coordenação Geral',
        action: 'APPROVED',
        details: 'Relatório aprovado pela Diretoria Executiva.',
      },
    });

    return res.json({ message: 'Relatório aprovado com sucesso', report: updated });
  } catch (error) {
    console.error('Error approving report:', error);
    return res.status(500).json({ error: 'Erro ao aprovar relatório' });
  }
};

export const resetReportStatus = async (req: AuthRequest, res: Response) => {
  const { id } = req.params;

  try {
    const updated = await prisma.monthlyReport.update({
      where: { id },
      data: {
        status: 'DRAFT',
        pdfUrl: null,
        googleDriveFileId: null,
      },
    });
    return res.json({ message: 'Relatório resetado para DRAFT com sucesso', report: updated });
  } catch (error) {
    console.error('Error resetting report:', error);
    return res.status(500).json({ error: 'Erro ao resetar relatório' });
  }
};

export const getReportAuditLogs = async (req: AuthRequest, res: Response) => {
  const { id } = req.params;

  try {
    const logs = await prisma.reportAuditLog.findMany({
      where: { monthlyReportId: id },
      orderBy: { createdAt: 'asc' },
    });
    return res.json(logs);
  } catch (error) {
    console.error('Error fetching audit logs:', error);
    return res.status(500).json({ error: 'Erro ao buscar histórico de auditoria' });
  }
};

export const getPendingFeedbackReports = async (req: AuthRequest, res: Response) => {
  const teacherId = req.user?.id;

  try {
    const reports = await prisma.monthlyReport.findMany({
      where: {
        teacherId,
        status: 'REVISION_REQUESTED',
      },
      include: {
        school: {
          select: { id: true, name: true },
        },
      },
    });

    return res.json(reports);
  } catch (error) {
    console.error('Error fetching pending feedback reports:', error);
    return res.status(500).json({ error: 'Erro ao buscar relatórios com revisão pendente' });
  }
};

export const deletePhotoAudit = async (req: AuthRequest, res: Response) => {
  const { type, id } = req.params; // type: 'rehearsal' | 'event'

  try {
    if (type === 'rehearsal') {
      await prisma.rehearsalPhoto.delete({ where: { id } });
    } else if (type === 'event') {
      await prisma.eventPhoto.delete({ where: { id } });
    } else {
      return res.status(400).json({ error: 'Tipo de foto inválido' });
    }

    return res.json({ message: 'Foto excluída com sucesso' });
  } catch (error) {
    console.error('Error deleting photo in audit:', error);
    return res.status(500).json({ error: 'Erro ao excluir foto' });
  }
};
