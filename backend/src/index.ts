import app from './app.js';
import { ENV } from './config/env.js';
import { forEachProject, migrateAllProjects } from './prismaClient.js';
import { checkSccsEnvironment } from './services/sccsReportService.js';
import { startSnapshotScheduler } from './services/snapshotService.js';
import { syncPendingPhotos } from './services/driveSyncService.js';

// Antes de atender, leva a estrutura nova do banco a todos os projetos (sem apagar dados).
const migration = migrateAllProjects();
if (migration.ok.length) console.log(`🗄️  Bancos atualizados: ${migration.ok.join(', ')}`);
for (const f of migration.failed) console.error(`⚠️  Banco do projeto ${f.slug} não foi atualizado: ${f.error}`);

app.listen(ENV.PORT, async () => {
  console.log(`🚀 Servidor Backend executando na porta ${ENV.PORT}`);
  checkSccsEnvironment().catch(() => {});
  // Cópia mensal automática das estatísticas + reenvio de fotos pendentes ao Drive
  startSnapshotScheduler();
  setInterval(() => forEachProject(() => syncPendingPhotos()), 10 * 60 * 1000);
});
