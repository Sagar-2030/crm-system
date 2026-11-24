const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/organizationController');

router.use(protect);
router.get('/', c.list);
router.post('/', rateLimit({ windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false }), c.create);
router.get('/current', c.current);
router.post('/switch', c.switchCurrent);
router.patch('/current', c.update);
router.get('/members', authorize('manager'), c.members);
router.post('/invitations', c.invite);
router.get('/invitations', c.invitations);
router.post('/invitations/:id/resend', c.resendInvitation);
router.post('/invitations/:id/revoke', c.revokeInvitation);
router.post('/invitations/accept', c.acceptInvitation);
router.post('/invitations/reject', c.rejectInvitation);
router.patch('/members/:id/role', c.changeMemberRole);
router.delete('/members/:id', c.removeMember);

module.exports = router;
