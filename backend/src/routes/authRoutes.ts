import { Router } from 'express';
import { getUsers, updateUserSchools, getUserImpact } from '../controllers/authController.js';
import { authenticateToken, requireAdmin } from '../middleware/authMiddleware.js';

// Cadastro de pessoas, senhas e ativação ficam no Janus. Aqui sobra só a consulta
// dos colaboradores do projeto e o vínculo deles com os locais.
const router = Router();

router.get('/users', authenticateToken, requireAdmin, getUsers);
router.put('/users/:id/schools', authenticateToken, requireAdmin, updateUserSchools);
router.get('/users/:id/impact', authenticateToken, requireAdmin, getUserImpact);

export default router;
