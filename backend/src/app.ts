import express from 'express';
import cors from 'cors';
import path from 'path';
import authRoutes from './routes/authRoutes.js';
import schoolRoutes from './routes/schoolRoutes.js';
import studentRoutes from './routes/studentRoutes.js';
import sessionRoutes from './routes/sessionRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import questionnaireRoutes from './routes/questionnaireRoutes.js';
import certificateRoutes from './routes/certificateRoutes.js';
import alertRoutes from './routes/alertRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import janusRoutes from './routes/janusRoutes.js';
import { withProject } from './middleware/projectMiddleware.js';
import { SCCS_LOGOS_DIR } from './services/sccsReportService.js';
import { authenticateToken } from './middleware/authMiddleware.js';
import { getProjectConfig, publicConfig } from './services/projectConfig.js';

const app = express();

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Serve static uploads if stored locally
app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));

// Logos do cadastro SCCS (usadas na tela de seleção de logos do relatório)
app.use('/sccs-logos', express.static(SCCS_LOGOS_DIR));

// Rotas do Janus: entrada dos usuários e gestão dos projetos (trazem o projeto no próprio endereço)
app.use('/api/janus', janusRoutes);

// Todas as outras rotas rodam dentro do banco do projeto indicado na requisição
app.use('/api', withProject);

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/schools', schoolRoutes);
app.use('/api/students', studentRoutes);
app.use('/api/sessions', sessionRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/questionnaire', questionnaireRoutes);
app.use('/api/certificates', certificateRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/alerts', alertRoutes);

// Configuração do projeto feita no Janus (módulos, perguntas, cor, área), para o app montar as telas.
app.get('/api/project/config', authenticateToken, async (_req, res) => {
  try {
    return res.json(publicConfig(await getProjectConfig()));
  } catch (e) {
    console.error('Erro ao ler a configuração do projeto:', e);
    return res.status(500).json({ error: 'Não foi possível ler a configuração do projeto.' });
  }
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

export default app;
