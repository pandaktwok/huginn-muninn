import { prisma } from '../prismaClient.js';
import { googleDriveService } from './googleDriveService.js';
import { setSetting } from './settingsService.js';

let running = false;

const pendingWhere = {
  photoUrl: { startsWith: 'data:' },
  googleDriveFileId: null,
};

/** Início e fim do mês de uma data, para numerar as visitas dentro do mês. */
const monthRange = (d: Date) => ({ gte: new Date(d.getFullYear(), d.getMonth(), 1), lt: new Date(d.getFullYear(), d.getMonth() + 1, 1) });
const fileSafe = (s: string) => s.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Evento';
const ext = (dataUrl: string) => (/^data:image\/png/.test(dataUrl) ? 'png' : /^data:image\/webp/.test(dataUrl) ? 'webp' : 'jpg');

export async function pendingPhotoCount(): Promise<number> {
  const [a, b] = await Promise.all([
    prisma.rehearsalPhoto.count({ where: pendingWhere }),
    prisma.eventPhoto.count({ where: pendingWhere }),
  ]);
  return a + b;
}

/** Envia ao Drive todas as fotos que ainda não foram (ensaios e eventos). Seguro para chamar várias vezes. */
export async function syncPendingPhotos(limit = 300): Promise<{ uploaded: number; failed: number; skipped: boolean }> {
  if (running) return { uploaded: 0, failed: 0, skipped: true };
  if (!(await googleDriveService.isConfigured())) return { uploaded: 0, failed: 0, skipped: true };
  running = true;
  let uploaded = 0;
  let failed = 0;
  try {
    const rehearsals = await prisma.rehearsalPhoto.findMany({
      where: pendingWhere,
      include: { school: { select: { name: true } }, teacher: { select: { name: true } } },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      take: limit,
    });
    for (const p of rehearsals) {
      const folder = await googleDriveService.ensurePhotoFolder(p.date, p.teacher.name, p.school.name, 'Fotos').catch(() => null);
      if (!folder) { failed++; continue; }
      // "Visita N": ordem da visita no mês, para o mesmo colaborador e local.
      const before = await prisma.rehearsalPhoto.count({
        where: { teacherId: p.teacherId, schoolId: p.schoolId, date: monthRange(p.date), googleDriveFileId: { not: null } },
      });
      const id = await googleDriveService.uploadDataUrl(p.photoUrl, `Visita ${before + 1}.${ext(p.photoUrl)}`, folder);
      if (id) {
        await prisma.rehearsalPhoto.update({ where: { id: p.id }, data: { googleDriveFileId: id } });
        uploaded++;
      } else failed++;
    }

    const eventPhotos = await prisma.eventPhoto.findMany({
      where: pendingWhere,
      include: { eventSession: { include: { school: { select: { name: true } }, teacher: { select: { name: true } } } } },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    for (const p of eventPhotos) {
      const ev = p.eventSession;
      const folder = await googleDriveService.ensurePhotoFolder(ev.date, ev.teacher.name, ev.school.name, 'Eventos').catch(() => null);
      if (!folder) { failed++; continue; }
      // "<nome do evento>_001", "_002"…: ordem da foto dentro do evento.
      const before = await prisma.eventPhoto.count({ where: { eventSessionId: ev.id, googleDriveFileId: { not: null } } });
      const name = `${fileSafe(ev.name)}_${String(before + 1).padStart(3, '0')}.${ext(p.photoUrl)}`;
      const id = await googleDriveService.uploadDataUrl(p.photoUrl, name, folder);
      if (id) {
        await prisma.eventPhoto.update({ where: { id: p.id }, data: { googleDriveFileId: id } });
        uploaded++;
      } else failed++;
    }

    await setSetting('drive.lastSyncAt', new Date().toISOString());
    await setSetting('drive.lastSyncResult', `${uploaded} enviada(s), ${failed} com falha`);
  } catch (err) {
    console.error('Drive sync error:', err);
  } finally {
    running = false;
  }
  return { uploaded, failed, skipped: false };
}

/** Dispara o envio em segundo plano sem atrasar a resposta ao professor. */
export function triggerSync() {
  setTimeout(() => {
    syncPendingPhotos().catch((e) => console.error('Drive sync (background):', e));
  }, 50);
}
