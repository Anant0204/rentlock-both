import { Router } from 'express';
import { PropertyController } from '../controllers/property.controller.js';
import { authenticateToken } from '../middlewares/auth.middleware.js';
import { requirePermission } from '../middlewares/rbac.middleware.js';
import { validateBody } from '../middlewares/validate.middleware.js';
import { createPropertySchema, updatePropertySchema } from '../validators/property.validator.js';

const router = Router();

router.use(authenticateToken);

// Portfolio Groups (Placed before /:id)
router.get('/portfolios', PropertyController.listPortfolios);
router.post('/portfolios', PropertyController.createPortfolio);
router.delete('/portfolios/:name', PropertyController.deletePortfolio);

router.get('/', requirePermission('canViewProperties'), PropertyController.list);
router.get('/:id', requirePermission('canViewProperties'), PropertyController.getById);
router.post('/', requirePermission('canAddProperties'), validateBody(createPropertySchema), PropertyController.create);
router.put('/:id', requirePermission('canEditProperties'), validateBody(updatePropertySchema), PropertyController.update);
router.delete('/:id', requirePermission('canDeleteProperties'), PropertyController.delete);

// Property Attached Documents
router.post('/:id/documents', PropertyController.uploadDocument);
router.get('/:id/documents', PropertyController.listDocuments);

// Property Payment Methods (Spec Page 9)
router.get('/:id/payment-methods', PropertyController.getPaymentMethods);
router.put('/:id/payment-methods', PropertyController.updatePaymentMethods);

export default router;
