const router=require('express').Router();
const {protect,authorize}=require('../middleware/auth');
const c=require('../controllers/automationController');
router.use(protect,authorize('manager'));
router.get('/marketplace',c.marketplace);router.delete('/marketplace/:provider',c.disconnect);
router.get('/workflows',c.listWorkflows);router.post('/workflows',c.saveWorkflow);router.patch('/workflows/:id',c.updateWorkflow);router.patch('/workflows/:id/active',c.toggleWorkflow);router.delete('/workflows/:id',c.deleteWorkflow);router.get('/executions',c.executions);router.get('/analytics',c.analytics);
router.get('/api-keys',c.keys);router.post('/api-keys',c.createKey);router.delete('/api-keys/:id',c.revokeKey);
router.get('/webhooks',c.webhooks);router.post('/webhooks',c.createWebhook);router.get('/webhook-deliveries',c.deliveries);
module.exports=router;
